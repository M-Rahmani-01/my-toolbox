// Each number is the size of one unit in the base unit of its group
const GROUPS = {
  Length: { Metre: 1, Kilometre: 1000, Centimetre: 0.01, Millimetre: 0.001, Mile: 1609.344, Yard: 0.9144, Foot: 0.3048, Inch: 0.0254 },
  Weight: { Kilogram: 1, Gram: 0.001, Milligram: 0.000001, Quintal: 100, Tonne: 1000, Pound: 0.45359237, Ounce: 0.028349523125, Tola: 0.0116638 },
  Temperature: { Celsius: null, Fahrenheit: null, Kelvin: null },
  Area: { 'Square metre': 1, 'Square foot': 0.09290304, 'Gaj (square yard)': 0.83612736, Acre: 4046.8564224, Hectare: 10000, 'Square kilometre': 1000000 },
  Volume: { Litre: 1, Millilitre: 0.001, 'Cubic metre': 1000, 'Gallon (US)': 3.785411784, 'Cup (US)': 0.2365882365 },
  Speed: { 'Metre per second': 1, 'Kilometre per hour': 1 / 3.6, 'Mile per hour': 0.44704, Knot: 1852 / 3600 },
  Time: { Second: 1, Minute: 60, Hour: 3600, Day: 86400, Week: 604800, 'Year (365 days)': 31536000 },
  Data: { Byte: 1, Bit: 0.125, KB: 1024, MB: 1024 ** 2, GB: 1024 ** 3, TB: 1024 ** 4 },
};

export function convert(group, value, from, to) {
  if (group === 'Temperature') {
    const celsius = from === 'Celsius' ? value : from === 'Fahrenheit' ? ((value - 32) * 5) / 9 : value - 273.15;
    return to === 'Celsius' ? celsius : to === 'Fahrenheit' ? (celsius * 9) / 5 + 32 : celsius + 273.15;
  }
  return (value * GROUPS[group][from]) / GROUPS[group][to];
}

const format = (n) => String(Number(n.toPrecision(10)));

export function createUnitConverter(container) {
  container.innerHTML = `
    <div class="board single">
      <div class="converter">
        <label class="field">Value<input class="value" type="number" step="any" value="1" /></label>
        <label class="field">From<select class="from"></select></label>
        <button type="button" class="swap">⇅ Swap</button>
        <label class="field">To<select class="to"></select></label>
        <output class="result" aria-live="polite"></output>
        <h2>All units</h2>
        <table class="all"></table>
      </div>
    </div>
    <aside class="settings">
      <h2>Settings</h2>
      <label class="field">Category<select class="group">${Object.keys(GROUPS).map((g) => `<option>${g}</option>`).join('')}</select></label>
      <p class="muted">Results update as you type. Data units use 1 KB = 1024 bytes.</p>
    </aside>`;

  const $ = (selector) => container.querySelector(selector);
  const [value, from, to, group] = ['.value', '.from', '.to', '.group'].map($);

  function update() {
    const output = $('.result');
    const table = $('.all');
    table.innerHTML = '';
    const number = Number(value.value);
    if (value.value === '' || !Number.isFinite(number)) {
      output.textContent = 'Enter a number';
      return;
    }
    if (group.value === 'Temperature' && convert('Temperature', number, from.value, 'Kelvin') < 0) {
      output.textContent = 'Below absolute zero';
      return;
    }
    output.textContent = `${format(number)} ${from.value} = ${format(convert(group.value, number, from.value, to.value))} ${to.value}`;
    for (const unit of Object.keys(GROUPS[group.value])) {
      const row = table.insertRow();
      row.insertCell().textContent = unit;
      row.insertCell().textContent = format(convert(group.value, number, from.value, unit));
    }
  }

  function fillUnits() {
    const options = Object.keys(GROUPS[group.value]).map((u) => `<option>${u}</option>`).join('');
    from.innerHTML = to.innerHTML = options;
    to.selectedIndex = 1;
    update();
  }

  group.addEventListener('change', fillUnits);
  [value, from, to].forEach((el) => el.addEventListener('input', update));
  $('.swap').addEventListener('click', () => {
    [from.value, to.value] = [to.value, from.value];
    update();
  });
  fillUnits();
}
