import QRCode from 'qrcode';

// Wi-Fi and contact codes need special characters escaped
const wifiEscape = (text) => text.replace(/([\;,:"])/g, '\\$1');
const cardEscape = (text) => text.replace(/([\;,])/g, '\\$1').replace(/\n/g, '\\n');

export function buildText(type, v) {
  if (type === 'Text or link') return v.text.trim();
  if (type === 'Wi-Fi') {
    if (!v.ssid.trim()) return '';
    const open = v.security === 'None';
    return `WIFI:T:${open ? 'nopass' : v.security};S:${wifiEscape(v.ssid)};${open ? '' : `P:${wifiEscape(v.password)};`}${v.hidden ? 'H:true;' : ''};`;
  }
  if (!v.name.trim()) return '';
  return ['BEGIN:VCARD', 'VERSION:3.0', `FN:${cardEscape(v.name)}`, v.phone && `TEL:${cardEscape(v.phone)}`, v.email && `EMAIL:${cardEscape(v.email)}`, v.org && `ORG:${cardEscape(v.org)}`, 'END:VCARD'].filter(Boolean).join('\n');
}

export function createQrGenerator(container, actions, toast) {
  actions.innerHTML = `<button type="button" data-do="clear">Clear</button>`;

  container.innerHTML = `
    <div class="board single">
      <form class="qr-form" onsubmit="return false">
        <div data-type="Text or link"><label class="field">Text or link<textarea name="text" rows="4" placeholder="https://example.com"></textarea></label></div>
        <div data-type="Wi-Fi" hidden>
          <label class="field">Network name<input name="ssid" /></label>
          <label class="field">Security<select name="security"><option>WPA</option><option>WEP</option><option>None</option></select></label>
          <label class="field">Password<input name="password" type="password" autocomplete="off" /></label>
          <label class="toggle">Hidden network<input name="hidden" type="checkbox" /></label>
        </div>
        <div data-type="Contact" hidden>
          <label class="field">Name<input name="name" /></label>
          <label class="field">Phone<input name="phone" type="tel" /></label>
          <label class="field">Email<input name="email" type="email" /></label>
          <label class="field">Organisation<input name="org" /></label>
        </div>
      </form>
      <div class="qr-preview">
        <canvas width="256" height="256" aria-label="QR code preview"></canvas>
        <small class="qr-note" aria-live="polite">Type something to make a QR code.</small>
      </div>
    </div>
    <aside class="settings">
      <h2>Output Settings</h2>
      <label class="field">Type<select class="type"><option>Text or link</option><option>Wi-Fi</option><option>Contact</option></select></label>
      <label class="field">Size<select class="size"><option value="256">256 px</option><option value="512" selected>512 px</option><option value="1024">1024 px</option></select></label>
      <label class="field">Error correction<select class="level"><option value="L">Low</option><option value="M" selected>Medium</option><option value="Q">Quartile</option><option value="H">High</option></select></label>
      <label class="field">Dark colour<input class="dark" type="color" value="#000000" /></label>
      <label class="field">Light colour<input class="light" type="color" value="#ffffff" /></label>
      <button type="button" class="primary" disabled>Download PNG</button>
      <button type="button" class="primary second" data-svg disabled>Download SVG (for printing)</button>
    </aside>`;

  const $ = (selector) => container.querySelector(selector);
  const form = $('.qr-form');
  const canvas = $('canvas');
  const note = $('.qr-note');
  const download = $('.primary');
  const downloadSvg = $('[data-svg]');
  let ready = false;

  async function update() {
    const type = $('.type').value;
    form.querySelectorAll('[data-type]').forEach((part) => (part.hidden = part.dataset.type !== type));
    const values = Object.fromEntries([...new FormData(form)]);
    values.hidden = form.elements.hidden.checked;
    const text = buildText(type, values);

    ready = false;
    download.disabled = true;
    downloadSvg.disabled = true;
    const context = canvas.getContext('2d');
    context.clearRect(0, 0, canvas.width, canvas.height);
    if (!text) {
      note.textContent = type === 'Text or link' ? 'Type something to make a QR code.' : 'Fill in the required field.';
      return;
    }
    try {
      await QRCode.toCanvas(canvas, text, { width: 256, margin: 2, errorCorrectionLevel: $('.level').value, color: { dark: $('.dark').value, light: $('.light').value } });
      const brightness = (hex) => [1, 3, 5].reduce((sum, i, n) => sum + parseInt(hex.slice(i, i + 2), 16) * [0.299, 0.587, 0.114][n], 0);
      const weak = brightness($('.light').value) - brightness($('.dark').value) < 100;
      note.textContent = weak ? 'Dark colour must be much darker than light colour, or phones cannot scan it.' : 'Ready. Test it with your phone before using it.';
      ready = !weak;
      download.disabled = weak;
      downloadSvg.disabled = weak;
    } catch {
      note.textContent = 'Too much text for one QR code. Shorten it or lower error correction.';
    }
  }

  async function save() {
    const size = Number($('.size').value);
    const big = document.createElement('canvas');
    await QRCode.toCanvas(big, buildText($('.type').value, { ...Object.fromEntries([...new FormData(form)]), hidden: form.elements.hidden.checked }), { width: size, margin: 2, errorCorrectionLevel: $('.level').value, color: { dark: $('.dark').value, light: $('.light').value } });
    const link = document.createElement('a');
    link.href = big.toDataURL('image/png');
    link.download = `qr_code_${size}px.png`;
    link.click();
    toast('QR code downloaded.');
  }

  // SVG stays sharp at any size, so it is the best choice for printing
  async function saveSvg() {
    const text = buildText($('.type').value, { ...Object.fromEntries([...new FormData(form)]), hidden: form.elements.hidden.checked });
    const svg = await QRCode.toString(text, { type: 'svg', margin: 2, errorCorrectionLevel: $('.level').value, color: { dark: $('.dark').value, light: $('.light').value } });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml' }));
    link.download = 'qr_code.svg';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
    toast('QR code (SVG) downloaded.');
  }

  container.addEventListener('input', update);
  downloadSvg.addEventListener('click', () => ready && saveSvg());
  download.addEventListener('click', () => ready && save());
  actions.addEventListener('click', () => {
    form.reset();
    update();
  });
  update();
}