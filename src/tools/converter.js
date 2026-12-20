// Document converter. Everything runs in the browser, so files are never uploaded.
// Libraries (all free licences): pdf.js, pdf-lib, mammoth, docx, exceljs, fflate. They load only when a conversion needs them.
const MAX_BYTES = 10 * 1024 * 1024;
const A4 = [595.28, 841.89];

// What each kind of file can be turned into
const TARGETS = {
  pdf: [['png', 'Images (PNG)'], ['jpg', 'Images (JPG)'], ['txt', 'Text (.txt)'], ['docx', 'Word (.docx), text only'], ['html', 'Web page (.html)']],
  docx: [['pdf', 'PDF'], ['txt', 'Text (.txt)'], ['html', 'Web page (.html)']],
  xlsx: [['pdf', 'PDF'], ['csv', 'CSV'], ['json', 'JSON'], ['html', 'Web page (.html)']],
  csv: [['xlsx', 'Excel (.xlsx)'], ['json', 'JSON'], ['html', 'Web page (.html)']],
  txt: [['pdf', 'PDF'], ['docx', 'Word (.docx)'], ['html', 'Web page (.html)']],
  image: [['pdf', 'PDF'], ['png', 'PNG'], ['jpg', 'JPG'], ['webp', 'WEBP']],
};
const NOTES = {
  'pdf>png': 'Each page becomes a picture. Several pages are packed in one ZIP file.',
  'pdf>jpg': 'Each page becomes a picture. Several pages are packed in one ZIP file.',
  'pdf>txt': 'Works for PDFs with real text. A scanned PDF has no text. Use the OCR Scanner for that.',
  'pdf>html': 'A web page with headings and paragraphs guessed from the page. Pictures and the exact layout are not kept.',
  'pdf>docx': 'Text only, with headings and paragraphs guessed from the page. Pictures and the exact layout are not kept.',
  'docx>pdf': 'Keeps headings, bold and italic, lists, tables and pictures in a simple layout. Fonts and exact spacing will differ from Word. Hindi and other non-English letters are not supported in this output.',
  'docx>txt': 'Plain text of the document.',
  'docx>html': 'A web page with the same headings, lists, tables and pictures.',
  'xlsx>pdf': 'Every sheet becomes a table in a PDF. Very wide sheets can be cut at the page edge. Hindi and other non-English letters are not supported in this output.',
  'xlsx>csv': 'One file per sheet. Several sheets are packed in one ZIP file.',
  'xlsx>json': 'If the first row holds column names, every row becomes an object.',
  'xlsx>html': 'Every sheet becomes a table on one web page.',
  'csv>xlsx': 'Numbers become numbers. Values like 00123 stay as text, so nothing is lost.',
  'csv>json': 'If the first row holds column names, every row becomes an object.',
  'csv>html': 'A web page with a table.',
  'txt>pdf': 'Plain text on A4 pages. Hindi and other non-English letters are not supported in this output.',
  'txt>html': 'A web page where every paragraph is kept.',
  'txt>docx': 'Every line becomes a paragraph.',
  'image>pdf': 'One picture on one A4 page.',
  'image>png': 'Lossless. Transparent areas stay transparent.',
  'image>jpg': 'Smaller files. Transparent areas become white.',
  'image>webp': 'Small modern format. Transparent areas stay transparent.',
};


// The plain-language guide shown on the page: what you start with, what you can get, and what to expect
const GUIDE = [
  ['PDF', 'Pictures (PNG/JPG), Text, Word, Web page', 'Use it to get pages as pictures, or to copy the words out of a PDF.', 'Word and Text keep only the words. Pictures and exact layout are lost. A scanned PDF has no words, so use the OCR Scanner.'],
  ['Word (.docx)', 'PDF, Text, Web page', 'Use it to share a document that nobody can accidentally change.', 'Fonts and spacing will look a little different from Word. Hindi/Urdu letters turn into "?" in the PDF.'],
  ['Excel (.xlsx)', 'PDF, CSV, JSON, Web page', 'Use it to print a sheet, or to move data into another program.', 'Every sheet is kept. Formulas show their last saved result.'],
  ['CSV', 'Excel, JSON, Web page', 'Use it to open plain data in Excel with real numbers.', 'Codes like 00123 stay as text, so the zeros are not lost.'],
  ['Text (.txt)', 'PDF, Word, Web page', 'Use it to turn simple notes into a proper document.', 'Hindi/Urdu letters turn into "?" in the PDF.'],
  ['Picture (PNG/JPG/WEBP)', 'PDF, or another picture type', 'Use it to put a photo in a PDF, or to make a file smaller (JPG/WEBP).', 'JPG has no transparency, so see-through areas become white.'],
];

