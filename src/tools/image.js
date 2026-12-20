import { openCropper } from './crop.js';

const MAX_SIZE = 10 * 1024 * 1024; // 10 MB
const MAX_SIDE = 8000;
const TYPES = { JPEG: 'image/jpeg', PNG: 'image/png', WebP: 'image/webp' };

const kb = (bytes) => `${(bytes / 1024).toFixed(1)} KB`;

function draw(picture, width, height, type, fill) {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (type === 'image/jpeg') {
    // JPEG has no transparency
    context.fillStyle = fill;
    context.fillRect(0, 0, width, height);
  }
  context.imageSmoothingQuality = 'high';
  context.drawImage(picture, 0, 0, width, height);
  return canvas;
}

const toBlob = (canvas, type, quality) =>
  new Promise((resolve, reject) =>
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Export failed'))), type, quality),
  );

// Lower the quality first, then the dimensions, until the file fits
async function fitSize(picture, width, height, type, fill, limit) {
  let scale = 1;
  while (true) {
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    const canvas = draw(picture, w, h, type, fill);
    let best = null;
    if (type === 'image/png') {
      const blob = await toBlob(canvas, type);
      if (blob.size <= limit) best = blob;
    } else {
      let low = 0.35;
      let high = 0.95;
      for (let i = 0; i < 7; i++) {
        const quality = (low + high) / 2;
        const blob = await toBlob(canvas, type, quality);
        if (blob.size <= limit) {
          best = blob;
          low = quality;
        } else {
          high = quality;
        }
      }
      if (!best) {
        const smallest = await toBlob(canvas, type, 0.35);
        if (smallest.size <= limit) best = smallest;
      }
    }
    if (best) return { blob: best, width: w, height: h };
    if (Math.min(w, h) <= 40) throw new Error('This size limit is too small for the image');
    scale *= 0.85;
  }
}

