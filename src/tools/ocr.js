// OCR scanner. Tesseract (Apache-2.0 licence) runs inside the browser, so photos and PDFs are never uploaded.
// The language data (a few MB per language) is downloaded the first time a language is used, then kept by the browser.
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_PDF_PAGES = 20;
const LONG_SIDE = 2400; // size the picture is scaled to before reading, about 300 DPI for a page
const LANGUAGES = { eng: 'English', hin: 'Hindi', urd: 'Urdu' };

let pdfjsPromise;
function loadPdfjs() {
  pdfjsPromise ||= (async () => {
    const [library, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
    library.GlobalWorkerOptions.workerSrc = worker.default;
    return library;
  })();
  return pdfjsPromise;
}

// The engine and its two files are packed with the site, so only language data comes from the internet
async function createEngine(languages, onProgress, onError) {
  const [{ createWorker }, workerFile, coreFile] = await Promise.all([
    import('tesseract.js'),
    import('tesseract.js/dist/worker.min.js?url'),
    import('tesseract.js-core/tesseract-core-simd-lstm.wasm.js?url'),
  ]);
  return createWorker(languages, 1, {
    workerPath: new URL(workerFile.default, location.href).href,
    corePath: new URL(coreFile.default, location.href).href,
    logger: onProgress,
    errorHandler: onError, // without this a failed download would hang with no message
  });
}

// Grey and stretch the contrast. This helps phone photos of paper a lot.
export function enhance(canvas) {
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  const image = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = image.data;
  const histogram = new Uint32Array(256);
  for (let i = 0; i < d.length; i += 4) {
    const grey = Math.round(d[i] * 0.299 + d[i + 1] * 0.587 + d[i + 2] * 0.114);
    d[i] = d[i + 1] = d[i + 2] = grey;
    histogram[grey]++;
  }
  const total = d.length / 4;
  let low = 0;
  let high = 255;
  for (let sum = 0; low < 255 && sum + histogram[low] < total * 0.02; low++) sum += histogram[low];
  for (let sum = 0; high > 0 && sum + histogram[high] < total * 0.02; high--) sum += histogram[high];
  if (high - low < 20) { ctx.putImageData(image, 0, 0); return; } // almost one colour, nothing to stretch
  for (let i = 0; i < d.length; i += 4) {
    const v = Math.min(255, Math.max(0, Math.round(((d[i] - low) * 255) / (high - low))));
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  ctx.putImageData(image, 0, 0);
}

export function createOcrScanner(container, actions, toast) {
  actions.innerHTML = `<button type="button" data-do="choose">Choose file</button><button type="button" data-do="clear" disabled>Clear</button>`;
  container.innerHTML = `
    <div class="board single">
      <button type="button" class="drop">Drop a photo or scanned PDF here, or click to choose<small>JPEG, PNG, WebP or PDF, up to 10 MB</small></button>
      <div class="ocr-stage" hidden>
        <div class="bg-status" aria-live="polite"><span class="ocr-text"></span><progress max="100" value="0"></progress></div>
        <div class="ocr-pair">
          <figure><figcaption class="ocr-name">Preview</figcaption><canvas class="ocr-preview"></canvas></figure>
          <div class="ocr-out">
            <textarea class="ocr-result" rows="14" aria-label="Extracted text" placeholder="The text will appear here. You can edit it."></textarea>
            <small class="muted ocr-stats"></small>
          </div>
        </div>
      </div>
    </div>
    <aside class="settings">
      <h2>Settings</h2>
      <fieldset class="langs"><legend>Languages in the document</legend>
        ${Object.entries(LANGUAGES).map(([code, name]) => `<label class="toggle">${name}<input type="checkbox" data-lang="${code}" ${code === 'eng' ? 'checked' : ''} /></label>`).join('')}
      </fieldset>
      <label class="toggle">Improve scan (grey and contrast)<input class="enhance" type="checkbox" checked /></label>
      <button type="button" class="primary" data-do="run" disabled>Extract text again</button>
      <button type="button" class="primary second" data-do="copy" disabled>Copy text</button>
      <button type="button" class="primary second" data-do="save" disabled>Download .txt</button>
      <p class="muted">The reading engine is built into this site. Each language needs a small download (a few MB) the first time you use it. Your files never leave this device.</p>
    </aside>
    <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" hidden />`;

  const $ = (selector) => container.querySelector(selector);
  const input = $('input[type=file]');
  const result = $('.ocr-result');
  let source = null; // { pages: () => async generator of canvases, count, name }
  let job = 0;
  let engine = null;

  const setStatus = (text, percent) => {
    $('.ocr-text').textContent = text;
    const bar = $('.bg-status progress');
    bar.hidden = percent === null;
    if (percent !== null) bar.value = percent;
  };
  const languages = () => [...container.querySelectorAll('[data-lang]')].filter((box) => box.checked).map((box) => box.dataset.lang);
  const busy = (on) => {
    for (const name of ['run']) $(`[data-do=${name}]`).disabled = on || !source;
    for (const name of ['copy', 'save']) $(`[data-do=${name}]`).disabled = on || !result.value.trim();
  };

  const fitCanvas = (canvas, width, height) => {
    const scale = Math.min(1, LONG_SIDE / Math.max(width, height)) * (width < 1000 && height < 1000 ? Math.min(2, 1400 / Math.max(width, height)) : 1);
    canvas.width = Math.round(width * scale);
    canvas.height = Math.round(height * scale);
    return scale;
  };

  async function openSource(file) {
    const isPdf = file.type === 'application/pdf';
    if (!isPdf && !/^image\/(jpeg|png|webp)$/.test(file.type)) return toast('Please choose a JPEG, PNG, WebP or PDF file.');
    if (file.size > MAX_BYTES) return toast('This file is larger than 10 MB.');
    try {
      if (isPdf) {
        const pdfjs = await loadPdfjs();
        const doc = await pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
        const count = Math.min(doc.numPages, MAX_PDF_PAGES);
        if (doc.numPages > MAX_PDF_PAGES) toast(`Only the first ${MAX_PDF_PAGES} pages will be read.`);
        source = {
          name: file.name,
          count,
          async *pages() {
            for (let n = 1; n <= count; n++) {
              const page = await doc.getPage(n);
              const base = page.getViewport({ scale: 1 });
              const viewport = page.getViewport({ scale: LONG_SIDE / Math.max(base.width, base.height) });
              const canvas = document.createElement('canvas');
              canvas.width = Math.round(viewport.width);
              canvas.height = Math.round(viewport.height);
              const ctx = canvas.getContext('2d');
              ctx.fillStyle = '#fff';
              ctx.fillRect(0, 0, canvas.width, canvas.height);
              await page.render({ canvas, viewport }).promise;
              page.cleanup();
              yield canvas;
            }
          },
        };
      } else {
        const url = URL.createObjectURL(file);
        const picture = new Image();
        picture.src = url;
        await picture.decode();
        URL.revokeObjectURL(url);
        source = {
          name: file.name,
          count: 1,
          async *pages() {
            const canvas = document.createElement('canvas');
            fitCanvas(canvas, picture.naturalWidth, picture.naturalHeight);
            const ctx = canvas.getContext('2d');
            ctx.fillStyle = '#fff';
            ctx.fillRect(0, 0, canvas.width, canvas.height);
            ctx.drawImage(picture, 0, 0, canvas.width, canvas.height);
            yield canvas;
          },
        };
      }
    } catch {
      source = null;
      return toast('This file could not be opened. It may be damaged or locked.');
    }
    $('.drop').hidden = true;
    $('.ocr-stage').hidden = false;
    actions.querySelector('[data-do=clear]').disabled = false;
    $('.ocr-name').textContent = `${source.name}${source.count > 1 ? ` (${source.count} pages)` : ''}`;
    result.value = '';
    $('.ocr-stats').textContent = '';
    run();
  }

  async function run() {
    if (!source) return;
    const langs = languages();
    if (!langs.length) return toast('Choose at least one language.');
    const mine = ++job;
    await stopEngine();
    busy(true);
    result.value = '';
    $('.ocr-stats').textContent = '';
    const parts = [];
    let confidenceSum = 0;
    let pageIndex = 0;
    try {
      setStatus('Starting the reading engine... (first time needs a small language download)', 0);
      let reading = 0;
      let stop;
      const failed = new Promise((_, reject) => { stop = reject; });
      failed.catch(() => {}); // the error is shown below, this only avoids a duplicate warning
      const creation = createEngine(langs, (message) => {
        if (mine !== job) return;
        if (message.status === 'recognizing text') reading = message.progress;
        const overall = ((pageIndex + reading) / source.count) * 100;
        const label = message.status === 'recognizing text' ? `Reading page ${pageIndex + 1} of ${source.count}...` : 'Preparing... ' + message.status;
        setStatus(label, message.status === 'recognizing text' ? Math.round(overall) : Math.round((message.progress || 0) * 100));
      }, (problem) => stop(new Error(String(problem))));
      creation.catch(() => {});
      try {
        engine = await Promise.race([creation, failed]);
      } catch (problem) {
        creation.then((late) => late.terminate()).catch(() => {});
        throw problem;
      }
      if (mine !== job) return stopEngine();
      for await (const canvas of source.pages()) {
        if (mine !== job) return;
        const preview = $('.ocr-preview');
        if (pageIndex === 0) {
          const scale = Math.min(1, 460 / Math.max(canvas.width, canvas.height));
          preview.width = Math.round(canvas.width * scale);
          preview.height = Math.round(canvas.height * scale);
          preview.getContext('2d').drawImage(canvas, 0, 0, preview.width, preview.height);
        }
        if ($('.enhance').checked) enhance(canvas);
        const { data } = await Promise.race([engine.recognize(canvas), failed]);
        if (mine !== job) return;
        confidenceSum += data.confidence;
        parts.push(source.count > 1 ? `--- Page ${pageIndex + 1} ---\n${data.text.trim()}` : data.text.trim());
        result.value = parts.join('\n\n');
        pageIndex++;
      }
      const text = result.value.replace(/--- Page \d+ ---/g, '');
      const words = (text.match(/\S+/g) || []).length;
      setStatus(words ? 'Done. Check the text and fix any mistakes.' : 'No text found. Try a clearer photo, or change the languages.', null);
      $('.ocr-stats').textContent = words ? `${words} words, about ${Math.round(confidenceSum / source.count)}% confident` : '';
    } catch (error) {
      if (mine !== job) return;
      setStatus('', null);
      toast(/Network|fetch|Failed/i.test(error?.message || String(error)) ? 'Could not download the language data. Check your internet and try again.' : 'The text could not be read from this file.');
    }
    if (mine === job) busy(false);
    await stopEngine();
  }

  async function stopEngine() {
    const old = engine;
    engine = null;
    try { await old?.terminate(); } catch { /* already gone */ }
  }

  function clear() {
    job++;
    stopEngine();
    source = null;
    result.value = '';
    $('.drop').hidden = false;
    $('.ocr-stage').hidden = true;
    actions.querySelector('[data-do=clear]').disabled = true;
    busy(false);
  }

  result.addEventListener('input', () => busy(false));
  $('.settings').addEventListener('click', async (event) => {
    const action = event.target.closest('[data-do]')?.dataset.do;
    if (action === 'run') run();
    if (action === 'copy') {
      try {
        await navigator.clipboard.writeText(result.value);
        toast('Text copied.');
      } catch {
        toast('Copy failed. Select the text and copy it by hand.');
      }
    }
    if (action === 'save') {
      const link = document.createElement('a');
      link.href = URL.createObjectURL(new Blob(['﻿' + result.value], { type: 'text/plain;charset=utf-8' }));
      link.download = `${(source?.name || 'text').replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N} _-]/gu, '') || 'text'}.txt`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 2000);
    }
  });
  actions.addEventListener('click', (event) => {
    const action = event.target.closest('[data-do]')?.dataset.do;
    if (action === 'choose') input.click();
    if (action === 'clear') clear();
  });
  $('.drop').addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    if (input.files[0]) openSource(input.files[0]);
    input.value = '';
  });
  $('.board').addEventListener('dragover', (event) => event.preventDefault());
  $('.board').addEventListener('drop', (event) => {
    event.preventDefault();
    if (event.dataTransfer.files[0]) openSource(event.dataTransfer.files[0]);
  });
}