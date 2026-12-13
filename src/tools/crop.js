// Crop window for an image in the PDF editor
export async function openCropper(file, save, toast) {
  const original = file.original || { bytes: file.bytes, type: file.type };
  const picture = new Image();
  picture.src = file.url;
  try {
    await picture.decode();
  } catch {
    toast('This image could not be opened for cropping.');
    return;
  }

  // Draw the image with its current rotation, then crop from that
  const turned = file.rotation % 180 !== 0;
  const source = document.createElement('canvas');
  source.width = turned ? picture.naturalHeight : picture.naturalWidth;
  source.height = turned ? picture.naturalWidth : picture.naturalHeight;
  const context = source.getContext('2d');
  context.translate(source.width / 2, source.height / 2);
  context.rotate((file.rotation * Math.PI) / 180);
  context.drawImage(picture, -picture.naturalWidth / 2, -picture.naturalHeight / 2);

  const dialog = document.createElement('dialog');
  dialog.className = 'cropper';
  dialog.innerHTML = `
    <h2>Crop image</h2>
    <p class="muted">Drag on the picture to choose the part to keep.</p>
    <div class="stage"><div class="selection" hidden></div></div>
    <div class="actions">
      <button type="button" data-crop="reset" ${file.original ? '' : 'disabled'}>Restore original</button>
      <button type="button" data-crop="cancel">Cancel</button>
      <button type="button" class="apply" data-crop="apply" disabled>Apply crop</button>
    </div>`;
  const stage = dialog.querySelector('.stage');
  const selection = dialog.querySelector('.selection');
  stage.prepend(source);
  document.body.append(dialog);
  dialog.showModal();

  let start = null;
  let area = null; // values from 0 to 1
  const point = (event) => {
    const box = source.getBoundingClientRect();
    const limit = (n) => Math.max(0, Math.min(1, n));
    return { x: limit((event.clientX - box.left) / box.width), y: limit((event.clientY - box.top) / box.height) };
  };

  stage.addEventListener('pointerdown', (event) => {
    start = point(event);
    stage.setPointerCapture(event.pointerId);
  });
  stage.addEventListener('pointermove', (event) => {
    if (!start) return;
    const end = point(event);
    area = { x: Math.min(start.x, end.x), y: Math.min(start.y, end.y), w: Math.abs(end.x - start.x), h: Math.abs(end.y - start.y) };
    Object.assign(selection.style, { left: `${area.x * 100}%`, top: `${area.y * 100}%`, width: `${area.w * 100}%`, height: `${area.h * 100}%` });
    selection.hidden = false;
    dialog.querySelector('.apply').disabled = area.w * source.width < 10 || area.h * source.height < 10;
  });
  stage.addEventListener('pointerup', () => (start = null));
  stage.addEventListener('pointercancel', () => (start = null));

  async function finish(blob, extra) {
    const bytes = await blob.arrayBuffer();
    URL.revokeObjectURL(file.url);
    save({ bytes, size: blob.size, type: blob.type, url: URL.createObjectURL(blob), rotation: 0, ...extra });
    dialog.close();
  }

  dialog.addEventListener('click', (event) => {
    const action = event.target.dataset.crop;
    if (action === 'cancel') dialog.close();
    if (action === 'reset') {
      finish(new Blob([original.bytes], { type: original.type }), { original: null });
    }
    if (action === 'apply') {
      const output = document.createElement('canvas');
      output.width = Math.round(area.w * source.width);
      output.height = Math.round(area.h * source.height);
      output.getContext('2d').drawImage(source, area.x * source.width, area.y * source.height, output.width, output.height, 0, 0, output.width, output.height);
      output.toBlob((blob) => finish(blob, { original }), file.type, 0.92);
    }
  });
  dialog.addEventListener('close', () => dialog.remove());
}
