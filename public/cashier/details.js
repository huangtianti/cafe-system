// One order in a pop-up, with everything the cashier can do with it.
import { api } from '/shared/api.js';
import { button, element } from '/shared/dom.js';
import { openDialog, openForm } from '/shared/form.js';
import { text } from '/shared/language.js';
import { centsToRiel, formatRiel, formatUsd } from '/shared/money.js';
import { showProblem } from '/shared/problem.js';
import { canBePaid, openPay } from './pay.js';
import { orderLines, orderTable } from '/shared/tickets.js';

const time = new Intl.DateTimeFormat('en-GB', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Phnom_Penh' });

// Every change sends the version that is on the screen. If somebody else
// changed the order first, the server refuses and the screen loads again.
const change = (order, path, body) => (
  api(`/api/staff/orders/${order.id}/${path}`, { method: 'PUT', body: { version: order.version, ...body } })
);

export async function moveOrder(event, order, status, reload) {
  const pressed = event.currentTarget;
  pressed.disabled = true;
  try {
    await change(order, 'status', { status });
  } catch (error) {
    showProblem(error);
    pressed.disabled = false;
  }
  await reload();
}

export function openDetails(order, reload) {
  const { status } = order;
  const isPaid = Boolean(order.paidWith);
  const isOwner = document.body.dataset.role === 'owner';
  const next = { waiting: 'new', new: 'preparing', preparing: 'ready', ready: 'served' }[status];
  const back = { preparing: 'new', ready: 'preparing', served: 'ready' }[status];

  // Closes this pop-up first, then does something else.
  const then = (work) => (event) => { dialog.close(); work(event); };
  const move = (to) => then((event) => moveOrder(event, order, to, reload));

  const dialog = openDialog(
    element('div', { class: 'sheet-head' },
      element('div', {},
        element('h2', {}, `#${order.number} ${orderTable(order)}`),
        element('p', { class: 'help' }, time.format(new Date(order.createdAt)), ', ',
          order.createdBy ?? text('fromCustomer'))),
      button(text('close'), () => dialog.close())),
    element('p', { class: 'details-status' }, [
      text(status === 'waiting' ? 'status_waiting_staff' : `status_${status}`),
      isPaid && text('paidTo', { method: text(order.paidWith), name: order.paidTo }),
      !isPaid && status !== 'cancelled' && text('notPaid'),
    ].filter(Boolean).join(', ')),
    order.cancelReason && element('p', { class: 'ticket-note' }, order.cancelReason),
    orderLines(order, (item) => element('span', { class: 'amount' }, formatUsd(item.totalCents))),
    order.note && element('p', { class: 'ticket-note' }, order.note),
    order.discountPercent > 0 && element('p', { class: 'sum' },
      element('span', {}, `${text('discount')} ${order.discountPercent}%, ${order.discountReason}`),
      element('span', { class: 'amount' }, `−${formatUsd(order.discountCents)}`)),
    element('p', { class: 'sum sum-total' },
      element('span', {}, text('total')),
      element('strong', {}, formatUsd(order.totalCents)),
      element('small', {}, formatRiel(centsToRiel(order.totalCents, order.exchangeRate)))),
    element('div', { class: 'details-buttons' },
      canBePaid(order) && button(text('pay'), then(() => openPay([order], reload)), 'button-pay'),
      !isPaid && ['waiting', 'new', 'preparing'].includes(status)
        && element('a', { class: 'button', href: `edit.html?id=${order.id}` }, text('editOrder')),
      !isPaid && status !== 'cancelled' && button(text('discount'), then(() => askDiscount(order, reload))),
      back && button(text('stepBack', { status: text(`status_${back}`) }), move(back)),
      isPaid && isOwner && button(text('undoPayment'), then(() => askUndoPayment(order, reload))),
      status !== 'cancelled' && (isOwner || (!isPaid && status !== 'served'))
        && button(text('cancelOrder'), then(() => askCancel(order, reload)), 'button-delete'),
      next && button(text(`action_${next}`), move(next), 'button-main')),
  );
  dialog.classList.add('details');
}

const askDiscount = (order, reload) => openForm({
  title: `${text('discount')} #${order.number}`,
  fields: [
    { name: 'percent', type: 'number', label: text('discountPercent'), help: text('discountHelp') },
    { name: 'reason', label: text('reason'), maxLength: 200,
      suggestions: [text('reasonRegular'), text('reasonLate'), text('reasonStaff')] },
  ],
  values: { percent: order.discountPercent || '', reason: order.discountReason },
  async save(body) {
    await saveForm(change(order, 'discount', body), reload);
  },
});

const askCancel = (order, reload) => openForm({
  title: `${text('cancelOrder')} #${order.number}`,
  saveLabel: text('cancelOrder'),
  cancelLabel: text('keepOrder'),
  help: order.paidWith && text('refundHelp', { amount: formatUsd(order.totalCents) }),
  fields: [{ name: 'reason', label: text('reason'), maxLength: 200,
    suggestions: [text('reasonChangedMind'), text('reasonMistake'), text('reasonSoldOut'), text('reasonNobody')] }],
  async save(body) {
    await saveForm(change(order, 'cancel', body), reload);
  },
});

// For a mistake, such as KHQR instead of cash. Only the owner has this button.
const askUndoPayment = (order, reload) => openForm({
  title: `${text('undoPayment')} #${order.number}`,
  saveLabel: text('undoPayment'),
  help: text('undoPaymentHelp'),
  fields: [{ name: 'reason', label: text('reason'), maxLength: 200, suggestions: [text('reasonWrongMethod')] }],
  async save(body) {
    await saveForm(change(order, 'undo-payment', body), reload);
  },
});

// Loads the screen again after a change, and also when somebody else was first.
async function saveForm(change, reload) {
  try {
    await change;
  } finally {
    await reload();
  }
}
