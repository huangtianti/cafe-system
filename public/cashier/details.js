// One order in a pop-up, with everything the cashier can do with it.
import { api } from '/shared/api.js';
import { customerLink } from '/shared/customer-view.js';
import { button, element } from '/shared/dom.js';
import { openDialog, openForm } from '/shared/form.js';
import { text } from '/shared/language.js';
import { centsToRiel, formatRiel, formatUsd } from '/shared/money.js';
import { moveOrder, STEP_BACK } from '/shared/move-order.js';
import { orderTable } from '/shared/tickets.js';
import { canBePaid, openPay } from './pay.js';
import { orderContents, sendChange } from './send-change.js';

const time = new Intl.DateTimeFormat('en-GB', { dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Phnom_Penh' });

export function openDetails(order, reload) {
  const { status } = order;
  const isPaid = Boolean(order.paidWith);
  const isOwner = document.body.dataset.role === 'owner';
  const next = { waiting: 'new', new: 'preparing', preparing: 'ready', ready: 'served' }[status];
  const back = STEP_BACK[status];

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
    orderContents(order, element('small', {}, formatRiel(centsToRiel(order.totalCents, order.exchangeRate)))),
    // First what the cashier needs most, then the rest.
    element('div', { class: 'details-buttons' },
      next && button(text(`action_${next}`), move(next), 'button-main'),
      canBePaid(order) && button(text('pay'), then(() => openPay([order], reload)), 'button-pay')),
    element('div', { class: 'details-buttons details-more' },
      !isPaid && ['waiting', 'new', 'preparing'].includes(status)
        && element('a', { class: 'button', href: `edit.html?id=${order.id}` }, text('editOrder')),
      !isPaid && status !== 'cancelled' && button(text('discount'), then(() => askDiscount(order, reload))),
      back && button(text('stepBack', { status: text(`status_${back}`) }), move(back)),
      isPaid && isOwner && button(text('undoPayment'), then(() => askUndoPayment(order, reload))),
      customerLink(`/o/${order.code}`, `${text('seeCustomerPage')} ↗`),
      status !== 'cancelled' && (isOwner || (!isPaid && status !== 'served'))
        && button(text('cancelOrder'), then(() => askCancel(order, reload)), 'button-delete')),
  );
  dialog.classList.add('details');
}

const askDiscount = (order, reload) => openChange(order, reload, 'discount', {
  title: `${text('discount')} #${order.number}`,
  fields: [
    { name: 'percent', type: 'number', label: text('discountPercent'), help: text('discountHelp'),
      suggestions: ['5', '10'] },
    { name: 'reason', label: text('reason'), maxLength: 200,
      suggestions: [text('reasonRegular'), text('reasonLate'), text('reasonStaff')] },
  ],
  values: { percent: order.discountPercent || '', reason: order.discountReason },
});

const askCancel = (order, reload) => openChange(order, reload, 'cancel', {
  title: `${text('cancelOrder')} #${order.number}`,
  saveLabel: text('cancelOrder'),
  cancelLabel: text('keepOrder'),
  helpFor: (one) => one.paidWith && text('refundHelp', { amount: formatUsd(one.totalCents) }),
  fields: [{ name: 'reason', label: text('reason'), maxLength: 200,
    suggestions: [text('reasonChangedMind'), text('reasonMistake'), text('reasonSoldOut'), text('reasonNobody')] }],
});

// For a mistake, such as KHQR instead of cash. Only the owner has this button.
const askUndoPayment = (order, reload) => openChange(order, reload, 'undo-payment', {
  title: `${text('undoPayment')} #${order.number}`,
  saveLabel: text('undoPayment'),
  helpFor: () => text('undoPaymentHelp'),
  fields: [{ name: 'reason', label: text('reason'), maxLength: 200, suggestions: [text('reasonWrongMethod')] }],
});

// A form that changes one order. "path" is the end of the server's address, and
// helpFor(order) gives the text above the fields. When somebody else changed the
// order, the form shows the new one, and the next press is for that one.
function openChange(order, reload, path, { helpFor = () => null, ...form }) {
  let shown = order;
  const help = element('div', {});
  const draw = (...contents) => {
    const words = helpFor(shown);
    help.replaceChildren(...[...contents, words && element('p', { class: 'form-help' }, words)].filter(Boolean));
  };
  draw();

  openForm({
    ...form,
    help,
    async save(body) {
      try {
        await sendChange([shown], ([{ id, version }]) => (
          api(`/api/staff/orders/${id}/${path}`, { method: 'PUT', body: { version, ...body } })
        ));
      } catch (error) {
        if (error.newOrders) {
          [shown] = error.newOrders;
          draw(...orderContents(shown));
          if (shown.status === 'cancelled') error.message = 'order_cancelled';
          else if (shown.paidWith && document.body.dataset.role !== 'owner') error.message = 'order_paid';
        }
        throw error;
      } finally {
        await reload();
      }
    },
  });
}
