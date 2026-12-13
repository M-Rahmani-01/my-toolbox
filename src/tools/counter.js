const STOP = new Set('the a an and or but of to in on at for with is are was were be been it this that as by from i you he she we they my your our his her their me us them so if not no do does did have has had will would can could'.split(' '));

export function analyse(text) {
  const words = [];
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    for (const part of new Intl.Segmenter(undefined, { granularity: 'word' }).segment(text)) if (part.isWordLike) words.push(part.segment);
  } else {
    words.push(...(text.match(/\S+/g) || []));
  }
  const characters = Array.from(text).length;
  const noSpaces = Array.from(text.replace(/\s/g, '')).length;
  const sentences = (text.match(/[^.!?।]+[.!?।]+|[^.!?।]+$/g) || []).filter((s) => s.trim()).length;
  const paragraphs = text.split(/\n\s*\n/).filter((p) => p.trim()).length;
  const lines = text === '' ? 0 : text.split('\n').length;
  const counts = new Map();
  for (const word of words) {
    const key = word.toLowerCase();
    if (key.length > 2 && !STOP.has(key) && !/^\d+$/.test(key)) counts.set(key, (counts.get(key) || 0) + 1);
  }
  const top = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 5);
  return { words: words.length, characters, noSpaces, sentences, paragraphs, lines, top };
}

const minutes = (count, perMinute) => {
  if (!count) return '0 sec';
  const seconds = Math.round((count / perMinute) * 60);
  return seconds < 60 ? `${seconds} sec` : `${Math.floor(seconds / 60)} min ${seconds % 60} sec`;
};

export function createWordCounter(container, actions, toast) {
  actions.innerHTML = `<button type="button" data-do="copy">Copy text</button><button type="button" data-do="clear">Clear</button>`;
  container.innerHTML = `
    <div class="board single">
      <textarea class="source" rows="14" placeholder="Type or paste your text here..." aria-label="Text to count"></textarea>
    </div>
    <aside class="settings">
      <h2>Statistics</h2>
      <table class="all stats"></table>
      <h2>Top words</h2>
      <p class="muted top">Nothing yet.</p>
    </aside>`;

  const $ = (selector) => container.querySelector(selector);
  const source = $('.source');

  function update() {
    const r = analyse(source.value);
    const rows = [['Words', r.words], ['Characters', r.characters], ['Characters (no spaces)', r.noSpaces], ['Sentences', r.sentences], ['Paragraphs', r.paragraphs], ['Lines', r.lines], ['Reading time', minutes(r.words, 200)], ['Speaking time', minutes(r.words, 130)]];
    const table = $('.stats');
    table.innerHTML = '';
    for (const [label, value] of rows) {
      const row = table.insertRow();
      row.insertCell().textContent = label;
      row.insertCell().textContent = value;
    }
    $('.top').textContent = r.top.length ? r.top.map(([word, count]) => `${word} (${count})`).join(', ') : 'Nothing yet.';
  }

  source.addEventListener('input', update);
  actions.addEventListener('click', async (event) => {
    const action = event.target.closest('[data-do]')?.dataset.do;
    if (action === 'clear') {
      source.value = '';
      update();
    }
    if (action === 'copy' && source.value) {
      try {
        await navigator.clipboard.writeText(source.value);
        toast('Text copied.');
      } catch {
        toast('Copy failed.');
      }
    }
  });
  update();
}