// The cart pop-up: check the order, then send it.
import { api } from '/shared/api.js';
import { button, element } from '/shared/dom.js';
import { nameOf, text } from '/shared/language.js';
import { centsToRiel, formatRiel, formatUsd } from '/shared/money.js';
import { MAX_NOTE, MAX_QUANTITY, readLine } from '/shared/order-line.js';
import { stepper } from './item.js';
import { readCart, rememberOrder, saveCart } from './phone.js';
import { openSheet } from './sheet.js';

// A random name for this order. If the internet stops and the customer presses
// Send again, the server sees the same name and does not save the order twice.
const makeRequestKey = () => (
  [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, '0')).join('')
);

export function openCart({ tableCode, getMenu, reloadMenu, onChange }) {
  const cart = readCart(tableCode);
  let requestKey = makeRequestKey();
  let totalCents = 0;

  const list = element('ul', { class: 'cart' });
  const note = element('input', { id: 'order-note', maxlength: MAX_NOTE, autocomplete: 'off', placeholder: text('orderNoteHint') });
  const total = element('p', { class: 'total' });
  const problem = element('p', { class: 'problem', role: 'alert' });
  const send = element('button', { class: 'button button-main' }, text('sendOrder'));

  const dialog = openSheet(element('form', { onsubmit: sendOrder },
    element('div', { class: 'sheet-head' },
      element('h2', {}, text('yourOrder')),
      button(text('close'), () => dialog.close())),
    list,
    element('div', { class: 'note' }, element('label', { for: 'order-note' }, text('note')), note),
    total,
    element('p', { class: 'help' }, text('payLater')),
    problem,
    element('div', { class: 'sheet-end' }, send)));
  draw();

  function draw() {
    const menu = getMenu();
    const lines = cart.map((line) => readLine(menu, line));
    totalCents = lines.reduce((sum, line) => sum + (line?.totalCents ?? 0), 0);
    list.replaceChildren(...cart.map((line, place) => cartRow(menu, line, lines[place])));
    total.replaceChildren(
      element('span', {}, text('total')),
      element('strong', {}, formatUsd(totalCents)),
      element('small', {}, formatRiel(centsToRiel(totalCents, menu.exchangeRate))));
    send.disabled = lines.includes(null);
  }

  function changed() {
    requestKey = makeRequestKey(); // This is another order now.
    saveCart(tableCode, cart);
    onChange();
    if (cart.length === 0) dialog.close();
    else draw();
  }

  // "priced" is null when the line cannot be ordered any more.
  function cartRow(menu, line, priced) {
    const remove = () => { cart.splice(cart.indexOf(line), 1); changed(); };
    const item = menu.items.find((one) => one.id === line.itemId);
    return element('li', {},
      element('div', { class: 'names' },
        element('strong', {}, item ? nameOf(item) : text('soldOut')),
        priced && element('small', {}, priced.choices.map(({ option }) => nameOf(option)).join(', ')),
        line.note && element('small', {}, `“${line.note}”`),
        !priced && element('p', { class: 'problem' }, text('cannotOrderLine'))),
      priced && element('span', { class: 'amount' }, formatUsd(priced.totalCents)),
      priced && stepper(element('output', {}, line.quantity), (step) => {
        if (line.quantity + step < 1) return remove();
        line.quantity = Math.min(MAX_QUANTITY, line.quantity + step);
        changed();
      }),
      button(text('removeLine'), remove, 'button-quiet'));
  }

  async function sendOrder(event) {
    event.preventDefault();
    problem.textContent = '';
    send.disabled = true;
    try {
      const order = await api(`/api/tables/${tableCode}/orders`, {
        method: 'POST',
        body: { requestKey, note: note.value, lines: cart, shownTotalCents: totalCents },
      });
      rememberOrder({ ...order, tableCode });
      saveCart(tableCode, []);
      location.replace(`/o/${order.code}`); // Takes the place of this pop-up, so Back opens the menu.
    } catch (error) {
      if (['menu_changed', 'changed_elsewhere'].includes(error.message)) await reloadMenu();
      problem.textContent = text(error.message);
      draw();
    }
  }
}
