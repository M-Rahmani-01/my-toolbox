import { createCommercial } from './commercial.js';
import { createScientific } from './scientific.js';

// Normal (commercial) calculator first; one click switches to scientific
export function createCalculator(container) {
  container.classList.add('calc-host');
  container.innerHTML = `
    <div class="switch" role="group" aria-label="Calculator type">
      <button type="button" data-type="normal">Normal</button>
      <button type="button" data-type="scientific">Scientific</button>
    </div>
    <div class="pane" data-pane="normal"></div>
    <div class="pane" data-pane="scientific"></div>`;

  const panes = [...container.querySelectorAll('.pane')];
  const buttons = [...container.querySelectorAll('[data-type]')];

  function use(type) {
    panes.forEach((pane) => (pane.hidden = pane.dataset.pane !== type));
    buttons.forEach((b) => b.setAttribute('aria-pressed', b.dataset.type === type));
  }

  createCommercial(panes[0]);
  createScientific(panes[1]);
  buttons.forEach((b) => b.addEventListener('click', () => use(b.dataset.type)));
  use('normal');
}
