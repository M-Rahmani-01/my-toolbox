const SETS = {
  lower: 'abcdefghijklmnopqrstuvwxyz',
  upper: 'ABCDEFGHIJKLMNOPQRSTUVWXYZ',
  digits: '0123456789',
  symbols: '!@#$%^&*()-_=+[]{};:,.?',
};
const AMBIGUOUS = /[O0oIl1|]/g;

// Unbiased random number below max, using the browser's secure generator
function randomBelow(max) {
  const limit = Math.floor(0x100000000 / max) * max;
  const buffer = new Uint32Array(1);
  do crypto.getRandomValues(buffer);
  while (buffer[0] >= limit);
  return buffer[0] % max;
}

export function generate(length, options) {
  const pools = Object.keys(SETS)
    .filter((key) => options[key])
    .map((key) => (options.clear ? SETS[key].replace(AMBIGUOUS, '') : SETS[key]));
  if (!pools.length || length < pools.length) return null;
  const all = pools.join('');
  // One guaranteed character from every chosen set, the rest from the whole pool
  const chars = pools.map((pool) => pool[randomBelow(pool.length)]);
  while (chars.length < length) chars.push(all[randomBelow(all.length)]);
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomBelow(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return { password: chars.join(''), poolSize: all.length };
}

export function strength(length, poolSize) {
  const bits = Math.floor(length * Math.log2(poolSize));
  const label = bits < 45 ? 'Weak' : bits < 70 ? 'Fair' : bits < 100 ? 'Strong' : 'Very strong';
  return { bits, label };
}

export function createPasswordGenerator(container, toast) {
  container.innerHTML = `
    <div class="board single">
      <div class="finance passgen">
        <output class="password" aria-live="polite"></output>
        <div class="meter"><span></span></div>
        <p class="strength muted"></p>
        <div class="row">
          <button type="button" class="primary new">Generate new</button>
          <button type="button" class="copy">Copy</button>
        </div>
      </div>
    </div>
    <aside class="settings">
      <h2>Settings</h2>
      <label class="field"><span>Length: <b class="lenText">16</b></span><input class="length" type="range" min="8" max="64" value="16" /></label>      <label class="toggle">Lowercase (a-z)<input data-set="lower" type="checkbox" checked /></label>
      <label class="toggle">Uppercase (A-Z)<input data-set="upper" type="checkbox" checked /></label>
      <label class="toggle">Numbers (0-9)<input data-set="digits" type="checkbox" checked /></label>
      <label class="toggle">Symbols (!@#$)<input data-set="symbols" type="checkbox" checked /></label>
      <label class="toggle">Avoid look-alikes (O, 0, l, 1)<input class="clear" type="checkbox" /></label>
      <p class="muted">Made on your device with the browser's secure random generator. It is never sent or saved anywhere.</p>
    </aside>`;

  const $ = (selector) => container.querySelector(selector);
  const output = $('.password');
  let current = '';

  function make() {
    const options = { clear: $('.clear').checked };
    container.querySelectorAll('[data-set]').forEach((box) => (options[box.dataset.set] = box.checked));
    const length = Number($('.length').value);
    $('.lenText').textContent = length;
    const result = generate(length, options);
    if (!result) {
      current = '';
      output.textContent = 'Choose at least one character type';
      $('.meter span').style.width = '0%';
      $('.strength').textContent = '';
      return;
    }
    current = result.password;
    output.textContent = current;
    const { bits, label } = strength(length, result.poolSize);
    $('.meter span').style.width = `${Math.min(100, (bits / 128) * 100)}%`;
    $('.strength').textContent = `${label} (about ${bits} bits)`;
  }

  async function copy() {
    if (!current) return;
    try {
      await navigator.clipboard.writeText(current);
      toast('Password copied.');
    } catch {
      toast('Copy failed. Select the password and copy it by hand.');
    }
  }

  $('.new').addEventListener('click', make);
  $('.copy').addEventListener('click', copy);
  container.querySelector('.settings').addEventListener('input', make);
  make();
}