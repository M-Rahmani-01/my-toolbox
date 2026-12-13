// Maths engine of the calculator (no eval). Input is a list of key tokens.
const FUNCTIONS = ['sin(', 'cos(', 'tan(', 'sin⁻¹(', 'cos⁻¹(', 'tan⁻¹(', 'sinh(', 'cosh(', 'tanh(', 'sinh⁻¹(', 'cosh⁻¹(', 'tanh⁻¹(', 'log(', 'ln(', '10^(', 'e^(', '√(', '∛(', 'Abs('];
export const VARIABLES = ['A', 'B', 'C', 'D', 'E', 'F', 'X', 'Y', 'M'];

const mathError = () => new Error('Math ERROR');
const syntaxError = () => new Error('Syntax ERROR');

function factorial(n) {
  if (!Number.isInteger(n) || n < 0 || n > 170) throw mathError();
  let result = 1;
  for (let i = 2; i <= n; i++) result *= i;
  return result;
}

export function evaluate(tokens, { angle = 'Deg', ans = 0, memory = {} } = {}) {
  let position = 0;
  const peek = () => tokens[position];
  const next = () => tokens[position++];
  const toRadian = { Deg: Math.PI / 180, Rad: 1, Gra: Math.PI / 200 }[angle];

  const isDigit = (t) => /^[0-9.]$/.test(t || '');
  const startsValue = (t) => t === '(' || ['π', 'e', 'Ans', ...VARIABLES, ...FUNCTIONS].includes(t);

  function expression() {
    let value = term();
    while (peek() === '+' || peek() === '−') value = next() === '+' ? value + term() : value - term();
    return value;
  }

  function term() {
    let value = combination();
    while (peek() === '×' || peek() === '÷') {
      if (next() === '×') value *= combination();
      else {
        const divisor = combination();
        if (divisor === 0) throw mathError();
        value /= divisor;
      }
    }
    return value;
  }

  function combination() {
    let value = implicit();
    while (peek() === 'C ' || peek() === 'P ') {
      const key = next();
      const r = implicit();
      if (r > value) throw mathError();
      value = factorial(value) / factorial(value - r);
      if (key === 'C ') value /= factorial(r);
    }
    return value;
  }

  // 2π or 3sin(30) mean multiply
  function implicit() {
    let value = unary();
    while (startsValue(peek())) value *= unary();
    return value;
  }

  function unary() {
    if (peek() === '-' || peek() === '−') {
      next();
      return -unary();
    }
    let value = postfix();
    if (peek() === '^') {
      next();
      value = value ** unary();
    } else if (peek() === 'ˣ√') {
      next();
      const x = unary();
      value = x < 0 && Math.abs(value % 2) === 1 ? -((-x) ** (1 / value)) : x ** (1 / value);
    }
    return value;
  }

  function postfix() {
    let value = primary();
    while (['²', '³', '⁻¹', '!', '%'].includes(peek())) {
      const key = next();
      if (key === '²') value **= 2;
      if (key === '³') value **= 3;
      if (key === '⁻¹') {
        if (value === 0) throw mathError();
        value = 1 / value;
      }
      if (key === '!') value = factorial(value);
      if (key === '%') value /= 100;
    }
    return value;
  }

  function primary() {
    if (isDigit(peek())) {
      let text = '';
      while (isDigit(peek())) text += next();
      if (peek() === 'E') {
        next();
        text += 'e';
        if (peek() === '-' || peek() === '−') { next(); text += '-'; }
        while (isDigit(peek())) text += next();
      }
      const number = Number(text);
      if (Number.isNaN(number)) throw syntaxError();
      return number;
    }
    const token = next();
    if (token === 'π') return Math.PI;
    if (token === 'e') return Math.E;
    if (token === 'Ans') return ans;
    if (VARIABLES.includes(token)) return memory[token] || 0;
    if (token === '(' || FUNCTIONS.includes(token)) {
      const value = expression();
      if (peek() === ')') next();
      return token === '(' ? value : apply(token.slice(0, -1), value);
    }
    throw syntaxError();
  }

  function apply(name, x) {
    const radians = x * toRadian;
    if (name === 'tan' && Math.abs(Math.cos(radians)) < 1e-12) throw mathError();
    const table = {
      sin: () => Math.sin(radians), cos: () => Math.cos(radians), tan: () => Math.tan(radians),
      'sin⁻¹': () => Math.asin(x) / toRadian, 'cos⁻¹': () => Math.acos(x) / toRadian, 'tan⁻¹': () => Math.atan(x) / toRadian,
      sinh: () => Math.sinh(x), cosh: () => Math.cosh(x), tanh: () => Math.tanh(x),
      'sinh⁻¹': () => Math.asinh(x), 'cosh⁻¹': () => Math.acosh(x), 'tanh⁻¹': () => Math.atanh(x),
      log: () => Math.log10(x), ln: () => Math.log(x), '10^': () => 10 ** x, 'e^': () => Math.exp(x),
      '√': () => Math.sqrt(x), '∛': () => Math.cbrt(x), Abs: () => Math.abs(x),
    };
    const value = table[name]();
    return ['sin', 'cos', 'tan'].includes(name) && Math.abs(value) < 1e-12 ? 0 : value;
  }

  const result = expression();
  if (position < tokens.length) throw syntaxError();
  if (!Number.isFinite(result)) throw mathError();
  return Number(result.toPrecision(12));
}

// Decimal to fraction for the S⇔D key
export function toFraction(value) {
  let [h0, h1, k0, k1, x] = [0, 1, 1, 0, Math.abs(value)];
  for (let i = 0; i < 20; i++) {
    const a = Math.floor(x);
    [h0, h1, k0, k1] = [h1, a * h1 + h0, k1, a * k1 + k0];
    if (k1 > 10000) return null;
    if (Math.abs(h1 / k1 - Math.abs(value)) < 1e-10) return k1 === 1 ? null : `${value < 0 ? '-' : ''}${h1}/${k1}`;
    x = 1 / (x - a);
  }
  return null;
}
