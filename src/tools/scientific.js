import { evaluate, toFraction, VARIABLES } from './engine.js';
import { createModePanel, MODES } from './modes.js';

// Each key: main action, SHIFT action (yellow), ALPHA letter (red)
const key = (main, label = main, shift, shiftLabel, alpha) => ({ main, label, shift, shiftLabel, alpha });

const functionKeys = [
  key('⁻¹', 'x⁻¹', '!', 'x!'), key('C ', 'nCr', 'P ', 'nPr'), key('²', 'x²', '³', 'x³'),
  key('^', 'x^y', 'ˣ√', 'x√'), key('log(', 'log', '10^(', '10ˣ'), key('ln(', 'ln', 'e^(', 'eˣ', 'e'),
  key('-', '(−)', null, null, 'A'), key('√(', '√', '∛(', '∛', 'B'), key('HYP', 'hyp', 'Abs(', 'Abs', 'C'),
  key('sin(', 'sin', 'sin⁻¹(', 'sin⁻¹', 'D'), key('cos(', 'cos', 'cos⁻¹(', 'cos⁻¹', 'E'), key('tan(', 'tan', 'tan⁻¹(', 'tan⁻¹', 'F'),
  key('RCL', 'RCL', 'STO', 'STO'), key('ENG', 'ENG'), key('(', '(', '%', '%'),
  key(')', ')', null, null, 'X'), key('SD', 'S⇔D', null, null, 'Y'), key('M+', 'M+', 'M-', 'M−', 'M'),
];

const numberKeys = [
  key('7'), key('8'), key('9'), key('DEL'), key('AC', 'AC', 'CLR', 'CLR'),
  key('4'), key('5'), key('6'), key('×'), key('÷'),
  key('1'), key('2'), key('3'), key('+'), key('−'),
  key('0'), key('.', '.', 'Ran', 'Ran#'), key('E', '×10ˣ', 'π', 'π'), key('Ans'), key('='),
];

const OPERATORS = ['+', '−', '×', '÷', '^', 'ˣ√', '²', '³', '⁻¹', '!', '%', 'C ', 'P '];

