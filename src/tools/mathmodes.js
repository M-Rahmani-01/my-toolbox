// Calculations used by the extra modes of the scientific calculator
import { evaluate } from './engine.js';

export const round = (n) => {
  const value = Number(n.toPrecision(10));
  return Math.abs(value) < 1e-10 ? 0 : value;
};

export function numbers(text) {
  const list = text.trim().split(/[\s,]+/).map(Number);
  if (!text.trim() || list.some((n) => !Number.isFinite(n))) throw new Error('Enter numbers only');
  return list;
}

export function complexText(re, im) {
  const [a, b] = [round(re), round(im)];
  if (b === 0) return String(a);
  const i = Math.abs(b) === 1 ? 'i' : `${Math.abs(b)}i`;
  if (a === 0) return (b < 0 ? '−' : '') + i;
  return `${a} ${b < 0 ? '−' : '+'} ${i}`;
}

export function complex(a, b, c, d, op, angle) {
  const unit = { Deg: 180 / Math.PI, Rad: 1, Gra: 200 / Math.PI }[angle];
  if (op === 'z1 + z2') return [complexText(a + c, b + d)];
  if (op === 'z1 − z2') return [complexText(a - c, b - d)];
  if (op === 'z1 × z2') return [complexText(a * c - b * d, a * d + b * c)];
  if (op === 'z1 ÷ z2') {
    const size = c * c + d * d;
    if (!size) throw new Error('Cannot divide by zero');
    return [complexText((a * c + b * d) / size, (b * c - a * d) / size)];
  }
  if (op === 'Conjugate of z1') return [complexText(a, -b)];
  return [`|z1| = ${round(Math.hypot(a, b))}`, `arg z1 = ${round(Math.atan2(b, a) * unit)} ${angle}`];
}

function quadratic(a, b, c) {
  let d = b * b - 4 * a * c;
  if (Math.abs(d) < 1e-9 * (b * b + Math.abs(4 * a * c))) d = 0; // repeated root
  if (d >= 0) return [round((-b + Math.sqrt(d)) / (2 * a)), round((-b - Math.sqrt(d)) / (2 * a))].map(String);
  const re = -b / (2 * a);
  const im = Math.sqrt(-d) / (2 * Math.abs(a));
  return [complexText(re, im), complexText(re, -im)];
}

// Gaussian elimination: each row is [coefficients..., constant]
function linear(rows) {
  const m = rows.map((row) => [...row]);
  const n = m.length;
  for (let col = 0; col < n; col++) {
    let pivot = col;
    for (let r = col + 1; r < n; r++) if (Math.abs(m[r][col]) > Math.abs(m[pivot][col])) pivot = r;
    if (Math.abs(m[pivot][col]) < 1e-12) throw new Error('No unique solution');
    [m[col], m[pivot]] = [m[pivot], m[col]];
    for (let r = 0; r < n; r++) {
      if (r === col) continue;
      const factor = m[r][col] / m[col][col];
      m[r] = m[r].map((v, i) => v - factor * m[col][i]);
    }
  }
  return m.map((row, i) => row[n] / row[i]);
}

export function equation(type, text) {
  const rows = text.trim().split('\n').map(numbers);
  if (type === 'Quadratic' || type === 'Cubic') {
    const size = type === 'Quadratic' ? 3 : 4;
    const k = rows[0];
    if (rows.length !== 1 || k.length !== size || k[0] === 0) throw new Error(`Enter ${size} numbers; the first cannot be 0`);
    if (size === 3) return quadratic(...k).map((x, i) => `x${i + 1} = ${x}`);
    // find one real root by halving the interval, then solve the quadratic left
    const [a, b, c, d] = k;
    const f = (x) => ((a * x + b) * x + c) * x + d;
    let high = 1 + Math.max(...k.slice(1).map((v) => Math.abs(v / a)));
    let low = -high;
    for (let i = 0; i < 200; i++) {
      const middle = (low + high) / 2;
      if (Math.sign(f(middle)) === Math.sign(f(low))) low = middle;
      else high = middle;
    }
    const centre = -b / (3 * a); // catches a root repeated three times
    const root = Number((Math.abs(f(centre)) < 1e-9 ? centre : (low + high) / 2).toPrecision(12));
    const p = b + a * root;
    return [String(round(root)), ...quadratic(a, p, c + p * root)].map((x, i) => `x${i + 1} = ${x}`);
  }
  const n = type === '2 unknowns' ? 2 : 3;
  if (rows.length !== n || rows.some((r) => r.length !== n + 1)) throw new Error(`Enter ${n} lines with ${n + 1} numbers each`);
  return linear(rows).map((v, i) => `${'xyz'[i]} = ${round(v)}`);
}

