// Translator. It uses the translator built into Chrome when the browser has it (on your device, nothing is sent).
// Otherwise it uses the free MyMemory service on the internet.
import { icon } from '../icons.js';

export const LANGUAGES = [
  ['en', 'English'], ['hi', 'Hindi'], ['ur', 'Urdu'], ['mr', 'Marathi'], ['bn', 'Bengali'], ['ta', 'Tamil'], ['te', 'Telugu'],
  ['gu', 'Gujarati'], ['kn', 'Kannada'], ['ml', 'Malayalam'], ['pa', 'Punjabi'], ['or', 'Odia'], ['ne', 'Nepali'], ['ar', 'Arabic'],
  ['fa', 'Persian'], ['fr', 'French'], ['de', 'German'], ['es', 'Spanish'], ['pt', 'Portuguese'], ['it', 'Italian'], ['ru', 'Russian'],
  ['tr', 'Turkish'], ['ja', 'Japanese'], ['ko', 'Korean'], ['zh-CN', 'Chinese (Simplified)'], ['id', 'Indonesian'], ['vi', 'Vietnamese'],
  ['th', 'Thai'], ['nl', 'Dutch'], ['pl', 'Polish'], ['sv', 'Swedish'], ['he', 'Hebrew'],
];
const NAMES = Object.fromEntries(LANGUAGES);
const MAX_CHARS = 5000;
const CHUNK = 450; // MyMemory accepts about 500 characters per request

// Cuts text into lines, and long lines into pieces the online service accepts
export function splitText(text, size = CHUNK) {
  return text.split('\n').map((line) => {
    if (line.length <= size) return [line];
    const pieces = [];
    let current = '';
    for (const sentence of line.split(/(?<=[.!?।۔])\s+/)) {
      for (let part = sentence; part.length; ) {
        let cut = part;
        if (part.length > size) {
          const space = part.lastIndexOf(' ', size);
          cut = part.slice(0, space > size * 0.5 ? space : size);
        }
        part = part.slice(cut.length).trimStart();
        if (current && current.length + cut.length + 1 > size) {
          pieces.push(current);
          current = cut;
        } else current = current ? `${current} ${cut}` : cut;
      }
    }
    if (current) pieces.push(current);
    return pieces;
  });
}

const decode = (html) => {
  const area = document.createElement('textarea');
  area.innerHTML = html;
  return area.value;
};

