import * as math from './mathmodes.js';

export const MODES = {
  comp: 'COMP', cmplx: 'CMPLX', stat: 'STAT', base: 'BASE-N', eqn: 'EQN',
  matrix: 'MATRIX', table: 'TABLE', vector: 'VECTOR', const: 'CONST',
};

const input = (name, label, value) => `<label class="field">${label}<input name="${name}" value="${value}" /></label>`;
const area = (name, label, value) => `<label class="field">${label}<textarea name="${name}" rows="3">${value}</textarea></label>`;
const choose = (name, label, options) => `<label class="field">${label}<select name="${name}">${options.map((o) => `<option>${o}</option>`).join('')}</select></label>`;

// Each mode: form fields and the function that gives result lines
const forms = {
  cmplx: {
    title: 'Complex numbers',
    fields: input('a', 'z1 real part', 3) + input('b', 'z1 imaginary part', 4) + input('c', 'z2 real part', 1) + input('d', 'z2 imaginary part', -2)
      + choose('op', 'Operation', ['z1 + z2', 'z1 − z2', 'z1 × z2', 'z1 ÷ z2', 'Modulus and argument of z1', 'Conjugate of z1']),
    run: (v, angle) => math.complex(...['a', 'b', 'c', 'd'].map((k) => math.numbers(v[k])[0]), v.op, angle),
  },
  stat: {
    title: 'Statistics and linear regression',
    fields: area('x', 'x values (separate with space or comma)', '2, 4, 6, 8') + area('y', 'y values (leave empty for one variable)', ''),
    run: (v) => math.statistics(v.x, v.y),
  },
  base: {
    title: 'Number systems',
    fields: choose('base', 'Input base', ['Decimal', 'Binary', 'Octal', 'Hexadecimal']) + input('a', 'First number', 25)
      + choose('op', 'Operation', ['Convert', '+', '−', '×', '÷', 'AND', 'OR', 'XOR', 'NOT']) + input('b', 'Second number', 7),
    run: (v) => math.baseN(v.base, v.a, v.op, v.b),
  },
  eqn: {
    title: 'Equation solver',
    fields: choose('type', 'Type', ['Quadratic', 'Cubic', '2 unknowns', '3 unknowns'])
      + area('values', 'Coefficients. Quadratic: a b c. Linear: one equation per line, e.g. 2 1 5 means 2x + y = 5', '1 -5 6'),
    run: (v) => math.equation(v.type, v.values),
  },
  matrix: {
    title: 'Matrix (up to 4 × 4, one row per line)',
    fields: area('a', 'Matrix A', '1 2\n3 4') + area('b', 'Matrix B', '5 6\n7 8')
      + choose('op', 'Operation', ['A + B', 'A − B', 'A × B', 'Determinant A', 'Inverse A', 'Transpose A']),
    run: (v) => math.matrix(v.op, v.a, v.b),
  },
  table: {
    title: 'Function table',
    fields: input('f', 'f(x), e.g. x^2+2x or sin(x)', 'x^2') + input('start', 'Start', 1) + input('end', 'End', 5) + input('step', 'Step', 1),
    run: (v, angle) => math.table(v.f, v.start, v.end, v.step, angle),
  },
  vector: {
    title: 'Vectors (2D or 3D)',
    fields: input('a', 'Vector A', '1 2 3') + input('b', 'Vector B', '4 5 6')
      + choose('op', 'Operation', ['A + B', 'A − B', 'Dot A·B', 'Cross A×B', '|A|', 'Angle between']),
    run: (v, angle) => math.vector(v.op, v.a, v.b, angle),
  },
};

export function createModePanel(id, getAngle) {
  const panel = document.createElement('form');
  panel.className = 'solver';

  if (id === 'const') {
    panel.innerHTML = `<h2>Physical constants</h2><table>${math.CONSTANTS.map(([n, v]) => `<tr><th>${n}</th><td>${v}</td></tr>`).join('')}</table>`;
    return panel;
  }

  const form = forms[id];
  panel.innerHTML = `<h2>${form.title}</h2>${form.fields}
    <button type="submit" class="primary">Solve</button>
    <pre class="answer" aria-live="polite">Result appears here</pre>`;
  panel.addEventListener('submit', (event) => {
    event.preventDefault();
    const answer = panel.querySelector('.answer');
    try {
      answer.textContent = form.run(Object.fromEntries(new FormData(panel)), getAngle()).join('\n');
    } catch (error) {
      answer.textContent = error.message;
    }
  });
  return panel;
}
