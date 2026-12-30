// Taking money, and the list of orders that are not paid yet (#unpaid).
import { api } from '/shared/api.js';
import { button, element } from '/shared/dom.js';
import { openDialog } from '/shared/form.js';
import { text } from '/shared/language.js';
import { centsToRiel, changeFor, formatRiel, formatUsd, parseUsd } from '/shared/money.js';
import { orderTable } from '/shared/tickets.js';
import { orderContents, sendChange } from './send-change.js';

export const canBePaid = (order) => !order.paidWith && !['waiting', 'cancelled'].includes(order.status);

// ---- Unpaid orders ----

// Orders of one table stand together. Takeaway orders belong to different people.
export function drawUnpaid(orders, reload, openDetails) {
  const groups = Map.groupBy(orders.filter(canBePaid), (order) => (
    order.isTakeaway ? `order ${order.id}` : `table ${order.tableName}`
  ));
  if (groups.size === 0) return [element('p', { class: 'empty' }, text('nothingUnpaid'))];

  return [...groups.values()].map((group) => element('section', { class: 'block unpaid' },
    element('div', { class: 'unpaid-head' },
      element('h2', {}, orderTable(group[0])),
      element('strong', { class: 'amount' }, formatUsd(totalOf(group))),
      group.length > 1 && button(text('payAll'), () => openPay(group, reload), 'button-main')),
    group.map((order) => element('div', { class: 'unpaid-row' },
      element('strong', {}, `#${order.number}`),
      element('span', { class: 'day-status' }, text(`status_${order.status}`)),
      element('span', { class: 'amount' }, formatUsd(order.totalCents)),
      button(text('details'), () => openDetails(order, reload)),
      button(text('pay'), () => openPay([order], reload), group.length > 1 ? '' : 'button-main')))));
}

const totalOf = (orders) => orders.reduce((sum, order) => sum + order.totalCents, 0);

// ---- The payment pop-up ----

// Takes the money for one order, or for several orders of one table.
export function openPay(orders, reload) {
  const typed = { usd: '', riel: '' }; // Stays when the order changes.
  const title = element('h2', {});
  const due = element('p', { class: 'due' });
  const news = element('div', {}); // What is in the order now, when somebody changed it.
  const body = element('div', {});
  const problem = element('p', { class: 'problem', role: 'alert' });

  const methods = ['cash', 'khqr'].map((method) => {
    const node = button(text(method), () => { problem.textContent = ''; draw(method); });
    node.dataset.method = method;
    return node;
  });
  const dialog = openDialog(
    element('div', { class: 'sheet-head' }, title, button(text('close'), () => dialog.close())),
    due,
    element('div', { class: 'methods' }, methods),
    news,
    body,
    problem);
  dialog.classList.add('details', 'pay');
  draw('cash');

  function draw(method) {
    const totalCents = totalOf(orders);
    const { exchangeRate } = orders.reduce((newest, order) => (order.id > newest.id ? order : newest));
    title.textContent = `${orderTable(orders[0])} ${orders.map((order) => `#${order.number}`).join(', ')}`;
    due.replaceChildren(
      element('strong', {}, formatUsd(totalCents)),
      element('span', {}, formatRiel(centsToRiel(totalCents, exchangeRate))));
    for (const node of methods) node.setAttribute('aria-pressed', String(node.dataset.method === method));
    body.replaceChildren(method === 'cash'
      ? cashForm({ totalCents, exchangeRate, typed, pay })
      : khqrForm({ pay }));
  }

  async function pay(details, pressed) {
    problem.textContent = '';
    pressed.disabled = true;
    try {
      const change = await sendChange(orders, (newest) => api('/api/staff/payments', {
        method: 'POST',
        body: { ...details, orders: newest.map(({ id, version }) => ({ id, version })) },
      }));
      // Stays open: the cashier still has to give the change.
      dialog.replaceChildren(...[
        element('p', { class: 'paid' }, text('paid')),
        details.method === 'cash' && element('p', { class: 'due' },
          element('span', {}, text('giveChange')), element('strong', {}, formatChange(change))),
        element('div', { class: 'dialog-buttons' }, button(text('done'), () => dialog.close(), 'button-main')),
      ].filter(Boolean));
      dialog.querySelector('.button-main').focus();
    } catch (error) {
      problem.textContent = text(error.message);
      pressed.disabled = false;
      if (error.newOrders) showNewOrders(error.newOrders, details.method);
    }
    await reload();
  }

  // Somebody else changed the order. The cashier sees it, and can go on here.
  function showNewOrders(newOrders, method) {
    const unpaid = newOrders.filter(canBePaid);
    if (unpaid.length === 0) {
      problem.textContent = text(newOrders.some((order) => order.paidWith) ? 'order_paid' : 'order_cancelled');
      dialog.replaceChildren(dialog.firstElementChild, problem);
      return;
    }
    orders = unpaid;
    news.replaceChildren(...orders.flatMap((order) => [
      orders.length > 1 && element('h3', {}, `#${order.number}`),
      ...orderContents(order),
    ]).filter(Boolean));
    draw(method);
  }
}

