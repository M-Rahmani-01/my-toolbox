import { PDFDocument, StandardFonts, degrees } from 'pdf-lib';
import { icon } from '../icons.js';
import { openCropper } from './crop.js';

const MAX_SIZE = 10 * 1024 * 1024; // 10 MB per file
const A4 = [595.28, 841.89];
const TILE = [108, 148]; // page tile size in pixels
let nextId = 1;

// The page-preview library is large, so it is only loaded when a PDF is added
let pdfjsPromise;
function loadPdfjs() {
  pdfjsPromise ||= (async () => {
    const [library, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
    library.GlobalWorkerOptions.workerSrc = worker.default;
    return library;
  })();
  return pdfjsPromise;
}

// Size and turn of a page picture so it always stays inside its tile
function pictureStyle(entry, turn) {
  const [boxW, boxH] = TILE;
  const wide = entry.aspect >= boxW / boxH;
  const w = wide ? boxW : boxH * entry.aspect;
  const h = wide ? boxW / entry.aspect : boxH;
  const scale = turn % 180 ? Math.min(boxW / h, boxH / w, 1) : 1;
  return `width:${w.toFixed(1)}px;height:${h.toFixed(1)}px;transform:rotate(${turn}deg) scale(${scale.toFixed(3)})`;
}

// "1-3, 5, 8-10" becomes [0, 1, 2, 4, 7, 8, 9] (page numbers start at 1; the order you type is kept)
export function parseRange(text, total) {
  const list = [];
  for (const part of text.split(',').map((t) => t.trim()).filter(Boolean)) {
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part);
    if (!match) return { error: `"${part}" is not a page number or a range like 2-5.` };
    const a = Number(match[1]);
    const b = match[2] ? Number(match[2]) : a;
    if (a < 1 || b < 1 || a > total || b > total) return { error: `This PDF has ${total} page${total === 1 ? '' : 's'}. "${part}" is outside it.` };
    if (a <= b) for (let n = a; n <= b; n++) list.push(n - 1);
    else for (let n = a; n >= b; n--) list.push(n - 1);
  }
  return list.length ? { pages: list } : { error: 'Type the pages you want, for example 1-3, 5.' };
}

const keptPages = (file) => (file.pageList ? file.pageList.filter((p) => !p.deleted).length : 1);

