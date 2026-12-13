// Screen layout of the tools that are still being built
import { icon } from './icons.js';

const field = (label, control) => `<label class="field">${label}${control}</label>`;
const select = (...options) => `<select>${options.map((o) => `<option>${o}</option>`).join('')}</select>`;
const number = (value) => `<input type="number" value="${value}" />`;
const toggle = (label) => `<label class="toggle">${label}<input type="checkbox" /></label>`;
const drop = (text) => `<div class="drop">${icon('Plus')}${text}</div>`;
const area = (text) => `<textarea placeholder="${text}"></textarea>`;
const keys = ['C', '(', ')', '÷', '7', '8', '9', '×', '4', '5', '6', '−', '1', '2', '3', '+', '⌫', '0', '.', '='];

export const layouts = {
  calculator: {
    work: `<div class="calc"><output>0</output><div class="keys">${keys.map((k) => `<button type="button" disabled>${k}</button>`).join('')}</div></div>`,
    panel: field('Mode', select('Standard', 'Scientific')) + field('Angle', select('Degree', 'Radian')),
    action: 'Calculate',
  },
  finance: {
    work: `<div class="form">${field('Amount', number(100000))}${field('Rate (%)', number(12))}${field('Months', number(12))}</div>`,
    panel: field('Calculation', select('EMI', 'GST', 'Percentage')),
    action: 'Calculate',
  },
  units: {
    work: `<div class="form">${field('Value', number(1))}${field('From', select('Kilometre', 'Metre'))}${field('To', select('Metre', 'Kilometre'))}</div>`,
    panel: field('Category', select('Length', 'Weight', 'Temperature', 'Data')),
    action: 'Convert',
  },
  dates: {
    work: `<div class="form">${field('From date', '<input type="date" />')}${field('To date', '<input type="date" />')}</div>`,
    panel: field('Mode', select('Age', 'Date difference')),
    action: 'Calculate',
  },
  images: {
    work: drop('Drop images here'),
    panel: field('Format', select('JPEG', 'PNG', 'WebP')) + field('Width (px)', number(1200)) + field('Target size (KB)', number(50)),
    action: 'Convert and Download',
  },
  background: {
    work: drop('Drop a photo here'),
    panel: field('Background colour', '<input type="color" value="#ffffff" />') + field('Tolerance', '<input type="range" />'),
    action: 'Remove Background',
  },
  passport: {
    work: drop('Drop a portrait photo here'),
    panel: field('Photo size', select('35 × 45 mm', 'Custom')) + field('Sheet', select('4 × 6 inch', 'A4')),
    action: 'Make Print Sheet',
  },
  ocr: {
    work: `<div class="split">${drop('Drop a scanned page here')}${area('Extracted text will appear here')}</div>`,
    panel: field('Language', select('English', 'Hindi')),
    action: 'Read Text',
  },
  qr: {
    work: `<div class="split">${area('Type text or a link')}<div class="drop">QR preview</div></div>`,
    panel: field('Type', select('Text or link', 'Wi-Fi', 'Contact')) + field('Size', select('256 px', '512 px')),
    action: 'Generate QR',
  },
  counter: {
    work: area('Type or paste your text'),
    panel: '<p class="summary">0 words • 0 characters • 0 lines</p>',
    action: 'Count',
  },
  password: {
    work: '<div class="drop">Your password will appear here</div>',
    panel: field('Length', number(16)) + toggle('Capital letters') + toggle('Numbers') + toggle('Symbols'),
    action: 'Generate Password',
  },
  translator: {
    work: `<div class="split">${area('Source text')}${area('Translation')}</div>`,
    panel: field('From', select('English', 'Hindi')) + field('To', select('Hindi', 'English')),
    action: 'Translate',
  },
  
};
