// How orders look on the staff screens, and how tables are named everywhere.
import { element } from './dom.js';
import { nameOf, text } from './language.js';

// A table called "3" is shown as "Table 3". Other names stay as they are.
export function tableTitle({ name, isTakeaway }) {
  if (isTakeaway) return text('takeaway');
  return /^\d+$/.test(name) ? text('tableNumber', { name }) : name;
}

export const orderTable = (order) => tableTitle({ name: order.tableName, isTakeaway: order.isTakeaway });

// The items of an order. The name of the group stays in front of each option,
// because "Less" alone could mean less sugar or less ice.
export function orderLines(order, showPrice = () => null) {
  return element('ul', { class: 'lines' }, order.items.map((item) => element('li', {},
    element('span', { class: 'quantity' }, item.quantity),
    element('div', { class: 'names' },
      element('strong', {}, nameOf(item)),
      item.options.length > 0 && element('span', { class: 'line-options' }, item.options.map((option) => (
        element('span', {}, element('small', {}, nameOf(option.group)), ' ', nameOf(option))))),
      item.note && element('span', { class: 'line-note' }, item.note)),
    showPrice(item))));
}

// The top of a ticket: number, table and how long ago.
export function ticketHead(order) {
  return element('div', { class: 'ticket-head' },
    element('strong', { class: 'number' }, `#${order.number}`),
    element('span', { class: 'table' }, orderTable(order)),
    element('span', { class: `minutes ${order.minutes >= LATE_MINUTES ? 'is-late' : ''}` },
      text('minutes', { count: order.minutes })));
}
const LATE_MINUTES = 15;
