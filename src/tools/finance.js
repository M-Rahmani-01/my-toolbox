// Pure calculation helpers (exported so they can be tested)
export const round2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

export function emi(principal, yearlyRate, months) {
  if (!(principal > 0) || !(months > 0) || yearlyRate < 0) return null;
  const r = yearlyRate / 12 / 100;
  const payment = r === 0 ? principal / months : (principal * r * (1 + r) ** months) / ((1 + r) ** months - 1);
  return { payment, total: payment * months, interest: payment * months - principal };
}

// Year by year: how much of the EMIs went to the loan and how much to interest
export function emiSchedule(principal, yearlyRate, months) {
  const total = Math.round(months);
  const base = emi(principal, yearlyRate, total);
  if (!base) return null;
  const r = yearlyRate / 12 / 100;
  let balance = principal;
  const years = [];
  for (let m = 1; m <= total; m++) {
    const interest = balance * r;
    const paid = Math.min(base.payment - interest, balance);
    balance -= paid;
    const year = Math.ceil(m / 12);
    years[year - 1] ||= { year, principal: 0, interest: 0, balance: 0 };
    years[year - 1].principal += paid;
    years[year - 1].interest += interest;
    years[year - 1].balance = Math.max(balance, 0);
  }
  return years;
}

// A monthly SIP: money put in at the start of each month, growing at a yearly rate
export function sip(monthly, yearlyRate, years) {
  if (!(monthly > 0) || !(years > 0) || !(yearlyRate >= 0)) return null;
  const n = Math.round(years * 12);
  const i = yearlyRate / 12 / 100;
  const value = (m) => (i === 0 ? monthly * m : monthly * (((1 + i) ** m - 1) / i) * (1 + i));
  const rows = [];
  for (let y = 1; y <= Math.ceil(n / 12); y++) {
    const m = Math.min(y * 12, n);
    rows.push({ year: y, invested: monthly * m, value: value(m) });
  }
  const final = rows[rows.length - 1];
  return { invested: final.invested, value: final.value, gain: final.value - final.invested, rows };
}

// Simple or compound interest. "perYear" is how many times a year the interest is added (compound only)
export function interest(principal, yearlyRate, years, kind, perYear = 1) {
  if (!(principal > 0) || !(years > 0) || !(yearlyRate >= 0)) return null;
  const amount = kind === 'simple' ? principal * (1 + (yearlyRate / 100) * years) : principal * (1 + yearlyRate / 100 / perYear) ** (perYear * years);
  return { amount, interest: amount - principal };
}

export function gst(amount, rate, mode) {
  if (!(amount >= 0) || !(rate >= 0)) return null;
  if (mode === 'add') {
    const tax = (amount * rate) / 100;
    return { base: amount, tax, total: amount + tax };
  }
  const base = amount / (1 + rate / 100);
  return { base, tax: amount - base, total: amount };
}

const inr = (n) => '₹ ' + round2(n).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const num = (n) => String(Number(n.toPrecision(10)));

const PERCENT_MODES = {
  'What is X% of Y?': { a: 'Percentage (X)', b: 'Number (Y)', run: (x, y) => `${num(x)}% of ${num(y)} = ${num((x * y) / 100)}` },
  'X is what % of Y?': { a: 'Number (X)', b: 'Total (Y)', run: (x, y) => (y === 0 ? null : `${num(x)} is ${num((x / y) * 100)}% of ${num(y)}`) },
  'Increase Y by X%': { a: 'Percentage (X)', b: 'Number (Y)', run: (x, y) => `${num(y)} + ${num(x)}% = ${num(y * (1 + x / 100))}` },
  'Decrease Y by X%': { a: 'Percentage (X)', b: 'Number (Y)', run: (x, y) => `${num(y)} − ${num(x)}% = ${num(y * (1 - x / 100))}` },
  'Change from X to Y': { a: 'Old value (X)', b: 'New value (Y)', run: (x, y) => (x === 0 ? null : `${num(((y - x) / Math.abs(x)) * 100)}% ${y >= x ? 'increase' : 'decrease'}`) },
};

