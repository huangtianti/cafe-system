// Owner: who changed prices, staff and payment details.
import { api } from '/shared/api.js';
import { button, element } from '/shared/dom.js';
import { nameOf, text } from '/shared/language.js';
import { formatRiel, formatUsd } from '/shared/money.js';
import { showProblem } from '/shared/message.js';

const PAGE_SIZE = 50; // The server sends this many at a time.

export async function load() {
  const entries = await api('/api/owner/log');
  return { entries, hasMore: entries.length === PAGE_SIZE };
}

// Order numbers start again each day, so the day belongs to the name.
const orderName = ({ number, day }) => ({ number, day: day.split('-').reverse().join('/') });

// Turns one log entry into a sentence in the chosen language.
function sentence({ action, details }) {
  switch (action) {
    case 'price_changed':
      return text('log_price_changed', { name: nameOf(details), old: formatUsd(details.oldCents), new: formatUsd(details.newCents) });
    case 'item_deleted':
      return text('log_item_deleted', { name: nameOf(details), old: formatUsd(details.oldCents) });
    case 'exchange_rate_changed':
      return text('log_exchange_rate_changed', { old: formatRiel(details.oldRate), new: formatRiel(details.newRate) });
    case 'khqr_changed':
      return text(details.removed ? 'log_khqr_removed' : 'log_khqr_changed');
    case 'staff_added':
      return text('log_staff_added', { name: details.displayName, role: text(details.role) });
    case 'order_edited':
      return text('log_order_edited', { ...orderName(details), old: formatUsd(details.oldCents), new: formatUsd(details.newCents) });
    case 'discount_given':
      return text(details.percent === 0 ? 'log_discount_removed' : 'log_discount_given', {
        ...orderName(details), percent: details.percent, amount: formatUsd(details.discountCents), reason: details.reason,
      });
    case 'order_cancelled':
      return text(details.wasPaid ? 'log_paid_order_cancelled' : 'log_order_cancelled', { ...orderName(details), amount: formatUsd(details.totalCents), reason: details.reason });
    case 'payment_undone':
      return text('log_payment_undone', { ...orderName(details), amount: formatUsd(details.totalCents), reason: details.reason });
    case 'password_changed':
      return text('log_password_changed', { name: details.displayName });
    case 'staff_changed': {
      const sentences = [];
      if (details.oldRole !== details.newRole) {
        sentences.push(text('log_staff_role', { name: details.displayName, old: text(details.oldRole), new: text(details.newRole) }));
      }
      if (details.wasActive !== details.isActive) {
        sentences.push(text(details.isActive ? 'log_staff_on' : 'log_staff_off', { name: details.displayName }));
      }
      return sentences.join(' · ');
    }
    default:
      return action;
  }
}

export function draw(data) {
  const { entries, hasMore } = data;
  // Numbers only, such as 26/12/2026, 17:38. Many browsers have no Khmer month names.
  const time = new Intl.DateTimeFormat('en-GB', {
    dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Phnom_Penh',
  });
  const rows = (list) => list.map((entry) => element('div', { class: 'row log' },
    element('time', { class: 'help', datetime: entry.createdAt }, time.format(new Date(entry.createdAt))),
    element('span', { class: 'names' }, sentence(entry)),
    element('span', { class: 'help' }, entry.userName)));

  const block = element('section', { class: 'block' }, rows(entries));
  const older = button(text('showOlder'), async () => {
    older.disabled = true;
    try {
      const next = await api(`/api/owner/log?before=${entries.at(-1).id}`);
      entries.push(...next); // Kept, so changing the language shows them too.
      data.hasMore = next.length === PAGE_SIZE;
      block.append(...rows(next));
      older.hidden = !data.hasMore;
    } catch (error) {
      showProblem(error);
    }
    older.disabled = false;
  });
  older.hidden = !hasMore;

  return [
    element('div', { class: 'section-head' }, element('h1', {}, text('activityLog'))),
    entries.length === 0 ? element('p', { class: 'empty' }, text('emptyLog')) : block,
    older,
  ];
}
