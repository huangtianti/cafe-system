// What this phone remembers: the cart of each table, and the orders it sent.
// The server does not know about a cart until the customer sends it.

const read = (key) => {
  try {
    return JSON.parse(localStorage.getItem(key)) ?? [];
  } catch {
    return [];
  }
};
const write = (key, value) => localStorage.setItem(key, JSON.stringify(value));

// A cart is a list of { itemId, optionIds, quantity, note }.
export const readCart = (tableCode) => read(`cart-${tableCode}`);
export const saveCart = (tableCode, cart) => write(`cart-${tableCode}`, cart);

// Sent orders are { code, number, tableCode, sentAt }. Old ones are forgotten.
const TWELVE_HOURS = 12 * 60 * 60 * 1000;
export const readSentOrders = () => (
  read('sent-orders').filter((order) => Date.now() - order.sentAt < TWELVE_HOURS)
);
export const rememberOrder = (order) => (
  write('sent-orders', [{ ...order, sentAt: Date.now() }, ...readSentOrders()])
);