const extensionOf = (name) => (name.match(/\.([^.]+)$/)?.[1] || '').toLowerCase();
const baseOf = (name) => name.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'document';
export function kindOf(file) {
  const ext = extensionOf(file.name);
  if (ext === 'pdf') return 'pdf';
  if (ext === 'docx') return 'docx';
  if (ext === 'xlsx') return 'xlsx';
  if (ext === 'csv') return 'csv';
  if (ext === 'txt') return 'txt';
  if (['png', 'jpg', 'jpeg', 'webp'].includes(ext)) return 'image';
  return null;
}

// ---------- small helpers ----------
let pdfjsPromise;
function loadPdfjs() {
  pdfjsPromise ||= (async () => {
    const [library, worker] = await Promise.all([import('pdfjs-dist'), import('pdfjs-dist/build/pdf.worker.min.mjs?url')]);
    library.GlobalWorkerOptions.workerSrc = worker.default;
    return library;
  })();
  return pdfjsPromise;
}
const openPdf = async (bytes) => (await loadPdfjs()).getDocument({ data: new Uint8Array(bytes.slice(0)) }).promise;
const textBlob = (text, type, bom = false) => new Blob([bom ? '﻿' + text : text], { type: `${type};charset=utf-8` });
const escapeHtml = (text) => String(text).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const canvasBlob = (canvas, type) => new Promise((resolve) => canvas.toBlob(resolve, type, 0.92));

