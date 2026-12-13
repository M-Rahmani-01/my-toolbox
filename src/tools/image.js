// src/tools/image.js
// My Toolbox - Image Tools: convert, resize, compress to target size.
// Everything runs in the browser. The original file is never modified.

const MAX_FILE_BYTES = 10 * 1024 * 1024; // 10 MB project limit

const FORMATS = {
  'image/png':  { label: 'PNG',  ext: 'png',  lossy: false },
  'image/jpeg': { label: 'JPEG', ext: 'jpg',  lossy: true  },
  'image/webp': { label: 'WebP', ext: 'webp', lossy: true  }
};

const STYLE_ID = 'mtb-image-tools-style';

const CSS = `
.mtb-img { display: grid; gap: 16px; }
.mtb-img .mtb-row { display: flex; flex-wrap: wrap; gap: 12px; align-items: flex-end; }
.mtb-img .mtb-field { display: grid; gap: 4px; min-width: 120px; align-content: end; }
.mtb-img label { font-size: 13px; opacity: .85; line-height: 1.3; }
.mtb-img input[type="number"],
.mtb-img input[type="text"],
.mtb-img select {
  padding: 7px 9px; border-radius: 8px; border: 1px solid var(--mtb-border, #d4d4d8);
  background: var(--mtb-input-bg, transparent); color: inherit; font: inherit;
}
.mtb-img select option { background-color: #ffffff; color: #111827; }
.mtb-img input[type="color"] { width: 44px; height: 34px; padding: 2px; border-radius: 8px;
  border: 1px solid var(--mtb-border, #d4d4d8); background: transparent; }

/* Range slider: own sizing so the app's global input styles do not stretch it */
.mtb-img input[type="range"] {
  -webkit-appearance: none; appearance: none;
  display: block; width: 220px; height: 24px; margin: 0; padding: 0;
  border: 0; border-radius: 0; background: transparent; box-shadow: none; cursor: pointer;
}
.mtb-img input[type="range"]:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
.mtb-img input[type="range"]::-webkit-slider-runnable-track {
  height: 6px; border-radius: 3px; background: var(--mtb-border, #d4d4d8);
}
.mtb-img input[type="range"]::-webkit-slider-thumb {
  -webkit-appearance: none; width: 18px; height: 18px; margin-top: -6px;
  border-radius: 50%; border: 0; background: var(--mtb-accent, #2563eb);
}
.mtb-img input[type="range"]::-moz-range-track {
  height: 6px; border-radius: 3px; background: var(--mtb-border, #d4d4d8);
}
.mtb-img input[type="range"]::-moz-range-thumb {
  width: 18px; height: 18px; border-radius: 50%; border: 0; background: var(--mtb-accent, #2563eb);
}
.mtb-img .mtb-slider-field { padding-bottom: 6px; }

.mtb-img .mtb-drop {
  border: 2px dashed var(--mtb-border, #d4d4d8); border-radius: 12px; padding: 28px 16px;
  text-align: center; cursor: pointer; transition: border-color .15s, background .15s;
}
.mtb-img .mtb-drop:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
.mtb-img .mtb-drop.is-over { border-color: currentColor; background: rgba(125,125,125,.08); }
.mtb-img .mtb-drop p { margin: 6px 0 0; font-size: 13px; opacity: .7; }
.mtb-img .mtb-panes { display: grid; gap: 16px; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); }
.mtb-img .mtb-pane { border: 1px solid var(--mtb-border, #d4d4d8); border-radius: 12px; padding: 12px; }
.mtb-img .mtb-pane h4 { margin: 0 0 8px; font-size: 13px; letter-spacing: .02em; text-transform: uppercase; opacity: .7; }
.mtb-img .mtb-pane img { max-width: 100%; max-height: 260px; display: block; margin: 0 auto;
  background-image: linear-gradient(45deg, rgba(125,125,125,.18) 25%, transparent 25%, transparent 75%, rgba(125,125,125,.18) 75%),
                    linear-gradient(45deg, rgba(125,125,125,.18) 25%, transparent 25%, transparent 75%, rgba(125,125,125,.18) 75%);
  background-size: 16px 16px; background-position: 0 0, 8px 8px; }
.mtb-img .mtb-meta { margin-top: 8px; font-size: 12.5px; opacity: .8; line-height: 1.5; }
.mtb-img .mtb-actions { display: flex; flex-wrap: wrap; gap: 10px; }
.mtb-img button { font: inherit; padding: 8px 14px; border-radius: 9px; cursor: pointer;
  border: 1px solid var(--mtb-border, #d4d4d8); background: transparent; color: inherit; }
.mtb-img button.mtb-primary { border-color: transparent; background: var(--mtb-accent, #2563eb); color: #fff; }
.mtb-img button[disabled] { opacity: .5; cursor: not-allowed; }
.mtb-img button:focus-visible { outline: 2px solid currentColor; outline-offset: 2px; }
.mtb-img .mtb-status { font-size: 13px; min-height: 20px; }
.mtb-img .mtb-status[data-kind="error"] { color: #dc2626; }
.mtb-img .mtb-hide { display: none !important; }
.mtb-img .mtb-check { display: flex; align-items: center; gap: 6px; font-size: 13px; }
.mtb-img label output {
  display: inline; margin: 0; padding: 0; width: auto; min-width: 0; height: auto; min-height: 0;
  border: 0; border-radius: 0; background: none; box-shadow: none; color: inherit;
  font: inherit; font-variant-numeric: tabular-nums; text-align: inherit;
}
`;