export function createFinanceTools(container) {
  container.innerHTML = `
    <div class="board single">
      <div class="finance">
        <section data-mode="Percentage">
          <label class="field">Percentage type<select class="pmode">${Object.keys(PERCENT_MODES).map((m) => `<option>${m}</option>`).join('')}</select></label>
          <label class="field pa"><span></span><input class="x" type="number" step="any" /></label>
          <label class="field pb"><span></span><input class="y" type="number" step="any" /></label>
          <output class="result" aria-live="polite"></output>
        </section>
        <section data-mode="GST" hidden>
          <label class="field">Amount (₹)<input class="amount" type="number" step="any" min="0" /></label>
          <label class="field">GST rate<select class="rate"><option>0</option><option>3</option><option>5</option><option>12</option><option selected>18</option><option>28</option><option value="custom">Custom…</option></select></label>
          <label class="field custom" hidden>Custom rate (%)<input class="customrate" type="number" step="any" min="0" /></label>
          <label class="field">Amount is<select class="gmode"><option value="add">Without GST (add GST)</option><option value="remove">With GST (remove GST)</option></select></label>
          <output class="result" aria-live="polite"></output>
          <table class="all"></table>
        </section>
        <section data-mode="SIP" hidden>
          <label class="field">Monthly investment (₹)<input class="sipamount" type="number" step="any" min="0" /></label>
          <label class="field">Expected return (% per year)<input class="siprate" type="number" step="any" min="0" value="12" /></label>
          <label class="field">Years<input class="sipyears" type="number" step="any" min="0" value="10" /></label>
          <output class="result" aria-live="polite"></output>
          <table class="all"></table>
          <table class="all schedule"></table>
        </section>
        <section data-mode="Interest" hidden>
          <label class="field">Amount (₹)<input class="iamount" type="number" step="any" min="0" /></label>
          <label class="field">Interest rate (% per year)<input class="irate2" type="number" step="any" min="0" /></label>
          <label class="field">Years<input class="iyears" type="number" step="any" min="0" value="5" /></label>
          <label class="field">Type<select class="ikind"><option value="compound">Compound interest</option><option value="simple">Simple interest</option></select></label>
          <label class="field icomp">Interest added<select class="iper"><option value="1">Every year</option><option value="2">Every 6 months</option><option value="4">Every 3 months</option><option value="12">Every month</option></select></label>
          <output class="result" aria-live="polite"></output>
          <table class="all"></table>
        </section>
        <section data-mode="EMI" hidden>
          <label class="field">Loan amount (₹)<input class="principal" type="number" step="any" min="0" /></label>
          <label class="field">Interest rate (% per year)<input class="irate" type="number" step="any" min="0" /></label>
          <label class="field">Period<input class="period" type="number" step="any" min="0" value="5" /></label>
          <label class="field">Period unit<select class="unit"><option value="12">Years</option><option value="1">Months</option></select></label>
          <output class="result" aria-live="polite"></output>
          <table class="all"></table>
          <table class="all schedule"></table>
        </section>
      </div>
    </div>
    <aside class="settings">
      <h2>Settings</h2>
      <label class="field">Calculator<select class="mode"><option>Percentage</option><option>GST</option><option>EMI</option><option>SIP</option><option value="Interest">Simple and compound interest</option></select></label>
      <p class="muted">Results update as you type. GST slabs: 0, 3, 5, 12, 18, 28 %. EMI uses the standard reducing-balance formula. SIP assumes the money is invested at the start of each month. Results are estimates, not promises. Nothing is uploaded.</p>
    </aside>`;

  const $ = (selector) => container.querySelector(selector);
  const section = (name) => container.querySelector(`[data-mode="${name}"]`);
  const val = (el) => (el.value === '' ? NaN : Number(el.value));
  const table = (el, rows) => {
    el.innerHTML = '';
    for (const [label, value] of rows) {
      const row = el.insertRow();
      row.insertCell().textContent = label;
      row.insertCell().textContent = value;
    }
  };

  // A table with a header row
  const grid = (el, rows) => {
    el.innerHTML = '';
    if (!rows) return;
    rows.forEach((cells, i) => {
      const row = el.insertRow();
      for (const cell of cells) {
        const c = row.insertCell();
        c.textContent = cell;
        if (i === 0) c.style.fontWeight = '600';
      }
    });
  };

  function update() {
    const mode = $('.mode').value;
    ['Percentage', 'GST', 'EMI', 'SIP', 'Interest'].forEach((m) => (section(m).hidden = m !== mode));

    if (mode === 'Percentage') {
      const config = PERCENT_MODES[$('.pmode').value];
      $('.pa span').textContent = config.a;
      $('.pb span').textContent = config.b;
      const [x, y] = [val($('.x')), val($('.y'))];
      const out = $('[data-mode="Percentage"] .result');
      out.textContent = Number.isFinite(x) && Number.isFinite(y) ? config.run(x, y) ?? 'Cannot divide by zero' : 'Enter both numbers';
    }

    if (mode === 'GST') {
      const custom = $('.rate').value === 'custom';
      $('.custom').hidden = !custom;
      const rate = custom ? val($('.customrate')) : Number($('.rate').value);
      const result = gst(val($('.amount')), rate, $('.gmode').value);
      const out = $('[data-mode="GST"] .result');
      const rows = $('[data-mode="GST"] .all');
      if (!result) {
        out.textContent = 'Enter an amount and a rate';
        rows.innerHTML = '';
      } else {
        out.textContent = `Total: ${inr(result.total)}`;
        table(rows, [['Amount without GST', inr(result.base)], [`GST (${num(rate)}%)`, inr(result.tax)], ['CGST + SGST (half each)', `${inr(result.tax / 2)} + ${inr(result.tax / 2)}`], ['Amount with GST', inr(result.total)]]);
      }
    }

    if (mode === 'EMI') {
      const months = val($('.period')) * Number($('.unit').value);
      const result = emi(val($('.principal')), val($('.irate')), months);
      const out = $('[data-mode="EMI"] .result');
      const rows = $('[data-mode="EMI"] .all');
      if (!result) {
        out.textContent = 'Enter amount, rate and period';
        rows.innerHTML = '';
      } else {
        out.textContent = `Monthly EMI: ${inr(result.payment)}`;
        table(rows, [['Loan amount', inr(val($('.principal')))], ['Total interest', inr(result.interest)], ['Total payment', inr(result.total)], ['Number of months', num(months)]]);
      }
      const years = result && months <= 600 ? emiSchedule(val($('.principal')), val($('.irate')), months) : null;
      grid($('[data-mode="EMI"] .schedule'), years && [['Year', 'Loan paid', 'Interest paid', 'Balance'], ...years.map((y) => [y.year, inr(y.principal), inr(y.interest), inr(y.balance)])]);
    }

    if (mode === 'SIP') {
      const result = sip(val($('.sipamount')), val($('.siprate')), val($('.sipyears')));
      const out = $('[data-mode="SIP"] .result');
      const rows = $('[data-mode="SIP"] .all');
      if (!result) {
        out.textContent = 'Enter the monthly amount, return and years';
        rows.innerHTML = '';
        grid($('[data-mode="SIP"] .schedule'), null);
      } else {
        out.textContent = `Value after ${num(val($('.sipyears')))} years: ${inr(result.value)}`;
        table(rows, [['Total invested', inr(result.invested)], ['Estimated gain', inr(result.gain)], ['Estimated value', inr(result.value)]]);
        grid($('[data-mode="SIP"] .schedule'), result.rows.length <= 60 ? [['Year', 'Invested', 'Value'], ...result.rows.map((r) => [r.year, inr(r.invested), inr(r.value)])] : null);
      }
    }

    if (mode === 'Interest') {
      const kind = $('.ikind').value;
      $('.icomp').hidden = kind === 'simple';
      const result = interest(val($('.iamount')), val($('.irate2')), val($('.iyears')), kind, Number($('.iper').value));
      const out = $('[data-mode="Interest"] .result');
      const rows = $('[data-mode="Interest"] .all');
      if (!result) {
        out.textContent = 'Enter amount, rate and years';
        rows.innerHTML = '';
      } else {
        out.textContent = `Final amount: ${inr(result.amount)}`;
        table(rows, [['Amount you start with', inr(val($('.iamount')))], [kind === 'simple' ? 'Simple interest' : 'Compound interest', inr(result.interest)], ['Final amount', inr(result.amount)]]);
      }
    }
  }

  container.addEventListener('input', update);
  container.addEventListener('change', update);
  update();
}