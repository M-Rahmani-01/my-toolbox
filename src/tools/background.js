// Background remover. The AI model (MODNet, Apache-2.0 licence) runs inside the browser through onnxruntime-web.
// Photos are never uploaded. Only the model file is downloaded once, then kept in the browser cache.
const MODEL_URL = 'https://huggingface.co/Xenova/modnet/resolve/main/onnx/model.onnx';
const CACHE_NAME = 'toolbox-models-v1';
const MAX_BYTES = 10 * 1024 * 1024;
const MAX_OUTPUT_SIDE = 4096;
const PREVIEW_SIDE = 640;
const EDIT_SIDE = 800; // size of the touch-up layers
const MAX_UNDO = 15;

async function loadModelBytes(onProgress) {
  let cache = null;
  try {
    cache = await caches.open(CACHE_NAME);
    const saved = await cache.match(MODEL_URL);
    if (saved) return new Uint8Array(await saved.arrayBuffer());
  } catch { /* the cache is only a speed-up */ }

  const response = await fetch(MODEL_URL);
  if (!response.ok || !response.body) throw new Error('download');
  const total = Number(response.headers.get('content-length')) || 0;
  const reader = response.body.getReader();
  const chunks = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.length;
    onProgress(total ? Math.min(received / total, 1) : 0, received);
  }
  const bytes = new Uint8Array(received);
  let at = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, at);
    at += chunk.length;
  }
  try {
    await cache?.put(MODEL_URL, new Response(bytes, { headers: { 'content-type': 'application/octet-stream' } }));
  } catch { /* not enough space to keep it, fine */ }
  return bytes;
}

let enginePromise;
function getEngine(onProgress) {
  enginePromise ||= (async () => {
    const [ort, wasmFile] = await Promise.all([import('onnxruntime-web/wasm'), import('onnxruntime-web/ort-wasm-simd-threaded.wasm?url')]);
    ort.env.wasm.wasmPaths = { wasm: wasmFile.default }; // the build tool packs this file with the site
    ort.env.wasm.numThreads = 1; // one thread works everywhere, with no special server settings
    const bytes = await loadModelBytes(onProgress);
    onProgress(1, 0, true);
    const session = await ort.InferenceSession.create(bytes, { executionProviders: ['wasm'] });
    return { ort, session };
  })().catch((error) => {
    enginePromise = null; // allow another try
    throw error;
  });
  return enginePromise;
}

// Run the model. Returns the soft mask (0 to 1) at the size the model worked at.
async function predictMask(image, onProgress) {
  const { ort, session } = await getEngine(onProgress);
  const iw = image.naturalWidth;
  const ih = image.naturalHeight;
  let scale = 512 / Math.min(iw, ih);
  if (Math.max(iw, ih) * scale > 1024) scale = 1024 / Math.max(iw, ih);
  const w = Math.max(32, Math.floor((iw * scale) / 32) * 32); // the model wants sizes divisible by 32
  const h = Math.max(32, Math.floor((ih * scale) / 32) * 32);

  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  ctx.drawImage(image, 0, 0, w, h);
  const pixels = ctx.getImageData(0, 0, w, h).data;
  const data = new Float32Array(3 * w * h);
  for (let i = 0; i < w * h; i++) {
    for (let c = 0; c < 3; c++) data[c * w * h + i] = (pixels[i * 4 + c] / 255 - 0.5) / 0.5;
  }
  const result = await session.run({ [session.inputNames[0]]: new ort.Tensor('float32', data, [1, 3, h, w]) });
  return { mask: result[session.outputNames[0]].data, w, h };
}

// The mask made as big as the picture it belongs to, as 0 to 255 values
function scaleMask(maskInfo, width, height) {
  const small = document.createElement('canvas');
  small.width = maskInfo.w;
  small.height = maskInfo.h;
  const smallCtx = small.getContext('2d');
  const image = smallCtx.createImageData(maskInfo.w, maskInfo.h);
  for (let i = 0; i < maskInfo.mask.length; i++) {
    image.data[i * 4 + 3] = Math.round(Math.min(1, Math.max(0, maskInfo.mask[i])) * 255);
  }
  smallCtx.putImageData(image, 0, 0);
  const big = document.createElement('canvas');
  big.width = width;
  big.height = height;
  const bigCtx = big.getContext('2d', { willReadFrequently: true });
  bigCtx.imageSmoothingQuality = 'high';
  bigCtx.drawImage(small, 0, 0, width, height);
  const raw = bigCtx.getImageData(0, 0, width, height).data;
  const alpha = new Uint8Array(width * height);
  for (let i = 0; i < alpha.length; i++) alpha[i] = raw[i * 4 + 3];
  return alpha;
}

