// All maths uses plain year/month/day numbers (UTC), so time zones and daylight saving never change the result
const parse = (text) => {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text || '')) return null;
  const [y, m, d] = text.split('-').map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d ? { y, m, d } : null;
};
const toUtc = ({ y, m, d }) => Date.UTC(y, m - 1, d);
const daysIn = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
const DAY = 86400000;
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const weekday = (p) => WEEKDAYS[new Date(toUtc(p)).getUTCDay()];

// Difference between two dates as years, months, days (a must not be after b)
export function difference(a, b) {
  let totalMonths = (b.y - a.y) * 12 + (b.m - a.m);
  if (b.d < a.d) totalMonths--;
  const anchor = parse(addToDate(a, 0, totalMonths, 0, 1)); // start date moved forward by whole months
  return { years: Math.floor(totalMonths / 12), months: totalMonths % 12, days: Math.round((toUtc(b) - toUtc(anchor)) / DAY), total: Math.round((toUtc(b) - toUtc(a)) / DAY) };
}

export function addToDate(p, years, months, days, sign) {
  const totalMonths = p.y * 12 + (p.m - 1) + sign * (years * 12 + months);
  const y = Math.floor(totalMonths / 12);
  const m = (totalMonths % 12 + 12) % 12 + 1;
  const d = Math.min(p.d, daysIn(y, m)); // 31 Jan + 1 month = 28/29 Feb
  return iso(Date.UTC(y, m - 1, d) + sign * days * DAY);
}

// Weekend is a list of weekday numbers (0 = Sunday ... 6 = Saturday)
export function workingDays(a, b, weekend = [0, 6]) {
  let count = 0;
  let off = 0;
  for (let t = toUtc(a); t <= toUtc(b); t += DAY) {
    if (weekend.includes(new Date(t).getUTCDay())) off++;
    else count++;
  }
  return { working: count, weekend: off, total: count + off };
}

// Moves forward (or back, when days is negative) by a number of working days. The start day itself is not counted.
export function addWorkingDays(p, days, weekend = [0, 6]) {
  let t = toUtc(p);
  const step = days < 0 ? -1 : 1;
  for (let left = Math.abs(days); left > 0; ) {
    t += step * DAY;
    if (!weekend.includes(new Date(t).getUTCDay())) left--;
  }
  return iso(t);
}

export function nextBirthday(dob, today) {
  let y = today.y;
  const make = (year) => ({ y: year, m: dob.m, d: dob.m === 2 && dob.d === 29 && daysIn(year, 2) === 28 ? 28 : dob.d });
  let next = make(y);
  if (toUtc(next) < toUtc(today)) next = make(y + 1);
  return next;
}

const todayText = () => {
  const n = new Date();
  return `${n.getFullYear()}-${String(n.getMonth() + 1).padStart(2, '0')}-${String(n.getDate()).padStart(2, '0')}`;
};
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const pretty = (p) => `${p.d} ${['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'][p.m - 1]} ${p.y}`;

