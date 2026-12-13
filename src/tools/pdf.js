import { PDFDocument, StandardFonts, degrees } from 'pdf-lib';
import { icon } from '../icons.js';
import { openCropper } from './crop.js';

const MAX_SIZE = 10 * 1024 * 1024; // 10 MB per file
const A4 = [595.28, 841.89];

export function createPdfEditor(container, actions, toast) {
  let files = [];
  let dragged = null;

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
      <p class="summary"></p>
      <button class="primary" type="button">${icon('Zap')} Merge and Download PDF</button>
    </aside>
    <input type="file" accept="application/pdf,image/png,image/jpeg" multiple hidden />`;

  const board = container.querySelector('.board');
  const input = container.querySelector('input[type=file]');
  const mergeButton = container.querySelector('.primary');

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
        const pages = isPdf ? (await PDFDocument.load(bytes)).getPageCount() : 1;
        const url = isPdf ? '' : URL.createObjectURL(file);
        files.push({ name: file.name, type: file.type, size: file.size, bytes, pages, url, rotation: 0 });
      } catch {
        toast(`${file.name} could not be read. It may be damaged or locked.`);
      }
    }
    draw();
  }

  function draw() {
    board.innerHTML = '';
    files.forEach((file, index) => {
      const card = document.createElement('article');
      card.className = 'file';
      card.draggable = true;
      const preview = file.url
        ? `<img src="${file.url}" alt="" style="transform: rotate(${file.rotation}deg)" />`
        : Array.from({ length: Math.min(file.pages, 4) }, () => `<i class="page" style="transform: rotate(${file.rotation}deg)"></i>`).join('');
      card.innerHTML = `
        <header>
          ${icon(file.url ? 'Image' : 'FileText')}
          <div><strong></strong><small>${file.pages} page${file.pages > 1 ? 's' : ''}</small></div>
          <button type="button" data-do="left" aria-label="Move earlier">${icon('ArrowLeft')}</button>
          <button type="button" data-do="right" aria-label="Move later">${icon('ArrowRight')}</button>
          ${file.url ? `<button type="button" data-do="crop" aria-label="Crop" title="Crop">${icon('Crop')}</button>` : ''}
          <button type="button" data-do="rotate" aria-label="Rotate">${icon('RotateCw')}</button>
          <button type="button" data-do="remove" aria-label="Delete" title="Delete">${icon('Trash2')}</button>
        </header>
        <div class="thumbs">${preview}</div>
        <span class="order">${index + 1}</span>`;
      card.querySelector('strong').textContent = file.name; // safe for any file name

      card.addEventListener('click', (event) => {
        const action = event.target.closest('[data-do]')?.dataset.do;
        if (action === 'crop') {
          openCropper(file, (changes) => { Object.assign(file, changes); draw(); }, toast);
        }
        if (action === 'left') move(index, index - 1);
        if (action === 'right') move(index, index + 1);
        if (action === 'rotate') { file.rotation = (file.rotation + 90) % 360; draw(); }
        if (action === 'remove') { URL.revokeObjectURL(file.url); files.splice(index, 1); draw(); }
      });
      card.addEventListener('dragstart', () => { dragged = index; });
      card.addEventListener('dragover', (event) => event.preventDefault());
      card.addEventListener('drop', (event) => {
        if (dragged === null) return;
        event.preventDefault();
        event.stopPropagation();
        move(dragged, index);
        dragged = null;
      });
      card.addEventListener('dragend', () => { dragged = null; });
      board.append(card);
    });

    const dropZone = document.createElement('button');
    dropZone.type = 'button';
    dropZone.className = 'drop';
    dropZone.innerHTML = icon('Plus') + 'Drag PDF files or images here, or click to choose';
    dropZone.addEventListener('click', () => input.click());
    board.append(dropZone);

    const pages = files.reduce((sum, file) => sum + file.pages, 0);
    const size = files.reduce((sum, file) => sum + file.size, 0) / 1024 / 1024;
    container.querySelector('.summary').textContent = `${files.length} files • ${pages} pages • ${size.toFixed(1)} MB`;
    mergeButton.disabled = files.length === 0;
  }

  function move(from, to) {
    if (to < 0 || to >= files.length) return;
    files.splice(to, 0, files.splice(from, 1)[0]);
    draw();
  }

  // Put all files into one new PDF; the originals are not changed
  async function merge() {
    mergeButton.disabled = true;
    try {
      const output = await PDFDocument.create();
      const useA4 = container.querySelector('.size').value === 'a4';

      for (const file of files) {
        if (file.type === 'application/pdf') {
          const source = await PDFDocument.load(file.bytes);
          for (const page of await output.copyPages(source, source.getPageIndices())) {
            page.setRotation(degrees((page.getRotation().angle + file.rotation) % 360));
            output.addPage(page);
          }
        } else {
          const image = file.type === 'image/png' ? await output.embedPng(file.bytes) : await output.embedJpg(file.bytes);
          const page = output.addPage(useA4 ? A4 : [image.width, image.height]);
          const scale = Math.min(page.getWidth() / image.width, page.getHeight() / image.height);
          const width = image.width * scale;
          const height = image.height * scale;
          page.drawImage(image, { x: (page.getWidth() - width) / 2, y: (page.getHeight() - height) / 2, width, height });
          page.setRotation(degrees(file.rotation));
        }
      }

      if (container.querySelector('.numbers').checked) {
        const font = await output.embedFont(StandardFonts.Helvetica);
        // Note: on rotated pages the number turns with the page
        output.getPages().forEach((page, i) => page.drawText(String(i + 1), { x: page.getWidth() / 2, y: 18, size: 11, font }));
      }

      const blob = new Blob([await output.save()], { type: 'application/pdf' });
      const link = document.createElement('a');
      link.href = URL.createObjectURL(blob);
      const name = container.querySelector('.name').value.trim() || 'merged_document';
      link.download = name.toLowerCase().endsWith('.pdf') ? name : name + '.pdf';
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 1000);
      toast('PDF downloaded.');
    } catch {
      toast('Could not create the PDF. Remove the last added file and try again.');
    }
    mergeButton.disabled = files.length === 0;
  }

  actions.addEventListener('click', (event) => {
    const action = event.target.closest('[data-do]')?.dataset.do;
    if (action === 'add') input.click();
    if (action === 'clear') { files.forEach((f) => URL.revokeObjectURL(f.url)); files = []; draw(); }
    if (action === 'reverse') { files.reverse(); draw(); }
  });
  input.addEventListener('change', async () => { await addFiles([...input.files]); input.value = ''; });
  board.addEventListener('dragover', (event) => event.preventDefault());
  board.addEventListener('drop', (event) => {
    event.preventDefault();
    addFiles([...event.dataTransfer.files]);
  });
  mergeButton.addEventListener('click', merge);
  draw();
}