export function createScientific(container) {
  const deviceKey = (k, index, list) => `
    <div class="slot">
      <small><b>${k.shiftLabel || ''}</b><i>${k.alpha || ''}</i></small>
      <button type="button" data-set="${list}" data-index="${index}">${k.label}</button>
    </div>`;

  container.innerHTML = `
    <div class="board single">
      <div class="modes" role="group" aria-label="Calculator mode">${Object.entries(MODES).map(([id, name]) => `<button type="button" data-mode="${id}">${name}</button>`).join('')}</div>
      <div class="mode-panel" hidden></div>
      <div class="device">
        <div class="brandline"><strong>My Toolbox</strong><span>MT SCIENTIFIC</span></div>
        <div class="lcd">
          <div class="flags"></div>
          <div class="line" aria-label="Expression"></div>
          <output aria-live="polite">0</output>
        </div>
        <div class="scientific">
          <div class="control">
            <button type="button" class="shift" data-key="SHIFT">SHIFT</button>
            <button type="button" class="alpha" data-key="ALPHA">ALPHA</button>
            <div class="replay">
              <button type="button" data-key="UP" aria-label="Previous calculation">▲</button>
              <button type="button" data-key="LEFT" aria-label="Move left">◀</button>
              <button type="button" data-key="RIGHT" aria-label="Move right">▶</button>
              <button type="button" data-key="DOWN" aria-label="Next calculation">▼</button>
            </div>
            <button type="button" data-key="MODE">MODE</button>
            <button type="button" data-key="ON">ON</button>
          </div>
          <div class="fkeys">${functionKeys.map((k, i) => deviceKey(k, i, 'f')).join('')}</div>
          <div class="nkeys">${numberKeys.map((k, i) => deviceKey(k, i, 'n')).join('')}</div>
        </div>
      </div>
    </div>
    <aside class="settings">
      <h2>Settings</h2>
      <label class="field">Angle<select class="angle"><option value="Deg">Degree</option><option value="Rad">Radian</option><option value="Gra">Gradian</option></select></label>
      <h2>History</h2>
      <ul class="history"><li>No calculations yet.</li></ul>
    </aside>`;

  const $ = (selector) => container.querySelector(selector);
  const output = $('output');
  const line = $('.line');
  const angle = $('.angle');
  const history = $('.history');

  let tokens = [];
  let cursor = 0;
  let ans = 0;
  let result = null; // last answer on screen, null while typing
  let view = 'decimal';
  let flags = { shift: false, alpha: false, hyp: false, store: false, recall: false };
  const memory = {};
  const past = [];
  let pastIndex = 0;

  function show(message) {
    line.innerHTML = '';
    const mark = document.createElement('u');
    line.append(tokens.slice(0, cursor).join(''), mark, tokens.slice(cursor).join(''));
    mark.scrollIntoView?.({ block: 'nearest', inline: 'nearest' });
    $('.flags').textContent = [flags.shift && 'S', flags.alpha && 'A', flags.hyp && 'HYP', flags.store && 'STO', flags.recall && 'RCL', memory.M && 'M', angle.value.toUpperCase()].filter(Boolean).join('   ');
    if (message !== undefined) output.textContent = message;
  }

  const format = (n) => String(n);

  function compute() {
    return evaluate(tokens, { angle: angle.value, ans, memory });
  }

  function addHistory(text) {
    if (history.firstElementChild.textContent === 'No calculations yet.') history.innerHTML = '';
    const row = document.createElement('li');
    row.textContent = text;
    history.prepend(row);
    if (history.children.length > 8) history.lastElementChild.remove();
  }

  function equals() {
    if (!tokens.length) return show();
    try {
      result = ans = compute();
      view = 'decimal';
      past.push([...tokens]);
      pastIndex = past.length;
      addHistory(`${tokens.join('')} = ${format(result)}`);
      cursor = tokens.length;
      show(format(result));
    } catch (error) {
      result = null;
      show(error.message);
    }
  }

  function insert(token) {
    if (result !== null) {
      // after "=", an operator continues from the answer
      tokens = OPERATORS.includes(token) ? ['Ans'] : [];
      cursor = tokens.length;
      result = null;
    }
    tokens.splice(cursor, 0, token);
    cursor += 1;
    show('');
  }

  function reset() {
    tokens = [];
    cursor = 0;
    result = null;
    flags = { shift: false, alpha: false, hyp: false, store: false, recall: false };
    show('0');
  }

  function recallPast(step) {
    const index = pastIndex + step;
    if (index < 0 || index >= past.length) return;
    pastIndex = index;
    tokens = [...past[index]];
    cursor = tokens.length;
    result = null;
    show('');
  }

  function press(action) {
    if (action === 'SHIFT') { flags.shift = !flags.shift; flags.alpha = false; return show(); }
    if (action === 'ALPHA') { flags.alpha = !flags.alpha; flags.shift = false; return show(); }
    if (action === 'HYP') { flags.hyp = !flags.hyp; return show(); }
    if (action === 'ON') return reset();
    if (action === 'AC') return reset();
    if (action === 'CLR') {
      VARIABLES.forEach((v) => delete memory[v]);
      past.length = 0;
      pastIndex = 0;
      ans = 0;
      history.innerHTML = '<li>No calculations yet.</li>';
      return reset();
    }
    if (action === '=') return equals();
    if (action === 'MODE') {
      const ids = Object.keys(MODES);
      return setMode(ids[(ids.indexOf(mode) + 1) % ids.length]);
    }
    if (action === 'SETUP') {
      angle.selectedIndex = (angle.selectedIndex + 1) % 3;
      return show();
    }
    if (action === 'DEL') {
      if (result !== null) return reset();
      if (cursor > 0) tokens.splice(--cursor, 1);
      return show('');
    }
    if (action === 'LEFT' || action === 'RIGHT') {
      result = null;
      cursor = Math.max(0, Math.min(tokens.length, cursor + (action === 'LEFT' ? -1 : 1)));
      return show();
    }
    if (action === 'UP') return recallPast(-1);
    if (action === 'DOWN') return recallPast(1);
    if (action === 'RCL') { flags.recall = !flags.recall; flags.store = false; return show(); }
    if (action === 'STO') { flags.store = true; flags.recall = false; return show(); }
    if (action === 'M+' || action === 'M-') {
      try {
        const value = result !== null ? result : compute();
        memory.M = (memory.M || 0) + (action === 'M+' ? value : -value);
        result = ans = value;
        return show(format(value));
      } catch (error) {
        return show(error.message);
      }
    }
    if (action === 'SD') {
      if (result === null) return;
      const fraction = view === 'decimal' && toFraction(result);
      view = fraction ? 'fraction' : 'decimal';
      return show(fraction || format(result));
    }
    if (action === 'ENG') {
      if (!result) return;
      const power = Math.floor(Math.log10(Math.abs(result)) / 3) * 3;
      return show(`${Number((result / 10 ** power).toPrecision(10))}×10^${power}`);
    }
    insert(action);
  }

  function pressDevice(k) {
    // STO / RCL followed by a letter key
    if ((flags.store || flags.recall) && k.alpha && VARIABLES.includes(k.alpha)) {
      const store = flags.store;
      flags.store = flags.recall = false;
      if (!store) return insert(k.alpha);
      try {
        const value = result !== null ? result : compute();
        memory[k.alpha] = value;
        result = ans = value;
        return show(`${value} → ${k.alpha}`);
      } catch (error) {
        return show(error.message);
      }
    }
    let action = k.main;
    if (flags.shift && k.shift) action = k.shift;
    if (action === 'Ran') {
      flags.shift = false;
      return [...Math.random().toFixed(3)].forEach(insert);
    }
    if (flags.alpha && k.alpha) action = k.alpha;
    if (flags.hyp && ['sin(', 'cos(', 'tan(', 'sin⁻¹(', 'cos⁻¹(', 'tan⁻¹('].includes(action)) {
      action = action.replace(/^(sin|cos|tan)/, '$1h');
      flags.hyp = false;
    }
    flags.shift = flags.alpha = false;
    press(action);
  }

  container.addEventListener('click', (event) => {
    const button = event.target.closest('button');
    if (!button) return;
    if (button.dataset.set) {
      pressDevice((button.dataset.set === 'f' ? functionKeys : numberKeys)[button.dataset.index]);
    } else if (button.dataset.mode) {
      setMode(button.dataset.mode);
    } else if (button.dataset.key) {
      const shifted = button.dataset.key === 'MODE' && flags.shift;
      if (shifted) flags.shift = false;
      press(shifted ? 'SETUP' : button.dataset.key);
    }
  });

  angle.addEventListener('change', () => show());

  // COMP uses the keypad; every other mode has its own input form
  let mode = 'comp';
  const panels = {};
  function setMode(id) {
    mode = id;
    const holder = $('.mode-panel');
    holder.hidden = id === 'comp';
    $('.device').hidden = id !== 'comp';
    if (id !== 'comp') {
      if (!panels[id]) {
        panels[id] = createModePanel(id, () => angle.value);
        holder.append(panels[id]);
      }
      Object.entries(panels).forEach(([key, panel]) => (panel.hidden = key !== id));
    }
    container.querySelectorAll('[data-mode]').forEach((b) => b.setAttribute('aria-pressed', b.dataset.mode === id));
  }

  // Keyboard input, only while this tab is on screen
  function onKey(event) {
    if (!container.isConnected) return document.removeEventListener('keydown', onKey);
    if ($('.device').offsetParent === null || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.target.matches('input, select, textarea')) return;
    const map = { '*': '×', '/': '÷', '-': '−', Enter: '=', '=': '=', Backspace: 'DEL', Escape: 'AC', ArrowLeft: 'LEFT', ArrowRight: 'RIGHT', ArrowUp: 'UP', ArrowDown: 'DOWN' };
    const action = map[event.key] || (/^[0-9.+()%^!]$/.test(event.key) ? event.key : null);
    if (action) {
      event.preventDefault();
      press(action);
    }
  }
  document.addEventListener('keydown', onKey);
  setMode('comp');
  show('0');
}
