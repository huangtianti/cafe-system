// The kitchen screen: one column for each step. The big button moves an order on.
import { startBoard } from '/shared/board.js';
import { button, element } from '/shared/dom.js';
import { text } from '/shared/language.js';
import { moveOrder, STEP_BACK } from '/shared/move-order.js';
import { orderLines, ticketHead } from '/shared/tickets.js';

const COLUMNS = [
  { status: 'new', title: 'newOrders', next: 'preparing', empty: 'emptyInKitchen' },
  { status: 'preparing', title: 'status_preparing', next: 'ready', empty: 'emptyPreparing' },
  { status: 'ready', title: 'status_ready', next: 'served', empty: 'emptyReady' },
];

const container = document.querySelector('#board');

const board = startBoard({
  draw(orders) {
    container.replaceChildren(...COLUMNS.map((column) => {
      const own = orders.filter((order) => order.status === column.status);
      return element('section', { class: 'column' },
        element('h2', {}, text(column.title), element('span', { class: 'count' }, own.length)),
        own.length === 0 && element('p', { class: 'empty' }, text(column.empty)),
        own.map((order) => ticket(order, column)));
    }));
  },
  // Rings for each new order, and again when the cashier changes one.
  alertKey: (order) => (
    (order.status === 'new' || order.isChanged) && `${order.id}${order.isChanged ? ` ${order.version}` : ''}`
  ),
});

function ticket(order, { status, next }) {
  const move = (to) => (event) => moveOrder(event, order, to, board.load);
  const back = STEP_BACK[status];
  const backButton = back && button(`↩ ${text('back')}`, move(back), 'button-back');
  backButton?.setAttribute('aria-label', text('stepBack', { status: text(`status_${back}`) }));

  return element('article', { class: 'ticket' },
    ticketHead(order),
    order.isChanged && element('p', { class: 'changed' }, text('orderWasChanged')),
    orderLines(order),
    order.note && element('p', { class: 'ticket-note' }, order.note),
    element('div', { class: 'ticket-buttons' },
      backButton, button(text(`action_${next}`), move(next), 'button-main')));
}