// ---------- CSV ----------
export function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  const source = text.replace(/^﻿/, '');
  for (let i = 0; i < source.length; i++) {
    const ch = source[i];
    if (quoted) {
      if (ch === '"' && source[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') { row.push(cell); cell = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && source[i + 1] === '\n') i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows;
}
export function toCsv(rows) {
  const quote = (v) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  return rows.map((r) => r.map((v) => quote(v == null ? '' : String(v))).join(',')).join('\r\n');
}
// A cell that looks like a plain number becomes a number. Codes like 00123 or long ids stay text.
export function guessCell(value) {
  return /^-?(0|[1-9]\d{0,14})(\.\d+)?$/.test(value) ? Number(value) : value;
}
// A column becomes numbers only when every value in it is a plain number (the header row is left alone)
export function typedRows(rows) {
  const width = Math.max(0, ...rows.map((r) => r.length));
  const numeric = [];
  for (let c = 0; c < width; c++) {
    const cells = rows.map((r) => r[c] ?? '').filter((v) => v !== '');
    const data = cells.length && typeof guessCell(cells[0]) !== 'number' ? cells.slice(1) : cells;
    numeric[c] = data.length > 0 && data.every((v) => typeof guessCell(v) === 'number');
  }
  return rows.map((r, i) => r.map((v, c) => {
    if (v === '') return null;
    return numeric[c] && !(i === 0 && typeof guessCell(v) !== 'number') ? guessCell(v) : v;
  }));
}
// Rows to JSON: objects when the first row is a proper header, otherwise lists
export function rowsToJson(rows) {
  const header = rows[0] || [];
  const proper = header.length > 0 && header.every((h) => typeof h === 'string' && h.trim()) && new Set(header).size === header.length;
  if (!proper) return rows;
  return rows.slice(1).map((r) => {
    const row = Object.fromEntries(header.map((h, i) => [h, r[i] ?? null]));
    for (let i = header.length; i < r.length; i++) row[`column_${i + 1}`] = r[i] ?? null;
    return row;
  });
}
const tableHtml = (rows) => `<table>\n${rows.map((r) => `<tr>${r.map((v) => `<td>${escapeHtml(v ?? '')}</td>`).join('')}</tr>`).join('\n')}\n</table>`;
const safeLinks = (html) => html.replace(/href="([^"]*)"/gi, (m, url) => (/^\s*(https?:|mailto:|#)/i.test(url) ? m : 'href="#"'));
const pageHtml = (title, body) => `<!doctype html>\n<html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="script-src 'none'; object-src 'none'"><title>${escapeHtml(title)}</title>\n<style>body{font-family:Arial,sans-serif;max-width:900px;margin:24px auto;padding:0 16px;line-height:1.5}table{border-collapse:collapse;margin:12px 0}td,th{border:1px solid #999;padding:4px 8px}img{max-width:100%}</style></head>\n<body>\n${safeLinks(body)}\n</body></html>`;

// ---------- Excel ----------
function cellValue(cell) {
  let v = cell.value;
  if (v && typeof v === 'object' && !(v instanceof Date)) {
    if ('result' in v) v = v.result;
    else if (Array.isArray(v.richText)) v = v.richText.map((t) => t.text).join('');
    else if ('text' in v) v = v.text;
    else if ('error' in v) v = v.error;
    else v = cell.text;
  }
  if (v instanceof Date) return v.getUTCHours() || v.getUTCMinutes() ? v.toISOString().slice(0, 16).replace('T', ' ') : v.toISOString().slice(0, 10);
  return v ?? '';
}
async function readWorkbook(bytes) {
  const exceljs = await import('exceljs');
  const ExcelJS = exceljs.default || exceljs;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(bytes);
  return workbook.worksheets.map((sheet) => {
    const rows = [];
    for (let r = 1; r <= sheet.rowCount; r++) {
      const row = sheet.getRow(r);
      const cells = [];
      for (let c = 1; c <= sheet.columnCount; c++) cells.push(cellValue(row.getCell(c)));
      rows.push(cells);
    }
    while (rows.length && rows[rows.length - 1].every((v) => v === '')) rows.pop();
    return { name: sheet.name, rows };
  });
}

// ---------- PDF text with positions ----------
// Lines of text for every page: { text, size, y }
async function pdfLines(doc) {
  const pages = [];
  for (let n = 1; n <= doc.numPages; n++) {
    const page = await doc.getPage(n);
    const content = await page.getTextContent();
    const items = content.items
      .filter((it) => it.str !== undefined && it.str.length)
      .map((it) => ({ str: it.str, x: it.transform[4], y: it.transform[5], size: Math.abs(it.transform[3]) || it.height || 10, width: it.width }));
    items.sort((a, b) => b.y - a.y || a.x - b.x);
    const lines = [];
    for (const item of items) {
      const line = lines[lines.length - 1];
      if (line && Math.abs(item.y - line.y) <= Math.max(2, line.size * 0.5)) line.items.push(item);
      else lines.push({ y: item.y, size: item.size, items: [item] });
    }
    pages.push(lines.map((line) => {
      line.items.sort((a, b) => a.x - b.x);
      let text = '';
      let end = null;
      for (const it of line.items) {
        if (end !== null && it.x - end > it.size * 0.15 && !/\s$/.test(text) && !/^\s/.test(it.str)) text += ' ';
        text += it.str;
        end = it.x + it.width;
      }
      return { text: text.trim(), size: Math.max(...line.items.map((i) => i.size)), y: line.y };
    }).filter((l) => l.text));
    page.cleanup();
  }
  return pages;
}
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted.length ? sorted[Math.floor(sorted.length / 2)] : 0;
};

// Lines of one page grouped into paragraphs; big text becomes a heading
export function groupParagraphs(lines, bodySize) {
  const gaps = [];
  for (let i = 1; i < lines.length; i++) gaps.push(lines[i - 1].y - lines[i].y);
  const normalGap = median(gaps.filter((g) => g > 0)) || bodySize * 1.3;
  const paragraphs = [];
  lines.forEach((line, i) => {
    const heading = line.size >= bodySize * 1.2;
    const last = paragraphs[paragraphs.length - 1];
    const gap = i ? lines[i - 1].y - line.y : 0;
    if (last && !heading && !last.heading && gap <= normalGap * 1.5) last.text += ' ' + line.text;
    else paragraphs.push({ text: line.text, heading, size: line.size });
  });
  return paragraphs;
}

// ---------- A simple PDF writer for Word and text files ----------
async function createWriter() {
  const { PDFDocument, StandardFonts, rgb } = await import('pdf-lib');
  const doc = await PDFDocument.create();
  const fonts = {
    r: await doc.embedFont(StandardFonts.Helvetica),
    b: await doc.embedFont(StandardFonts.HelveticaBold),
    i: await doc.embedFont(StandardFonts.HelveticaOblique),
    bi: await doc.embedFont(StandardFonts.HelveticaBoldOblique),
  };
  const [W, H] = A4;
  const M = 56;
  let page;
  let y;
  let lost = 0;
  const newPage = () => {
    page = doc.addPage(A4);
    y = H - M;
  };
  const need = (height) => { if (!page || y - height < M) newPage(); };
  const supported = new Map();
  const SWAPS = { '\u20b9': 'Rs.', '\u2192': '->', '\u2190': '<-', '\u2265': '>=', '\u2264': '<=', '\u2212': '-', '\u2713': 'v' };
  const clean = (text) => {
    let out = '';
    for (const ch of text.replace(/\t/g, '    ').replace(/[\u200b\r]/g, '').replace(/[\u20b9\u2192\u2190\u2265\u2264\u2212\u2713]/g, (c) => SWAPS[c])) {
      if (!supported.has(ch)) {
        try { fonts.r.encodeText(ch); supported.set(ch, true); } catch { supported.set(ch, false); }
      }
      if (supported.get(ch)) out += ch;
      else { out += '?'; lost++; }
    }
    return out;
  };
  const pick = (run, forceBold) => fonts[(run.bold || forceBold ? 'b' : '') + (run.italic ? 'i' : '') || 'r'];

  // Break runs into lines that fit the width
  function layoutLines(runs, size, width, forceBold) {
    const lines = [];
    let current = [];
    let used = 0;
    const flush = () => {
      while (current.length && current[current.length - 1].space) current.pop();
      lines.push(current);
      current = [];
      used = 0;
    };
    for (const run of runs) {
      if (run.br) { flush(); continue; }
      const font = pick(run, forceBold);
      for (const part of clean(run.text).split(/(\s+)/)) {
        if (!part) continue;
        const space = /^\s+$/.test(part);
        const w = font.widthOfTextAtSize(part, size);
        if (space) { if (current.length) { current.push({ text: ' ', font, space, w: font.widthOfTextAtSize(' ', size) }); used += font.widthOfTextAtSize(' ', size); } continue; }
        if (used + w > width && current.some((t) => !t.space)) flush();
        if (w > width) { // a very long word is cut into pieces
          let piece = '';
          for (const ch of part) {
            if (font.widthOfTextAtSize(piece + ch, size) > width) { current.push({ text: piece, font, w: font.widthOfTextAtSize(piece, size) }); flush(); piece = ''; }
            piece += ch;
          }
          current.push({ text: piece, font, w: font.widthOfTextAtSize(piece, size) });
          used += font.widthOfTextAtSize(piece, size);
          continue;
        }
        current.push({ text: part, font, w });
        used += w;
      }
    }
    if (current.length || !lines.length) flush();
    return lines;
  }

  // Neighbouring pieces in the same font are written together, so copy and search work
  function drawLine(target, line, x, y, size) {
    let piece = null;
    const write = () => { if (piece && piece.text.trim()) target.drawText(piece.text, { x: piece.x, y, size, font: piece.font, color: rgb(0.1, 0.1, 0.12) }); };
    for (const token of line) {
      if (piece && piece.font === token.font) piece.text += token.text;
      else { write(); piece = { text: token.text, font: token.font, x }; }
      x += token.w;
    }
    write();
  }

  function paragraph(runs, { size = 11, indent = 0, bullet = '', gap = 6, bold = false } = {}) {
    const lineHeight = size * 1.35;
    const lines = layoutLines(runs, size, W - 2 * M - indent, bold);
    lines.forEach((line, n) => {
      need(lineHeight);
      y -= lineHeight;
      if (n === 0 && bullet) page.drawText(clean(bullet), { x: M + indent - 16, y, size, font: fonts.r });
      drawLine(page, line, M + indent, y, size);
    });
    y -= gap;
  }

  async function picture(bytes, mime) {
    const image = mime === 'image/png' ? await doc.embedPng(bytes) : await doc.embedJpg(bytes);
    const scale = Math.min(1, (W - 2 * M) / image.width, (H - 2 * M) / image.height);
    const w = image.width * scale;
    const h = image.height * scale;
    need(h);
    y -= h;
    page.drawImage(image, { x: M, y, width: w, height: h });
    y -= 8;
  }

  function table(rows, size = 10) {
    const columns = Math.max(...rows.map((r) => r.length), 1);
    const colWidth = (W - 2 * M) / columns;
    for (const row of rows) {
      const cells = row.map((cell) => layoutLines(cell, size, colWidth - 8, cell.header));
      const lineCount = Math.max(1, ...cells.map((c) => c.length));
      const height = lineCount * size * 1.3 + 8;
      need(height);
      row.forEach((_, c) => {
        const x = M + c * colWidth;
        page.drawRectangle({ x, y: y - height, width: colWidth, height, borderColor: rgb(0.55, 0.55, 0.55), borderWidth: 0.6 });
        let ty = y - 4 - size;
        for (const line of cells[c]) {
          drawLine(page, line, x + 4, ty, size);
          ty -= size * 1.3;
        }
      });
      y -= height;
    }
    y -= 8;
  }

  return { doc, paragraph, picture, table, need, newPage, lost: () => lost, skip: (h) => { y -= h; } };
}

// Turn the HTML that mammoth makes into pages
async function htmlToPdf(html) {
  const writer = await createWriter();
  const tree = new DOMParser().parseFromString(html, 'text/html').body;

  const inline = (node, style = {}, out = [], pictures = []) => {
    for (const child of node.childNodes) {
      if (child.nodeType === 3) out.push({ text: child.textContent, ...style });
      else if (child.nodeType === 1) {
        const tag = child.tagName.toLowerCase();
        if (tag === 'br') out.push({ br: true });
        else if (tag === 'img') pictures.push(child.getAttribute('src') || '');
        else inline(child, { ...style, bold: style.bold || tag === 'strong' || tag === 'b', italic: style.italic || tag === 'em' || tag === 'i' }, out, pictures);
      }
    }
    return { runs: out, pictures };
  };
  const drawPictures = async (sources) => {
    for (const src of sources) {
      const match = src.match(/^data:(image\/(?:png|jpeg));base64,(.+)$/);
      if (!match) continue;
      try {
        await writer.picture(Uint8Array.from(atob(match[2]), (c) => c.charCodeAt(0)), match[1]);
      } catch { /* a picture that cannot be read is skipped */ }
    }
  };
  const HEADING = { h1: 22, h2: 18, h3: 15, h4: 13, h5: 12, h6: 11 };

  async function block(node, level = 0) {
    for (const el of node.children) {
      const tag = el.tagName.toLowerCase();
      if (HEADING[tag]) {
        const { runs, pictures } = inline(el);
        writer.skip(6);
        writer.paragraph(runs, { size: HEADING[tag], bold: true, gap: 6 });
        await drawPictures(pictures);
      } else if (tag === 'p') {
        const { runs, pictures } = inline(el);
        if (runs.some((r) => r.br || (r.text || '').trim())) writer.paragraph(runs);
        await drawPictures(pictures);
      } else if (tag === 'ul' || tag === 'ol') {
        let n = 0;
        for (const li of el.children) {
          if (li.tagName.toLowerCase() !== 'li') continue;
          n++;
          const own = document.createElement('div');
          for (const c of li.childNodes) if (!(c.nodeType === 1 && /^(ul|ol)$/i.test(c.tagName))) own.append(c.cloneNode(true));
          const { runs, pictures } = inline(own);
          writer.paragraph(runs, { indent: 22 + level * 18, bullet: tag === 'ol' ? `${n}.` : '•', gap: 3 });
          await drawPictures(pictures);
          for (const c of li.children) if (/^(ul|ol)$/i.test(c.tagName)) await block({ children: [c] }, level + 1);
        }
        writer.skip(4);
      } else if (tag === 'table') {
        const rows = [...el.querySelectorAll('tr')].map((tr) => [...tr.children].map((td) => {
          const runs = inline(td).runs;
          runs.header = td.tagName.toLowerCase() === 'th';
          return runs;
        }));
        if (rows.length) writer.table(rows);
      } else if (tag === 'img') {
        await drawPictures([el.getAttribute('src') || '']);
      } else {
        await block(el, level);
      }
    }
  }
  await block(tree);
  if (!writer.doc.getPageCount()) writer.newPage();
  return { blob: new Blob([await writer.doc.save()], { type: 'application/pdf' }), lost: writer.lost() };
}

async function textToPdf(text) {
  const writer = await createWriter();
  for (const line of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (!line.trim()) writer.skip(8);
    else writer.paragraph([{ text: line }], { gap: 2 });
  }
  if (!writer.doc.getPageCount()) writer.newPage();
  return { blob: new Blob([await writer.doc.save()], { type: 'application/pdf' }), lost: writer.lost() };
}

async function textToDocx(paragraphs) {
  const { Document, Packer, Paragraph, TextRun, HeadingLevel } = await import('docx');
  const children = paragraphs.map((p) => {
    if (p.heading) return new Paragraph({ heading: p.level || HeadingLevel.HEADING_2, children: [new TextRun(p.text)], pageBreakBefore: p.pageBreak });
    return new Paragraph({ children: [new TextRun(p.text)], pageBreakBefore: p.pageBreak });
  });
  return Packer.toBlob(new Document({ sections: [{ children: children.length ? children : [new Paragraph('')] }] }));
}

// ---------- the conversions ----------
async function convert(file, kind, target, options) {
  const bytes = await file.arrayBuffer();
  const base = baseOf(file.name);

  if (kind === 'pdf') {
    const doc = await openPdf(bytes);
    if (target === 'png' || target === 'jpg') {
      const scale = options.dpi / 72;
      const files = [];
      for (let n = 1; n <= doc.numPages; n++) {
        const page = await doc.getPage(n);
        const base1 = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: Math.min(scale, 4200 / Math.max(base1.width, base1.height)) });
        const canvas = document.createElement('canvas');
        canvas.width = Math.round(viewport.width);
        canvas.height = Math.round(viewport.height);
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        await page.render({ canvas, viewport }).promise;
        files.push({ name: `${base}_page${n}.${target}`, blob: await canvasBlob(canvas, target === 'png' ? 'image/png' : 'image/jpeg') });
        page.cleanup();
      }
      return { files };
    }
    const pages = await pdfLines(doc);
    if (!pages.some((lines) => lines.length)) throw new Error('no-text');
    if (target === 'txt') {
      const text = pages.map((lines) => groupParagraphs(lines, median(lines.map((l) => l.size)) || 10).map((p) => p.text).join('\n\n')).join('\n\n');
      return { files: [{ name: `${base}.txt`, blob: textBlob(text, 'text/plain', true) }] };
    }
    if (target === 'html') {
      const body = pages.map((lines, index) => {
        const bodySize = median(lines.map((l) => l.size)) || 10;
        const parts = groupParagraphs(lines, bodySize).map((p) => {
          const ratio = p.size / bodySize;
          const tag = ratio >= 1.7 ? 'h1' : ratio >= 1.4 ? 'h2' : ratio >= 1.15 && p.heading ? 'h3' : 'p';
          return `<${tag}>${escapeHtml(p.text)}</${tag}>`;
        });
        return (index > 0 ? '<hr>\n' : '') + parts.join('\n');
      }).join('\n');
      return { files: [{ name: `${base}.html`, blob: textBlob(pageHtml(base, body), 'text/html') }] };
    }
    if (target === 'docx') {
      const all = [];
      pages.forEach((lines, index) => {
        const body = median(lines.map((l) => l.size)) || 10;
        groupParagraphs(lines, body).forEach((p, i) => {
          const ratio = p.size / body;
          all.push({ text: p.text, heading: p.heading, level: ratio >= 1.7 ? 'Heading1' : ratio >= 1.4 ? 'Heading2' : 'Heading3', pageBreak: index > 0 && i === 0 });
        });
      });
      const { HeadingLevel } = await import('docx');
      all.forEach((p) => { p.level = HeadingLevel[p.level.replace('Heading', 'HEADING_')]; });
      return { files: [{ name: `${base}.docx`, blob: await textToDocx(all) }] };
    }
  }

  if (kind === 'docx') {
    const mammothModule = await import('mammoth');
    const mammoth = mammothModule.default || mammothModule;
    if (target === 'txt') return { files: [{ name: `${base}.txt`, blob: textBlob((await mammoth.extractRawText({ arrayBuffer: bytes })).value, 'text/plain', true) }] };
    const html = (await mammoth.convertToHtml({ arrayBuffer: bytes })).value;
    if (target === 'html') return { files: [{ name: `${base}.html`, blob: textBlob(pageHtml(base, html), 'text/html') }] };
    const { blob, lost } = await htmlToPdf(html);
    return { files: [{ name: `${base}.pdf`, blob }], warning: lost ? `${lost} characters that PDF output cannot show (like Hindi letters) were replaced with "?".` : '' };
  }

  if (kind === 'xlsx' || kind === 'csv') {
    const sheets = kind === 'xlsx'
      ? await readWorkbook(bytes)
      : [{ name: 'Sheet1', rows: parseCsv(new TextDecoder().decode(bytes)) }];
    if (!sheets.length) throw new Error('empty');
    if (target === 'csv') {
      const used = new Set();
      const files = sheets.map((s, i) => {
        let name = sheets.length > 1 ? `${base}_${s.name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || `sheet${i + 1}`}` : base;
        while (used.has(name.toLowerCase())) name += `_${i + 1}`;
        used.add(name.toLowerCase());
        return { name: `${name}.csv`, blob: textBlob(toCsv(s.rows), 'text/csv', true) };
      });
      return { files };
    }
    if (target === 'json') {
      const typed = (s) => (kind === 'csv' ? typedRows(s.rows) : s.rows.map((r) => r.map((v) => (v === '' ? null : v))));
      const data = sheets.length === 1 ? rowsToJson(typed(sheets[0])) : Object.fromEntries(sheets.map((s) => [s.name, rowsToJson(typed(s))]));
      return { files: [{ name: `${base}.json`, blob: textBlob(JSON.stringify(data, null, 2), 'application/json') }] };
    }
    if (target === 'pdf') {
      const html = sheets.map((s) => (sheets.length > 1 ? `<h2>${escapeHtml(s.name)}</h2>` : '') + tableHtml(s.rows)).join('\n');
      const { blob, lost } = await htmlToPdf(html);
      return { files: [{ name: `${base}.pdf`, blob }], warning: lost ? `${lost} characters that PDF output cannot show (like Hindi letters) were replaced with "?".` : '' };
    }
    if (target === 'html') {
      const body = sheets.map((s) => (sheets.length > 1 ? `<h2>${escapeHtml(s.name)}</h2>\n` : '') + tableHtml(s.rows)).join('\n');
      return { files: [{ name: `${base}.html`, blob: textBlob(pageHtml(base, body), 'text/html') }] };
    }
    if (target === 'xlsx') {
      const exceljs = await import('exceljs');
      const ExcelJS = exceljs.default || exceljs;
      const workbook = new ExcelJS.Workbook();
      workbook.addWorksheet('Sheet1').addRows(typedRows(sheets[0].rows));
      return { files: [{ name: `${base}.xlsx`, blob: new Blob([await workbook.xlsx.writeBuffer()], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }) }] };
    }
  }

  if (kind === 'txt') {
    const text = new TextDecoder().decode(bytes).replace(/^﻿/, '');
    if (target === 'pdf') {
      const { blob, lost } = await textToPdf(text);
      return { files: [{ name: `${base}.pdf`, blob }], warning: lost ? `${lost} characters that PDF output cannot show (like Hindi letters) were replaced with "?".` : '' };
    }
    if (target === 'html') {
      const body = text.replace(/\r\n?/g, '\n').split(/\n{2,}/).filter((t) => t.trim()).map((t) => `<p>${escapeHtml(t.trim()).replace(/\n/g, '<br>')}</p>`).join('\n');
      return { files: [{ name: `${base}.html`, blob: textBlob(pageHtml(base, body), 'text/html') }] };
    }
    if (target === 'docx') {
      return { files: [{ name: `${base}.docx`, blob: await textToDocx(text.replace(/\r\n?/g, '\n').split('\n').map((line) => ({ text: line }))) }] };
    }
  }

  if (kind === 'image') {
    const bitmap = await createImageBitmap(file);
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const ctx = canvas.getContext('2d');
    if (target === 'jpg' || target === 'pdf') {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
    ctx.drawImage(bitmap, 0, 0);
    bitmap.close?.();
    if (target === 'png' || target === 'jpg' || target === 'webp') {
      const type = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' }[target];
      const blob = await canvasBlob(canvas, type);
      if (!blob || blob.type !== type) throw new Error('unsupported');
      return { files: [{ name: `${base}.${target}`, blob }] };
    }
    const { PDFDocument } = await import('pdf-lib');
    const doc = await PDFDocument.create();
    const image = await doc.embedPng(new Uint8Array(await (await canvasBlob(canvas, 'image/png')).arrayBuffer()));
    const page = doc.addPage(A4);
    const scale = Math.min((A4[0] - 40) / image.width, (A4[1] - 40) / image.height, 1);
    page.drawImage(image, { x: (A4[0] - image.width * scale) / 2, y: (A4[1] - image.height * scale) / 2, width: image.width * scale, height: image.height * scale });
    return { files: [{ name: `${base}.pdf`, blob: new Blob([await doc.save()], { type: 'application/pdf' }) }] };
  }
  throw new Error('unsupported');
}

