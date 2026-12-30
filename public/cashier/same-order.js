// Compares two copies of one order, from different moments. There is nothing
// about the screen here, so the tests can use this file too.

// True when only the kitchen step is different. False when the items, notes,
// table, discount, price or payment changed, or when the order was cancelled.
export function isSameOrder(before, now) {
  const important = ({ version, status, minutes, isChanged, ...rest }) => (
    JSON.stringify({ ...rest, isCancelled: status === 'cancelled' })
  );
  return important(before) === important(now);
}
