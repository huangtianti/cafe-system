// The cashier makes a new order, or changes one: edit.html?id=12.
// Menu on the left, the order on the right.
import { api, makeRequestKey } from '/shared/api.js';
import { button, element } from '/shared/dom.js';
import { openItem, stepper } from '/shared/item-sheet.js';
import { showDoneLater } from '/shared/message.js';
import { nameOf, onLanguage, otherNameOf, text } from '/shared/language.js';
import { centsToRiel, discountOf, formatRiel, formatUsd } from '/shared/money.js';
import { MAX_NOTE, MAX_QUANTITY, readLine } from '/shared/order-line.js';
import { tableTitle } from '/shared/tickets.js';
import { sendChange } from './send-change.js';

const orderId = Number(new URLSearchParams(location.search).get('id')) || null;
const page = document.querySelector('#edit');
const requestKey = makeRequestKey();

let menu = null;
let order = null; // The order before the change. Empty for a new order.
let problem = '';

// What the cashier has typed and chosen so far.
let tableId = null;
let note = '';
let words = '';
// A line is { saved, quantity } for an item that was already in the order, or
// { itemId, optionIds, quantity, note } for a new one.
let lines = [];

async function start() {
  try {
    [menu, order] = await Promise.all([
      api('/api/staff/menu'), orderId && api(`/api/staff/orders/${orderId}`),
    ]);
  } catch (error) {
    if (error.message === 'login_required') return location.replace('/login/');
    return page.replaceChildren(element('p', { class: 'problem', role: 'alert' }, text(error.message)),
      button(text('tryAgain'), start));
  }
  if (order) {
    ({ tableId, note } = order);
    lines = order.items.map((item) => ({ saved: item, quantity: item.quantity }));
  }
  draw();
}

function draw() {
  document.querySelector('#title').textContent = order ? `${text('editOrder')} #${order.number}` : text('newOrder');
  if (!menu) return;
  page.replaceChildren(
    element('section', { class: 'choose' },
      element('input', {
        class: 'search', type: 'search', value: words, placeholder: text('search'), 'aria-label': text('search'), autocomplete: 'off',
        oninput: (event) => { words = event.target.value; drawTiles(); },
      }),
      element('div', { id: 'tiles' })),
    element('form', { class: 'order', id: 'order', onsubmit: send }),
    element('button', { type: 'button', class: 'button button-main', id: 'to-order', onclick: () => document.querySelector('#order').scrollIntoView() }));
  drawTiles();
  drawOrder();
}

// ---- Menu ----

function drawTiles() {
  const wanted = words.trim().toLowerCase();
  const fits = (item) => `${item.nameEn} ${item.nameKm}`.toLowerCase().includes(wanted);
  const groups = menu.categories
    .map((category) => ({ category, items: menu.items.filter((item) => item.categoryId === category.id && fits(item)) }))
    .filter(({ items }) => items.length > 0);
  document.querySelector('#tiles').replaceChildren(...(groups.length === 0
    ? [element('p', { class: 'help' }, text('noResults', { words: words.trim() }))]
    : groups.flatMap(({ category, items }) => [
      element('h2', {}, nameOf(category)),
      element('div', { class: 'tiles' }, items.map(tile)),
    ])));
}

const tile = (item) => element('button', { type: 'button', class: 'tile', disabled: item.isSoldOut, onclick: () => choose(item) },
  element('strong', {}, nameOf(item)),
  element('small', {}, otherNameOf(item)),
  element('span', { class: 'amount' }, item.isSoldOut ? text('soldOut') : formatUsd(item.priceCents)));

// An item without options goes into the order with one press.
function choose(item) {
  if (item.optionGroupIds.length > 0) openItem(menu, item, add);
  else add({ itemId: item.id, optionIds: [], quantity: 1, note: '' });
}

function add(line) {
  const choice = (one) => JSON.stringify([one.itemId, one.optionIds, one.note]);
  const same = lines.find((one) => !one.saved && choice(one) === choice(line));
  if (same) same.quantity = Math.min(MAX_QUANTITY, same.quantity + line.quantity);
  else lines.push(line);
  drawOrder();
}

// ---- Order ----

// The name, options and price of a line. "totalCents" is missing when a new
// item cannot be ordered any more.
function describe(line) {
  if (line.saved) {
    const { saved, quantity } = line;
    return { item: saved, options: saved.options, note: saved.note, totalCents: (saved.totalCents / saved.quantity) * quantity };
  }
  const priced = readLine(menu, line);
  return {
    item: menu.items.find((one) => one.id === line.itemId),
    options: priced?.choices.map(({ option }) => option) ?? [],
    note: line.note,
    totalCents: priced?.totalCents,
  };
}

