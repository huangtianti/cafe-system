// The kitchen screen: one column for each step. The big button moves an order on.
import { api } from '/shared/api.js';
import { startBoard } from '/shared/board.js';
import { button, element } from '/shared/dom.js';
import { text } from '/shared/language.js';
import { showProblem } from '/shared/problem.js';
import { orderLines, ticketHead } from '/shared/tickets.js';

// The columns, with the next status and the one before.
const COLUMNS = [
  { status: 'new', title: 'newOrders', next: 'preparing' },
  { status: 'preparing', title: 'status_preparing', next: 'ready', back: 'new' },
  { status: 'ready', title: 'status_ready', next: 'served', back: 'preparing' },
];

const container = document.querySelector('#board');

const board = startBoard({
  draw(orders) {
    container.replaceChildren(...COLUMNS.map((column) => {
      const own = orders.filter((order) => order.status === column.status);
      return element('section', { class: 'column' },
        element('h2', {}, text(column.title), element('span', { class: 'count' }, own.length)),
        own.length === 0 && element('p', { class: 'empty' }, text('noOrders')),
        own.map((order) => ticket(order, column)));
    }));
  },
  // Rings for each new order, and again when the cashier changes one.
  alertKey: (order) => (
    (order.status === 'new' || order.isChanged) && `${order.id}${order.isChanged ? ` ${order.version}` : ''}`
  ),
});

function ticket(order, { next, back }) {
  const move = (status) => async (event) => {
    event.currentTarget.disabled = true;
    try {
      await api(`/api/staff/orders/${order.id}/status`, { method: 'PUT', body: { version: order.version, status } });
    } catch (error) {
      showProblem(error);
      event.target.disabled = false;
    }
    await board.load();
  };
  const backButton = back && button('↩', move(back), 'button-back');
  backButton?.setAttribute('aria-label', text('stepBack', { status: text(`status_${back}`) }));

  return element('article', { class: 'ticket' },
    ticketHead(order),
    order.isChanged && element('p', { class: 'changed' }, text('orderWasChanged')),
    orderLines(order),
    order.note && element('p', { class: 'ticket-note' }, order.note),
    element('div', { class: 'ticket-buttons' },
      backButton, button(text(`action_${next}`), move(next), 'button-main')));
}
