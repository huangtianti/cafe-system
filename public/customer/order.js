// The status page of one order. It asks the server for news every 5 seconds.
import { api, showCafeName } from '/shared/api.js';
import { button, element } from '/shared/dom.js';
import { nameOf, onLanguage, text } from '/shared/language.js';
import { centsToRiel, formatRiel, formatUsd } from '/shared/money.js';
import { tableTitle } from '/shared/tickets.js';
import './staff-bar.js';
import { readSentOrders } from './phone.js';

const STEPS = ['waiting', 'new', 'preparing', 'ready', 'served'];
// The words under the bar. "Served" fills the bar, and needs no word of its own.
const STEP_NAMES = ['stepSent', 'status_new', 'status_preparing', 'status_ready'];
const FIVE_SECONDS = 5000;

const orderCode = location.pathname.split('/')[2];
const page = document.querySelector('#order');

let order = null;
let problem = null;
let timer;

async function load() {
  clearTimeout(timer);
  const before = JSON.stringify([order, problem?.message]);
  try {
    order = await api(`/api/orders/${orderCode}`);
    problem = null;
  } catch (error) {
    problem = error;
  }
  // Draw only when something changed, so a screen reader does not repeat itself.
  if (JSON.stringify([order, problem?.message]) !== before) draw();

  const isFinished = order?.status === 'cancelled' || (order?.status === 'served' && order.isPaid) || problem?.message === 'not_found';
  // A phone in a pocket does not need news.
  if (!isFinished && document.visibilityState === 'visible') timer = setTimeout(load, FIVE_SECONDS);
}

function draw() {
  if (!order) {
    if (problem) {
      page.replaceChildren(element('div', { class: 'message', role: 'alert' },
        element('p', {}, text(problem.message)), button(text('tryAgain'), load)));
    }
    return;
  }

  const { status, isTakeaway } = order;
  const step = STEPS.indexOf(status);
  const helpKey = status === 'ready' && isTakeaway ? 'help_ready_takeaway' : `help_${status}`;
  const sent = readSentOrders().find((one) => one.code === orderCode);

  page.replaceChildren(...[
    sent && element('a', { class: 'back', href: `/t/${sent.tableCode}` }, `← ${text('backToMenu')}`),
    element('h1', {}, text('orderNumber', { number: order.number })),
    element('p', { class: 'where' }, tableTitle({ name: order.tableName, isTakeaway })),
    // The bar gets longer with each step.
    status !== 'cancelled' && element('div', { 'aria-hidden': 'true' },
      element('div', { class: 'progress' }, element('div', { class: `step-${step + 1}` })),
      element('div', { class: 'step-names' }, STEP_NAMES.map((name, place) => (
        element('span', { class: place <= step && 'is-done' }, text(name)))))),
    element('div', { class: 'status', role: 'status' },
      element('p', { class: 'status-name' }, text(`status_${status}`)),
      element('p', {}, text(helpKey))),
    problem
      ? element('p', { class: 'problem', role: 'alert' }, text('connectionLost'))
      : !['served', 'cancelled'].includes(status) && element('p', { class: 'help' }, text('updatesAlone')),

    element('ul', { class: 'cart' }, order.items.map((item) => element('li', {},
      element('div', { class: 'names' },
        element('strong', {}, `${item.quantity} × ${nameOf(item)}`),
        item.options.length > 0 && element('small', {}, item.options.map(nameOf).join(', ')),
        item.note && element('small', {}, `“${item.note}”`)),
      element('span', { class: 'amount' }, formatUsd(item.totalCents))))),
    order.note && element('p', { class: 'order-note' }, `${text('note')}: ${order.note}`),
    order.discountCents > 0 && element('p', { class: 'discount' },
      element('span', {}, text('discount')), element('span', { class: 'amount' }, `−${formatUsd(order.discountCents)}`)),
    element('p', { class: 'total' },
      element('span', {}, text('total')),
      element('strong', {}, formatUsd(order.totalCents)),
      element('small', {}, formatRiel(centsToRiel(order.totalCents, order.exchangeRate)))),
    status !== 'cancelled' && element('p', { class: order.isPaid ? 'is-paid' : 'not-paid' }, text(order.isPaid ? 'paidThanks' : 'payHow')),
    // Customers save the picture and open it in their bank app, or scan it with another phone.
    // Not before the cafe has accepted the order.
    !['waiting', 'cancelled'].includes(status) && !order.isPaid && order.khqrUrl && element('figure', {},
      element('img', { class: 'qr', src: order.khqrUrl, alt: 'KHQR' }),
      element('a', { class: 'button', href: order.khqrUrl, download: true }, text('saveKhqr')),
      element('figcaption', { class: 'help' }, text('khqrCustomerHelp'))),
    sent && element('a', { class: 'button more', href: `/t/${sent.tableCode}` }, text('orderMore')),
  ].filter(Boolean));
}

document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible') load();
});

onLanguage(draw);
showCafeName().catch(() => {}); // The order shows the connection problem.
await load();