export function statistics(xText, yText) {
  const x = numbers(xText);
  const n = x.length;
  const sum = (list) => list.reduce((a, b) => a + b, 0);
  const mean = sum(x) / n;
  const squares = sum(x.map((v) => (v - mean) ** 2));
  if (!yText.trim()) {
    const sorted = [...x].sort((a, b) => a - b);
    const median = (sorted[Math.floor((n - 1) / 2)] + sorted[Math.ceil((n - 1) / 2)]) / 2;
    return [`n = ${n}`, `Σx = ${round(sum(x))}`, `Σx² = ${round(sum(x.map((v) => v * v)))}`, `Mean = ${round(mean)}`,
      `σx = ${round(Math.sqrt(squares / n))}`, `sx = ${n > 1 ? round(Math.sqrt(squares / (n - 1))) : 'needs 2 values'}`,
      `Min = ${sorted[0]}`, `Median = ${round(median)}`, `Max = ${sorted[n - 1]}`];
  }
  const y = numbers(yText);
  if (y.length !== n || n < 2) throw new Error('x and y need the same count, at least 2');
  const meanY = sum(y) / n;
  const sxy = sum(x.map((v, i) => (v - mean) * (y[i] - meanY)));
  const syy = sum(y.map((v) => (v - meanY) ** 2));
  if (!squares) throw new Error('x values must not all be equal');
  const slope = sxy / squares;
  return [`n = ${n}`, `y = a + bx`, `a = ${round(meanY - slope * mean)}`, `b = ${round(slope)}`,
    `r = ${syy ? round(sxy / Math.sqrt(squares * syy)) : 'not defined'}`];
}

export function baseN(base, first, op, second) {
  const radix = { Decimal: 10, Binary: 2, Octal: 8, Hexadecimal: 16 }[base];
  const read = (text) => {
    const clean = text.trim().toLowerCase();
    const allowed = '0123456789abcdef'.slice(0, radix);
    if (!new RegExp(`^-?[${allowed}]+$`).test(clean)) throw new Error(`Not a ${base.toLowerCase()} number`);
    const value = parseInt(clean, radix);
    if (value > 0xffffffff || value < -0x80000000) throw new Error('Number is too large (32-bit)');
    return value | 0;
  };
  const a = read(first);
  let value = a;
  if (op === 'NOT') value = ~a;
  else if (op !== 'Convert') {
    const b = read(second);
    if (op === '÷' && b === 0) throw new Error('Cannot divide by zero');
    value = { '+': a + b, '−': a - b, '×': Math.imul(a, b), '÷': Math.trunc(a / b), AND: a & b, OR: a | b, XOR: a ^ b }[op] | 0;
  }
  const show = (r) => (r === 10 ? String(value) : (value >>> 0).toString(r).toUpperCase());
  return [`DEC  ${show(10)}`, `BIN  ${show(2)}`, `OCT  ${show(8)}`, `HEX  ${show(16)}`];
}

function readMatrix(text) {
  const rows = text.trim().split('\n').map(numbers);
  if (rows.some((r) => r.length !== rows[0].length) || rows.length > 4 || rows[0].length > 4) throw new Error('Use equal rows, up to 4 × 4');
  return rows;
}

function determinant(m) {
  if (m.length === 1) return m[0][0];
  return m[0].reduce((total, v, col) => total + (-1) ** col * v * determinant(m.slice(1).map((r) => r.filter((_, i) => i !== col))), 0);
}

