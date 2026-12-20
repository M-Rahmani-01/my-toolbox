import './style.css';
import { groups, tools } from './data.js';
import { layouts } from './workspaces.js';
import { createPdfEditor } from './tools/pdf.js';
import { createCalculator } from './tools/calculator.js';
import { createImageTools } from './tools/image.js';
import { createUnitConverter } from './tools/units.js';
import { icon, placeIcons } from './icons.js';
import { createQrGenerator } from './tools/qr.js';
import { createFinanceTools } from './tools/finance.js';
import { createDateTools } from './tools/dates.js';
import { createPasswordGenerator } from './tools/password.js';
import { createWordCounter } from './tools/counter.js';
import { createPassportPhoto } from './tools/passport.js';
import { createBackgroundRemover } from './tools/background.js';
import { createOcrScanner } from './tools/ocr.js';
import { createDocumentConverter } from './tools/converter.js';
import { createPdfTextEditor } from './tools/pdfedit.js';
import { createTranslator } from './tools/translator.js';

const $ = (selector) => document.querySelector(selector);
const main = $('#main');
const sidebar = $('#sidebar');

let openTabs = []; // tool ids with an open tab
let active = 'home';
const views = new Map(); // each tab keeps its own screen, so work is not lost

// Messages are also listed under the bell
const notices = [];
let unread = 0;

function drawNotices() {
  $('#badge').textContent = unread;
  $('#badge').hidden = unread === 0;
  const list = $('#notices');
  list.innerHTML = '<strong>Notifications</strong>';
  for (const text of notices.length ? notices : ['No notifications yet.']) {
    const row = document.createElement('p');
    row.textContent = text; // file names may appear here, so never use innerHTML
    list.append(row);
  }
}

function setNotices(open) {
  $('#notices').hidden = !open;
  $('#bell-button').setAttribute('aria-expanded', open);
  if (open) unread = 0;
  drawNotices();
}

function toast(message) {
  notices.unshift(message);
  notices.length = Math.min(notices.length, 6);
  unread += 1;
  drawNotices();

  const box = $('#toast');
  box.textContent = message;
  box.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (box.hidden = true), 3000);
}

function createView(id) {
  const view = document.createElement('section');
  const tool = tools.find((t) => t.id === id);

  if (!tool) {
    view.innerHTML = `
      <p class="crumbs">Tools / Dashboard</p>
      <h1>Dashboard</h1>
      <p class="muted">Choose a tool to open it in its own tab.</p>
      <div class="grid">${tools
        .map((t) => `<button type="button" class="card" data-open="${t.id}"><span class="tile">${icon(t.icon)}</span><strong>${t.name}</strong><small>${t.info}</small></button>`)
        .join('')}</div>`;
    return view;
  }

  view.innerHTML = `
    <p class="crumbs">Tools / ${tool.group} / ${tool.name}</p>
    <div class="heading">
      <div>
        <h1>${tool.name}</h1>
        <p class="muted">${tool.info}</p>
        <span class="pill">${tool.online ? icon('Globe') + ' May send text online' : icon('Lock') + ' Local engine'}</span>
      </div>
      <div class="actions"></div>
    </div>
    <div class="workspace"></div>`;

  const workspace = view.querySelector('.workspace');
  if (id === 'pdf') {
    createPdfEditor(workspace, view.querySelector('.actions'), toast);
  } else if (id === 'calculator') {
    createCalculator(workspace);
  } else if (id === 'units') {
    createUnitConverter(workspace);
   } else if (id === 'images') {
    createImageTools(workspace, view.querySelector('.actions'), toast);
    }  else if (id === 'finance') {
    createFinanceTools(workspace);
   } else if (id === 'pdfedit') {
  createPdfTextEditor(workspace, view.querySelector('.actions'), toast);
   } else if (id === 'translator') {
  createTranslator(workspace, view.querySelector('.actions'), toast);
   } else if (id === 'converter') {
   createDocumentConverter(workspace, view.querySelector('.actions'), toast);
    } else if (id === 'ocr') {
    createOcrScanner(workspace, view.querySelector('.actions'), toast);
    } else if (id === 'background') {
    createBackgroundRemover(workspace, view.querySelector('.actions'), toast);
    } else if (id === 'passport') {
    createPassportPhoto(workspace, view.querySelector('.actions'), toast);} else if (id === 'password') {
    createPasswordGenerator(workspace, toast);
    } else if (id === 'counter') {
    createWordCounter(workspace, view.querySelector('.actions'), toast);} else if (id === 'dates') {
    createDateTools(workspace);
    }else if (id === 'qr') {
    createQrGenerator(workspace, view.querySelector('.actions'), toast);
    }else {
    const layout = layouts[id];
    workspace.innerHTML = `
      <div class="board single">${layout.work}</div>
      <aside class="settings">
        <h2>Settings</h2>
        ${layout.panel}
        <button type="button" class="primary" disabled>${layout.action}</button>
        <p class="muted">This tool will start working in a later phase.</p>
      </aside>`;
  }
  return view;
}