function injectStyle() {
  if (document.getElementById(STYLE_ID)) return;
  const el = document.createElement('style');
  el.id = STYLE_ID;
  el.textContent = CSS;
  document.head.appendChild(el);
}

function formatBytes(bytes) {
  if (bytes < 1024) return bytes + ' B';
  if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + ' KB';
  return (bytes / (1024 * 1024)).toFixed(2) + ' MB';
}

function canvasToBlob(canvas, type, quality) {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      blob => (blob ? resolve(blob) : reject(new Error('Could not encode the image.'))),
      type,
      quality
    );
  });
}

async function decodeFile(file) {
  if ('createImageBitmap' in window) {
    try {
      return await createImageBitmap(file, { imageOrientation: 'from-image' });
    } catch (_) { /* fall through to the <img> path */ }
  }
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('This file is not a readable image.'));
      el.src = url;
    });
    return img;
  } finally {
    URL.revokeObjectURL(url);
  }
}

function drawToCanvas(source, width, height, background) {
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(width));
  canvas.height = Math.max(1, Math.round(height));
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  if (background) {
    ctx.fillStyle = background;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  ctx.drawImage(source, 0, 0, canvas.width, canvas.height);
  return canvas;
}

// Quality search for a size target: 10 passes, then scale down if still too big.
async function encodeToTarget(source, opts) {
  const { type, width, height, background, targetBytes } = opts;
  const lossy = FORMATS[type].lossy;
  const scales = [1, 0.9, 0.8, 0.7, 0.6, 0.5, 0.4, 0.3];
  let smallest = null;

  for (const scale of scales) {
    const canvas = drawToCanvas(source, width * scale, height * scale, background);

    if (!lossy) {
      const blob = await canvasToBlob(canvas, type);
      if (!smallest || blob.size < smallest.blob.size) {
        smallest = { blob, width: canvas.width, height: canvas.height, quality: null };
      }
      if (blob.size <= targetBytes) return { ...smallest, hitTarget: true };
      continue;
    }

    let low = 0.05, high = 0.95, best = null;
    for (let i = 0; i < 10; i++) {
      const q = (low + high) / 2;
      const blob = await canvasToBlob(canvas, type, q);
      if (blob.size <= targetBytes) {
        best = { blob, width: canvas.width, height: canvas.height, quality: q };
        low = q;
      } else {
        high = q;
      }
      if (high - low < 0.01) break;
    }
    if (best) return { ...best, hitTarget: true };

    const floorBlob = await canvasToBlob(canvas, type, 0.05);
    if (!smallest || floorBlob.size < smallest.blob.size) {
      smallest = { blob: floorBlob, width: canvas.width, height: canvas.height, quality: 0.05 };
    }
  }
  return { ...smallest, hitTarget: false };
}