export function matrix(op, aText, bText) {
  const a = readMatrix(aText);
  const print = (m) => m.map((r) => r.map(round).join('    '));
  const transpose = (m) => m[0].map((_, c) => m.map((r) => r[c]));
  if (op === 'Transpose A') return print(transpose(a));
  if (op === 'Determinant A' || op === 'Inverse A') {
    if (a.length !== a[0].length) throw new Error('Matrix A must be square');
    const det = round(determinant(a));
    if (op === 'Determinant A') return [`det A = ${det}`];
    if (!det) throw new Error('No inverse: determinant is 0');
    const columns = a.map((_, c) => linear(a.map((row, r) => [...row, r === c ? 1 : 0])));
    return print(transpose(columns));
  }
  const b = readMatrix(bText);
  if (op === 'A × B') {
    if (a[0].length !== b.length) throw new Error('Columns of A must equal rows of B');
    return print(a.map((row) => transpose(b).map((col) => row.reduce((s, v, i) => s + v * col[i], 0))));
  }
  if (a.length !== b.length || a[0].length !== b[0].length) throw new Error('A and B must be the same size');
  const sign = op === 'A + B' ? 1 : -1;
  return print(a.map((row, r) => row.map((v, c) => v + sign * b[r][c])));
}

export function vector(op, aText, bText, angle) {
  const a = numbers(aText);
  const size = (v) => Math.hypot(...v);
  if (a.length < 2 || a.length > 3) throw new Error('Use 2 or 3 numbers');
  if (op === '|A|') return [`|A| = ${round(size(a))}`];
  const b = numbers(bText);
  if (b.length !== a.length) throw new Error('A and B need the same size');
  const list = (v) => [`(${v.map(round).join(', ')})`];
  const dot = a.reduce((s, v, i) => s + v * b[i], 0);
  if (op === 'A + B') return list(a.map((v, i) => v + b[i]));
  if (op === 'A − B') return list(a.map((v, i) => v - b[i]));
  if (op === 'Dot A·B') return [`A·B = ${round(dot)}`];
  if (op === 'Cross A×B') {
    const [p, q] = [[...a, 0], [...b, 0]];
    return list([p[1] * q[2] - p[2] * q[1], p[2] * q[0] - p[0] * q[2], p[0] * q[1] - p[1] * q[0]]);
  }
  if (!size(a) || !size(b)) throw new Error('A zero vector has no angle');
  const unit = { Deg: 180 / Math.PI, Rad: 1, Gra: 200 / Math.PI }[angle];
  return [`Angle = ${round(Math.acos(Math.max(-1, Math.min(1, dot / (size(a) * size(b))))) * unit)} ${angle}`];
}

// Turns typed text such as 2x^2+sin(x) into engine tokens
function tokenize(text) {
  const words = { 'sqrt(': '√(', 'sin(': 'sin(', 'cos(': 'cos(', 'tan(': 'tan(', 'log(': 'log(', 'ln(': 'ln(', 'abs(': 'Abs(', pi: 'π', x: 'X', e: 'e', '*': '×', '/': '÷', '-': '−' };
  const tokens = [];
  let rest = text.toLowerCase().replace(/\s/g, '');
  while (rest) {
    const word = Object.keys(words).find((w) => rest.startsWith(w));
    if (word) tokens.push(words[word]);
    else if (/^[0-9.+^()!%×÷−]/.test(rest)) tokens.push(rest[0]);
    else throw new Error(`Cannot read "${rest[0]}"`);
    rest = rest.slice(word ? word.length : 1);
  }
  return tokens;
}

export function table(expression, start, end, step, angle) {
  const [[a], [b], [s]] = [numbers(start), numbers(end), numbers(step)];
  const count = Math.floor((b - a) / s + 1e-9) + 1;
  if (s <= 0 || count < 1 || count > 30) throw new Error('Step must be positive; at most 30 rows');
  const tokens = tokenize(expression);
  return Array.from({ length: count }, (_, i) => {
    const x = round(a + i * s);
    let y;
    try {
      y = round(evaluate(tokens, { angle, memory: { X: x } }));
    } catch (error) {
      y = error.message;
    }
    return `x = ${x}    f(x) = ${y}`;
  });
}

// Common physics constants (SI units)
export const CONSTANTS = [
  ['Speed of light c', '299792458 m/s'],
  ['Planck constant h', '6.62607015e-34 J s'],
  ['Elementary charge e', '1.602176634e-19 C'],
  ['Avogadro number', '6.02214076e23 /mol'],
  ['Boltzmann constant k', '1.380649e-23 J/K'],
  ['Gravitational constant G', '6.6743e-11 N m²/kg²'],
  ['Standard gravity g', '9.80665 m/s²'],
  ['Electron mass', '9.1093837e-31 kg'],
  ['Proton mass', '1.67262192e-27 kg'],
  ['Gas constant R', '8.314462618 J/(mol K)'],
];
