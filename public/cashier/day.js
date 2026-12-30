// All orders of one day, also served and cancelled ones.
import { api } from '/shared/api.js';
import { button, element } from '/shared/dom.js';
import { text } from '/shared/language.js';
import { formatUsd } from '/shared/money.js';
import { orderTable } from '/shared/tickets.js';
import { openDetails } from './details.js';

const container = document.querySelector('#day-orders');
const time = new Intl.DateTimeFormat('en-GB', { timeStyle: 'short', timeZone: 'Asia/Phnom_Penh' });
// The date in Phnom Penh, such as 2026-12-31. Sweden writes dates like this.
const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Phnom_Penh' });

let day = today();
let orders = null;
let problem = null;

export async function loadDay(reload) {
  const askedDay = day;
  try {
    const answer = await api(`/api/staff/orders?day=${askedDay}`);
    if (askedDay !== day) return; // The cashier already chose another day.
    orders = answer;
    problem = null;
  } catch (error) {
    problem = error;
  }
  drawDay(reload);
}

export function drawDay(reload) {
  container.replaceChildren(
    element('div', { class: 'day-head' },
      element('label', { for: 'day' }, text('day')),
      element('input', { id: 'day', type: 'date', value: day, max: today(), onchange: (event) => {
        if (!event.target.value) return;
        day = event.target.value;
        loadDay(reload);
      } }),
      day !== today() && button(text('today'), () => { day = today(); loadDay(reload); })),
    ...(problem
      ? [element('p', { class: 'problem', role: 'alert' }, text(problem.message))]
      : [orders?.length === 0 && element('p', { class: 'empty' }, text('noOrders')),
        orders?.length > 0 && element('div', { class: 'block' }, orders.toReversed().map((order) => orderRow(order, reload)))]
    ).filter(Boolean),
  );
}

const orderRow = (order, reload) => element('button', { type: 'button', class: `day-row is-${order.status}`, onclick: () => openDetails(order, reload) },
  element('strong', {}, `#${order.number}`),
  element('time', {}, time.format(new Date(order.createdAt))),
  element('span', { class: 'table' }, orderTable(order)),
  order.status !== 'cancelled' && element('span', { class: order.paidWith ? 'paid-mark' : 'day-status' }, text(order.paidWith ? 'paid' : 'notPaid')),
  element('span', { class: 'day-status' }, text(order.status === 'waiting' ? 'status_waiting_staff' : `status_${order.status}`)),
  element('span', { class: 'amount' }, formatUsd(order.totalCents)));
