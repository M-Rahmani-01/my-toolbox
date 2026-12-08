import './style.css';

// All tools shown on the dashboard
const tools = [
  { name: 'Calculator', info: 'Standard and scientific' },
  { name: 'Image Tools', info: 'Convert, resize, compress' },
  { name: 'PDF Editor', info: 'Merge, reorder, images to PDF' },
  { name: 'Unit Converter', info: 'Length, weight, temperature' },
  { name: 'QR Generator', info: 'Text, link, Wi-Fi' },
  { name: 'Date and Age', info: 'Age and date difference' },
  { name: 'Finance', info: 'Percentage, GST, EMI' },
  { name: 'Password Generator', info: 'Strong random passwords' },
  { name: 'Word Counter', info: 'Words and characters' },
  { name: 'Passport Photo', info: 'Crop and print sheet' },
  { name: 'Background Remover', info: 'Transparent PNG' },
  { name: 'OCR', info: 'Text from scanned pages' },
  { name: 'Translator', info: 'Translate documents', online: true },
];

const home = document.querySelector('#home');
const panel = document.querySelector('#panel');
const toolList = document.querySelector('#tool-list');
const search = document.querySelector('#search');
const noResult = document.querySelector('#no-result');
const themeButton = document.querySelector('#theme-button');

// Show the tool cards that match the search text
function showTools(text) {
  const query = text.trim().toLowerCase();
  const matches = tools.filter((tool) =>
    (tool.name + ' ' + tool.info).toLowerCase().includes(query),
  );

  toolList.innerHTML = '';
  for (const tool of matches) {
    const card = document.createElement('button');
    card.type = 'button';
    card.className = 'card';
    card.innerHTML = `
      <strong>${tool.name}</strong>
      <span>${tool.info}</span>
      <small>${tool.online ? 'Sends text online' : 'Works on your device'}</small>
    `;
    card.addEventListener('click', () => openTool(tool));
    toolList.append(card);
  }
  noResult.hidden = matches.length > 0;
}

function openTool(tool) {
  home.hidden = true;
  panel.hidden = false;
  document.querySelector('#panel-title').textContent = tool.name;
  document.querySelector('#panel-text').textContent = 'This tool is coming soon.';
  document.querySelector('#panel-title').focus();
}

document.querySelector('#back-button').addEventListener('click', () => {
  panel.hidden = true;
  home.hidden = false;
  search.focus();
});

search.addEventListener('input', () => showTools(search.value));

// Light and dark theme
function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  themeButton.textContent = theme === 'dark' ? 'Light mode' : 'Dark mode';
  try {
    localStorage.setItem('theme', theme);
  } catch {
    // Storage may be blocked; the theme still works for this visit
  }
}

themeButton.addEventListener('click', () => {
  setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
});

let savedTheme = 'light';
try {
  savedTheme = localStorage.getItem('theme') || 'light';
} catch {
  // Keep the light theme
}

setTheme(savedTheme);
showTools('');