// Owner: sales of a day or a month, with files for Excel.
import { api } from '/shared/api.js';
import { button, element } from '/shared/dom.js';
import { getLanguage, nameOf, text } from '/shared/language.js';
import { formatRiel, formatUsd } from '/shared/money.js';
import { orderTable } from '/shared/tickets.js';

// Dates are texts such as 2026-12-31. All of them mean a day in Phnom Penh.
export const today = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Asia/Phnom_Penh' });
const moveDays = (day, days) => {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};
const firstOfMonth = (day) => `${day.slice(0, 7)}-01`;
const lastOfMonth = (day) => moveDays(firstOfMonth(moveDays(firstOfMonth(day), 31)), -1);
const showDay = (day) => day.split('-').reverse().join('/');

// What the owner chose. It stays when they open another section and come back.
let isMonth = false;
let day = today();

const period = () => (isMonth ? { from: firstOfMonth(day), to: lastOfMonth(day) } : { from: day, to: day });
const query = () => new URLSearchParams(period());

export const load = () => api(`/api/owner/reports?${query()}`);

export function draw(report, reload) {
  const { totals, days, methods, cash, bestSellers, discounts, cancelled } = report;
  const show = (change) => () => { change(); reload(); };

  const kind = (month, label) => {
    const node = button(text(label), show(() => { isMonth = month; }));
    node.setAttribute('aria-pressed', String(isMonth === month));
    return node;
  };
  const step = (sign, label, direction) => {
    const target = isMonth
      ? (direction < 0 ? firstOfMonth(moveDays(firstOfMonth(day), -1)) : moveDays(lastOfMonth(day), 1))
      : moveDays(day, direction);
    const node = button(sign, show(() => { day = target; }));
    node.setAttribute('aria-label', text(label));
    node.disabled = target > today();
    return node;
  };

  return [
    element('div', { class: 'section-head' },
      element('h1', {}, text('reports')),
      element('div', { class: 'two-choices' }, kind(false, 'day'), kind(true, 'month'))),
    element('div', { class: 'period' },
      step('‹', 'earlier', -1),
      isMonth
        ? element('strong', {}, showDay(day).slice(3))
        : element('input', { type: 'date', value: day, max: today(), 'aria-label': text('day'), onchange: (event) => {
          if (!event.target.value) return;
          day = event.target.value;
          reload();
        } }),
      step('›', 'later', 1),
      day !== today() && button(text('today'), show(() => { day = today(); }))),

    element('section', { class: 'block sales' },
      element('div', { class: 'sales-main' },
        element('span', {}, text('sales')),
        element('strong', {}, formatUsd(totals.salesCents - totals.refundCents))),
      element('dl', {},
        fact('paidOrders', totals.orders),
        methods.map(({ method, salesCents, refundCents }) => fact(method, formatUsd(salesCents - refundCents))),
        totals.refundCents > 0 && fact('refunds', `−${formatUsd(totals.refundCents)}`),
        discounts.count > 0 && fact('discounts', `${discounts.count}, −${formatUsd(discounts.totalCents)}`),
        fact('cashIn', `${formatUsd(cash.usdCents)}, ${formatRiel(cash.riel)}`)),
      element('details', {}, element('summary', {}, text('aboutNumbers')), element('p', { class: 'help' }, text('cashInHelp')))),

    table('bestSellers', ['item', 'sold', 'sales'], bestSellers.map((item) => (
      [nameOf(item), item.quantity, formatUsd(item.totalCents)]))),
    isMonth && table('eachDay', ['day', 'paidOrders', 'sales'], days.map((one) => (
      [showDay(one.day), one.orders, formatUsd(one.salesCents - one.refundCents)]))),
    table('cancelledOrders', ['order', 'reason', 'total'], cancelled.map((order) => (
      [`#${order.number} ${orderTable(order)}, ${showDay(order.day)}`, order.reason, formatUsd(order.totalCents)]))),

    element('section', { class: 'files' },
      element('h2', {}, text('excelFiles')),
      ['orders', 'items'].map((name) => element('a', {
        class: 'button', href: `/api/owner/reports/${name}.xlsx?${query()}&lang=${getLanguage()}`, download: true,
      }, text(`download_${name}`)))),
  ].filter(Boolean);
}

const fact = (label, value) => element('div', {}, element('dt', {}, text(label)), element('dd', {}, value));

function table(title, columns, rows) {
  return element('section', { class: 'block report' },
    element('h2', {}, text(title)),
    rows.length === 0
      ? element('p', { class: 'help' }, text('nothingHere'))
      : element('table', {},
        element('thead', {}, element('tr', {}, columns.map((column) => element('th', { scope: 'col' }, text(column))))),
        element('tbody', {}, rows.map((row) => element('tr', {}, row.map((cell) => element('td', {}, cell)))))));
}
