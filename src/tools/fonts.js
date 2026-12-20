// Fonts that can write English, Hindi and Marathi into a PDF (Noto Sans and Noto Serif, SIL Open Font Licence).
// They load only when a PDF is exported or previewed.
const FILES = {
  latin: { 400: () => import('@fontsource/noto-sans/files/noto-sans-latin-400-normal.woff?url'), 700: () => import('@fontsource/noto-sans/files/noto-sans-latin-700-normal.woff?url') },
  ext: { 400: () => import('@fontsource/noto-sans/files/noto-sans-latin-ext-400-normal.woff?url'), 700: () => import('@fontsource/noto-sans/files/noto-sans-latin-ext-700-normal.woff?url') },
  deva: { 400: () => import('@fontsource/noto-sans-devanagari/files/noto-sans-devanagari-devanagari-400-normal.woff?url'), 700: () => import('@fontsource/noto-sans-devanagari/files/noto-sans-devanagari-devanagari-700-normal.woff?url') },
  slatin: { 400: () => import('@fontsource/noto-serif/files/noto-serif-latin-400-normal.woff?url'), 700: () => import('@fontsource/noto-serif/files/noto-serif-latin-700-normal.woff?url') },
};
// Which fonts to try for a character, in order. Serif falls back to the sans fonts for letters it does not have.
const ORDER = { sans: ['latin', 'deva', 'ext'], serif: ['slatin', 'latin', 'deva', 'ext'] };
const STACKS = {
  sans: 'TBNoto, "Noto Sans", Arial, sans-serif',
  serif: 'TBNotoSerif, TBNoto, "Noto Serif", Georgia, serif',
};
export const fontStack = (family) => STACKS[family] || STACKS.sans;

const LATIN_RANGE = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122,U+2191,U+2193,U+2212,U+2215,U+FEFF,U+FFFD';
const DEVA_RANGE = 'U+0900-097F,U+1CD0-1CF9,U+200C-200D,U+20B9,U+25CC,U+A8E0-A8FF';
const EXT_RANGE = 'U+0100-02AF,U+1E00-1EFF,U+2020,U+20A0-20AB,U+20AD-20C0,U+2113,U+2C60-2C7F,U+A720-A7FF';
const PREVIEW = [['latin', 'TBNoto', LATIN_RANGE], ['deva', 'TBNoto', DEVA_RANGE], ['ext', 'TBNoto', EXT_RANGE], ['slatin', 'TBNotoSerif', LATIN_RANGE]];

const urls = {};
async function urlOf(kind, weight) {
  urls[`${kind}${weight}`] ||= (await FILES[kind][weight]()).default;
  return urls[`${kind}${weight}`];
}

// Makes the same fonts available to the page, so the on-screen preview matches the PDF
let faces;
export function loadPreviewFonts() {
  faces ||= (async () => {
    const list = [];
    for (const weight of [400, 700]) {
      for (const [kind, family, range] of PREVIEW) {
        const face = new FontFace(family, `url(${await urlOf(kind, weight)})`, { weight: String(weight), unicodeRange: range });
        list.push(face.load().then(() => document.fonts.add(face)).catch(() => {}));
      }
    }
    await Promise.all(list);
  })();
  return faces;
}

// Embeds the fonts in a pdf-lib document and returns helpers that write mixed-script text
export async function embedFonts(pdfDoc, { rgb, degrees }) {
  await import('regenerator-runtime/runtime.js'); // fontkit expects this global
  const fontkit = (await import('@pdf-lib/fontkit')).default;
  pdfDoc.registerFontkit(fontkit);
  const cache = {};
  async function font(kind, weight) {
    const key = `${kind}${weight}`;
    if (!cache[key]) {
      const bytes = await (await fetch(await urlOf(kind, weight))).arrayBuffer();
      const embedded = await pdfDoc.embedFont(new Uint8Array(bytes), { subset: true });
      cache[key] = { embedded, chars: new Set(embedded.getCharacterSet()) };
    }
    return cache[key];
  }
  const loaded = {};
  async function prepare(weight, family) {
    const key = `${family}${weight}`;
    loaded[key] ||= await Promise.all(ORDER[family].map((kind) => font(kind, weight)));
    return loaded[key];
  }

  // Splits text into runs that each use one font
  async function runs(text, bold, family) {
    const fonts = await prepare(bold ? 700 : 400, ORDER[family] ? family : 'sans');
    const out = [];
    for (const ch of text) {
      const code = ch.codePointAt(0);
      let pick = fonts.find((f) => f.chars.has(code));
      let letter = ch;
      if (!pick) {
        pick = fonts[0];
        letter = '?';
      }
      const last = out[out.length - 1];
      if (last && last.font === pick) last.text += letter;
      else out.push({ font: pick, text: letter });
    }
    return out;
  }

  const widthOf = async (text, size, bold, family = 'sans') => (await runs(text, bold, family)).reduce((sum, r) => sum + r.font.embedded.widthOfTextAtSize(r.text, size), 0);

  // Writes one line. (x, y) is the start of the baseline, rotate is in degrees
  async function drawLine(page, text, { x, y, size, color = [0, 0, 0], bold = false, rotate = 0, opacity = 1, family = 'sans' }) {
    const angle = (rotate * Math.PI) / 180;
    let dx = 0;
    for (const run of await runs(text, bold, family)) {
      page.drawText(run.text, { x: x + dx * Math.cos(angle), y: y + dx * Math.sin(angle), size, font: run.font.embedded, color: rgb(...color), rotate: degrees(rotate), opacity });
      dx += run.font.embedded.widthOfTextAtSize(run.text, size);
    }
  }
  return { drawLine, widthOf };
}