function drawTabs() {
  const tab = (id, iconName, name, closable) => `
    <div class="tab ${active === id ? 'active' : ''}">
      <button type="button" data-open="${id}">${icon(iconName)} ${name}</button>
      ${closable ? `<button type="button" data-close="${id}" aria-label="Close ${name}">${icon('X')}</button>` : ''}
    </div>`;

  $('#tabs').innerHTML =
    tab('home', 'House', 'Dashboard', false) +
    openTabs.map((id) => tools.find((t) => t.id === id)).map((t) => tab(t.id, t.icon, t.name, true)).join('');
}

function drawSidebar() {
  const query = $('#filter').value.trim().toLowerCase();
  const item = (tool) => `
    <button type="button" class="item ${active === tool.id ? 'active' : ''}" data-open="${tool.id}">
      ${icon(tool.icon)}${tool.name}${tool.online ? '<em>Online</em>' : ''}
    </button>`;
  const matches = (tool) => (tool.name + ' ' + tool.info).toLowerCase().includes(query);

  const recent = openTabs.slice(-3).reverse().map((id) => tools.find((t) => t.id === id));
  const sections = [{ name: 'Open recently', tools: recent }, ...groups];

  $('#nav').innerHTML =
    sections
      .map((section) => ({ ...section, tools: section.tools.filter(matches) }))
      .filter((section) => section.tools.length)
      .map((section) => `<h3>${section.name}</h3>${section.tools.map(item).join('')}`)
      .join('') || '<p class="muted">No tool found.</p>';
}

// Background picture for each group of tools
const backgrounds = { Compute: 'compute', 'Media and Docs': 'media', 'Text and Web': 'text' };

function open(id) {
  main.dataset.bg = backgrounds[tools.find((t) => t.id === id)?.group] || 'dashboard';
  if (id !== 'home' && !openTabs.includes(id)) openTabs.push(id);
  if (!views.has(id)) {
    views.set(id, createView(id));
    main.append(views.get(id));
  }
  active = id;
  views.forEach((view, key) => (view.hidden = key !== id));
  sidebar.classList.remove('open');
  drawTabs();
  drawSidebar();
}

function close(id) {
  const index = openTabs.indexOf(id);
  openTabs.splice(index, 1);
  views.get(id).remove();
  views.delete(id);
  open(active === id ? openTabs[index - 1] || 'home' : active);
}

document.addEventListener('click', (event) => {
  const target = event.target.closest('[data-open], [data-close], [data-message]');
  if (!target) return;
  if (target.dataset.open) open(target.dataset.open);
  if (target.dataset.close) close(target.dataset.close);
  if (target.dataset.message) toast(target.dataset.message);
});

$('#filter').addEventListener('input', drawSidebar);
$('#menu-button').addEventListener('click', () => sidebar.classList.toggle('open'));

// The top search opens the first matching tool when Enter is pressed
$('#search').addEventListener('keydown', (event) => {
  if (event.key !== 'Enter') return;
  const query = event.target.value.trim().toLowerCase();
  const tool = query && tools.find((t) => (t.name + ' ' + t.info).toLowerCase().includes(query));
  if (tool) {
    event.target.value = '';
    open(tool.id);
  } else {
    toast('No tool found.');
  }
});

document.addEventListener('keydown', (event) => {
  if (event.ctrlKey && event.key.toLowerCase() === 'k') {
    event.preventDefault();
    $('#search').focus();
  }
});

// Dark and light theme
function setTheme(theme) {
  document.documentElement.dataset.theme = theme;
  try {
    localStorage.setItem('theme', theme);
  } catch {
    // Storage may be blocked; the theme still works for this visit
  }
}

document.querySelectorAll('[data-theme-toggle]').forEach((button) =>
  button.addEventListener('click', () => {
    setTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark');
  }),
);

$('#bell-button').addEventListener('click', () => setNotices($('#notices').hidden));
document.addEventListener('click', (event) => {
  if (!event.target.closest('.bell')) setNotices(false);
});
document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') setNotices(false);
});

let savedTheme = 'dark';
try {
  savedTheme = localStorage.getItem('theme') || 'dark';
} catch {
  // Keep the dark theme
}

setTheme(savedTheme);
placeIcons();
drawNotices();
open('home');
