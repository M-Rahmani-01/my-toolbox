const PRESETS = {
  'Passport / visa (35 × 45 mm)': [35, 45],
  'US visa (51 × 51 mm)': [51, 51],
  'Stamp size (25 × 35 mm)': [25, 35],
  'Small (20 × 25 mm)': [20, 25],
  'Custom size (mm)': null,
};
const SHEETS = { '4 × 6 inch print': [152.4, 101.6], 'A4 paper': [210, 297] };
const MODES = { crop: 'Crop box (drag corners)', stretch: 'Stretch whole photo to size', fit: 'Fit whole photo (add background)' };
const DPI = 300;
const SHEET_MARGIN = 3;
const SHEET_GAP = 1;
const MAX_BYTES = 10 * 1024 * 1024;
const STAGE = 420; // longest side of the preview, in pixels
const HANDLE = 14; // size of a corner handle, in pixels
const mmToPx = (mm) => Math.round((mm * DPI) / 25.4);

// How many photos fit on a sheet (all sizes in mm)
export function layout(sheetW, sheetH, w, h) {
  const cols = Math.floor((sheetW - 2 * SHEET_MARGIN + SHEET_GAP) / (w + SHEET_GAP));
  const rows = Math.floor((sheetH - 2 * SHEET_MARGIN + SHEET_GAP) / (h + SHEET_GAP));
  return { cols: Math.max(cols, 0), rows: Math.max(rows, 0) };
}

// Largest box of the given shape (width / height) centred inside the image
export function centredBox(iw, ih, ratio) {
  const w = iw / ih > ratio ? ih * ratio : iw;
  const h = w / ratio;
  return { x: (iw - w) / 2, y: (ih - h) / 2, w, h };
}

// New crop box when a corner is dragged to point (px, py). The opposite corner stays fixed.
export function resizeBox(start, corner, px, py, iw, ih, ratio) {
  const min = Math.max(20, Math.min(iw, ih) * 0.05);
  const west = corner.includes('w');
  const north = corner.includes('n');
  const ax = west ? start.x + start.w : start.x;
  const ay = north ? start.y + start.h : start.y;
  const dx = west ? -1 : 1;
  const dy = north ? -1 : 1;
  const maxW = dx > 0 ? iw - ax : ax;
  const maxH = dy > 0 ? ih - ay : ay;
  let w = Math.max(min, (px - ax) * dx);
  let h = Math.max(min, (py - ay) * dy);
  if (ratio) {
    w = Math.max(min, Math.min(w, h * ratio, maxW, maxH * ratio));
    h = w / ratio;
  } else {
    w = Math.min(w, maxW);
    h = Math.min(h, maxH);
  }
  return { x: dx > 0 ? ax : ax - w, y: dy > 0 ? ay : ay - h, w, h };
}

