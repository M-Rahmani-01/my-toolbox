// Edit PDF: change existing text, add text, highlight, whiteout, draw, pictures and signatures.
// Everything runs in the browser, so the PDF is never uploaded.
// Edits are kept as a list of small "operations". The page you see is the original PDF with those operations drawn on top,
// and Download writes the same operations into a copy of the PDF with pdf-lib.
import { icon } from '../icons.js';
import { embedFonts, loadPreviewFonts, fontStack } from './fonts.js';

const MAX_BYTES = 10 * 1024 * 1024;
const BASELINE = 0.988; // distance from the top of a text line to its baseline, as a share of the font size
const LEADING = 1.2;
const SHIFT = { left: 0, center: 0.5, right: 1 }; // how far a line sits to the left of its anchor point, as a share of its width
const MIN_SCALE = 0.3;
const MAX_SCALE = 4;

const TOOLS = [
  ['select', 'MousePointer2', 'Select and move'],
  ['edit', 'SquarePen', 'Edit text'],
  ['text', 'Type', 'Add text'],
  ['highlight', 'Highlighter', 'Highlight'],
  ['white', 'Eraser', 'Whiteout'],
  ['draw', 'Pencil', 'Draw'],
];

let pdfjsPromise;
function loadPdfjs() {
  pdfjsPromise ||= (async () => {
    const [library, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
    library.GlobalWorkerOptions.workerSrc = worker.default;
    return library;
  })();
  return pdfjsPromise;
}

const hexToRgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
const rgbToHex = (rgb) => `#${rgb.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0')).join('')}`;
const clamp = (value, low, high) => Math.max(low, Math.min(high, value));
const median = (list) => {
  const sorted = [...list].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
};
const baseOf = (name) => name.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'document';

// Groups the small text pieces of a page into lines that can be edited as one
export function buildBlocks(items, Util, viewport, info = () => ({ bold: false, serif: false })) {
  const pieces = [];
  for (const item of items) {
    if (!('str' in item) || !item.str) continue;
    const t = Util.transform(viewport.transform, item.transform);
    const size = Math.hypot(t[2], t[3]);
    if (!size || Math.abs(t[1]) > 0.2 * size) continue; // sideways text is left alone
    pieces.push({ text: item.str, x: t[4], by: t[5], w: item.width, size, ...info(item.fontName) });
  }
  pieces.sort((a, b) => a.by - b.by || a.x - b.x);
  const lines = [];
  for (const piece of pieces) {
    const line = lines.find((l) => Math.abs(l.by - piece.by) < 0.35 * Math.max(l.size, piece.size));
    if (line) line.pieces.push(piece);
    else lines.push({ by: piece.by, size: piece.size, pieces: [piece] });
  }
  const blocks = [];
  for (const line of lines) {
    line.pieces.sort((a, b) => a.x - b.x);
    let current = null;
    for (const piece of line.pieces) {
      const gap = current ? piece.x - (current.x + current.w) : 0;
      if (current && gap < 0.8 * current.size) {
        const space = gap > 0.12 * current.size && !current.text.endsWith(' ') && !piece.text.startsWith(' ') ? ' ' : '';
        current.text += space + piece.text;
        current.w = piece.x + piece.w - current.x;
        current.size = Math.max(current.size, piece.size);
        current.bold = current.bold && piece.bold;
      } else {
        if (current) blocks.push(current);
        current = { ...piece };
      }
    }
    if (current) blocks.push(current);
  }
  return blocks
    .map((b) => ({ ...b, text: b.text.replace(/\s+$/, ''), y: b.by - 0.95 * b.size, h: 1.23 * b.size }))
    .filter((b) => b.text.trim() && b.w > 0);
}

export function createPdfTextEditor(container, actions, toast) {
  actions.innerHTML = `
    <button type="button" data-do="choose">${icon('Plus')} Open PDF</button>
    <button type="button" data-do="download" disabled>${icon('Download')} Download edited PDF</button>
    <button type="button" data-do="clear" disabled>${icon('Eraser')} Clear</button>`;
  container.innerHTML = `
    <div class="board single">
      <button type="button" class="drop">Drop a PDF here, or click to choose<small>Edit text, add text, highlight, draw, pictures and signatures. Up to 10 MB.</small></button>
      <div class="ed-scroll" hidden></div>
    </div>
    <aside class="settings ed-side">
      <h2>Tools</h2>
      <div class="ed-tools">${TOOLS.map(([id, ic, label]) => `<button type="button" class="ed-tool" data-tool="${id}" title="${label}">${icon(ic)}<span>${label}</span></button>`).join('')}
        <button type="button" class="ed-tool" data-do="image" title="Add a picture">${icon('ImagePlus')}<span>Add picture</span></button>
        <button type="button" class="ed-tool" data-do="sign" title="Draw a signature">${icon('PenLine')}<span>Signature</span></button>
      </div>
      <p class="muted ed-hint"></p>
      <h2>Look</h2>
      <div class="ed-props">
        <label class="field ed-size">Text size<input type="number" class="p-size" min="4" max="300" value="12" /></label>
        <label class="field ed-font">Font style<select class="p-font"><option value="sans">Sans (plain)</option><option value="serif">Serif (like Times)</option></select></label>
        <div class="ed-align" role="group" aria-label="Text position"><button type="button" data-align="left">Left</button><button type="button" data-align="center">Centre</button><button type="button" data-align="right">Right</button></div>
        <label class="toggle ed-bold"><input type="checkbox" class="p-bold" /> Bold text</label>
        <label class="field ed-color">Colour<input type="color" class="p-color" value="#000000" /></label>
        <label class="field ed-pen">Pen thickness<select class="p-pen"><option>1</option><option selected>2</option><option>4</option><option>6</option></select></label>
        <label class="field ed-scale" hidden>Picture size<input type="range" class="p-scale" min="20" max="300" value="100" /></label>
      </div>
      <div class="ed-row"><button type="button" data-do="undo" disabled>${icon('Undo2')} Undo</button><button type="button" data-do="redo" disabled>Redo</button></div>
      <div class="ed-row"><button type="button" data-do="copy" disabled>Duplicate</button><button type="button" data-do="delete" disabled>${icon('Trash2')} Delete</button></div>
      <h2>Page</h2>
      <div class="ed-zoom"><button type="button" data-do="zoomout" aria-label="Zoom out" title="Zoom out">&minus;</button>
        <select class="p-zoom" aria-label="Zoom"><option value="fit">Fit to width</option><option value="0.75">75%</option><option value="1">100%</option><option value="1.5">150%</option><option value="custom" hidden>100%</option></select>
        <button type="button" data-do="zoomin" aria-label="Zoom in" title="Zoom in">+</button></div>
      <p class="muted ed-tip">Tip: pinch on the touchpad, or hold Ctrl and scroll, to zoom.</p>
      <label class="field">Watermark on every page (optional)<input type="text" class="p-mark" maxlength="40" placeholder="For example: DRAFT" /></label>
      <p class="muted ed-status"></p>
    </aside>
    <input type="file" class="f-pdf" accept=".pdf" hidden />
    <input type="file" class="f-img" accept=".png,.jpg,.jpeg,.webp" hidden />
    <dialog class="ed-dialog">
      <h3>Draw your signature</h3>
      <canvas class="sig-pad" width="520" height="190"></canvas>
      <p class="muted">Use your mouse, finger or pen. The picture is placed on the page and you can move it.</p>
      <div class="ed-row"><button type="button" data-sig="clear">Clear</button><button type="button" data-sig="cancel">Cancel</button><button type="button" class="primary" data-sig="use">Use signature</button></div>
    </dialog>`;

  const $ = (selector) => container.querySelector(selector);
  const scroller = $('.ed-scroll');
  const state = { bytes: null, name: '', lib: null, doc: null, pages: [], scale: 1, tool: 'edit', busy: false, pageNo: 1 };
  let ops = [];
  let history = [];
  let future = [];
  let selected = null;
  let nextId = 1;
  const pictures = new Map(); // id -> { bytes, type, url, ratio }
  let observer = null;
  let zoomTimer = 0;
  const colours = { text: '#000000', highlight: '#ffe14d', draw: '#1d4ed8' };
  const props = { size: 12, bold: false, pen: 2, family: 'sans' };

  // ---------- history ----------
  const snapshot = () => {
    history.push(JSON.stringify(ops));
    if (history.length > 100) history.shift();
    future = [];
    refreshSide();
  };
  function redrawAll() {
    state.pages.forEach((pg) => drawOps(pg));
    refreshSide();
  }
  function restore(json) {
    ops = JSON.parse(json);
    if (!ops.some((o) => o.id === selected)) selected = null;
    redrawAll();
  }
  function undo() {
    if (!history.length) return;
    future.push(JSON.stringify(ops));
    restore(history.pop());
  }
  function redo() {
    if (!future.length) return;
    history.push(JSON.stringify(ops));
    restore(future.pop());
  }
  const opById = (id) => ops.find((o) => o.id === id);
  const isTextOp = (op) => !!op && (op.type === 'text' || op.type === 'replace');
  const kindKey = (op) => (op.type === 'rect' && op.kind === 'highlight' ? 'highlight' : op.type === 'draw' ? 'draw' : 'text');

  // ---------- side panel ----------
  const HINTS = {
    select: 'Click anything you added to select it. Drag it to move it and drag the blue square to resize it. Double-click text to change it.',
    edit: 'Click a line of the original text and type the new words. Edited text can be moved and resized by dragging.',
    text: 'Click on the page where the new text should start.',
    highlight: 'Drag over the area you want to highlight.',
    white: 'Drag over anything you want to hide. It is covered with a white box.',
    draw: 'Press and drag to draw freely.',
  };
  function refreshSide() {
    container.querySelectorAll('[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === state.tool));
    $('.ed-hint').textContent = HINTS[state.tool] || '';
    const op = opById(selected);
    const key = op ? kindKey(op) : state.tool === 'highlight' ? 'highlight' : state.tool === 'draw' ? 'draw' : 'text';
    const textual = op ? isTextOp(op) : state.tool === 'text' || state.tool === 'edit';
    const isDraw = op ? op.type === 'draw' : state.tool === 'draw';
    $('.ed-size').hidden = !textual;
    $('.ed-font').hidden = !textual;
    $('.ed-bold').hidden = !textual;
    $('.ed-align').hidden = !isTextOp(op);
    $('.ed-pen').hidden = !isDraw;
    $('.ed-color').hidden = op ? op.type === 'image' || (op.type === 'rect' && op.kind === 'white') : state.tool === 'white';
    $('.ed-scale').hidden = !(op && op.type === 'image');
    if (isTextOp(op)) {
      $('.p-size').value = Math.round(op.size * 10) / 10;
      $('.p-bold').checked = !!op.bold;
      $('.p-font').value = op.family || 'sans';
      container.querySelectorAll('[data-align]').forEach((b) => b.classList.toggle('active', b.dataset.align === (op.align || 'left')));
    } else {
      $('.p-size').value = props.size;
      $('.p-bold').checked = props.bold;
      $('.p-font').value = props.family;
    }
    $('.p-color').value = op && op.color ? op.color : colours[key];
    $('.p-pen').value = op && op.type === 'draw' ? String(op.width) : String(props.pen);
    if (op && op.type === 'image') $('.p-scale').value = Math.round((op.w / op.baseW) * 100);
    container.querySelector('[data-do=undo]').disabled = !history.length;
    container.querySelector('[data-do=redo]').disabled = !future.length;
    container.querySelector('[data-do=delete]').disabled = !op;
    container.querySelector('[data-do=copy]').disabled = !op;
    const changes = ops.length;
    $('.ed-status').textContent = state.doc ? `Page ${state.pageNo} of ${state.doc.numPages}. ${changes} change${changes === 1 ? '' : 's'}.` : '';
    actions.querySelector('[data-do=download]').disabled = !state.doc || state.busy;
    actions.querySelector('[data-do=clear]').disabled = !state.doc;
    scroller.dataset.mode = state.tool;
  }
  function setTool(tool) {
    state.tool = tool;
    selected = null;
    redrawAll();
  }

  // ---------- pages ----------
  function fitScale() {
    const widest = Math.max(...state.pages.map((p) => p.w));
    return clamp((scroller.clientWidth - 36) / widest, 0.4, 2);
  }
  function computeScale() {
    const mode = $('.p-zoom').value;
    return mode === 'fit' || mode === 'custom' ? fitScale() : Number(mode);
  }
  function labelZoom() {
    const custom = $('.p-zoom option[value=custom]');
    custom.textContent = `${Math.round(state.scale * 100)}%`;
    $('.p-zoom').value = 'custom';
  }

  async function buildPages() {
    observer?.disconnect();
    scroller.innerHTML = '';
    state.scale = computeScale();
    observer = new IntersectionObserver(
      (entries) => entries.forEach((entry) => entry.isIntersecting && renderPage(state.pages[Number(entry.target.dataset.page) - 1])),
      { root: scroller, rootMargin: '600px 0px' },
    );
    for (const pg of state.pages) {
      pg.rendered = false;
      pg.ready = false;
      pg.el = document.createElement('div');
      pg.el.className = 'ed-page';
      pg.el.dataset.page = pg.n;
      pg.canvas = document.createElement('canvas');
      pg.layer = document.createElement('div');
      pg.layer.className = 'ed-layer';
      pg.el.append(pg.canvas, pg.layer);
      sizePage(pg);
      attachLayer(pg);
      scroller.append(pg.el);
      drawOps(pg);
      observer.observe(pg.el);
    }
  }
  function sizePage(pg) {
    pg.el.style.width = `${pg.w * state.scale}px`;
    pg.el.style.height = `${pg.h * state.scale}px`;
    pg.canvas.style.width = `${pg.w * state.scale}px`;
    pg.canvas.style.height = `${pg.h * state.scale}px`;
  }

  // Draws a page into a fresh canvas and swaps it in, so zooming never shows a blank page
  async function renderPage(pg) {
    if (!pg || pg.rendered) return;
    pg.rendered = true;
    pg.task?.cancel();
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    const sharp = Math.min(state.scale * dpr, 6000 / Math.max(pg.w, pg.h)); // keeps very large zooms from using too much memory
    const viewport = pg.proxy.getViewport({ scale: sharp });
    const next = document.createElement('canvas');
    next.width = Math.round(viewport.width);
    next.height = Math.round(viewport.height);
    try {
      pg.task = pg.proxy.render({ canvas: next, viewport, background: '#ffffff' });
      await pg.task.promise;
      next.style.width = `${pg.w * state.scale}px`;
      next.style.height = `${pg.h * state.scale}px`;
      pg.canvas.replaceWith(next);
      pg.canvas = next;
      pg.ready = true;
    } catch (error) {
      if (error?.name !== 'RenderingCancelledException') pg.rendered = false;
    }
  }

  // Changes the zoom without rebuilding anything. The picture is sharpened again once the zooming stops
  function applyScale(value, cx = scroller.clientWidth / 2, cy = scroller.clientHeight / 2) {
    if (!state.doc) return;
    const next = clamp(value, MIN_SCALE, MAX_SCALE);
    if (Math.abs(next - state.scale) < 0.001) return;
    const ratio = next / state.scale;
    const left = scroller.scrollLeft;
    const top = scroller.scrollTop;
    state.scale = next;
    for (const pg of state.pages) {
      sizePage(pg);
      drawOps(pg);
    }
    scroller.scrollLeft = (left + cx) * ratio - cx;
    scroller.scrollTop = (top + cy) * ratio - cy;
    labelZoom();
    clearTimeout(zoomTimer);
    zoomTimer = setTimeout(() => {
      for (const pg of state.pages) {
        pg.rendered = false;
        observer.unobserve(pg.el);
        observer.observe(pg.el); // pages on screen are drawn again
      }
    }, 250);
  }

  async function blocksOf(pg) {
    if (!pg.blocks) {
      const content = await pg.proxy.getTextContent();
      const info = (fontName) => {
        try {
          const font = pg.proxy.commonObjs.has(fontName) ? pg.proxy.commonObjs.get(fontName) : null;
          if (!font) return { bold: false, serif: false };
          const name = font.name || '';
          return {
            bold: font.bold === true || /bold|black|heavy/i.test(name),
            serif: font.fallbackName === 'serif' || (/times|serif|georgia|garamond|cambria|palatino|bookman|minion|roman/i.test(name) && !/sans/i.test(name)),
          };
        } catch {
          return { bold: false, serif: false };
        }
      };
      pg.blocks = buildBlocks(content.items, state.lib.Util, pg.vp1, info);
    }
    return pg.blocks;
  }

  // Looks at the pixels around and inside a text box to find the page colour and the text colour
  function sampleColours(pg, box) {
    if (!pg.ready) return { bg: '#ffffff', fg: '#000000' };
    const ratio = pg.canvas.width / pg.w;
    const ctx = pg.canvas.getContext('2d', { willReadFrequently: true });
    const pad = 3;
    const x0 = Math.max(0, Math.floor((box.x - pad) * ratio));
    const y0 = Math.max(0, Math.floor((box.y - pad) * ratio));
    const x1 = Math.min(pg.canvas.width, Math.ceil((box.x + box.w + pad) * ratio));
    const y1 = Math.min(pg.canvas.height, Math.ceil((box.y + box.h + pad) * ratio));
    const w = x1 - x0;
    const h = y1 - y0;
    if (w < 2 || h < 2) return { bg: '#ffffff', fg: '#000000' };
    const data = ctx.getImageData(x0, y0, w, h).data;
    const ix0 = Math.floor(box.x * ratio) - x0;
    const iy0 = Math.floor(box.y * ratio) - y0;
    const ix1 = Math.ceil((box.x + box.w) * ratio) - x0;
    const iy1 = Math.ceil((box.y + box.h) * ratio) - y0;
    const ring = [[], [], []];
    const inner = [];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = (y * w + x) * 4;
        const inside = x >= ix0 && x < ix1 && y >= iy0 && y < iy1;
        if (!inside) {
          ring[0].push(data[i]);
          ring[1].push(data[i + 1]);
          ring[2].push(data[i + 2]);
        } else inner.push([data[i], data[i + 1], data[i + 2]]);
      }
    }
    const bg = ring[0].length ? [median(ring[0]), median(ring[1]), median(ring[2])] : [255, 255, 255];
    const distance = (p) => Math.abs(p[0] - bg[0]) + Math.abs(p[1] - bg[1]) + Math.abs(p[2] - bg[2]);
    let far = 0;
    for (const p of inner) far = Math.max(far, distance(p));
    let fg;
    if (far < 120) fg = bg[0] * 0.299 + bg[1] * 0.587 + bg[2] * 0.114 > 140 ? [0, 0, 0] : [255, 255, 255];
    else {
      const strong = inner.filter((p) => distance(p) > far * 0.75);
      fg = [0, 1, 2].map((c) => strong.reduce((sum, p) => sum + p[c], 0) / strong.length);
    }
    return { bg: rgbToHex(bg), fg: rgbToHex(fg) };
  }

  // ---------- drawing the operations on screen ----------
  const px = (value) => `${(value * state.scale).toFixed(2)}px`;
  function textElement(op, left, top) {
    const el = document.createElement('div');
    el.className = 'ed-text';
    el.textContent = op.text;
    const align = op.align || 'left';
    el.style.cssText = `left:${px(left)};top:${px(top)};font-size:${px(op.size)};color:${op.color};font-weight:${op.bold ? 700 : 400};font-family:${fontStack(op.family)};text-align:${align};transform:translateX(${-SHIFT[align] * 100}%)`;
    return el;
  }
  // Where the text of an operation sits on the page, in PDF points
  function textBox(op) {
    const pg = state.pages[op.page - 1];
    const el = pg.layer.querySelector(`[data-id="${op.id}"]`);
    if (!el) return null;
    const r = el.getBoundingClientRect();
    const l = pg.layer.getBoundingClientRect();
    return { left: (r.left - l.left) / state.scale, right: (r.right - l.left) / state.scale, top: (r.top - l.top) / state.scale, bottom: (r.bottom - l.top) / state.scale, w: r.width / state.scale };
  }

  function drawOps(pg) {
    if (!pg.layer) return;
    pg.layer.innerHTML = '';
    const svgNS = 'http://www.w3.org/2000/svg';
    const ink = document.createElementNS(svgNS, 'svg');
    ink.setAttribute('class', 'ed-ink');
    pg.layer.append(ink);
    for (const op of ops) {
      if (op.page !== pg.n) continue;
      let el;
      if (op.type === 'text') {
        el = textElement(op, op.x, op.by - op.size * BASELINE);
        el.classList.add('ed-op');
      } else if (op.type === 'replace') {
        const cover = document.createElement('div'); // hides the original words
        cover.className = 'ed-cover';
        cover.style.cssText = `left:${px(op.box.x)};top:${px(op.box.y)};width:${px(op.box.w)};height:${px(op.box.h)};background:${op.bg}`;
        pg.layer.append(cover);
        el = textElement(op, op.x, op.by - op.size * BASELINE);
        el.classList.add('ed-op');
      } else if (op.type === 'rect') {
        el = document.createElement('div');
        el.className = `ed-op ed-rect ${op.kind}`;
        el.style.cssText = `left:${px(op.x)};top:${px(op.y)};width:${px(op.w)};height:${px(op.h)};background:${op.color}`;
      } else if (op.type === 'image') {
        el = document.createElement('img');
        el.className = 'ed-op ed-img';
        el.src = pictures.get(op.imageId).url;
        el.draggable = false;
        el.style.cssText = `left:${px(op.x)};top:${px(op.y)};width:${px(op.w)};height:${px(op.h)}`;
      } else if (op.type === 'draw') {
        el = document.createElementNS(svgNS, 'polyline');
        el.setAttribute('class', 'ed-op ed-stroke');
        el.setAttribute('points', op.points.map(([x, y]) => `${(x * state.scale).toFixed(1)},${(y * state.scale).toFixed(1)}`).join(' '));
        el.setAttribute('stroke', op.color);
        el.setAttribute('stroke-width', (op.width * state.scale).toFixed(2));
        ink.append(el);
      }
      if (!el) continue;
      el.dataset.id = op.id;
      if (op.id === selected) el.classList.add('sel');
      if (op.type !== 'draw') pg.layer.append(el);
    }
    // The square used to resize the selected item
    const chosen = opById(selected);
    if (chosen && chosen.page === pg.n && chosen.type !== 'draw') {
      const el = pg.layer.querySelector(`[data-id="${chosen.id}"]`);
      if (el) {
        const r = el.getBoundingClientRect();
        const l = pg.layer.getBoundingClientRect();
        const handle = document.createElement('div');
        handle.className = 'ed-handle';
        handle.style.left = `${(chosen.align === 'right' && isTextOp(chosen) ? r.left : r.right) - l.left}px`;
        handle.style.top = `${r.bottom - l.top}px`;
        pg.layer.append(handle);
      }
    }
  }

  // ---------- adding and changing operations ----------
  function addOp(op) {
    snapshot();
    op.id = nextId++;
    ops.push(op);
    selected = op.id;
    drawOps(state.pages[op.page - 1]);
    refreshSide();
    return op;
  }
  function changeOp(op, change, { quiet = false } = {}) {
    if (!quiet) snapshot();
    Object.assign(op, change);
    drawOps(state.pages[op.page - 1]);
    refreshSide();
  }
  function removeOp(id) {
    const op = opById(id);
    if (!op) return;
    snapshot();
    ops = ops.filter((o) => o.id !== id);
    if (selected === id) selected = null;
    drawOps(state.pages[op.page - 1]);
    refreshSide();
  }
  // Moves an item. For edited text only the new words move. The cover over the old words stays where it was.
  function moveOp(op, dx, dy) {
    if (op.type === 'draw') op.points = op.points.map(([x, y]) => [x + dx, y + dy]);
    else if (op.type === 'replace' || op.type === 'text') {
      op.x += dx;
      op.by += dy;
    } else {
      op.x += dx;
      op.y += dy;
    }
  }
  function duplicate() {
    const op = opById(selected);
    if (!op) return;
    if (op.type === 'replace') return toast('Copy works for text, pictures, shapes and drawings that you added.');
    snapshot();
    const copy = JSON.parse(JSON.stringify(op));
    copy.id = nextId++;
    moveOp(copy, 14, 14);
    ops.push(copy);
    selected = copy.id;
    drawOps(state.pages[op.page - 1]);
    refreshSide();
  }

  // A small box to type in, placed exactly over the text
  function openEditor(pg, spec) {
    const area = document.createElement('textarea');
    area.className = 'ed-input';
    area.value = spec.text;
    area.spellcheck = false;
    const top = spec.by - spec.size * BASELINE;
    area.style.cssText = `left:${px(spec.x)};top:${px(top)};font-size:${px(spec.size)};color:${spec.color};font-weight:${spec.bold ? 700 : 400};font-family:${fontStack(spec.family)};background:${spec.bg || 'rgba(255,255,255,.92)'}`;
    const fit = () => {
      const lines = area.value.split('\n');
      const longest = Math.max(...lines.map((l) => l.length), 3);
      area.rows = lines.length;
      area.style.width = `${Math.max(spec.minW ? spec.minW * state.scale : 0, longest * spec.size * state.scale * 0.62 + 18)}px`;
    };
    fit();
    area.addEventListener('input', fit);
    let finished = false;
    const finish = (save) => {
      if (finished) return;
      finished = true;
      const value = area.value;
      area.remove();
      if (save) spec.onCommit(value);
      else spec.onCancel?.();
    };
    area.addEventListener('blur', () => finish(true));
    area.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') finish(false);
      else if (event.key === 'Enter' && (spec.single || event.ctrlKey)) {
        event.preventDefault();
        finish(true);
      }
      event.stopPropagation();
    });
    pg.layer.append(area);
    area.focus();
    const at = spec.caret == null ? area.value.length : Math.round(clamp(spec.caret, 0, 1) * area.value.length);
    area.setSelectionRange(at, at);
  }

  function editExisting(pg, op, caret) {
    const box = textBox(op);
    const el = pg.layer.querySelector(`[data-id="${op.id}"]`);
    if (el) el.style.visibility = 'hidden';
    const isReplace = op.type === 'replace';
    openEditor(pg, {
      x: box ? box.left : op.x, by: op.by, size: op.size, color: op.color, bold: op.bold, family: op.family, text: op.text, single: isReplace,
      bg: isReplace ? op.bg : null, minW: box ? box.w : 0, caret,
      onCommit(value) {
        if (isReplace && value === op.orig) removeOp(op.id);
        else if (!isReplace && !value.trim()) removeOp(op.id);
        else if (value !== op.text) changeOp(op, { text: value });
        else drawOps(pg);
      },
      onCancel: () => drawOps(pg),
    });
  }

  // The edit for a line of the original text, if there is one already
  const replaceFor = (pg, block) => ops.find((o) => o.type === 'replace' && o.page === pg.n && Math.abs(o.box.x - (block.x - 0.5)) < 1 && Math.abs(o.box.y - block.y) < 1);

  function editBlock(pg, block, caret) {
    const done = replaceFor(pg, block);
    if (done) return editExisting(pg, done, caret);
    const { bg, fg } = sampleColours(pg, { x: block.x, y: block.y, w: block.w, h: block.h });
    const size = Math.round(block.size * 10) / 10;
    const family = block.serif ? 'serif' : 'sans';
    // Text that sits in the middle of the page stays in the middle after it is edited
    const centred = Math.abs(block.x + block.w / 2 - pg.w / 2) < pg.w * 0.02 && block.w < pg.w * 0.85;
    openEditor(pg, {
      x: block.x, by: block.by, size, color: fg, bold: !!block.bold, family, text: block.text, single: true, bg, minW: block.w, caret,
      onCommit(value) {
        if (value === block.text) return;
        addOp({
          type: 'replace', page: pg.n, box: { x: block.x - 0.5, y: block.y, w: block.w + 1, h: block.h },
          x: centred ? block.x + block.w / 2 : block.x, align: centred ? 'center' : 'left',
          by: block.by, size, color: fg, bold: !!block.bold, family, bg, text: value, orig: block.text,
        });
      },
    });
  }

  // ---------- pointer handling on a page ----------
  function attachLayer(pg) {
    const point = (event) => {
      const rect = pg.layer.getBoundingClientRect();
      return { x: (event.clientX - rect.left) / state.scale, y: (event.clientY - rect.top) / state.scale };
    };
    const inside = (b, p) => p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
    let hover = null;
    let lastDown = { id: 0, time: 0 };
    const clearHover = () => {
      hover?.remove();
      hover = null;
    };

    pg.layer.addEventListener('pointermove', async (event) => {
      if (state.tool !== 'edit' || event.buttons) return clearHover();
      const p = point(event);
      const block = (await blocksOf(pg)).find((b) => inside(b, p));
      clearHover();
      if (!block) return;
      hover = document.createElement('div');
      hover.className = 'ed-hover';
      hover.style.cssText = `left:${px(block.x)};top:${px(block.y)};width:${px(block.w)};height:${px(block.h)}`;
      pg.layer.append(hover);
    });
    pg.layer.addEventListener('pointerleave', clearHover);
    // Without this, the click that opens a text box would take the focus away from it again
    pg.layer.addEventListener('mousedown', (event) => {
      if (state.tool !== 'draw' && state.tool !== 'highlight' && state.tool !== 'white' && !event.target.closest('.ed-input')) event.preventDefault();
    });

    // Dragging the blue square: text gets bigger or smaller, pictures and boxes change size
    function resize(event) {
      const op = opById(selected);
      if (!op) return;
      const start = JSON.parse(JSON.stringify(op));
      const box = isTextOp(op) ? textBox(op) : null;
      const edge = box ? (op.align === 'right' ? box.left : box.right) : 0;
      const reach = box ? Math.abs(edge - op.x) : 0;
      let snapped = false;
      pg.layer.setPointerCapture(event.pointerId);
      const move = (e) => {
        const q = point(e);
        if (!snapped) {
          snapshot();
          snapped = true;
        }
        if (box) {
          if (reach < 2) return;
          op.size = clamp(Math.round(start.size * (Math.abs(q.x - op.x) / reach) * 10) / 10, 4, 300);
        } else if (op.type === 'image') {
          op.w = Math.max(10, q.x - op.x);
          op.h = op.w * (start.h / start.w);
        } else if (op.type === 'rect') {
          op.w = Math.max(4, q.x - op.x);
          op.h = Math.max(4, q.y - op.y);
        }
        drawOps(pg);
      };
      const up = () => {
        pg.layer.removeEventListener('pointermove', move);
        pg.layer.removeEventListener('pointerup', up);
        refreshSide();
      };
      pg.layer.addEventListener('pointermove', move);
      pg.layer.addEventListener('pointerup', up);
    }

    pg.layer.addEventListener('pointerdown', async (event) => {
      if (event.button !== 0 || event.target.closest('.ed-input')) return;
      if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); // finishes any open text box
      if (event.target.closest('.ed-handle')) return resize(event);
      const p = point(event);
      const target = event.target.closest('[data-id]');
      const hit = target && opById(Number(target.dataset.id));
      clearHover();

      // Select, move and double-click to change. This also works on text you edited or added, in the edit and text tools.
      if (state.tool === 'select' || (hit && (state.tool === 'edit' || state.tool === 'text'))) {
        if (!hit) {
          selected = null;
          redrawAll();
          return;
        }
        const again = lastDown.id === hit.id && event.timeStamp - lastDown.time < 450;
        lastDown = { id: hit.id, time: event.timeStamp };
        if (again && isTextOp(hit)) {
          lastDown = { id: 0, time: 0 };
          event.preventDefault();
          const box = textBox(hit);
          return editExisting(pg, hit, box && box.w ? (p.x - box.left) / box.w : null);
        }
        if (selected !== hit.id) {
          selected = hit.id;
          redrawAll();
        }
        let last = p;
        let snapped = false;
        pg.layer.setPointerCapture(event.pointerId);
        const move = (e) => {
          const q = point(e);
          if (!snapped && Math.hypot(q.x - p.x, q.y - p.y) < 2) return;
          if (!snapped) {
            snapshot();
            snapped = true;
          }
          moveOp(hit, q.x - last.x, q.y - last.y);
          last = q;
          drawOps(pg);
        };
        const up = () => {
          pg.layer.removeEventListener('pointermove', move);
          pg.layer.removeEventListener('pointerup', up);
          refreshSide();
        };
        pg.layer.addEventListener('pointermove', move);
        pg.layer.addEventListener('pointerup', up);
        return;
      }

      if (state.tool === 'edit') {
        const block = (await blocksOf(pg)).find((b) => inside(b, p));
        if (block) editBlock(pg, block, clamp((p.x - block.x) / block.w, 0, 1));
        else toast('No text here. Click on a line of text, or use "Add text".');
        return;
      }

      if (state.tool === 'text') {
        const size = props.size;
        openEditor(pg, {
          x: p.x, by: p.y + size * 0.5, size, color: colours.text, bold: props.bold, family: props.family, text: '',
          onCommit(value) {
            if (value.trim()) addOp({ type: 'text', page: pg.n, x: p.x, y: p.y, by: p.y + size * 0.5, size, color: colours.text, bold: props.bold, family: props.family, align: 'left', text: value });
          },
        });
        return;
      }

      if (state.tool === 'highlight' || state.tool === 'white') {
        const kind = state.tool;
        const box = document.createElement('div');
        box.className = `ed-rect ${kind} drawing`;
        if (kind === 'highlight') box.style.background = colours.highlight;
        pg.layer.append(box);
        pg.layer.setPointerCapture(event.pointerId);
        const place = (q) => {
          const x = Math.min(p.x, q.x);
          const y = Math.min(p.y, q.y);
          box.style.cssText += `;left:${px(x)};top:${px(y)};width:${px(Math.abs(q.x - p.x))};height:${px(Math.abs(q.y - p.y))}`;
        };
        const move = (e) => place(point(e));
        const up = (e) => {
          pg.layer.removeEventListener('pointermove', move);
          pg.layer.removeEventListener('pointerup', up);
          const q = point(e);
          box.remove();
          const w = Math.abs(q.x - p.x);
          const h = Math.abs(q.y - p.y);
          if (w > 3 && h > 3) addOp({ type: 'rect', kind, page: pg.n, x: Math.min(p.x, q.x), y: Math.min(p.y, q.y), w, h, color: kind === 'white' ? '#ffffff' : colours.highlight });
        };
        pg.layer.addEventListener('pointermove', move);
        pg.layer.addEventListener('pointerup', up);
        return;
      }

      if (state.tool === 'draw') {
        const points = [[p.x, p.y]];
        const line = document.createElementNS('http://www.w3.org/2000/svg', 'polyline');
        line.setAttribute('class', 'ed-stroke drawing');
        line.setAttribute('stroke', colours.draw);
        line.setAttribute('stroke-width', (props.pen * state.scale).toFixed(2));
        pg.layer.querySelector('.ed-ink').append(line);
        pg.layer.setPointerCapture(event.pointerId);
        const move = (e) => {
          const q = point(e);
          points.push([q.x, q.y]);
          line.setAttribute('points', points.map(([x, y]) => `${(x * state.scale).toFixed(1)},${(y * state.scale).toFixed(1)}`).join(' '));
        };
        const up = () => {
          pg.layer.removeEventListener('pointermove', move);
          pg.layer.removeEventListener('pointerup', up);
          line.remove();
          if (points.length > 1) addOp({ type: 'draw', page: pg.n, points, color: colours.draw, width: props.pen });
        };
        pg.layer.addEventListener('pointermove', move);
        pg.layer.addEventListener('pointerup', up);
      }
    });
  }

  // ---------- pictures and signatures ----------
  function currentPage() {
    const mid = scroller.getBoundingClientRect();
    const centre = mid.top + mid.height / 2;
    let best = state.pages[0];
    let bestGap = Infinity;
    for (const pg of state.pages) {
      const r = pg.el.getBoundingClientRect();
      const gap = r.top <= centre && r.bottom >= centre ? 0 : Math.min(Math.abs(r.top - centre), Math.abs(r.bottom - centre));
      if (gap < bestGap) {
        best = pg;
        bestGap = gap;
      }
    }
    return best;
  }
  async function placePicture(bytes, type) {
    const url = URL.createObjectURL(new Blob([bytes], { type: type === 'png' ? 'image/png' : 'image/jpeg' }));
    const bitmap = await createImageBitmap(new Blob([bytes]));
    const ratio = bitmap.height / bitmap.width;
    bitmap.close?.();
    const id = `p${nextId}`;
    pictures.set(id, { bytes, type, url, ratio });
    const pg = currentPage();
    const w = Math.min(180, pg.w * 0.5);
    const h = w * ratio > pg.h * 0.6 ? pg.h * 0.6 : w * ratio;
    const width = h / ratio;
    state.tool = 'select';
    addOp({ type: 'image', page: pg.n, x: (pg.w - width) / 2, y: (pg.h - h) / 2, w: width, h, baseW: width, imageId: id });
    redrawAll();
  }
  async function pickPicture(file) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) return toast('This picture is larger than 5 MB.');
    try {
      const ext = file.name.split('.').pop().toLowerCase();
      if (ext === 'png' || ext === 'jpg' || ext === 'jpeg') {
        await placePicture(new Uint8Array(await file.arrayBuffer()), ext === 'png' ? 'png' : 'jpg');
      } else {
        const bitmap = await createImageBitmap(file);
        const canvas = document.createElement('canvas');
        canvas.width = bitmap.width;
        canvas.height = bitmap.height;
        canvas.getContext('2d').drawImage(bitmap, 0, 0);
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/png'));
        await placePicture(new Uint8Array(await blob.arrayBuffer()), 'png');
      }
    } catch {
      toast('Could not read this picture.');
    }
  }

  const dialog = $('.ed-dialog');
  const pad = $('.sig-pad');
  const padCtx = pad.getContext('2d');
  let signed = false;
  function resetPad() {
    padCtx.clearRect(0, 0, pad.width, pad.height);
    signed = false;
  }
  pad.addEventListener('pointerdown', (event) => {
    const rect = pad.getBoundingClientRect();
    const at = (e) => [((e.clientX - rect.left) / rect.width) * pad.width, ((e.clientY - rect.top) / rect.height) * pad.height];
    let [lx, ly] = at(event);
    padCtx.strokeStyle = '#111827';
    padCtx.lineWidth = 3;
    padCtx.lineCap = 'round';
    padCtx.lineJoin = 'round';
    padCtx.beginPath();
    padCtx.moveTo(lx, ly);
    padCtx.lineTo(lx + 0.1, ly + 0.1);
    padCtx.stroke();
    signed = true;
    pad.setPointerCapture(event.pointerId);
    const move = (e) => {
      const [x, y] = at(e);
      padCtx.beginPath();
      padCtx.moveTo(lx, ly);
      padCtx.lineTo(x, y);
      padCtx.stroke();
      lx = x;
      ly = y;
    };
    const up = () => {
      pad.removeEventListener('pointermove', move);
      pad.removeEventListener('pointerup', up);
    };
    pad.addEventListener('pointermove', move);
    pad.addEventListener('pointerup', up);
  });
  async function useSignature() {
    if (!signed) return toast('Draw your signature first.');
    const { data, width, height } = padCtx.getImageData(0, 0, pad.width, pad.height);
    let x0 = width, y0 = height, x1 = 0, y1 = 0;
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        if (data[(y * width + x) * 4 + 3] > 10) {
          x0 = Math.min(x0, x);
          x1 = Math.max(x1, x);
          y0 = Math.min(y0, y);
          y1 = Math.max(y1, y);
        }
      }
    }
    const m = 6;
    x0 = Math.max(0, x0 - m);
    y0 = Math.max(0, y0 - m);
    x1 = Math.min(width - 1, x1 + m);
    y1 = Math.min(height - 1, y1 + m);
    const out = document.createElement('canvas');
    out.width = x1 - x0 + 1;
    out.height = y1 - y0 + 1;
    out.getContext('2d').drawImage(pad, x0, y0, out.width, out.height, 0, 0, out.width, out.height);
    const blob = await new Promise((resolve) => out.toBlob(resolve, 'image/png'));
    dialog.close();
    await placePicture(new Uint8Array(await blob.arrayBuffer()), 'png');
  }

  // ---------- opening a file ----------
  async function openFile(file) {
    if (state.busy) return toast('Please wait a moment.');
    if (!file) return;
    if (!/\.pdf$/i.test(file.name)) return toast('Please choose a PDF file.');
    if (file.size > MAX_BYTES) return toast('This file is larger than 10 MB.');
    state.busy = true;
    refreshSide();
    try {
      const bytes = new Uint8Array(await file.arrayBuffer());
      state.lib ||= await loadPdfjs();
      const doc = await state.lib.getDocument({ data: bytes.slice(0) }).promise;
      const pages = [];
      for (let n = 1; n <= doc.numPages; n++) {
        const proxy = await doc.getPage(n);
        const vp1 = proxy.getViewport({ scale: 1 });
        pages.push({ n, proxy, vp1, w: vp1.width, h: vp1.height, blocks: null });
      }
      clearDocument();
      Object.assign(state, { bytes, name: file.name, doc, pages, pageNo: 1 });
      loadPreviewFonts();
      $('.drop').hidden = true;
      scroller.hidden = false;
      $('.p-zoom').value = 'fit';
      await buildPages();
      setTool('edit');
    } catch (error) {
      toast(error?.name === 'PasswordException' ? 'This PDF is locked with a password. Remove the password first.' : 'Could not open this PDF. It may be damaged.');
    }
    state.busy = false;
    refreshSide();
  }
  function clearDocument() {
    observer?.disconnect();
    state.doc?.destroy?.();
    pictures.forEach((p) => URL.revokeObjectURL(p.url));
    pictures.clear();
    Object.assign(state, { bytes: null, name: '', doc: null, pages: [] });
    ops = [];
    history = [];
    future = [];
    selected = null;
    scroller.innerHTML = '';
  }
  function clear() {
    if (state.busy) return;
    if (ops.length && !window.confirm('Remove the PDF and all your changes?')) return;
    clearDocument();
    $('.drop').hidden = false;
    scroller.hidden = true;
    refreshSide();
  }

  // ---------- writing the edited PDF ----------
  async function download() {
    if (!state.doc || state.busy) return;
    state.busy = true;
    refreshSide();
    const button = actions.querySelector('[data-do=download]');
    button.lastChild.textContent = ' Saving...';
    try {
      const { PDFDocument, rgb, degrees, LineCapStyle } = await import('pdf-lib');
      const out = await PDFDocument.load(state.bytes);
      const fonts = await embedFonts(out, { rgb, degrees });
      const embedded = new Map();
      const mark = $('.p-mark').value.trim();
      for (const pg of state.pages) {
        const page = out.getPage(pg.n - 1);
        const rotation = pg.vp1.rotation || 0;
        const P = (x, y) => pg.vp1.convertToPdfPoint(x, y);
        for (const op of ops.filter((o) => o.page === pg.n)) {
          if (op.type === 'rect' || op.type === 'replace') {
            const box = op.type === 'rect' ? op : op.box;
            const [ax, ay] = P(box.x, box.y);
            const [bx, by] = P(box.x + box.w, box.y + box.h);
            page.drawRectangle({ x: Math.min(ax, bx), y: Math.min(ay, by), width: Math.abs(bx - ax), height: Math.abs(by - ay), color: rgb(...hexToRgb(op.type === 'rect' ? op.color : op.bg)), opacity: op.kind === 'highlight' ? 0.4 : 1, borderWidth: 0 });
          }
          if (op.type === 'replace' || op.type === 'text') {
            const lines = op.text.split('\n');
            for (let i = 0; i < lines.length; i++) {
              if (!lines[i]) continue;
              const width = await fonts.widthOf(lines[i], op.size, op.bold, op.family);
              const [x, y] = P(op.x - width * SHIFT[op.align || 'left'], op.by + i * LEADING * op.size);
              await fonts.drawLine(page, lines[i], { x, y, size: op.size, color: hexToRgb(op.color), bold: op.bold, rotate: rotation, family: op.family });
            }
          }
          if (op.type === 'draw') {
            for (let i = 1; i < op.points.length; i++) {
              const [sx, sy] = P(...op.points[i - 1]);
              const [ex, ey] = P(...op.points[i]);
              page.drawLine({ start: { x: sx, y: sy }, end: { x: ex, y: ey }, thickness: op.width, color: rgb(...hexToRgb(op.color)), lineCap: LineCapStyle.Round });
            }
          }
          if (op.type === 'image') {
            const picture = pictures.get(op.imageId);
            if (!embedded.has(op.imageId)) embedded.set(op.imageId, picture.type === 'png' ? await out.embedPng(picture.bytes) : await out.embedJpg(picture.bytes));
            const [x, y] = P(op.x, op.y + op.h);
            page.drawImage(embedded.get(op.imageId), { x, y, width: op.w, height: op.h, rotate: degrees(rotation) });
          }
        }
        if (mark) {
          const size = Math.min(80, (Math.min(pg.w, pg.h) * 1.2) / Math.max(mark.length, 4));
          const theta = ((rotation + 45) * Math.PI) / 180;
          const width = await fonts.widthOf(mark, size, true);
          const [cx, cy] = P(pg.w / 2, pg.h / 2);
          await fonts.drawLine(page, mark, { x: cx - (width / 2) * Math.cos(theta) + size * 0.35 * Math.sin(theta), y: cy - (width / 2) * Math.sin(theta) - size * 0.35 * Math.cos(theta), size, color: [0.55, 0.55, 0.55], bold: true, rotate: rotation + 45, opacity: 0.35 });
        }
      }
      const blob = new Blob([await out.save()], { type: 'application/pdf' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      link.download = `${baseOf(state.name)}_edited.pdf`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 2000);
      toast('Saved. Check the downloaded PDF.');
    } catch (error) {
      toast(/encrypt/i.test(error?.message || '') ? 'This PDF is locked, so it cannot be saved.' : 'Could not save the PDF.');
    }
    button.lastChild.textContent = ' Download edited PDF';
    state.busy = false;
    refreshSide();
  }

  // ---------- controls ----------
  const selectedOp = () => opById(selected);
  $('.p-size').addEventListener('change', () => {
    const value = clamp(Number($('.p-size').value) || 12, 4, 300);
    const op = selectedOp();
    if (isTextOp(op)) changeOp(op, { size: value });
    else props.size = value;
    refreshSide();
  });
  $('.p-bold').addEventListener('change', () => {
    const op = selectedOp();
    if (isTextOp(op)) changeOp(op, { bold: $('.p-bold').checked });
    else props.bold = $('.p-bold').checked;
  });
  $('.p-font').addEventListener('change', () => {
    const op = selectedOp();
    if (isTextOp(op)) changeOp(op, { family: $('.p-font').value });
    else props.family = $('.p-font').value;
  });
  // Changes where the text hangs from, without moving it on the page
  container.querySelector('.ed-align').addEventListener('click', (event) => {
    const align = event.target.closest('[data-align]')?.dataset.align;
    const op = selectedOp();
    if (!align || !isTextOp(op) || align === (op.align || 'left')) return;
    const box = textBox(op);
    if (!box) return;
    changeOp(op, { align, x: box.left + box.w * SHIFT[align] });
  });
  let colourFresh = true; // one undo step for a whole colour change
  $('.p-color').addEventListener('input', () => {
    const value = $('.p-color').value;
    const op = selectedOp();
    if (op && op.type !== 'image' && !(op.type === 'rect' && op.kind === 'white')) {
      if (colourFresh) snapshot();
      colourFresh = false;
      colours[kindKey(op)] = value;
      changeOp(op, { color: value }, { quiet: true });
    } else colours[state.tool === 'highlight' ? 'highlight' : state.tool === 'draw' ? 'draw' : 'text'] = value;
  });
  $('.p-color').addEventListener('change', () => {
    colourFresh = true;
  });
  $('.p-pen').addEventListener('change', () => {
    const value = Number($('.p-pen').value);
    const op = selectedOp();
    if (op && op.type === 'draw') changeOp(op, { width: value });
    else props.pen = value;
  });
  $('.p-scale').addEventListener('input', () => {
    const op = selectedOp();
    if (!op || op.type !== 'image') return;
    const factor = Number($('.p-scale').value) / 100;
    const ratio = op.h / op.w;
    changeOp(op, { w: op.baseW * factor, h: op.baseW * factor * ratio }, { quiet: true });
  });
  $('.p-scale').addEventListener('pointerdown', () => snapshot());
  $('.p-zoom').addEventListener('change', () => {
    if (!state.doc) return;
    const mode = $('.p-zoom').value;
    applyScale(mode === 'fit' ? fitScale() : Number(mode));
    if (mode !== 'custom') $('.p-zoom').value = mode;
  });
  $('.p-mark').addEventListener('input', refreshSide);

  // Pinch on a touchpad arrives as Ctrl + scroll
  scroller.addEventListener('wheel', (event) => {
    if (!state.doc || !(event.ctrlKey || event.metaKey)) return;
    event.preventDefault();
    const rect = scroller.getBoundingClientRect();
    // A mouse wheel gives big steps, a touchpad pinch gives many small ones
    const mouseWheel = event.deltaMode === 1 || Math.abs(event.deltaY) >= 50;
    const factor = mouseWheel ? (event.deltaY < 0 ? 1.1 : 1 / 1.1) : Math.exp(-event.deltaY * 0.01);
    applyScale(state.scale * factor, event.clientX - rect.left, event.clientY - rect.top);
  }, { passive: false });
  let scrollTimer = 0;
  scroller.addEventListener('scroll', () => {
    if (scrollTimer || !state.doc) return;
    scrollTimer = requestAnimationFrame(() => {
      scrollTimer = 0;
      const now = currentPage()?.n || 1;
      if (now !== state.pageNo) {
        state.pageNo = now;
        refreshSide();
      }
    });
  });

  container.addEventListener('click', (event) => {
    const tool = event.target.closest('[data-tool]')?.dataset.tool;
    if (tool) return setTool(tool);
    const action = event.target.closest('[data-do]')?.dataset.do;
    if (action === 'undo') undo();
    if (action === 'redo') redo();
    if (action === 'copy') duplicate();
    if (action === 'delete' && selected) removeOp(selected);
    if (action === 'zoomin') applyScale(state.scale * 1.2);
    if (action === 'zoomout') applyScale(state.scale / 1.2);
    if (action === 'image' || action === 'sign') {
      if (!state.doc) return toast('Open a PDF first.');
      if (action === 'image') $('.f-img').click();
      else {
        resetPad();
        dialog.showModal();
      }
    }
    const sig = event.target.closest('[data-sig]')?.dataset.sig;
    if (sig === 'clear') resetPad();
    if (sig === 'cancel') dialog.close();
    if (sig === 'use') useSignature();
  });
  actions.addEventListener('click', (event) => {
    const action = event.target.closest('[data-do]')?.dataset.do;
    if (action === 'choose') $('.f-pdf').click();
    if (action === 'download') download();
    if (action === 'clear') clear();
  });
  $('.drop').addEventListener('click', () => $('.f-pdf').click());
  $('.f-pdf').addEventListener('change', (event) => {
    openFile(event.target.files[0]);
    event.target.value = '';
  });
  $('.f-img').addEventListener('change', (event) => {
    pickPicture(event.target.files[0]);
    event.target.value = '';
  });
  $('.board').addEventListener('dragover', (event) => event.preventDefault());
  $('.board').addEventListener('drop', (event) => {
    event.preventDefault();
    openFile(event.dataTransfer.files[0]);
  });

  let lastNudge = 0;
  document.addEventListener('keydown', (event) => {
    if (!container.isConnected || !state.doc) return;
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
    const key = event.key.toLowerCase();
    if ((event.ctrlKey || event.metaKey) && key === 'z' && !event.shiftKey) {
      event.preventDefault();
      undo();
    } else if ((event.ctrlKey || event.metaKey) && (key === 'y' || (key === 'z' && event.shiftKey))) {
      event.preventDefault();
      redo();
    } else if ((event.ctrlKey || event.metaKey) && key === 'd') {
      event.preventDefault();
      duplicate();
    } else if ((key === 'delete' || key === 'backspace') && selected) {
      event.preventDefault();
      removeOp(selected);
    } else if (key.startsWith('arrow') && selected) {
      event.preventDefault();
      const op = selectedOp();
      const step = event.shiftKey ? 10 : 1;
      if (event.timeStamp - lastNudge > 800) snapshot();
      lastNudge = event.timeStamp;
      moveOp(op, key === 'arrowleft' ? -step : key === 'arrowright' ? step : 0, key === 'arrowup' ? -step : key === 'arrowdown' ? step : 0);
      drawOps(state.pages[op.page - 1]);
    } else if (key === 'escape' && selected) {
      selected = null;
      redrawAll();
    }
  });
  // Warns before the page is closed while there are changes that were not downloaded
  window.addEventListener('beforeunload', (event) => {
    if (container.isConnected && ops.length) {
      event.preventDefault();
      event.returnValue = '';
    }
  });
  refreshSide();
}