const TEMPLATE = `
<section class="mtb-img" aria-labelledby="mtb-img-title">
  <h3 id="mtb-img-title" class="mtb-hide">Image Tools</h3>

  <div class="mtb-drop" data-drop tabindex="0" role="button"
       aria-label="Choose an image, or drop one here. Maximum size 10 MB.">
    <strong>Choose an image or drop it here</strong>
    <p>PNG, JPEG, WebP, GIF or BMP. Up to 10 MB. The file stays on your device.</p>
    <input type="file" accept="image/*" data-file hidden>
  </div>

  <div data-editor class="mtb-hide">
    <div class="mtb-row">
      <div class="mtb-field">
        <label for="mtb-img-format">Output format</label>
        <select id="mtb-img-format" data-format>
          <option value="image/jpeg">JPEG</option>
          <option value="image/png">PNG</option>
          <option value="image/webp">WebP</option>
        </select>
      </div>
      <div class="mtb-field">
        <label for="mtb-img-width">Width (px)</label>
        <input id="mtb-img-width" data-width type="number" min="1" max="10000" step="1" inputmode="numeric">
      </div>
      <div class="mtb-field">
        <label for="mtb-img-height">Height (px)</label>
        <input id="mtb-img-height" data-height type="number" min="1" max="10000" step="1" inputmode="numeric">
      </div>
      <div class="mtb-field">
        <span class="mtb-check">
          <input id="mtb-img-lock" data-lock type="checkbox" checked>
          <label for="mtb-img-lock">Keep aspect ratio</label>
        </span>
      </div>
      <div class="mtb-field" data-bg-field>
        <label for="mtb-img-bg">Background</label>
        <input id="mtb-img-bg" data-bg type="color" value="#ffffff">
      </div>
    </div>

    <div class="mtb-row">
      <div class="mtb-field">
        <label for="mtb-img-mode">Size control</label>
        <select id="mtb-img-mode" data-mode>
          <option value="quality">Quality slider</option>
          <option value="target">Compress to target size</option>
        </select>
      </div>
      <div class="mtb-field mtb-slider-field" data-quality-field>
        <label for="mtb-img-quality">Quality: <output data-quality-out>80%</output></label>
        <input id="mtb-img-quality" data-quality type="range" min="10" max="100" step="1" value="80">
      </div>
      <div class="mtb-field mtb-hide" data-target-field>
        <label for="mtb-img-target">Target size (KB)</label>
        <input id="mtb-img-target" data-target type="number" min="5" max="10240" step="5" value="200" inputmode="numeric">
      </div>
    </div>

    <div class="mtb-actions">
      <button type="button" class="mtb-primary" data-convert>Convert</button>
      <button type="button" data-download disabled>Download</button>
      <button type="button" data-reset>Clear</button>
    </div>

    <p class="mtb-status" data-status role="status" aria-live="polite"></p>

    <div class="mtb-panes">
      <div class="mtb-pane">
        <h4>Original</h4>
        <img data-preview-in alt="The image you selected">
        <p class="mtb-meta" data-meta-in></p>
      </div>
      <div class="mtb-pane">
        <h4>Result</h4>
        <img data-preview-out class="mtb-hide" alt="The converted image">
        <p class="mtb-meta" data-meta-out>Not converted yet.</p>
      </div>
    </div>
  </div>
</section>
`;