// Keeps the main subject and drops small leftover pieces (other people far away, stray patches)
export function cleanMask(mask, w, h, radius = 8, minShare = 0.25) {
  const n = w * h;
  const solid = new Uint8Array(n);
  let any = false;
  for (let i = 0; i < n; i++) if (mask[i] > 0.5) { solid[i] = 1; any = true; }
  if (!any) return mask;

  // Grow the solid area a little, so nearby parts (a hand next to a body) count as one piece
  const grow = (src, rows, cols, horizontal) => {
    const out = new Uint8Array(n);
    const lines = horizontal ? rows : cols;
    const length = horizontal ? cols : rows;
    const sum = new Int32Array(length + 1);
    for (let line = 0; line < lines; line++) {
      for (let k = 0; k < length; k++) sum[k + 1] = sum[k] + src[horizontal ? line * cols + k : k * cols + line];
      for (let k = 0; k < length; k++) {
        const lo = Math.max(0, k - radius);
        const hi = Math.min(length, k + radius + 1);
        if (sum[hi] - sum[lo] > 0) out[horizontal ? line * cols + k : k * cols + line] = 1;
      }
    }
    return out;
  };
  const grown = grow(grow(solid, h, w, true), h, w, false);

  // Label the connected pieces of the grown area and count the solid pixels in each
  const label = new Int32Array(n);
  const queue = new Int32Array(n);
  const sizes = [0];
  for (let start = 0; start < n; start++) {
    if (!grown[start] || label[start]) continue;
    const id = sizes.length;
    let count = 0;
    let head = 0;
    let tail = 0;
    queue[tail++] = start;
    label[start] = id;
    while (head < tail) {
      const at = queue[head++];
      if (solid[at]) count++;
      const x = at % w;
      const neighbours = [x > 0 ? at - 1 : -1, x < w - 1 ? at + 1 : -1, at >= w ? at - w : -1, at < n - w ? at + w : -1];
      for (const next of neighbours) {
        if (next >= 0 && grown[next] && !label[next]) {
          label[next] = id;
          queue[tail++] = next;
        }
      }
    }
    sizes.push(count);
  }
  const biggest = Math.max(...sizes);
  const result = new Float32Array(n);
  for (let i = 0; i < n; i++) if (label[i] && sizes[label[i]] >= biggest * minShare) result[i] = mask[i];
  return result;
}

// Table that turns the model's soft mask into the final transparency
export function makeCurve(cut, softness) {
  const centre = cut / 100;
  const half = 0.05 + 0.4 * (softness / 100);
  const lo = centre - half;
  const hi = centre + half;
  const table = new Uint8Array(256);
  for (let i = 0; i < 256; i++) {
    const t = Math.min(1, Math.max(0, (i / 255 - lo) / (hi - lo)));
    table[i] = Math.round(t * t * (3 - 2 * t) * 255);
  }
  return table;
}

