// The customer's menu. The QR code opens it as /t/<code of the table>.
import { api, showCafeName } from '/shared/api.js';
import { button, element } from '/shared/dom.js';
import { nameOf, onLanguage, otherNameOf, text } from '/shared/language.js';
import { centsToRiel, formatRiel, formatUsd } from '/shared/money.js';
import { readLine } from '/shared/order-line.js';
import { tableTitle } from '/shared/tickets.js';
import { openCart } from './cart.js';
import { openItem } from '/shared/item-sheet.js';
import './staff-bar.js';
import { readCart, readSentOrders, saveCart } from './phone.js';

const tableCode = location.pathname.split('/')[2];
const page = document.querySelector('#menu');
const orderBar = document.querySelector('#order-bar');

let menu = null;
let problem = null;
let searchWords = '';

async function loadMenu() {
  try {
    menu = await api(`/api/tables/${tableCode}/menu`);
    problem = null;
  } catch (error) {
    // With a menu on the screen already, a short connection problem is no reason to hide it.
    if (menu && error.message === 'no_connection') return;
    problem = error;
  }
  draw();
}

function draw() {
  document.querySelector('#table-name').textContent = menu ? tableTitle(menu.table) : '';
  if (problem) {
    page.replaceChildren(element('div', { class: 'message', role: 'alert' },
      element('p', {}, text(problem.message)),
      problem.message !== 'old_qr_code' && button(text('tryAgain'), loadMenu)));
  } else if (menu) {
    page.replaceChildren(...drawMenu());
    drawResults();
  }
  drawOrderBar();
}

function drawMenu() {
  if (menu.items.length === 0) return [element('p', { class: 'message' }, text('menuNotReady'))];
  return [
    sentOrders(),
    element('input', {
      class: 'search', type: 'search', value: searchWords, autocomplete: 'off', enterkeyhint: 'search',
      placeholder: text('search'), 'aria-label': text('search'),
      oninput: (event) => { searchWords = event.target.value; drawResults(); },
    }),
    element('div', { id: 'results' }),
  ];
}

const sentOrders = () => {
  const orders = readSentOrders().filter((order) => order.tableCode === tableCode);
  return element('nav', { class: 'sent-orders', hidden: orders.length === 0, 'aria-label': text('sentOrders') },
    orders.map((order) => element('a', { class: 'button', href: `/o/${order.code}` }, text('seeStatus', { number: order.number }))));
};

// The part below the search box. It changes with each letter.
function drawResults() {
  const results = document.querySelector('#results');
  if (!results) return;
  const words = searchWords.trim().toLowerCase();
  if (words) {
    const found = menu.items.filter((item) => `${item.nameEn} ${item.nameKm}`.toLowerCase().includes(words));
    results.replaceChildren(found.length > 0
      ? element('ul', { class: 'items' }, found.map(itemRow))
      : element('p', { class: 'message' }, text('noResults', { words: searchWords.trim() })));
    return;
  }

  const sections = menu.categories.map((category) => element('section', { class: 'category' },
    element('h2', {}, nameOf(category), ' ', element('small', {}, otherNameOf(category))),
    element('ul', { class: 'items' },
      menu.items.filter((item) => item.categoryId === category.id).map(itemRow))));
  const tabs = menu.categories.map((category, place) => (
    button(nameOf(category), () => sections[place].scrollIntoView(), 'tab')));
  results.replaceChildren(element('nav', { class: 'tabs', 'aria-label': text('menu') }, tabs), ...sections);
  followScroll(tabs, sections);
}

// Marks the category that is on the screen now.
let observer;
function followScroll(tabs, sections) {
  observer?.disconnect();
  tabs[0].setAttribute('aria-current', 'true');
  observer = new IntersectionObserver((entries) => {
    const entry = entries.find((one) => one.isIntersecting);
    if (!entry) return;
    const current = tabs[sections.indexOf(entry.target)];
    tabs.forEach((tab) => tab.removeAttribute('aria-current'));
    current.setAttribute('aria-current', 'true');
    const strip = current.parentElement;
    strip.scrollLeft = current.offsetLeft - (strip.clientWidth - current.offsetWidth) / 2;
  }, { rootMargin: '-80px 0px -75% 0px' }); // Only a band near the top counts.
  sections.forEach((section) => observer.observe(section));
}

const itemRow = (item) => element('li', {},
  element('button', { class: 'item', type: 'button', disabled: item.isSoldOut, onclick: () => openItem(menu, item, addToCart) },
    item.photoUrl
      ? element('img', { src: item.photoUrl, alt: '', loading: 'lazy', width: 104, height: 104 })
      : element('span', { class: 'photo' }, nameOf(item).slice(0, 1)),
    element('span', { class: 'names' },
      element('strong', {}, nameOf(item)),
      element('small', {}, otherNameOf(item)),
      element('span', { class: 'price' },
        element('strong', {}, formatUsd(item.priceCents)), ' ',
        element('small', {}, formatRiel(centsToRiel(item.priceCents, menu.exchangeRate))),
        item.isSoldOut && element('span', { class: 'sold-out' }, text('soldOut'))))));

// ---- Cart ----

function addToCart(line) {
  const cart = readCart(tableCode);
  const choice = ({ itemId, optionIds, note }) => JSON.stringify([itemId, optionIds, note]);
  const same = cart.find((one) => choice(one) === choice(line));
  if (same) same.quantity += line.quantity;
  else cart.push(line);
  saveCart(tableCode, cart);
  drawOrderBar();
}

function drawOrderBar() {
  const cart = readCart(tableCode);
  orderBar.hidden = !menu || Boolean(problem) || cart.length === 0;
  if (orderBar.hidden) return;
  const count = cart.reduce((sum, line) => sum + line.quantity, 0);
  const totalCents = cart.reduce((sum, line) => sum + (readLine(menu, line)?.totalCents ?? 0), 0);
  orderBar.replaceChildren(element('button', { class: 'button button-main', type: 'button', onclick: showCart },
    element('span', { class: 'count' }, count),
    element('span', {}, text('seeOrder')),
    element('span', { class: 'amount' }, formatUsd(totalCents))));
}

const showCart = () => openCart({ tableCode, getMenu: () => menu, reloadMenu: loadMenu, onChange: drawOrderBar });

// Coming back to this page: something may be sold out by now.
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !document.querySelector('dialog')) loadMenu();
});
// The Back button can show an old copy of this page, with the cart already sent.
addEventListener('pageshow', (event) => { if (event.persisted) location.reload(); });

onLanguage(draw);
showCafeName().catch(() => {}); // The menu shows the connection problem.
await loadMenu();