export function createImageTools(container, actions, toast) {
  let file = null; // the chosen image
  let picture = null;
  let output = null;
  let version = 0; // ignores results of older settings
  let timer;

  actions.innerHTML = `
    <button type="button" data-do="choose">Choose Image</button>
    <button type="button" data-do="crop" disabled>Crop</button>
    <button type="button" data-do="rotate" disabled>Rotate</button>
    <button type="button" data-do="mirror" disabled>Flip left-right</button>
    <button type="button" data-do="flip" disabled>Flip up-down</button>
    <button type="button" data-do="delete" disabled>Delete</button>`;

  container.innerHTML = `
    <div class="board single">
      <button type="button" class="drop">Drop an image here, or click to choose<small>JPEG, PNG or WebP, up to 10 MB</small></button>
      <div class="compare" hidden>
        <figure><figcaption>Original</figcaption><img class="before" alt="Original image" /><small class="before-info"></small></figure>
        <figure><figcaption>Result</figcaption><img class="after" alt="Result image" /><small class="after-info" aria-live="polite"></small></figure>
      </div>
    </div>
    <aside class="settings">
      <h2>Output Settings</h2>
      <label class="field">Format<select class="format"><option>JPEG</option><option>PNG</option><option>WebP</option></select></label>
      <label class="field">Width (px)<input class="width" type="number" min="1" /></label>
      <label class="field">Height (px)<input class="height" type="number" min="1" /></label>
      <label class="toggle">Keep shape<input class="lock" type="checkbox" checked /></label>
      <label class="field">Maximum size (KB, optional)<input class="target" type="number" min="1" placeholder="e.g. 50" /></label>
      <div class="presets"><button type="button" data-kb="20">20 KB</button><button type="button" data-kb="50">50 KB</button><button type="button" data-kb="100">100 KB</button><button type="button" data-kb="">No limit</button></div>
      <label class="field quality-field">Quality: <span class="quality-text">85</span><input class="quality" type="range" min="10" max="100" value="85" /></label>
      <label class="field fill-field">Fill for transparent areas<input class="fill" type="color" value="#ffffff" /></label>
      <button type="button" class="primary" disabled>Download Image</button>
    </aside>
    <input type="file" accept="image/jpeg,image/png,image/webp" hidden />`;

  const $ = (selector) => container.querySelector(selector);
  const input = $('input[type=file]');
  const download = $('.primary');

  function setReady(ready) {
    download.disabled = !ready;
  }

  async function load() {
    const image = new Image();
    image.src = file.url;
    await image.decode();
    picture = image;
    $('.before').src = file.url;
    $('.before-info').textContent = `${image.naturalWidth} × ${image.naturalHeight} px • ${kb(file.size)}`;
    $('.width').value = image.naturalWidth;
    $('.height').value = image.naturalHeight;
    $('.drop').hidden = true;
    $('.compare').hidden = false;
    actions.querySelectorAll('button').forEach((b) => (b.disabled = false));
    update();
  }

  async function choose(chosen) {
    if (!chosen) return;
    if (!Object.values(TYPES).includes(chosen.type)) return toast('Only JPEG, PNG and WebP images are supported.');
    if (chosen.size > MAX_SIZE) return toast('The image is larger than 10 MB.');
    const previous = file;
    try {
      file = { name: chosen.name, type: chosen.type, size: chosen.size, bytes: await chosen.arrayBuffer(), url: URL.createObjectURL(chosen), rotation: 0 };
      $('.format').value = Object.keys(TYPES).find((k) => TYPES[k] === chosen.type);
      showFields();
      await load();
      if (previous) URL.revokeObjectURL(previous.url);
    } catch {
      file = previous;
      toast('This image could not be opened.');
    }
  }

  function showFields() {
    const format = $('.format').value;
    $('.quality-field').hidden = format === 'PNG' || $('.target').value !== '';
    $('.fill-field').hidden = format !== 'JPEG';
  }

  // Make the result again after any change
  function update() {
    showFields();
    $('.quality-text').textContent = $('.quality').value;
    setReady(false);
    clearTimeout(timer);
    const mine = ++version;
    if (!file) return;
    $('.after-info').textContent = 'Working...';
    timer = setTimeout(async () => {
      const width = Math.round(Number($('.width').value));
      const height = Math.round(Number($('.height').value));
      const info = $('.after-info');
      if (!(width >= 1 && height >= 1 && width <= MAX_SIDE && height <= MAX_SIDE)) {
        info.textContent = `Width and height must be 1 to ${MAX_SIDE}`;
        return;
      }
      const type = TYPES[$('.format').value];
      const fill = $('.fill').value;
      const limit = Number($('.target').value) * 1024;
      try {
        const result = limit > 0
          ? await fitSize(picture, width, height, type, fill, limit)
          : { blob: await toBlob(draw(picture, width, height, type, fill), type, $('.quality').value / 100), width, height };
        if (mine !== version) return;
        if (output) URL.revokeObjectURL(output.url);
        output = { url: URL.createObjectURL(result.blob), type: result.blob.type };
        $('.after').src = output.url;
        info.textContent = `${result.width} × ${result.height} px • ${kb(result.blob.size)}`;
        setReady(true);
      } catch (error) {
        if (mine === version) info.textContent = error.message;
      }
    }, 250);
  }

  function clear() {
    version += 1;
    URL.revokeObjectURL(file.url);
    if (output) URL.revokeObjectURL(output.url);
    file = picture = output = null;
    $('.drop').hidden = false;
    $('.compare').hidden = true;
    actions.querySelectorAll('button:not([data-do=choose])').forEach((b) => (b.disabled = true));
    setReady(false);
  }

  // Turn the image by 90 degrees, or flip it
  async function transform(kind) {
    const canvas = document.createElement('canvas');
    const turn = kind === 'rotate';
    canvas.width = turn ? picture.naturalHeight : picture.naturalWidth;
    canvas.height = turn ? picture.naturalWidth : picture.naturalHeight;
    const context = canvas.getContext('2d');
    if (turn) {
      context.translate(canvas.width, 0);
      context.rotate(Math.PI / 2);
    } else if (kind === 'mirror') {
      context.translate(canvas.width, 0);
      context.scale(-1, 1);
    } else {
      context.translate(0, canvas.height);
      context.scale(1, -1);
    }
    context.drawImage(picture, 0, 0);
    const blob = await toBlob(canvas, file.type, 0.95);
    const original = file.original || { bytes: file.bytes, type: file.type };
    URL.revokeObjectURL(file.url);
    Object.assign(file, { original, bytes: await blob.arrayBuffer(), size: blob.size, type: blob.type, url: URL.createObjectURL(blob) });
    await load();
  }

  actions.addEventListener('click', (event) => {
    const action = event.target.dataset.do;
    if (action === 'choose') input.click();
    if (action === 'delete') clear();
    if (action === 'rotate' || action === 'mirror' || action === 'flip') transform(action).catch(() => toast('Could not change the image.'));
    if (action === 'crop') openCropper(file, (changes) => { Object.assign(file, changes); load(); }, toast);
  });

  $('.drop').addEventListener('click', () => input.click());
  input.addEventListener('change', () => { choose(input.files[0]); input.value = ''; });
  $('.board').addEventListener('dragover', (event) => event.preventDefault());
  $('.board').addEventListener('drop', (event) => {
    event.preventDefault();
    choose(event.dataTransfer.files[0]);
  });

  $('.width').addEventListener('input', () => {
    if (picture && $('.lock').checked) $('.height').value = Math.max(1, Math.round((Number($('.width').value) * picture.naturalHeight) / picture.naturalWidth));
    update();
  });
  $('.height').addEventListener('input', () => {
    if (picture && $('.lock').checked) $('.width').value = Math.max(1, Math.round((Number($('.height').value) * picture.naturalWidth) / picture.naturalHeight));
    update();
  });
  ['.format', '.target', '.quality', '.fill'].forEach((s) => $(s).addEventListener('input', update));
  $('.presets').addEventListener('click', (event) => {
    if (event.target.dataset.kb === undefined) return;
    $('.target').value = event.target.dataset.kb;
    update();
  });

  download.addEventListener('click', () => {
    const link = document.createElement('a');
    link.href = output.url;
    const extension = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[output.type];
    link.download = `${file.name.replace(/\.[^.]+$/, '')}_edited.${extension}`;
    link.click();
    toast('Image downloaded.');
  });

  showFields();
}