export function createPassportPhoto(container, actions, toast) {
  actions.innerHTML = `<button type="button" data-do="choose">Choose photo</button><button type="button" data-do="reset" disabled>Reset crop</button><button type="button" data-do="clear" disabled>Clear</button>`;
  container.innerHTML = `
    <div class="board single">
      <button type="button" class="drop">Drop a photo here, or click to choose<small>JPEG, PNG or WebP, up to 10 MB</small></button>
      <div class="pp-stage" hidden>
        <canvas class="pp-canvas" aria-label="Photo preview"></canvas>
        <small class="muted pp-help"></small>
      </div>
    </div>
    <aside class="settings">
      <h2>Settings</h2>
      <label class="field">Photo size<select class="preset">${Object.keys(PRESETS).map((p) => `<option>${p}</option>`).join('')}</select></label>
      <div class="custom" hidden>
        <label class="field">Width (mm)<input class="cw" type="number" min="10" max="100" value="35" /></label>
        <label class="field">Height (mm)<input class="ch" type="number" min="10" max="100" value="45" /></label>
      </div>
      <label class="field">How to fit the photo<select class="fit">${Object.entries(MODES).map(([k, v]) => `<option value="${k}">${v}</option>`).join('')}</select></label>
      <label class="toggle lockrow">Lock crop box to photo shape<input class="lock" type="checkbox" checked /></label>
      <label class="field">Background colour<input class="bg" type="color" value="#ffffff" /></label>
      <label class="field">Max file size (KB, optional)<input class="kb" type="number" min="10" placeholder="e.g. 50" /></label>
      <label class="field">Print sheet<select class="sheet">${Object.keys(SHEETS).map((s) => `<option>${s}</option>`).join('')}</select></label>
      <p class="muted sheetinfo"></p>
      <button type="button" class="primary" data-do="single" disabled>Download photo (JPG)</button>
      <button type="button" class="primary second" data-do="sheet" disabled>Download print sheet (JPG)</button>
    </aside>
    <input type="file" accept="image/jpeg,image/png,image/webp" hidden />`;

  const $ = (selector) => container.querySelector(selector);
  const input = $('input[type=file]');
  const canvas = $('.pp-canvas');
  let image = null;
  let baseName = 'photo';
  let crop = null; // crop box in photo pixels

  const size = () => {
    const preset = PRESETS[$('.preset').value];
    if (preset) return preset;
    const clamp = (v) => Math.min(100, Math.max(10, Number(v) || 35));
    return [clamp($('.cw').value), clamp($('.ch').value)];
  };
  const ratio = () => {
    const [w, h] = size();
    return w / h;
  };
  const mode = () => $('.fit').value;
  const locked = () => $('.lock').checked;

  function resetCrop() {
    if (image) crop = locked() ? centredBox(image.width, image.height, ratio()) : { x: 0, y: 0, w: image.width, h: image.height };
  }

  // Draw the finished photo into a w × h pixel frame (used for preview and for download)
  function drawFrame(target, w, h) {
    target.width = w;
    target.height = h;
    const ctx = target.getContext('2d');
    ctx.fillStyle = $('.bg').value;
    ctx.fillRect(0, 0, w, h);
    if (!image) return;
    ctx.imageSmoothingQuality = 'high';
    if (mode() === 'crop') {
      ctx.drawImage(image, crop.x, crop.y, crop.w, crop.h, 0, 0, w, h);
    } else if (mode() === 'stretch') {
      ctx.drawImage(image, 0, 0, w, h);
    } else {
      const scale = Math.min(w / image.width, h / image.height);
      const dw = image.width * scale;
      const dh = image.height * scale;
      ctx.drawImage(image, (w - dw) / 2, (h - dh) / 2, dw, dh);
    }
  }

  function drawCropStage() {
    const scale = Math.min(STAGE / image.width, STAGE / image.height);
    canvas.width = Math.round(image.width * scale);
    canvas.height = Math.round(image.height * scale);
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'rgba(0, 0, 0, 0.6)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const [x, y, w, h] = [crop.x * scale, crop.y * scale, crop.w * scale, crop.h * scale];
    ctx.drawImage(image, crop.x, crop.y, crop.w, crop.h, x, y, w, h);
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let i = 1; i < 3; i++) {
      ctx.moveTo(x + (w * i) / 3, y);
      ctx.lineTo(x + (w * i) / 3, y + h);
      ctx.moveTo(x, y + (h * i) / 3);
      ctx.lineTo(x + w, y + (h * i) / 3);
    }
    ctx.stroke();
    ctx.strokeStyle = '#1ed39a';
    ctx.lineWidth = 2;
    ctx.strokeRect(x, y, w, h);
    ctx.fillStyle = '#1ed39a';
    for (const [cx, cy] of [[x, y], [x + w, y], [x, y + h], [x + w, y + h]]) ctx.fillRect(cx - HANDLE / 2, cy - HANDLE / 2, HANDLE, HANDLE);
  }

  function refresh() {
    const [w, h] = size();
    $('.custom').hidden = !!PRESETS[$('.preset').value];
    $('.lockrow').hidden = mode() !== 'crop';
    const [sw, sh] = SHEETS[$('.sheet').value];
    const { cols, rows } = layout(sw, sh, w, h);
    $('.sheetinfo').textContent = cols && rows ? `${cols * rows} photos fit on this sheet (${cols} × ${rows}).` : 'This photo size is too big for the sheet.';
    $('[data-do=sheet]').disabled = !image || !cols || !rows;
    if (!image) return;
    if (mode() === 'crop') {
      drawCropStage();
      $('.pp-help').textContent = locked() ? 'Drag inside the box to move it. Drag a green corner to resize it.' : 'Free crop: the cropped part is stretched to the photo size.';
    } else {
      const long = 340;
      drawFrame(canvas, ratio() >= 1 ? long : Math.round(long * ratio()), ratio() >= 1 ? Math.round(long / ratio()) : long);
      $('.pp-help').textContent = mode() === 'stretch' ? 'The whole photo is stretched to the chosen size.' : 'The whole photo fits inside. Empty space is filled with the background colour.';
    }
    canvas.style.cursor = mode() === 'crop' ? 'default' : 'not-allowed';
  }

  function show(file) {
    if (!file || !/^image\/(jpeg|png|webp)$/.test(file.type)) return toast('Please choose a JPEG, PNG or WebP photo.');
    if (file.size > MAX_BYTES) return toast('This photo is larger than 10 MB.');
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      image = img;
      baseName = file.name.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N} _-]/gu, '') || 'photo';
      resetCrop();
      $('.drop').hidden = true;
      $('.pp-stage').hidden = false;
      actions.querySelectorAll('button').forEach((b) => (b.disabled = false));
      $('[data-do=single]').disabled = false;
      refresh();
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      toast('This file could not be opened as a photo.');
    };
    img.src = url;
  }

  const toBlob = (target, quality) => new Promise((resolve) => target.toBlob(resolve, 'image/jpeg', quality));

  async function downloadSingle() {
    const [w, h] = size();
    let width = mmToPx(w);
    let height = mmToPx(h);
    const limit = Number($('.kb').value) * 1024;
    const out = document.createElement('canvas');
    let blob;
    for (let attempt = 0; attempt < 12; attempt++) {
      drawFrame(out, width, height);
      blob = await toBlob(out, 0.92);
      if (!limit || blob.size <= limit) break;
      let low = 0.2;
      let high = 0.92;
      let best = null;
      for (let i = 0; i < 7; i++) {
        const mid = (low + high) / 2;
        const test = await toBlob(out, mid);
        if (test.size <= limit) { best = test; low = mid; } else high = mid;
      }
      if (best) { blob = best; break; }
      width = Math.round(width * 0.85); // quality alone was not enough, so make the photo smaller
      height = Math.round(height * 0.85);
    }
    if (limit && blob.size > limit) return toast('Could not get below that size. Try a bigger limit.');
    save(blob, `${baseName}_${w}x${h}mm.jpg`);
    toast(`Saved ${Math.round(blob.size / 1024)} KB, ${width} × ${height} px.`);
  }

  async function downloadSheet() {
    const [w, h] = size();
    const [sw, sh] = SHEETS[$('.sheet').value];
    const { cols, rows } = layout(sw, sh, w, h);
    const photo = document.createElement('canvas');
    drawFrame(photo, mmToPx(w), mmToPx(h));
    const sheet = document.createElement('canvas');
    sheet.width = mmToPx(sw);
    sheet.height = mmToPx(sh);
    const ctx = sheet.getContext('2d');
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, sheet.width, sheet.height);
    const startX = (sw - (cols * w + (cols - 1) * SHEET_GAP)) / 2;
    const startY = (sh - (rows * h + (rows - 1) * SHEET_GAP)) / 2;
    ctx.strokeStyle = '#bbbbbb';
    ctx.lineWidth = 1;
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = mmToPx(startX + c * (w + SHEET_GAP));
        const y = mmToPx(startY + r * (h + SHEET_GAP));
        ctx.drawImage(photo, x, y);
        ctx.strokeRect(x + 0.5, y + 0.5, photo.width - 1, photo.height - 1);
      }
    }
    save(await toBlob(sheet, 0.95), `${baseName}_sheet_${cols * rows}photos.jpg`);
    toast(`Print sheet saved with ${cols * rows} photos. Print it at 100% size.`);
  }

  function save(blob, name) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  }

  function clear() {
    image = null;
    crop = null;
    $('.drop').hidden = false;
    $('.pp-stage').hidden = true;
    actions.querySelectorAll('button:not([data-do=choose])').forEach((b) => (b.disabled = true));
    $('[data-do=single]').disabled = true;
    $('[data-do=sheet]').disabled = true;
  }

  // Crop box: drag inside to move, drag a corner to resize
  let drag = null;
  const pointOf = (event) => {
    const box = canvas.getBoundingClientRect();
    const scale = image.width / box.width;
    return { x: (event.clientX - box.left) * scale, y: (event.clientY - box.top) * scale, grab: HANDLE * 1.6 * scale };
  };
  function hit(p) {
    const corners = { nw: [crop.x, crop.y], ne: [crop.x + crop.w, crop.y], sw: [crop.x, crop.y + crop.h], se: [crop.x + crop.w, crop.y + crop.h] };
    for (const [name, [cx, cy]] of Object.entries(corners)) if (Math.abs(p.x - cx) <= p.grab && Math.abs(p.y - cy) <= p.grab) return name;
    return p.x >= crop.x && p.x <= crop.x + crop.w && p.y >= crop.y && p.y <= crop.y + crop.h ? 'move' : null;
  }
  canvas.addEventListener('pointerdown', (e) => {
    if (!image || mode() !== 'crop') return;
    const target = hit(pointOf(e));
    if (!target) return;
    canvas.setPointerCapture(e.pointerId);
    const p = pointOf(e);
    drag = { target, px: p.x, py: p.y, start: { ...crop } };
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!image || mode() !== 'crop') return;
    const p = pointOf(e);
    if (!drag) {
      const t = hit(p);
      canvas.style.cursor = t === 'move' ? 'move' : t ? (t === 'nw' || t === 'se' ? 'nwse-resize' : 'nesw-resize') : 'default';
      return;
    }
    if (drag.target === 'move') {
      const x = Math.min(Math.max(0, drag.start.x + p.x - drag.px), image.width - drag.start.w);
      const y = Math.min(Math.max(0, drag.start.y + p.y - drag.py), image.height - drag.start.h);
      crop = { ...drag.start, x, y };
    } else {
      crop = resizeBox(drag.start, drag.target, p.x, p.y, image.width, image.height, locked() ? ratio() : 0);
    }
    refresh();
  });
  ['pointerup', 'pointercancel'].forEach((name) => canvas.addEventListener(name, () => (drag = null)));

  const settings = container.querySelector('.settings');
  settings.addEventListener('input', (event) => {
    // A new size, or locking the box again, needs a box of the right shape
    if (['preset', 'cw', 'ch', 'lock', 'fit'].some((c) => event.target.classList.contains(c)) && locked()) resetCrop();
    refresh();
  });
  settings.addEventListener('click', (e) => {
    const action = e.target.closest('[data-do]')?.dataset.do;
    if (action === 'single') downloadSingle();
    if (action === 'sheet') downloadSheet();
  });
  actions.addEventListener('click', (e) => {
    const action = e.target.closest('[data-do]')?.dataset.do;
    if (action === 'choose') input.click();
    if (action === 'reset') { resetCrop(); refresh(); }
    if (action === 'clear') clear();
  });
  $('.drop').addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    show(input.files[0]);
    input.value = '';
  });
  $('.board').addEventListener('dragover', (e) => e.preventDefault());
  $('.board').addEventListener('drop', (e) => {
    e.preventDefault();
    show(e.dataTransfer.files[0]);
  });
  refresh();
}