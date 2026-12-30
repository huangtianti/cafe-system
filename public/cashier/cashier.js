// The cashier screen: open orders (#open), orders to pay (#unpaid), and all
// orders of one day (#day).
import { startBoard } from '/shared/board.js';
import { button, element } from '/shared/dom.js';
import { onLanguage, text } from '/shared/language.js';
import { formatUsd } from '/shared/money.js';
import { orderLines, ticketHead } from '/shared/tickets.js';
import { moveOrder } from '/shared/move-order.js';
import { drawDay, loadDay } from './day.js';
import { openDetails } from './details.js';
import { canBePaid, drawUnpaid, openPay } from './pay.js';

const COLUMNS = [
  { statuses: ['waiting'], title: 'status_waiting_staff', empty: 'emptyToAccept' },
  { statuses: ['new', 'preparing'], title: 'inKitchen', empty: 'emptyInKitchen' },
  { statuses: ['ready'], title: 'status_ready', empty: 'emptyReady' },
];

const openOrders = document.querySelector('#open-orders');
const unpaidOrders = document.querySelector('#unpaid-orders');
const dayOrders = document.querySelector('#day-orders');
const sections = { open: openOrders, unpaid: unpaidOrders, day: dayOrders };

const board = startBoard({
  draw(orders) {
    openOrders.replaceChildren(...COLUMNS.map(({ statuses, title, empty }) => {
      const own = orders.filter((order) => statuses.includes(order.status));
      return element('section', { class: 'column' },
        element('h2', {}, text(title), element('span', { class: 'count' }, own.length)),
        own.length === 0 && element('p', { class: 'empty' }, text(empty)),
        own.map(ticket));
    }));
    unpaidOrders.replaceChildren(...drawUnpaid(orders, reload, openDetails));
    document.querySelector('#unpaid-count').textContent = orders.filter(canBePaid).length;
    const waiting = orders.filter((order) => order.status === 'waiting').length;
    const waitingCount = document.querySelector('#waiting-count');
    waitingCount.textContent = waiting;
    waitingCount.hidden = waiting === 0;
    payNewOrder(orders);
  },
  // A customer is waiting for an answer, so this rings until somebody reacts.
  alertKey: (order) => order.status === 'waiting' && String(order.id),
  repeats: true,
});

const reload = () => Promise.all([board.load(), !dayOrders.hidden && loadDay(reload)]);

// "Send and take payment" on the page for a new order opens /cashier/?pay=<code>.
function payNewOrder(orders) {
  const code = new URLSearchParams(location.search).get('pay');
  if (!code) return;
  history.replaceState(null, '', location.pathname); // So a reload does not ask again.
  const order = orders.find((one) => one.code === code);
  if (order && canBePaid(order)) openPay([order], reload);
}

function ticket(order) {
  const next = { waiting: 'new', ready: 'served' }[order.status];
  return element('article', { class: `ticket is-${order.status}` },
    ticketHead(order),
    ['new', 'preparing'].includes(order.status)
      && element('p', { class: 'step' }, text(order.status === 'new' ? 'notStarted' : 'status_preparing')),
    orderLines(order),
    order.note && element('p', { class: 'ticket-note' }, order.note),
    element('p', { class: 'ticket-total' },
      order.paidWith && element('span', { class: 'paid-mark' }, text('paid')),
      canBePaid(order) && button(text('pay'), () => openPay([order], reload), 'button-pay'),
      order.discountPercent > 0 && element('small', {}, `−${order.discountPercent}%`),
      element('strong', {}, formatUsd(order.totalCents))),
    element('div', { class: 'ticket-buttons' },
      button(text('details'), () => openDetails(order, reload)),
      next && button(text(`action_${next}`), (event) => moveOrder(event, order, next, reload), 'button-main')));
}

function openSection() {
  const name = location.hash.slice(1) in sections ? location.hash.slice(1) : 'open';
  for (const [key, section] of Object.entries(sections)) section.hidden = key !== name;
  for (const link of document.querySelectorAll('.sections a[href^="#"]')) {
    link.toggleAttribute('aria-current', link.getAttribute('href') === `#${name}`);
  }
  if (name === 'day') loadDay(reload);
}

addEventListener('hashchange', openSection);
onLanguage(() => drawDay(reload));
openSection();