export function createDateTools(container) {
  container.innerHTML = `
    <div class="board single">
      <div class="finance dates">
        <section data-mode="Age calculator">
          <label class="field">Date of birth<input class="dob" type="date" /></label>
          <label class="field">Age as on<input class="asOn" type="date" /></label>
          <output class="result" aria-live="polite"></output>
          <table class="all"></table>
        </section>
        <section data-mode="Date difference" hidden>
          <label class="field">From date<input class="from" type="date" /></label>
          <label class="field">To date<input class="to" type="date" /></label>
          <output class="result" aria-live="polite"></output>
          <table class="all"></table>
        </section>
        <section data-mode="Working days" hidden>
          <label class="field">From date<input class="wfrom" type="date" /></label>
          <label class="field">To date<input class="wto" type="date" /></label>
          <label class="field">Days off<select class="wweek"><option value="0,6">Saturday and Sunday</option><option value="0">Sunday only</option></select></label>
          <label class="field">Holidays in between (optional)<input class="wholi" type="number" min="0" step="1" value="0" /></label>
          <output class="result" aria-live="polite"></output>
          <table class="all"></table>
        </section>
        <section data-mode="Add working days" hidden>
          <label class="field">Start date<input class="astart" type="date" /></label>
          <label class="field">Working days to add<input class="adays" type="number" step="1" value="10" /></label>
          <label class="field">Days off<select class="aweek"><option value="0,6">Saturday and Sunday</option><option value="0">Sunday only</option></select></label>
          <output class="result" aria-live="polite"></output>
        </section>
        <section data-mode="Add or subtract" hidden>
          <label class="field">Start date<input class="start" type="date" /></label>
          <label class="field">Action<select class="sign"><option value="1">Add</option><option value="-1">Subtract</option></select></label>
          <label class="field">Years<input class="yy" type="number" min="0" step="1" value="0" /></label>
          <label class="field">Months<input class="mm" type="number" min="0" step="1" value="0" /></label>
          <label class="field">Days<input class="dd" type="number" min="0" step="1" value="0" /></label>
          <output class="result" aria-live="polite"></output>
        </section>
      </div>
    </div>
    <aside class="settings">
      <h2>Settings</h2>
      <label class="field">Calculator<select class="mode"><option>Age calculator</option><option>Date difference</option><option>Add or subtract</option><option>Working days</option><option>Add working days</option></select></label>
      <p class="muted">Results update as you pick dates. Nothing is uploaded.</p>
    </aside>`;

  const $ = (selector) => container.querySelector(selector);
  const section = (name) => container.querySelector(`[data-mode="${name}"]`);
  const out = (name) => section(name).querySelector('.result');
  const rows = (name, data) => {
    const table = section(name).querySelector('.all');
    table.innerHTML = '';
    for (const [label, value] of data) {
      const row = table.insertRow();
      row.insertCell().textContent = label;
      row.insertCell().textContent = value;
    }
  };
  const clearRows = (name) => (section(name).querySelector('.all').innerHTML = '');
  $('.asOn').value = todayText();
  $('.to').value = todayText();
  $('.start').value = todayText();
  $('.wfrom').value = todayText();
  $('.wto').value = todayText();
  $('.astart').value = todayText();

  function update() {
    const mode = $('.mode').value;
    ['Age calculator', 'Date difference', 'Add or subtract', 'Working days', 'Add working days'].forEach((m) => (section(m).hidden = m !== mode));

    if (mode === 'Age calculator') {
      const dob = parse($('.dob').value);
      const on = parse($('.asOn').value);
      if (!dob || !on) { out(mode).textContent = 'Pick your date of birth'; clearRows(mode); return; }
      if (toUtc(dob) > toUtc(on)) { out(mode).textContent = 'Date of birth is after the chosen date'; clearRows(mode); return; }
      const age = difference(dob, on);
      const next = nextBirthday(dob, on);
      const left = difference(on, next);
      out(mode).textContent = `${plural(age.years, 'year')}, ${plural(age.months, 'month')}, ${plural(age.days, 'day')}`;
      rows(mode, [
        ['Born on', `${weekday(dob)}, ${pretty(dob)}`],
        ['Total months', String(age.years * 12 + age.months)],
        ['Total weeks', String(Math.floor(age.total / 7))],
        ['Total days', age.total.toLocaleString('en-IN')],
        ['Next birthday', left.total === 0 ? 'Today!' : `${weekday(next)}, ${pretty(next)} (in ${plural(left.total, 'day')})`],
      ]);
    }

    if (mode === 'Date difference') {
      const a = parse($('.from').value);
      const b = parse($('.to').value);
      if (!a || !b) { out(mode).textContent = 'Pick both dates'; clearRows(mode); return; }
      const [first, second] = toUtc(a) <= toUtc(b) ? [a, b] : [b, a];
      const gap = difference(first, second);
      out(mode).textContent = `${plural(gap.years, 'year')}, ${plural(gap.months, 'month')}, ${plural(gap.days, 'day')}`;
      rows(mode, [['Total days', gap.total.toLocaleString('en-IN')], ['Total weeks', `${Math.floor(gap.total / 7)} weeks ${gap.total % 7} days`], ['Total months', String(gap.years * 12 + gap.months)]]);
    }

    if (mode === 'Working days') {
      const a = parse($('.wfrom').value);
      const b = parse($('.wto').value);
      const holidays = Number($('.wholi').value);
      if (!a || !b || !Number.isInteger(holidays) || holidays < 0) { out(mode).textContent = 'Pick both dates'; clearRows(mode); return; }
      const [first, second] = toUtc(a) <= toUtc(b) ? [a, b] : [b, a];
      const result = workingDays(first, second, $('.wweek').value.split(',').map(Number));
      const working = Math.max(0, result.working - holidays);
      out(mode).textContent = `${plural(working, 'working day')}`;
      rows(mode, [['Dates counted', `${pretty(first)} to ${pretty(second)} (both included)`], ['All days', String(result.total)], ['Days off (weekends)', String(result.weekend)], ['Holidays taken off', String(holidays)], ['Working days', String(working)]]);
    }

    if (mode === 'Add working days') {
      const start = parse($('.astart').value);
      const days = Number($('.adays').value);
      if (!start || !Number.isInteger(days) || Math.abs(days) > 5000) { out(mode).textContent = 'Pick a date and a whole number'; return; }
      const result = parse(addWorkingDays(start, days, $('.aweek').value.split(',').map(Number)));
      out(mode).textContent = `${weekday(result)}, ${pretty(result)}`;
    }

    if (mode === 'Add or subtract') {
      const start = parse($('.start').value);
      const [y, m, d] = ['.yy', '.mm', '.dd'].map((s) => Number($(s).value));
      if (!start || [y, m, d].some((n) => !Number.isInteger(n) || n < 0)) { out(mode).textContent = 'Pick a date and whole numbers'; return; }
      const result = parse(addToDate(start, y, m, d, Number($('.sign').value)));
      out(mode).textContent = `${weekday(result)}, ${pretty(result)}`;
    }
  }

  container.addEventListener('input', update);
  container.addEventListener('change', update);
  update();
}