// Shop-style calculator: works step by step, like a desk calculator
const KEYS = [
  'GT', 'MU', '%', '√', '⌫',
  'MRC', 'M−', 'M+', 'CE', 'AC',
  '7', '8', '9', '÷', 'GST+',
  '4', '5', '6', '×', 'GST−',
  '1', '2', '3', '−', '+/−',
  '0', '00', '.', '+', '=',
];

const round = (n) => Number(n.toPrecision(12));

export function createCommercial(container) {
  container.innerHTML = `
    <div class="board single">
      <div class="device desk">
        <div class="brandline"><strong>My Toolbox</strong><span>MT BUSINESS 12</span></div>
        <div class="lcd"><div class="flags"></div><output aria-live="polite">0</output></div>
        <div class="desk-keys">${KEYS.map((k) => `<button type="button" data-key="${k}">${k}</button>`).join('')}</div>
      </div>
    </div>
    <aside class="settings">
      <h2>Settings</h2>
      <label class="field">GST rate<select class="rate"><option>3</option><option>5</option><option selected>18</option><option>40</option></select></label>
      <p class="muted">Margin price: cost ÷ margin MU.<br />Example: 800 ÷ 20 MU gives 1000.</p>
      <h2>Tape</h2>
      <ul class="history"><li>No calculations yet.</li></ul>
    </aside>`;

  const $ = (selector) => container.querySelector(selector);
  const tape = $('.history');
  let entry = '0';
  let total = null; // left side of a pending operation
  let operator = null;
  let fresh = true; // next digit starts a new number
  let memory = 0;
  let grand = 0;
  let error = false;
  let lastKey = '';

  function show() {
    $('output').textContent = error ? 'E  (press AC)' : entry;
    $('.flags').textContent = [memory !== 0 && 'M', grand !== 0 && 'GT', operator].filter(Boolean).join('   ');
  }

  function write(text) {
    if (tape.firstElementChild.textContent === 'No calculations yet.') tape.innerHTML = '';
    const row = document.createElement('li');
    row.textContent = text;
    tape.prepend(row);
    if (tape.children.length > 8) tape.lastElementChild.remove();
  }

  function set(value) {
    if (!Number.isFinite(value) || Math.abs(value) >= 1e12) {
      error = true;
      return;
    }
    entry = String(round(value));
    fresh = true;
  }

  function solve(a, op, b) {
    if (op === '+') return a + b;
    if (op === '−') return a - b;
    if (op === '×') return a * b;
    return b === 0 ? NaN : a / b;
  }

  function finish(value, text) {
    set(value);
    total = operator = null;
    if (!error) {
      grand = round(grand + Number(entry));
      write(`${text} = ${entry}`);
    }
  }

  function press(key) {
    if (error && key !== 'AC') return;
    const value = Number(entry);

    if (/^(\d|00|\.)$/.test(key)) {
      if (fresh) { entry = '0'; fresh = false; }
      if (key === '.') { if (!entry.includes('.')) entry += '.'; }
      else if ((entry + key).replace(/\D/g, '').length <= 12) entry = entry === '0' ? String(Number(key)) : entry + key;
    } else if (['+', '−', '×', '÷'].includes(key)) {
      if (operator && !fresh) set(solve(total, operator, value));
      total = Number(entry);
      operator = key;
      fresh = true;
    } else if (key === '=') {
      if (operator) finish(solve(total, operator, value), `${total} ${operator} ${value}`);
    } else if (key === '%') {
      if (!operator) set(value / 100);
      else {
        const result = operator === '+' ? total + (total * value) / 100
          : operator === '−' ? total - (total * value) / 100
          : operator === '×' ? (total * value) / 100
          : (total / value) * 100;
        finish(result, `${total} ${operator} ${value}%`);
      }
    } else if (key === 'MU') {
      if (operator === '÷' && value < 100) finish(total / (1 - value / 100), `${total} margin ${value}%`);
    } else if (key === '√') {
      set(Math.sqrt(value));
    } else if (key === 'GST+' || key === 'GST−') {
      const rate = Number($('.rate').value);
      const result = key === 'GST+' ? value * (1 + rate / 100) : value / (1 + rate / 100);
      write(`${value} ${key} ${rate}% = ${round(result)} (tax ${round(Math.abs(result - value))})`);
      set(result);
    } else if (key === '+/−') {
      if (value !== 0) entry = entry.startsWith('-') ? entry.slice(1) : '-' + entry;
    } else if (key === '⌫') {
      if (!fresh) entry = entry.slice(0, -1).replace(/^-?$/, '0');
    } else if (key === 'CE') {
      entry = '0';
      fresh = true;
    } else if (key === 'AC') {
      entry = '0';
      total = operator = null;
      grand = 0;
      error = false;
      fresh = true;
    } else if (key === 'M+' || key === 'M−') {
      if (operator && !fresh) finish(solve(total, operator, value), `${total} ${operator} ${value}`);
      memory = round(memory + (key === 'M+' ? 1 : -1) * Number(entry));
      fresh = true;
    } else if (key === 'MRC') {
      if (lastKey === 'MRC') memory = 0;
      else { entry = String(memory); fresh = false; }
    } else if (key === 'GT') {
      set(grand);
    }
    // a recalled memory value is replaced by the next typed digit
    if (key === 'MRC') fresh = false;
    lastKey = key;
    show();
  }

  container.addEventListener('click', (event) => {
    const key = event.target.closest('[data-key]')?.dataset.key;
    if (!key) return;
    if (lastKey === 'MRC' && /^(\d|00|\.)$/.test(key)) fresh = true;
    press(key);
  });

  function onKey(event) {
    if (!container.isConnected) return document.removeEventListener('keydown', onKey);
    if (container.offsetParent === null || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target.matches('input, select, textarea')) return;
    const map = { '*': '×', '/': '÷', '-': '−', Enter: '=', Backspace: '⌫', Escape: 'AC', Delete: 'CE' };
    const key = map[event.key] || (/^[0-9.+%=]$/.test(event.key) ? event.key : null);
    if (key) {
      event.preventDefault();
      if (lastKey === 'MRC' && /^[0-9.]$/.test(key)) fresh = true;
      press(key);
    }
  }
  document.addEventListener('keydown', onKey);
  show();
}