// ---------- the screen ----------
export function createDocumentConverter(container, actions, toast) {
  actions.innerHTML = `<button type="button" data-do="choose">Choose file</button><button type="button" data-do="clear" disabled>Clear</button>`;
  container.innerHTML = `
    <div class="board single">
      <button type="button" class="drop">Drop a file here, or click to choose<small>PDF, Word (.docx), Excel (.xlsx), CSV, text or PNG/JPG/WEBP, up to 10 MB</small></button>
      <div class="conv-stage" hidden>
        <div class="conv-file"><strong class="conv-name"></strong><small class="muted conv-info"></small></div>
        <p class="muted conv-note"></p>
        <div class="conv-result" hidden aria-live="polite">
          <span class="conv-done"></span>
          <p class="muted conv-warning" hidden></p>
          <button type="button" class="primary" data-do="download"></button>
        </div>
      </div>
      <section class="conv-guide" aria-label="How the converter works">
        <h3>How it works</h3>
        <ol class="conv-steps">
          <li><b>Choose</b> a file. Drop it here or press Choose file.</li>
          <li><b>Pick</b> what you want in "Convert to". Only choices that work for your file are shown.</li>
          <li><b>Press Convert</b>, then <b>Download</b>. Nothing is uploaded, it all happens on your device.</li>
        </ol>
        <h3>What can become what</h3>
        <div class="conv-table" role="table">
          ${GUIDE.map(([from, to, when, note]) => `<div class="conv-row" role="row"><strong>${from}</strong><span class="conv-to">to ${to}</span><span>${when}</span><small class="muted">${note}</small></div>`).join('')}
        </div>
        <p class="muted">Not supported: old .doc, .xls and PowerPoint files (save them as .docx or .xlsx first) and files over 10 MB.</p>
      </section>
    </div>
    <aside class="settings">
      <h2>Convert</h2>
      <label class="field">Convert to<select class="target" disabled></select></label>
      <label class="field dpi" hidden>Picture quality<select class="dpi-select"><option value="100">Small (100 DPI)</option><option value="150" selected>Normal (150 DPI)</option><option value="220">Sharp (220 DPI)</option></select></label>
      <button type="button" class="primary" data-do="convert" disabled>Convert</button>
      <p class="muted">Files are converted on this device and never uploaded. Old Word (.doc), Excel (.xls) and PowerPoint files are not supported. Save them as .docx or .xlsx first.</p>
    </aside>
    <input type="file" accept=".pdf,.docx,.xlsx,.csv,.txt,.png,.jpg,.jpeg,.webp" hidden />`;

  const $ = (selector) => container.querySelector(selector);
  const input = $('input[type=file]');
  let current = null; // { file, kind }
  let output = null; // { name, blob }
  let busy = false;

  const noteKey = () => `${current.kind}>${$('.target').value}`;
  function refresh() {
    $('.dpi').hidden = !current || !['png', 'jpg'].includes($('.target').value);
    $('.conv-note').textContent = current ? NOTES[noteKey()] || '' : '';
    $('[data-do=convert]').disabled = !current || busy;
    $('.target').disabled = !current || busy;
  }

  function open(file) {
    if (busy) return toast('Please wait. The current file is still converting.');
    const kind = kindOf(file);
    if (!kind) {
      const ext = extensionOf(file.name);
      return toast(['doc', 'xls', 'ppt', 'pptx'].includes(ext) ? `.${ext} files are not supported. Save as ${ext.startsWith('x') ? '.xlsx' : '.docx'} first.` : 'This file type is not supported.');
    }
    if (file.size > MAX_BYTES) return toast('This file is larger than 10 MB.');
    current = { file, kind };
    output = null;
    $('.drop').hidden = true;
    $('.conv-stage').hidden = false;
    $('.conv-result').hidden = true;
    $('.conv-name').textContent = file.name;
    $('.conv-info').textContent = `${(file.size / 1024).toFixed(file.size > 1048576 ? 0 : 1)} KB`;
    const own = extensionOf(file.name) === 'jpeg' ? 'jpg' : extensionOf(file.name);
    $('.target').innerHTML = TARGETS[kind].filter(([value]) => kind !== 'image' || value !== own).map(([value, label]) => `<option value="${value}">${label}</option>`).join('');
    actions.querySelector('[data-do=clear]').disabled = false;
    refresh();
  }

  async function run() {
    busy = true;
    output = null;
    $('.conv-result').hidden = true;
    $('[data-do=convert]').textContent = 'Converting...';
    refresh();
    try {
      const target = $('.target').value;
      const { files, warning } = await convert(current.file, current.kind, target, { dpi: Number($('.dpi-select').value) });
      if (files.length === 1) output = files[0];
      else {
        const { zipSync } = await import('fflate');
        const entries = {};
        for (const f of files) entries[f.name] = new Uint8Array(await f.blob.arrayBuffer());
        output = { name: `${baseOf(current.file.name)}_${target}.zip`, blob: new Blob([zipSync(entries, { level: 0 })], { type: 'application/zip' }) };
      }
      $('.conv-done').textContent = files.length > 1 ? `Done. ${files.length} files are packed in one ZIP.` : 'Done.';
      $('.conv-warning').hidden = !warning;
      $('.conv-warning').textContent = warning || '';
      $('[data-do=download]').textContent = `Download ${output.name} (${Math.max(1, Math.round(output.blob.size / 1024))} KB)`;
      $('.conv-result').hidden = false;
    } catch (error) {
      toast(error?.message === 'no-text' ? 'This PDF has no selectable text. It may be a scan. Use the OCR Scanner instead.' : 'Could not convert this file. It may be damaged, locked or too complex.');
    }
    busy = false;
    $('[data-do=convert]').textContent = 'Convert';
    refresh();
  }

  function save() {
    if (!output) return;
    const link = document.createElement('a');
    link.href = URL.createObjectURL(output.blob);
    link.download = output.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 2000);
  }

  function clear() {
    if (busy) return toast('Please wait. The current file is still converting.');
    current = null;
    output = null;
    $('.drop').hidden = false;
    $('.conv-stage').hidden = true;
    $('.target').innerHTML = '';
    actions.querySelector('[data-do=clear]').disabled = true;
    refresh();
  }

  $('.settings').addEventListener('input', () => {
    $('.conv-result').hidden = true;
    refresh();
  });
  container.addEventListener('click', (event) => {
    const action = event.target.closest('[data-do]')?.dataset.do;
    if (action === 'convert' && current && !busy) run();
    if (action === 'download') save();
  });
  actions.addEventListener('click', (event) => {
    const action = event.target.closest('[data-do]')?.dataset.do;
    if (action === 'choose') input.click();
    if (action === 'clear') clear();
  });
  $('.drop').addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    if (input.files[0]) open(input.files[0]);
    input.value = '';
  });
  $('.board').addEventListener('dragover', (event) => event.preventDefault());
  $('.board').addEventListener('drop', (event) => {
    event.preventDefault();
    if (event.dataTransfer.files[0]) open(event.dataTransfer.files[0]);
  });
  refresh();
}