export function createBackgroundRemover(container, actions, toast) {
  actions.innerHTML = `<button type="button" data-do="choose">Choose photo</button><button type="button" data-do="clear" disabled>Clear</button>`;
  container.innerHTML = `
    <div class="board single">
      <button type="button" class="drop">Drop a photo here, or click to choose<small>JPEG, PNG or WebP, up to 10 MB. Works best on photos of people.</small></button>
      <div class="bg-stage" hidden>
        <div class="bg-status" aria-live="polite"><span class="bg-text"></span><progress max="100" value="0"></progress></div>
        <div class="bg-pair">
          <figure class="bg-orig"><figcaption>Original</figcaption><canvas class="bg-original"></canvas></figure>
          <figure><figcaption>Result</figcaption><canvas class="bg-result checker"></canvas></figure>
        </div>
      </div>
    </div>
    <aside class="settings">
      <h2>Settings</h2>
      <label class="field">Background<select class="mode"><option value="clear">Transparent</option><option value="solid">Solid colour</option></select></label>
      <label class="field colour" hidden>Colour<input class="colour-input" type="color" value="#ffffff" /></label>
      <label class="field"><span>Cut level: <b class="cutText">40</b>%</span><input class="cut" type="range" min="15" max="75" value="40" /></label>
      <label class="field"><span>Edge softness: <b class="softText">60</b>%</span><input class="soft" type="range" min="0" max="100" value="60" /></label>
      <label class="toggle">Remove small leftover pieces<input class="keepmain" type="checkbox" checked /></label>
      <label class="field format" hidden>Format<select class="fmt"><option value="png">PNG</option><option value="jpeg">JPG (smaller)</option></select></label>
      <h2>Touch up</h2>
      <label class="field">Brush<select class="brush"><option value="off">Off</option><option value="restore">Restore (bring back)</option><option value="erase">Erase (remove)</option></select></label>
      <label class="field"><span>Brush size: <b class="sizeText">30</b></span><input class="size" type="range" min="5" max="100" value="30" /></label>
      <div class="brushrow"><button type="button" data-do="undo" disabled>Undo</button><button type="button" data-do="resetedits" disabled>Reset edits</button></div>
      <label class="toggle">Large result view<input class="large" type="checkbox" /></label>
      <p class="muted">The AI model (about 26 MB) downloads the first time you use this tool, then works without internet. Your photo never leaves this device.</p>
      <button type="button" class="primary" data-do="download" disabled>Download</button>
    </aside>
    <input type="file" accept="image/jpeg,image/png,image/webp" hidden />`;

  const $ = (selector) => container.querySelector(selector);
  const input = $('input[type=file]');
  const result = $('.bg-result');
  const original = $('.bg-original');
  let image = null;
  let baseName = 'photo';
  let maskInfo = null;
  let job = 0;
  let previewAlpha = null;
  let previewSize = [0, 0];
  // Touch-up layers: what the user brought back (restore) and what the user removed (erase)
  const restoreLayer = document.createElement('canvas');
  const eraseLayer = document.createElement('canvas');
  let history = [];
  let painting = null;
  let frame = 0;

  const setStatus = (text, percent) => {
    $('.bg-text').textContent = text;
    const bar = $('.bg-status progress');
    bar.hidden = percent === null;
    if (percent !== null) bar.value = percent;
  };

  // The touch-up layer as 0 to 255 values at the given size
  function layerAlpha(layer, width, height) {
    const copy = document.createElement('canvas');
    copy.width = width;
    copy.height = height;
    const ctx = copy.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(layer, 0, 0, width, height);
    const raw = ctx.getImageData(0, 0, width, height).data;
    const out = new Uint8Array(width * height);
    for (let i = 0; i < out.length; i++) out[i] = raw[i * 4 + 3];
    return out;
  }

  // Draw the finished picture at the given size (used for the preview and for the download)
  function paint(target, width, height, alpha) {
    target.width = width;
    target.height = height;
    const ctx = target.getContext('2d', { willReadFrequently: true });
    ctx.drawImage(image, 0, 0, width, height);
    const pixels = ctx.getImageData(0, 0, width, height);
    const curve = makeCurve(Number($('.cut').value), Number($('.soft').value));
    const solid = $('.mode').value === 'solid';
    const colour = $('.colour-input').value;
    const bg = [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16));
    const back = layerAlpha(restoreLayer, width, height);
    const gone = layerAlpha(eraseLayer, width, height);
    const d = pixels.data;
    for (let i = 0; i < alpha.length; i++) {
      let a = curve[alpha[i]];
      if (back[i] > a) a = back[i];
      if (255 - gone[i] < a) a = 255 - gone[i];
      if (solid) {
        const k = a / 255;
        for (let c = 0; c < 3; c++) d[i * 4 + c] = Math.round(d[i * 4 + c] * k + bg[c] * (1 - k));
        d[i * 4 + 3] = 255;
      } else {
        d[i * 4 + 3] = a;
      }
    }
    ctx.putImageData(pixels, 0, 0);
  }

  function refresh() {
    $('.colour').hidden = $('.mode').value !== 'solid';
    $('.format').hidden = $('.mode').value !== 'solid';
    $('.cutText').textContent = $('.cut').value;
    $('.softText').textContent = $('.soft').value;
    $('.sizeText').textContent = $('.size').value;
    $('.bg-orig').hidden = $('.large').checked;
    result.classList.toggle('checker', $('.mode').value === 'clear');
    result.style.cursor = $('.brush').value === 'off' ? 'default' : 'crosshair';
    $('[data-do=undo]').disabled = !history.length;
    $('[data-do=resetedits]').disabled = !maskInfo;
    if (!image || !maskInfo) return;
    const fit = Math.min(1, PREVIEW_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
    const size = [Math.round(image.naturalWidth * fit), Math.round(image.naturalHeight * fit)];
    if (!previewAlpha || previewSize[0] !== size[0] || previewSize[1] !== size[1]) {
      previewAlpha = scaleMask(maskInfo, size[0], size[1]);
      previewSize = size;
    }
    paint(result, size[0], size[1], previewAlpha);
  }

  // Brush strokes: soft round dots along the path, on the "restore" or "erase" layer
  function dab(x, y, radius, mode) {
    const draw = (layer, add) => {
      const ctx = layer.getContext('2d');
      ctx.globalCompositeOperation = add ? 'source-over' : 'destination-out';
      const gradient = ctx.createRadialGradient(x, y, 0, x, y, radius);
      gradient.addColorStop(0, 'rgba(255,255,255,1)');
      gradient.addColorStop(0.6, 'rgba(255,255,255,1)');
      gradient.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    };
    draw(mode === 'restore' ? restoreLayer : eraseLayer, true);
    draw(mode === 'restore' ? eraseLayer : restoreLayer, false); // the newest stroke wins
  }
  function pointOnLayer(event) {
    const box = result.getBoundingClientRect();
    return [((event.clientX - box.left) / box.width) * restoreLayer.width, ((event.clientY - box.top) / box.height) * restoreLayer.height];
  }
  function stroke(from, to) {
    const radius = Number($('.size').value);
    const distance = Math.hypot(to[0] - from[0], to[1] - from[1]);
    const steps = Math.max(1, Math.ceil(distance / (radius / 4)));
    for (let i = 1; i <= steps; i++) dab(from[0] + ((to[0] - from[0]) * i) / steps, from[1] + ((to[1] - from[1]) * i) / steps, radius, $('.brush').value);
  }
  const snapshot = () => [restoreLayer, eraseLayer].map((l) => l.getContext('2d').getImageData(0, 0, l.width, l.height));

  result.addEventListener('pointerdown', (event) => {
    if (!maskInfo || $('.brush').value === 'off') return;
    result.setPointerCapture(event.pointerId);
    history.push(snapshot());
    if (history.length > MAX_UNDO) history.shift();
    painting = pointOnLayer(event);
    stroke(painting, painting);
    refresh();
  });
  result.addEventListener('pointermove', (event) => {
    if (!painting) return;
    const next = pointOnLayer(event);
    stroke(painting, next);
    painting = next;
    cancelAnimationFrame(frame);
    frame = requestAnimationFrame(refresh);
  });
  ['pointerup', 'pointercancel'].forEach((name) => result.addEventListener(name, () => (painting = null)));

  function resetLayers() {
    // Same shape as the photo, small enough to stay fast
    const fit = Math.min(1, EDIT_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
    for (const layer of [restoreLayer, eraseLayer]) {
      layer.width = Math.round(image.naturalWidth * fit);
      layer.height = Math.round(image.naturalHeight * fit);
    }
    history = [];
  }

  async function show(file) {
    if (!file || !/^image\/(jpeg|png|webp)$/.test(file.type)) return toast('Please choose a JPEG, PNG or WebP photo.');
    if (file.size > MAX_BYTES) return toast('This photo is larger than 10 MB.');
    const url = URL.createObjectURL(file);
    const picture = new Image();
    picture.src = url;
    try {
      await picture.decode();
    } catch {
      URL.revokeObjectURL(url);
      return toast('This file could not be opened as a photo.');
    }
    URL.revokeObjectURL(url);
    const mine = ++job;
    image = picture;
    maskInfo = null;
    previewAlpha = null;
    resetLayers();
    baseName = file.name.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N} _-]/gu, '') || 'photo';
    $('.drop').hidden = true;
    $('.bg-stage').hidden = false;
    actions.querySelector('[data-do=clear]').disabled = false;
    $('[data-do=download]').disabled = true;

    const fit = Math.min(1, PREVIEW_SIDE / Math.max(picture.naturalWidth, picture.naturalHeight));
    original.width = Math.round(picture.naturalWidth * fit);
    original.height = Math.round(picture.naturalHeight * fit);
    original.getContext('2d').drawImage(picture, 0, 0, original.width, original.height);
    result.width = original.width;
    result.height = original.height;
    result.getContext('2d').clearRect(0, 0, result.width, result.height);

    try {
      setStatus('Starting the AI model...', 0);
      const found = await predictMask(picture, (fraction, bytes, ready) => {
        if (mine !== job) return;
        if (ready) setStatus('Starting the AI model...', null);
        else setStatus(`Downloading the AI model (first time only)... ${Math.round(bytes / 1048576)} MB`, Math.round(fraction * 100));
      });
      if (mine !== job) return;
      maskInfo = { ...found, raw: found.mask };
      applyCleaning();
      setStatus('Done. Adjust the settings if the edges need work.', null);
      $('[data-do=download]').disabled = false;
      refresh();
    } catch (error) {
      if (mine !== job) return;
      setStatus('', null);
      toast(error?.message === 'download' || error instanceof TypeError ? 'Could not download the AI model. Check your internet and try again.' : 'The AI model could not process this photo.');
      clear();
    }
  }

  function applyCleaning() {
    if (!maskInfo) return;
    maskInfo.mask = $('.keepmain').checked ? cleanMask(maskInfo.raw, maskInfo.w, maskInfo.h) : maskInfo.raw;
    previewAlpha = null;
  }

  async function download() {
    if (!image || !maskInfo) return;
    const fit = Math.min(1, MAX_OUTPUT_SIDE / Math.max(image.naturalWidth, image.naturalHeight));
    const width = Math.round(image.naturalWidth * fit);
    const height = Math.round(image.naturalHeight * fit);
    const out = document.createElement('canvas');
    paint(out, width, height, scaleMask(maskInfo, width, height));
    const jpg = $('.mode').value === 'solid' && $('.fmt').value === 'jpeg';
    const blob = await new Promise((resolve) => out.toBlob(resolve, jpg ? 'image/jpeg' : 'image/png', 0.95));
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `${baseName}_no-background.${jpg ? 'jpg' : 'png'}`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
    toast(`Saved ${width} × ${height} px, ${Math.round(blob.size / 1024)} KB.`);
  }

  function clear() {
    job++;
    image = null;
    maskInfo = null;
    previewAlpha = null;
    history = [];
    $('.drop').hidden = false;
    $('.bg-stage').hidden = true;
    actions.querySelector('[data-do=clear]').disabled = true;
    $('[data-do=download]').disabled = true;
  }

  $('.settings').addEventListener('input', (event) => {
    if (event.target.classList.contains('keepmain')) applyCleaning();
    refresh();
  });
  $('.settings').addEventListener('click', (event) => {
    const action = event.target.closest('[data-do]')?.dataset.do;
    if (action === 'download') download();
    if (action === 'undo' && history.length) {
      const [back, gone] = history.pop();
      restoreLayer.getContext('2d').putImageData(back, 0, 0);
      eraseLayer.getContext('2d').putImageData(gone, 0, 0);
      refresh();
    }
    if (action === 'resetedits') {
      resetLayers();
      refresh();
    }
  });
  actions.addEventListener('click', (event) => {
    const action = event.target.closest('[data-do]')?.dataset.do;
    if (action === 'choose') input.click();
    if (action === 'clear') clear();
  });
  $('.drop').addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    show(input.files[0]);
    input.value = '';
  });
  $('.board').addEventListener('dragover', (event) => event.preventDefault());
  $('.board').addEventListener('drop', (event) => {
    event.preventDefault();
    show(event.dataTransfer.files[0]);
  });
  refresh();
}