export function createTranslator(container, actions, toast) {
  actions.innerHTML = `<button type="button" data-do="copy">${icon('Copy')} Copy translation</button><button type="button" data-do="clear">Clear</button>`;
  const options = (withAuto) => (withAuto ? '<option value="auto">Detect language</option>' : '') + LANGUAGES.map(([code, name]) => `<option value="${code}">${name}</option>`).join('');
  container.innerHTML = `
    <div class="board single">
      <div class="tr-bar">
        <select class="tr-from" aria-label="Translate from">${options(true)}</select>
        <button type="button" class="tr-swap" data-do="swap" aria-label="Swap languages" title="Swap languages">${icon('ArrowLeftRight')}</button>
        <select class="tr-to" aria-label="Translate to">${options(false)}</select>
      </div>
      <div class="tr-grid">
        <div class="tr-box">
          <textarea class="tr-in" rows="12" maxlength="${MAX_CHARS}" placeholder="Type or paste your text here..." aria-label="Text to translate"></textarea>
          <small class="muted tr-count">0 / ${MAX_CHARS}</small>
        </div>
        <div class="tr-box">
          <textarea class="tr-out" rows="12" readonly placeholder="The translation appears here." aria-label="Translation"></textarea>
          <div class="tr-tools"><small class="muted tr-note"></small><button type="button" data-do="listen" aria-label="Listen" title="Listen">${icon('Volume2')} Listen</button></div>
        </div>
      </div>
    </div>
    <aside class="settings">
      <h2>Translate</h2>
      <button type="button" class="primary" data-do="go">Translate</button>
      <p class="muted tr-engine"></p>
      <details class="tr-more">
        <summary>More about limits</summary>
        <p class="muted">The online service allows about 5,000 characters a day for free. If you add your email below, it allows about 50,000. Your email is sent to that service only for this.</p>
        <label class="field">Email (optional)<input type="email" class="tr-mail" autocomplete="email" placeholder="name@example.com" /></label>
      </details>
    </aside>`;

  const $ = (selector) => container.querySelector(selector);
  const input = $('.tr-in');
  const output = $('.tr-out');
  const from = $('.tr-from');
  const to = $('.tr-to');
  const go = $('[data-do=go]');
  to.value = 'hi';
  let busy = false;
  let lastSource = 'en';

  const chromeCode = (code) => (code === 'zh-CN' ? 'zh' : code);
  const hasChrome = () => typeof self !== 'undefined' && 'Translator' in self;
  $('.tr-engine').textContent = hasChrome()
    ? 'This browser can translate on your device for many languages. Nothing is sent anywhere for those. Other languages use a free online service.'
    : 'The text is sent to a free online service (MyMemory) to be translated. Do not enter private or secret information.';
  try {
    $('.tr-mail').value = localStorage.getItem('toolbox-translate-mail') || '';
  } catch { /* storage may be blocked */ }

  const count = () => {
    $('.tr-count').textContent = `${Array.from(input.value).length} / ${MAX_CHARS}`;
  };
  input.addEventListener('input', count);

  // Looks for a language: Chrome's detector first, then the online one decides
  async function detect(text) {
    if ('LanguageDetector' in self) {
      try {
        const detector = await self.LanguageDetector.create();
        const [best] = await detector.detect(text.slice(0, 600));
        if (best && best.confidence > 0.4) return best.detectedLanguage;
      } catch { /* falls back below */ }
    }
    return null;
  }

  async function withChrome(text, source, target) {
    if (!hasChrome()) return null;
    const pair = { sourceLanguage: chromeCode(source), targetLanguage: chromeCode(target) };
    try {
      const state = await self.Translator.availability(pair);
      if (state === 'unavailable') return null;
      // The first time, the browser may download a small language pack. If that takes too long, the online service is used instead.
      const translator = await Promise.race([
        self.Translator.create({
          ...pair,
          monitor(monitor) {
            monitor.addEventListener('downloadprogress', (event) => {
              $('.tr-note').textContent = `Downloading the language pack... ${Math.round(event.loaded * 100)}%`;
            });
          },
        }),
        new Promise((resolve) => setTimeout(() => resolve(null), 90000)),
      ]);
      if (!translator) return null;
      const lines = [];
      for (const line of text.split('\n')) lines.push(line.trim() ? await translator.translate(line) : '');
      return lines.join('\n');
    } catch {
      return null;
    }
  }

  async function withOnline(text, source, target) {
    const mail = $('.tr-mail').value.trim();
    const lines = splitText(text);
    const results = lines.map((pieces) => pieces.map(() => ''));
    const jobs = [];
    lines.forEach((pieces, l) => pieces.forEach((piece, p) => piece.trim() && jobs.push([l, p, piece])));
    let next = 0;
    let failure = null;
    async function worker() {
      while (next < jobs.length && !failure) {
        const [l, p, piece] = jobs[next++];
        const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(piece)}&langpair=${encodeURIComponent(`${source === 'auto' ? 'Autodetect' : source}|${target}`)}${mail ? `&de=${encodeURIComponent(mail)}` : ''}`;
        try {
          const response = await fetch(url);
          const data = await response.json();
          const said = String(data?.responseData?.translatedText || '');
          if (/MYMEMORY WARNING|ALL AVAILABLE FREE TRANSLATIONS/i.test(said) || Number(data?.responseStatus) === 429) failure = 'limit';
          else if (Number(data?.responseStatus) !== 200 || !said) failure = 'failed';
          else results[l][p] = decode(said);
        } catch {
          failure = 'network';
        }
      }
    }
    await Promise.all([worker(), worker(), worker()]);
    if (failure) throw new Error(failure);
    return results.map((pieces) => pieces.join(' ')).join('\n');
  }

  async function translate() {
    if (busy) return;
    const text = input.value.replace(/\r\n/g, '\n');
    if (!text.trim()) return toast('Type or paste some text first.');
    let source = from.value;
    let detected = false;
    const target = to.value;
    if (source !== 'auto' && source === target) return toast('Choose two different languages.');
    busy = true;
    go.disabled = true;
    go.textContent = 'Translating...';
    $('.tr-note').textContent = '';
    try {
      if (source === 'auto') {
        const found = await detect(text);
        if (found) {
          const code = LANGUAGES.find(([c]) => c.toLowerCase() === found.toLowerCase() || c.split('-')[0] === found.split('-')[0]);
          if (code) {
            source = code[0];
            detected = true;
          }
        }
      }
      if (source !== 'auto' && source === target) {
        output.value = text;
        $('.tr-note').textContent = 'The text is already in this language.';
      } else {
        let result = source === 'auto' ? null : await withChrome(text, source, target);
        let where = 'on your device';
        if (result == null) {
          result = await withOnline(text, source, target);
          where = 'online (MyMemory)';
        }
        output.value = result;
        lastSource = source;
        $('.tr-note').textContent = `${source === 'auto' ? 'Language detected automatically. ' : `${detected ? 'Detected: ' : ''}${NAMES[source]} to ${NAMES[target]}. `}Translated ${where}.`;
        try {
          if ($('.tr-mail').value.trim()) localStorage.setItem('toolbox-translate-mail', $('.tr-mail').value.trim());
        } catch { /* storage may be blocked */ }
      }
    } catch (error) {
      output.value = '';
      toast(
        error.message === 'limit' ? 'The free daily limit of the online service is used up. Try again tomorrow, or add your email under "More about limits".'
          : error.message === 'network' ? 'Could not reach the translation service. Check your internet.'
            : 'The translation did not work. Try a shorter text or other languages.',
      );
    }
    busy = false;
    go.disabled = false;
    go.textContent = 'Translate';
  }

  function swap() {
    const left = from.value === 'auto' ? lastSource : from.value;
    const right = to.value;
    from.value = right;
    to.value = left;
    if (output.value) {
      input.value = output.value;
      output.value = '';
      count();
    }
  }

  function listen() {
    const text = output.value.trim();
    if (!text) return toast('Translate something first.');
    if (!('speechSynthesis' in self)) return toast('This browser cannot read text aloud.');
    const voice = new SpeechSynthesisUtterance(text);
    voice.lang = to.value;
    speechSynthesis.cancel();
    speechSynthesis.speak(voice);
  }

  async function copy() {
    if (!output.value) return toast('There is nothing to copy yet.');
    try {
      await navigator.clipboard.writeText(output.value);
      toast('Copied.');
    } catch {
      output.select();
      toast('Press Ctrl + C to copy.');
    }
  }

  const act = (event) => {
    const action = event.target.closest('[data-do]')?.dataset.do;
    if (action === 'go') translate();
    if (action === 'swap') swap();
    if (action === 'listen') listen();
    if (action === 'copy') copy();
    if (action === 'clear') {
      input.value = '';
      output.value = '';
      $('.tr-note').textContent = '';
      count();
    }
  };
  container.addEventListener('click', act);
  actions.addEventListener('click', act);
  input.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && (event.ctrlKey || event.metaKey)) translate();
  });
  window.addEventListener('pagehide', () => speechSynthesis?.cancel?.());
}