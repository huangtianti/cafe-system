// Shows one section of the owner screen at a time. The address says which one:
// /owner/#menu, /owner/#tables, and so on.
//
// Each section file has two functions:
//   load()              gets the data from the server
//   draw(data, reload)  gives back the elements to show
import { button, element } from '/shared/dom.js';
import { onLanguage, text } from '/shared/language.js';
import * as cafe from './cafe.js';
import * as home from './home.js';
import * as log from './log.js';
import * as menu from './menu.js';
import * as options from './options.js';
import * as reports from './reports.js';
import * as staff from './staff.js';
import * as tables from './tables.js';

const sections = { home, menu, options, tables, staff, reports, cafe, log };
const container = document.querySelector('#section');

let shown = null; // { section, data }

const sectionName = () => (location.hash.slice(1) in sections ? location.hash.slice(1) : 'home');

function draw() {
  if (shown) container.replaceChildren(...shown.section.draw(shown.data, load));
}

async function load() {
  const name = sectionName();
  try {
    const data = await sections[name].load();
    if (name !== sectionName()) return; // The owner already opened another section.
    shown = { section: sections[name], data };
    draw();
  } catch (error) {
    if (error.message === 'login_required') return location.replace('/login/');
    shown = null;
    container.replaceChildren(
      element('p', { class: 'problem', role: 'alert' }, text(error.message)),
      button(text('tryAgain'), load),
    );
  }
}

function openSection() {
  for (const link of document.querySelectorAll('.sections a')) {
    const isOpen = link.getAttribute('href') === `#${sectionName()}`;
    link.toggleAttribute('aria-current', isOpen);
    if (isOpen) link.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  load();
}

addEventListener('hashchange', openSection);
// Coming back from another tab: the numbers of today may be different.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && sectionName() === 'home') load();
});
onLanguage(draw);
openSection();