export function render(container) {
  injectStyle();
  container.innerHTML = TEMPLATE;

  const $ = sel => container.querySelector(sel);
  const drop = $('[data-drop]');
  const fileInput = $('[data-file]');
  const editor = $('[data-editor]');
  const formatSel = $('[data-format]');
  const widthIn = $('[data-width]');
  const heightIn = $('[data-height]');
  const lockIn = $('[data-lock]');
  const bgField = $('[data-bg-field]');
  const bgIn = $('[data-bg]');
  const modeSel = $('[data-mode]');
  const qualityField = $('[data-quality-field]');
  const qualityIn = $('[data-quality]');
  const qualityOut = $('[data-quality-out]');
  const targetField = $('[data-target-field]');
  const targetIn = $('[data-target]');
  const convertBtn = $('[data-convert]');
  const downloadBtn = $('[data-download]');
  const resetBtn = $('[data-reset]');
  const status = $('[data-status]');
  const previewIn = $('[data-preview-in]');
  const previewOut = $('[data-preview-out]');
  const metaIn = $('[data-meta-in]');
  const metaOut = $('[data-meta-out]');

  const state = {
    file: null, source: null, naturalW: 0, naturalH: 0,
    inUrl: null, outUrl: null, outBlob: null, busy: false
  };

  function say(message, kind = 'info') {
    status.textContent = message;
    status.dataset.kind = kind;
  }

  function releaseOut() {
    if (state.outUrl) URL.revokeObjectURL(state.outUrl);
    state.outUrl = null;
    state.outBlob = null;
    previewOut.removeAttribute('src');
    previewOut.classList.add('mtb-hide');
    metaOut.textContent = 'Not converted yet.';
    downloadBtn.disabled = true;
  }

  function syncModeUI() {
    const lossy = FORMATS[formatSel.value].lossy;
    const target = modeSel.value === 'target';
    qualityField.classList.toggle('mtb-hide', target || !lossy);
    targetField.classList.toggle('mtb-hide', !target);
    bgField.classList.toggle('mtb-hide', formatSel.value !== 'image/jpeg');
  }

  async function loadFile(file) {
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      say('That file is not an image.', 'error');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      say(`That file is ${formatBytes(file.size)}. The limit is 10 MB.`, 'error');
      return;
    }
    try {
      const source = await decodeFile(file);
      if (state.inUrl) URL.revokeObjectURL(state.inUrl);
      releaseOut();

      state.file = file;
      state.source = source;
      state.naturalW = source.width || source.naturalWidth;
      state.naturalH = source.height || source.naturalHeight;
      state.inUrl = URL.createObjectURL(file);

      previewIn.src = state.inUrl;
      metaIn.textContent =
        `${file.name} - ${state.naturalW} x ${state.naturalH} px - ${formatBytes(file.size)}`;
      widthIn.value = state.naturalW;
      heightIn.value = state.naturalH;
      editor.classList.remove('mtb-hide');
      say('Image loaded. Set your options, then press Convert.');
    } catch (err) {
      say(err.message || 'Could not read that image.', 'error');
    }
  }

  function keepRatio(changed) {
    if (!lockIn.checked || !state.naturalW || !state.naturalH) return;
    const ratio = state.naturalW / state.naturalH;
    if (changed === 'w') {
      const w = Number(widthIn.value);
      if (w > 0) heightIn.value = Math.max(1, Math.round(w / ratio));
    } else {
      const h = Number(heightIn.value);
      if (h > 0) widthIn.value = Math.max(1, Math.round(h * ratio));
    }
  }

  async function convert() {
    if (!state.source || state.busy) return;
    const width = Number(widthIn.value);
    const height = Number(heightIn.value);
    if (!(width > 0 && height > 0)) {
      say('Width and height must be greater than zero.', 'error');
      return;
    }
    const type = formatSel.value;
    const background = type === 'image/jpeg' ? bgIn.value : null;

    state.busy = true;
    convertBtn.disabled = true;
    say('Working...');

    try {
      let blob, outW = width, outH = height, usedQuality = null, hitTarget = true;

      if (modeSel.value === 'target') {
        const targetBytes = Math.max(5, Number(targetIn.value) || 0) * 1024;
        const res = await encodeToTarget(state.source, { type, width, height, background, targetBytes });
        blob = res.blob; outW = res.width; outH = res.height;
        usedQuality = res.quality; hitTarget = res.hitTarget;
      } else {
        const canvas = drawToCanvas(state.source, width, height, background);
        const lossy = FORMATS[type].lossy;
        usedQuality = lossy ? Number(qualityIn.value) / 100 : null;
        blob = await canvasToBlob(canvas, type, usedQuality ?? undefined);
      }

      if (state.outUrl) URL.revokeObjectURL(state.outUrl);
      state.outBlob = blob;
      state.outUrl = URL.createObjectURL(blob);
      previewOut.src = state.outUrl;
      previewOut.classList.remove('mtb-hide');
      downloadBtn.disabled = false;

      const change = state.file.size
        ? Math.round((1 - blob.size / state.file.size) * 100)
        : 0;
      const parts = [
        `${FORMATS[type].label} - ${outW} x ${outH} px - ${formatBytes(blob.size)}`,
        usedQuality !== null ? `quality ${Math.round(usedQuality * 100)}%` : null,
        change > 0 ? `${change}% smaller than the original` : `${Math.abs(change)}% larger than the original`
      ].filter(Boolean);
      metaOut.textContent = parts.join(' - ');

      say(
        hitTarget
          ? 'Done. Your original file is unchanged.'
          : `Smallest possible here is ${formatBytes(blob.size)}, above your target. Try JPEG or a smaller width.`,
        hitTarget ? 'info' : 'error'
      );
    } catch (err) {
      say(err.message || 'Conversion failed.', 'error');
    } finally {
      state.busy = false;
      convertBtn.disabled = false;
    }
  }

  function download() {
    if (!state.outBlob || !state.outUrl) return;
    const base = (state.file?.name || 'image').replace(/\.[^.]+$/, '');
    const a = document.createElement('a');
    a.href = state.outUrl;
    a.download = `${base}-mytoolbox.${FORMATS[formatSel.value].ext}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  function reset() {
    if (state.inUrl) URL.revokeObjectURL(state.inUrl);
    releaseOut();
    state.file = null; state.source = null; state.inUrl = null;
    state.naturalW = 0; state.naturalH = 0;
    previewIn.removeAttribute('src');
    metaIn.textContent = '';
    fileInput.value = '';
    editor.classList.add('mtb-hide');
    say('');
  }

  drop.addEventListener('click', () => fileInput.click());
  drop.addEventListener('keydown', e => {
    if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); fileInput.click(); }
  });
  ['dragenter', 'dragover'].forEach(ev =>
    drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.add('is-over'); })
  );
  ['dragleave', 'drop'].forEach(ev =>
    drop.addEventListener(ev, e => { e.preventDefault(); drop.classList.remove('is-over'); })
  );
  drop.addEventListener('drop', e => loadFile(e.dataTransfer?.files?.[0]));
  fileInput.addEventListener('change', e => loadFile(e.target.files[0]));

  widthIn.addEventListener('input', () => keepRatio('w'));
  heightIn.addEventListener('input', () => keepRatio('h'));
  qualityIn.addEventListener('input', () => { qualityOut.textContent = qualityIn.value + '%'; });
  formatSel.addEventListener('change', syncModeUI);
  modeSel.addEventListener('change', syncModeUI);
  convertBtn.addEventListener('click', convert);
  downloadBtn.addEventListener('click', download);
  resetBtn.addEventListener('click', reset);

  syncModeUI();

  // Called by the workspace when the tab is closed, if your loader supports it.
  return function destroy() {
    if (state.inUrl) URL.revokeObjectURL(state.inUrl);
    if (state.outUrl) URL.revokeObjectURL(state.outUrl);
    container.innerHTML = '';
  };
}

export const init = render;
export const createImageTools = render;
export default { id: 'images', title: 'Image Tools', render, init };