const fullTotal = () => lines.reduce((sum, line) => sum + (describe(line).totalCents ?? 0), 0);

function drawOrder() {
  const fullCents = fullTotal();
  const discountPercent = order?.discountPercent ?? 0;
  const discountCents = discountOf(fullCents, discountPercent);
  const totalCents = fullCents - discountCents;
  const canSend = lines.length > 0 && lines.every((line) => describe(line).totalCents !== undefined);

  document.querySelector('#order').replaceChildren(...[
    element('fieldset', {},
      element('legend', {}, text('tableOrTakeaway')),
      element('div', { class: 'choices table-choices' }, menu.tables.map((table) => element('label', {},
        element('input', { type: 'radio', name: 'table', checked: table.id === tableId, onchange: () => {
          tableId = table.id;
          if (problem !== 'chooseTable') return;
          problem = '';
          drawOrder();
        } }),
        table.isTakeaway ? tableTitle(table) : table.name)))),
    lines.length === 0 && element('p', { class: 'help empty-order' }, text('emptyOrder')),
    element('ul', { class: 'order-lines' }, lines.map(orderLine)),
    element('div', { class: 'note' },
      element('label', { for: 'note' }, text('note')),
      element('input', { id: 'note', value: note, maxlength: MAX_NOTE, autocomplete: 'off', oninput: (event) => { note = event.target.value; } })),
    discountPercent > 0 && element('p', { class: 'sum' },
      element('span', {}, `${text('discount')} ${discountPercent}%`),
      element('span', { class: 'amount' }, `−${formatUsd(discountCents)}`)),
    element('p', { class: 'sum sum-total' },
      element('span', {}, text('total')),
      element('strong', {}, formatUsd(totalCents)),
      element('small', {}, formatRiel(centsToRiel(totalCents, order?.exchangeRate ?? menu.exchangeRate)))),
    element('p', { class: 'problem', role: 'alert' }, problem && text(problem)),
    element('button', { class: 'button button-main send', disabled: !canSend }, text(order ? 'saveChanges' : 'sendToKitchen')),
    !order && element('button', { class: 'button send', value: 'pay', disabled: !canSend }, text('sendAndPay')),
  ].filter(Boolean));

  // On a phone the order is below the menu. This button goes there.
  const count = lines.reduce((sum, line) => sum + line.quantity, 0);
  const jump = document.querySelector('#to-order');
  jump.hidden = count === 0;
  jump.textContent = `${text('seeOrder')} (${count})  ${formatUsd(totalCents)}`;
}

function orderLine(line) {
  const { item, options, note: lineNote, totalCents } = describe(line);
  const change = (step) => {
    if (line.quantity + step < 1) lines.splice(lines.indexOf(line), 1);
    else line.quantity = Math.min(MAX_QUANTITY, line.quantity + step);
    drawOrder();
  };
  return element('li', {},
    element('div', { class: 'names' },
      element('strong', {}, item ? nameOf(item) : text('soldOut')),
      options.length > 0 && element('small', {}, options.map(nameOf).join(', ')),
      lineNote && element('small', {}, `“${lineNote}”`),
      totalCents === undefined && element('span', { class: 'problem' }, text('cannotOrderLine'))),
    totalCents !== undefined && element('span', { class: 'amount' }, formatUsd(totalCents)),
    stepper(element('output', {}, line.quantity), change));
}

async function send(event) {
  event.preventDefault();
  problem = tableId ? '' : 'chooseTable';
  if (problem) return drawOrder();
  const payNow = event.submitter?.value === 'pay';
  for (const node of document.querySelectorAll('.send')) node.disabled = true;

  const body = {
    tableId,
    note,
    shownTotalCents: fullTotal(),
    lines: lines.map(({ saved, ...line }) => (saved ? { id: saved.id, quantity: line.quantity } : line)),
  };
  try {
    if (order) {
      await sendChange([order], ([{ id, version }]) => (
        api(`/api/staff/orders/${id}`, { method: 'PUT', body: { ...body, version } })
      ));
      showDoneLater('saved');
      return location.replace('/cashier/');
    }
    const { code, number } = await api('/api/staff/orders', { method: 'POST', body: { ...body, requestKey } });
    showDoneLater('orderSent', { number });
    location.replace(payNow ? `/cashier/?pay=${code}` : '/cashier/');
  } catch (error) {
    problem = error.message;
    if (problem === 'menu_changed') menu = await api('/api/staff/menu').catch(() => menu);
    draw();
  }
}

onLanguage(draw);
await start();