export function createPdfEditor(container, actions, toast) {
  let files = [];
  let dragged = null; // a file being dragged
  let draggedPage = null; // a page being dragged: { file, index }

  actions.innerHTML = `
    <button type="button" data-do="add">${icon('Plus')} Add Files</button>
    <button type="button" data-do="clear">${icon('Eraser')} Clear Workspace</button>
    <button type="button" data-do="reverse">${icon('ArrowLeftRight')} Reverse Order</button>`;

  container.innerHTML = `
    <div class="board"></div>
    <aside class="settings">
      <h2>Output Settings</h2>
      <label class="field">File name<input class="name" value="merged_document.pdf" /></label>
      <label class="toggle">Add page numbers<input class="numbers" type="checkbox" /></label>
      <label class="field">Image page size
        <select class="size"><option value="a4">A4 (210 × 297 mm)</option><option value="original">Same as image</option></select>
      </label>
      <label class="field">Pages to keep (optional)<input class="range" placeholder="For example: 1-3, 5, 8-10" /></label>
      <label class="field">Result
        <select class="split"><option value="one">One PDF</option><option value="each">A separate PDF for each page (ZIP)</option></select>
      </label>
      <label class="field">Make the file smaller
        <select class="compress"><option value="off">No (text stays selectable)</option><option value="medium">Medium</option><option value="strong">Strong (smallest)</option></select>
      </label>
      <p class="muted compress-note" hidden>Smaller files turn every page into a picture. Text can no longer be selected or searched. This helps most with scanned or photo PDFs.</p>
      <p class="summary"></p>
      <button class="primary" type="button">${icon('Zap')} Create and Download PDF</button>
    </aside>
    <input type="file" accept="application/pdf,image/png,image/jpeg" multiple hidden />`;

  const board = container.querySelector('.board');
  const input = container.querySelector('input[type=file]');
  const mergeButton = container.querySelector('.primary');

  function dispose(file) {
    if (file.url) URL.revokeObjectURL(file.url);
    const doc = file.doc;
    file.doc = null;
    doc?.loadingTask?.destroy().catch(() => {}); // frees the preview library's memory
  }

  // Read the chosen files and count their pages
  async function addFiles(list) {
    for (const file of list) {
      const isPdf = file.type === 'application/pdf';
      if (!isPdf && !['image/png', 'image/jpeg'].includes(file.type)) {
        toast(`${file.name}: only PDF, PNG and JPEG are supported.`);
        continue;
      }
      if (file.size > MAX_SIZE) {
        toast(`${file.name} is larger than 10 MB.`);
        continue;
      }
      try {
        const bytes = await file.arrayBuffer();
        const count = isPdf ? (await PDFDocument.load(bytes)).getPageCount() : 1;
        const url = isPdf ? '' : URL.createObjectURL(file);
        const entry = { name: file.name, type: file.type, size: file.size, bytes, pages: count, url, rotation: 0 };
        // Every PDF page is kept in its own record, so it can be turned, deleted or moved by itself
        if (isPdf) entry.pageList = Array.from({ length: count }, (_, i) => ({ id: nextId++, src: i, rotation: 0, deleted: false, thumb: '', aspect: 0.7 }));
        files.push(entry);
        if (isPdf) renderThumbs(entry);
      } catch {
        toast(`${file.name} could not be read. It may be damaged or locked.`);
      }
    }
    draw();
  }

  // Draw small pictures of the pages one by one, so the screen stays responsive
  async function renderThumbs(file) {
    try {
      const pdfjs = await loadPdfjs();
      // The library takes the bytes it is given, so it gets a copy and the merge still has the original
      file.doc = await pdfjs.getDocument({ data: new Uint8Array(file.bytes.slice(0)) }).promise;
      if (!files.includes(file)) { dispose(file); return; } // removed while it was loading
      for (const entry of file.pageList) {
        if (!files.includes(file) || !file.doc) return;
        const page = await file.doc.getPage(entry.src + 1);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: 240 / base.width });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        await page.render({ canvas, viewport }).promise;
        entry.thumb = canvas.toDataURL('image/jpeg', 0.8);
        entry.aspect = viewport.width / viewport.height;
        page.cleanup();
        const tile = board.querySelector(`[data-pid="${entry.id}"] .pgbox`);
        if (tile) tile.innerHTML = pageImage(file, entry);
      }
    } catch {
      if (!files.includes(file)) return;
      file.noPreview = true;
      toast(`${file.name}: page previews are not available for this file. You can still merge it.`);
    }
  }

  function pageImage(file, entry) {
    if (!entry.thumb) return `<span class="pgnum">${file.pageList.indexOf(entry) + 1}</span>`;
    return `<img src="${entry.thumb}" alt="" draggable="false" style="${pictureStyle(entry, (file.rotation + entry.rotation) % 360)}" />`;
  }

  function pagesHtml(file) {
    return file.pageList
      .map((entry, i) => `
        <div class="pg${entry.deleted ? ' gone' : ''}" data-pid="${entry.id}" draggable="true">
          <div class="pgbox" data-do="view" title="Click for a bigger view">${pageImage(file, entry)}</div>
          <div class="pgtools">
            <button type="button" data-do="pleft" aria-label="Move page earlier" title="Move earlier">${icon('ArrowLeft')}</button>
            <button type="button" data-do="prot" aria-label="Rotate page" title="Rotate">${icon('RotateCw')}</button>
            <button type="button" data-do="pdel" aria-label="${entry.deleted ? 'Restore page' : 'Delete page'}" title="${entry.deleted ? 'Restore' : 'Delete'}">${icon(entry.deleted ? 'Undo2' : 'Trash2')}</button>
            <button type="button" data-do="pright" aria-label="Move page later" title="Move later">${icon('ArrowRight')}</button>
          </div>
          <small>Page ${i + 1}${entry.deleted ? ' (deleted)' : ''}</small>
        </div>`)
      .join('');
  }

  function draw() {
    board.innerHTML = '';
    files.forEach((file, index) => {
      const card = document.createElement('article');
      card.className = file.pageList ? 'file pdf' : 'file';
      card.draggable = !file.pageList; // PDF cards hold draggable pages, so only the arrows move them
      const isPdf = !!file.pageList;
      const kept = keptPages(file);
      const pageText = isPdf && kept !== file.pages ? `${kept} of ${file.pages} pages` : `${file.pages} page${file.pages > 1 ? 's' : ''}`;
      const preview = isPdf
        ? `<div class="pages">${pagesHtml(file)}</div>`
        : `<div class="thumbs"><img src="${file.url}" alt="" style="transform: rotate(${file.rotation}deg)" /></div>`;
      card.innerHTML = `
        <header>
          ${icon(isPdf ? 'FileText' : 'Image')}
          <div><strong></strong><small>${pageText}</small></div>
          <button type="button" data-do="left" aria-label="Move earlier">${icon('ArrowLeft')}</button>
          <button type="button" data-do="right" aria-label="Move later">${icon('ArrowRight')}</button>
          ${isPdf ? '' : `<button type="button" data-do="crop" aria-label="Crop" title="Crop">${icon('Crop')}</button>`}
          <button type="button" data-do="rotate" aria-label="Rotate" title="${isPdf ? 'Rotate all pages' : 'Rotate'}">${icon('RotateCw')}</button>
          <button type="button" data-do="remove" aria-label="Delete" title="${isPdf ? 'Remove this file' : 'Delete'}">${icon('Trash2')}</button>
        </header>
        ${preview}
        <span class="order">${index + 1}</span>`;
      card.querySelector('strong').textContent = file.name; // safe for any file name

      card.addEventListener('click', (event) => {
        const button = event.target.closest('[data-do]');
        const action = button?.dataset.do;
        const tile = event.target.closest('.pg');
        const entry = tile && file.pageList?.find((p) => p.id === Number(tile.dataset.pid));
        if (entry) {
          const at = file.pageList.indexOf(entry);
          if (action === 'pleft') movePage(file, at, at - 1);
          if (action === 'pright') movePage(file, at, at + 1);
          if (action === 'prot') { entry.rotation = (entry.rotation + 90) % 360; draw(); }
          if (action === 'pdel') { entry.deleted = !entry.deleted; draw(); }
          if (action === 'view') openPreview(file, entry);
          return;
        }
        if (action === 'crop') {
          openCropper(file, (changes) => { Object.assign(file, changes); draw(); }, toast);
        }
        if (action === 'left') move(index, index - 1);
        if (action === 'right') move(index, index + 1);
        if (action === 'rotate') { file.rotation = (file.rotation + 90) % 360; draw(); }
        if (action === 'remove') { dispose(file); files.splice(index, 1); draw(); }
      });

      if (isPdf) {
        // Drag a page to a new place in the same file
        card.querySelectorAll('.pg').forEach((tile) => {
          const at = () => file.pageList.findIndex((p) => p.id === Number(tile.dataset.pid));
          tile.addEventListener('dragstart', (event) => {
            event.dataTransfer.setData('text/plain', '');
            draggedPage = { file, index: at() };
          });
          tile.addEventListener('dragover', (event) => {
            if (draggedPage?.file === file) event.preventDefault();
          });
          tile.addEventListener('drop', (event) => {
            if (draggedPage?.file !== file) return;
            event.preventDefault();
            event.stopPropagation();
            movePage(file, draggedPage.index, at());
            draggedPage = null;
          });
          tile.addEventListener('dragend', () => { draggedPage = null; });
        });
      } else {
        card.addEventListener('dragstart', (event) => { event.dataTransfer.setData('text/plain', ''); dragged = index; });
        card.addEventListener('dragover', (event) => event.preventDefault());
        card.addEventListener('drop', (event) => {
          if (dragged === null) return;
          event.preventDefault();
          event.stopPropagation();
          move(dragged, index);
          dragged = null;
        });
        card.addEventListener('dragend', () => { dragged = null; });
      }
      board.append(card);
    });

    const dropZone = document.createElement('button');
    dropZone.type = 'button';
    dropZone.className = 'drop';
    dropZone.innerHTML = icon('Plus') + 'Drag PDF files or images here, or click to choose';
    dropZone.addEventListener('click', () => input.click());
    board.append(dropZone);

    const pages = files.reduce((sum, file) => sum + keptPages(file), 0);
    const size = files.reduce((sum, file) => sum + file.size, 0) / 1024 / 1024;
    container.querySelector('.summary').textContent = `${files.length} files • ${pages} pages • ${size.toFixed(1)} MB`;
    mergeButton.disabled = files.length === 0 || pages === 0;
  }

  function move(from, to) {
    if (to < 0 || to >= files.length) return;
    files.splice(to, 0, files.splice(from, 1)[0]);
    draw();
  }

  function movePage(file, from, to) {
    if (to < 0 || to >= file.pageList.length || from === to) return;
    file.pageList.splice(to, 0, file.pageList.splice(from, 1)[0]);
    draw();
  }

  // A bigger picture of one page
  async function openPreview(file, entry) {
    if (!file.doc) return toast('The preview is still loading. Try again in a moment.');
    try {
      const page = await file.doc.getPage(entry.src + 1);
      const turn = (page.rotate + file.rotation + entry.rotation) % 360;
      const base = page.getViewport({ scale: 1, rotation: turn });
      const viewport = page.getViewport({ scale: Math.min(900, base.width * 1.6) / base.width, rotation: turn });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      await page.render({ canvas, viewport }).promise;
      const dialog = document.createElement('dialog');
      dialog.className = 'cropper pageview';
      dialog.innerHTML = `<h2>Page ${file.pageList.indexOf(entry) + 1} of ${file.pages}</h2><div class="stage"></div><div class="actions"><button type="button">Close</button></div>`;
      dialog.querySelector('.stage').append(canvas);
      dialog.querySelector('button').addEventListener('click', () => dialog.close());
      dialog.addEventListener('close', () => dialog.remove());
      document.body.append(dialog);
      dialog.showModal();
    } catch {
      toast('This page could not be shown.');
    }
  }

  // Turns every page into a picture of a lower quality, which makes scans and photo PDFs much smaller
  async function compressBytes(bytes, level, onPage) {
    const pdfjs = await loadPdfjs();
    const doc = await pdfjs.getDocument({ data: new Uint8Array(bytes.slice(0)) }).promise;
    const out = await PDFDocument.create();
    const scale = (level === 'strong' ? 100 : 150) / 72;
    const quality = level === 'strong' ? 0.5 : 0.7;
    try {
      for (let n = 1; n <= doc.numPages; n++) {
        onPage?.(n, doc.numPages);
        const page = await doc.getPage(n);
        const size = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        await page.render({ canvas, viewport, background: '#ffffff' }).promise;
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
        const picture = await out.embedJpg(new Uint8Array(await blob.arrayBuffer()));
        out.addPage([size.width, size.height]).drawImage(picture, { x: 0, y: 0, width: size.width, height: size.height });
        page.cleanup();
      }
    } finally {
      doc.loadingTask?.destroy().catch(() => {});
    }
    return out.save();
  }

  // Put the pages into new PDFs; the originals are not changed
  async function merge() {
    mergeButton.disabled = true;
    const label = mergeButton.innerHTML;
    try {
      const useA4 = container.querySelector('.size').value === 'a4';
      const level = container.querySelector('.compress').value;
      const separate = container.querySelector('.split').value === 'each';

      // Every page that will be saved, in order
      let items = [];
      for (const file of files) {
        if (file.pageList) file.pageList.filter((p) => !p.deleted).forEach((entry) => items.push({ file, entry }));
        else items.push({ file, entry: null });
      }
      if (!items.length) {
        toast('There are no pages to save. Restore a page or add a file.');
        return;
      }
      const wanted = container.querySelector('.range').value.trim();
      if (wanted) {
        const range = parseRange(wanted, items.length);
        if (range.error) {
          toast(range.error);
          return;
        }
        items = range.pages.map((n) => items[n]);
      }

      const sources = new Map();
      async function addItem(doc, { file, entry }) {
        if (entry) {
          if (!sources.has(file)) sources.set(file, await PDFDocument.load(file.bytes));
          const [page] = await doc.copyPages(sources.get(file), [entry.src]);
          page.setRotation(degrees((((page.getRotation().angle + file.rotation + entry.rotation) % 360) + 360) % 360));
          doc.addPage(page);
        } else {
          const image = file.type === 'image/png' ? await doc.embedPng(file.bytes) : await doc.embedJpg(file.bytes);
          const page = doc.addPage(useA4 ? A4 : [image.width, image.height]);
          const scale = Math.min(page.getWidth() / image.width, page.getHeight() / image.height);
          const width = image.width * scale;
          const height = image.height * scale;
          page.drawImage(image, { x: (page.getWidth() - width) / 2, y: (page.getHeight() - height) / 2, width, height });
          page.setRotation(degrees(file.rotation));
        }
      }
      const numbered = container.querySelector('.numbers').checked;
      async function build(group, firstNumber) {
        const doc = await PDFDocument.create();
        for (const item of group) await addItem(doc, item);
        if (numbered) {
          const font = await doc.embedFont(StandardFonts.Helvetica);
          // Note: on rotated pages the number turns with the page
          doc.getPages().forEach((page, i) => page.drawText(String(firstNumber + i), { x: page.getWidth() / 2, y: 18, size: 11, font }));
        }
        let bytes = await doc.save();
        if (level !== 'off') {
          const smaller = await compressBytes(bytes, level, (n, total) => {
            mergeButton.textContent = `Making smaller... page ${n} of ${total}`;
          });
          if (smaller.length < bytes.length) bytes = smaller;
          else compressSkipped = true;
        }
        return bytes;
      }
      let compressSkipped = false;

      const name = (container.querySelector('.name').value.trim() || 'merged_document').replace(/\.pdf$/i, '').replace(/[^\p{L}\p{N} _-]/gu, '') || 'document';
      const save = (blob, fileName) => {
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = fileName;
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      };

      let message;
      if (separate) {
        const { zipSync } = await import('fflate');
        const entries = {};
        const width = String(items.length).length;
        for (let i = 0; i < items.length; i++) {
          mergeButton.textContent = `Saving page ${i + 1} of ${items.length}...`;
          entries[`${name}_page_${String(i + 1).padStart(width, '0')}.pdf`] = await build([items[i]], i + 1);
        }
        save(new Blob([zipSync(entries, { level: 0 })], { type: 'application/zip' }), `${name}_pages.zip`);
        message = `ZIP downloaded with ${items.length} separate PDFs.`;
      } else {
        const bytes = await build(items, 1);
        save(new Blob([bytes], { type: 'application/pdf' }), `${name}.pdf`);
        message = `PDF downloaded with ${items.length} page${items.length === 1 ? '' : 's'} (${(bytes.length / 1024 / 1024).toFixed(2)} MB).`;
      }
      toast(compressSkipped ? `${message} The file was already small, so it was not made smaller.` : message);
    } catch {
      toast('Could not create the PDF. Remove the last added file and try again.');
    } finally {
      mergeButton.innerHTML = label;
      draw();
    }
  }

  actions.addEventListener('click', (event) => {
    const action = event.target.closest('[data-do]')?.dataset.do;
    if (action === 'add') input.click();
    if (action === 'clear') { files.forEach(dispose); files = []; draw(); }
    if (action === 'reverse') { files.reverse(); draw(); }
  });
  input.addEventListener('change', async () => { await addFiles([...input.files]); input.value = ''; });
  board.addEventListener('dragover', (event) => event.preventDefault());
  board.addEventListener('drop', (event) => {
    event.preventDefault();
    if (event.dataTransfer.files.length) addFiles([...event.dataTransfer.files]);
  });
  mergeButton.addEventListener('click', merge);
  container.querySelector('.compress').addEventListener('change', (event) => {
    container.querySelector('.compress-note').hidden = event.target.value === 'off';
  });
  draw();
}