export function formatChange({ changeUsdCents, changeRiel }) {
  if (changeUsdCents === 0) return formatRiel(changeRiel);
  return changeRiel === 0 ? formatUsd(changeUsdCents) : `${formatUsd(changeUsdCents)} + ${formatRiel(changeRiel)}`;
}

// "typed" holds the two texts that the cashier typed.
function cashForm({ totalCents, exchangeRate, typed, pay }) {
  const usd = element('input', { id: 'cash-usd', value: typed.usd, inputmode: 'decimal', autocomplete: 'off', placeholder: '0' });
  const riel = element('input', { id: 'cash-riel', value: typed.riel, inputmode: 'numeric', autocomplete: 'off', placeholder: '0' });
  const changeBox = element('div', { class: 'change', role: 'status' });
  const confirm = element('button', { class: 'button button-main' }, text('confirmCash'));
  let changeInDollars = true;

  // Gives back null when something else than a number is typed.
  function readMoney() {
    const usdCents = usd.value.trim() === '' ? 0 : parseUsd(usd.value);
    const digits = riel.value.replaceAll(/[,.\s៛]/g, '');
    const isRiel = /^\d{0,9}$/.test(digits) && Number(digits) % 100 === 0;
    return usdCents === null || !isRiel ? null : { usdCents, riel: Number(digits) };
  }

  function draw() {
    Object.assign(typed, { usd: usd.value, riel: riel.value });
    const money = readMoney();
    const count = (useDollars) => money && changeFor({ totalCents, exchangeRate, useDollars, ...money });
    const inRiel = count(false);
    const isEmpty = usd.value.trim() === '' && riel.value.trim() === '' && totalCents > 0;
    confirm.disabled = !inRiel;
    if (!inRiel) {
      changeBox.replaceChildren(element('p', { class: isEmpty ? 'help' : 'problem' },
        text(isEmpty ? 'typeCash' : money ? 'not_enough_money' : 'badCash')));
      return;
    }
    const choice = (useDollars) => {
      const change = count(useDollars);
      const node = button(formatChange({ changeUsdCents: change.usdCents, changeRiel: change.riel }), () => {
        changeInDollars = useDollars;
        draw();
      });
      node.setAttribute('aria-pressed', String(changeInDollars === useDollars));
      return node;
    };
    const hasChoice = count(true).usdCents > 0;
    changeBox.replaceChildren(element('p', { class: 'label' }, text('change')),
      hasChoice
        ? element('div', { class: 'methods' }, choice(true), choice(false))
        : element('p', { class: 'change-amount' }, formatRiel(inRiel.riel)));
  }

  // One press for the usual notes.
  const fill = (label, usdText, rielText) => button(label, () => {
    usd.value = usdText;
    riel.value = rielText;
    draw();
  });
  const allRiel = centsToRiel(totalCents, exchangeRate).toLocaleString('en-US');

  const form = element('form', { oninput: draw, onsubmit: (event) => {
    event.preventDefault();
    const money = readMoney();
    if (money) pay({ method: 'cash', ...money, changeInDollars }, confirm);
  } },
  element('div', { class: 'cash-fields' },
    element('div', {}, element('label', { for: 'cash-usd' }, text('dollarsReceived')), usd),
    element('div', {}, element('label', { for: 'cash-riel' }, text('rielReceived')), riel)),
  element('div', { class: 'suggestions' },
    fill(text('exactly', { amount: formatUsd(totalCents) }), (totalCents / 100).toFixed(2), ''),
    fill(text('exactly', { amount: `${allRiel} ៛` }), '', allRiel),
    [500, 1000, 2000, 5000].filter((cents) => cents >= totalCents)
      .map((cents) => fill(`$${cents / 100}`, String(cents / 100), '')),
    [10_000, 20_000, 50_000, 100_000].filter((notes) => notes > centsToRiel(totalCents, exchangeRate)).slice(0, 2)
      .map((notes) => fill(formatRiel(notes), '', notes.toLocaleString('en-US')))),
  changeBox,
  confirm);
  draw();
  return form;
}

function khqrForm({ pay }) {
  const picture = element('div', { class: 'khqr' });
  api('/api/staff/khqr').then(({ khqrUrl }) => {
    picture.replaceChildren(khqrUrl
      ? element('img', { class: 'qr', src: khqrUrl, alt: 'KHQR' })
      : element('p', { class: 'help' }, text('noKhqr')));
  }).catch((error) => picture.replaceChildren(element('p', { class: 'problem' }, text(error.message))));

  return element('div', {},
    picture,
    element('p', { class: 'khqr-check' }, text('checkBankApp')),
    button(text('confirmKhqr'), (event) => pay({ method: 'khqr' }, event.currentTarget), 'button-main'));
}
