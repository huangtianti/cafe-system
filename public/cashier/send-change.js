// Sends a payment or another change, also when somebody touched the order
// while the cashier had a pop-up open.
import { api } from '/shared/api.js';
import { element } from '/shared/dom.js';
import { text } from '/shared/language.js';
import { formatUsd } from '/shared/money.js';
import { orderLines } from '/shared/tickets.js';
import { isSameOrder } from './same-order.js';

const MAX_TRIES = 3;

// send(orders) does the request. The server refuses it when an order is newer
// than on the screen. Then this looks at the newest orders:
// - Only the kitchen step moved: it sends again, and the cashier sees nothing.
// - Something else changed: it throws the error with "newOrders", so that the
//   pop-up can show them.
export async function sendChange(orders, send) {
  for (let tries = 1; ; tries += 1) {
    try {
      return await send(orders);
    } catch (error) {
      if (!['order_changed', 'order_paid'].includes(error.message)) throw error;
      const newOrders = await Promise.all(orders.map(({ id }) => api(`/api/staff/orders/${id}`)));
      const isSame = newOrders.every((order, place) => isSameOrder(orders[place], order));
      if (!isSame || tries === MAX_TRIES) throw Object.assign(error, { newOrders });
      orders = newOrders;
    }
  }
}

// The items, notes, discount and total of an order. The details use it, and
// the other pop-ups show it when the order has changed.
export const orderContents = (order, ...afterTotal) => [
  orderLines(order, (item) => element('span', { class: 'amount' }, formatUsd(item.totalCents))),
  order.note && element('p', { class: 'ticket-note' }, order.note),
  order.discountPercent > 0 && element('p', { class: 'sum' },
    element('span', {}, `${text('discount')} ${order.discountPercent}%, ${order.discountReason}`),
    element('span', { class: 'amount' }, `−${formatUsd(order.discountCents)}`)),
  element('p', { class: 'sum sum-total' },
    element('span', {}, text('total')),
    element('strong', {}, formatUsd(order.totalCents)),
    ...afterTotal),
];
