// Owner: the start page. What happens now, and how an order moves from the
// customer to the cashier and the kitchen.
import { api } from '/shared/api.js';
import { chooseCustomerTable } from '/shared/customer-view.js';
import { button, element } from '/shared/dom.js';
import { text } from '/shared/language.js';
import { formatUsd } from '/shared/money.js';
import { today } from './reports.js';

export async function load() {
  const day = today();
  const [report, orders, menu, tables, settings] = await Promise.all([
    api(`/api/owner/reports?from=${day}&to=${day}`), api('/api/staff/orders/open'),
    api('/api/owner/menu'), api('/api/owner/tables'), api('/api/owner/settings'),
  ]);
  return { report, orders, menu, tables, settings };
}

export function draw({ report: { totals }, orders, menu, tables, settings }) {
  const count = (...statuses) => orders.filter((order) => statuses.includes(order.status)).length;
  const toPay = orders.filter((order) => !order.paidWith && order.status !== 'waiting').length;
  const setup = [
    menu.items.length === 0 && ['#menu', 'setupMenu'],
    tables.every((table) => table.isTakeaway) && ['#tables', 'setupTables'],
    !settings.khqrUrl && ['#cafe', 'setupKhqr'],
  ].filter(Boolean);

  return [
    element('div', { class: 'section-head' }, element('h1', {}, text('today'))),
    element('section', { class: 'block sales home-sales' },
      element('div', { class: 'sales-main' },
        element('span', {}, text('sales')),
        element('strong', {}, formatUsd(totals.salesCents - totals.refundCents))),
      element('p', {}, `${text('paidOrders')}: ${totals.orders}`),
      element('a', { class: 'button', href: '#reports' }, text('seeReports'))),

    setup.length > 0 && element('section', { class: 'block setup' },
      element('h2', {}, text('finishSetup')),
      element('ul', {}, setup.map(([href, key]) => element('li', {}, element('a', { href }, text(key)))))),

    element('h2', { class: 'flow-title' }, text('howOrdersMove')),
    element('ol', { class: 'flow' },
      step('customer', 'homeCustomer', [], button(`${text('openMenu')} ↗`, chooseCustomerTable)),
      step('cashier', 'homeCashier', [
        ['countToAccept', count('waiting'), '/cashier/#open'], ['countToPay', toPay, '/cashier/#unpaid'],
      ], element('a', { class: 'button', href: '/cashier/' }, text('openCashier'))),
      step('kitchen', 'homeKitchen', [
        ['countToMake', count('new', 'preparing'), '/kitchen/'],
      ], element('a', { class: 'button', href: '/kitchen/' }, text('openKitchen')))),
  ].filter(Boolean);
}

const step = (title, help, counts, action) => element('li', { class: 'block' },
  element('h3', {}, text(title)),
  element('p', {}, text(help)),
  element('div', { class: 'flow-counts' }, counts.map(([key, count, href]) => (
    element('a', { href, class: count > 0 && 'is-active' }, text(key, { count }))))),
  action);
