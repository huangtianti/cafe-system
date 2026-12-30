// Dates and numbers for the reports. There is nothing about the screen here,
// so the tests can use this file too.
//
// Dates are texts such as 2026-12-31. All of them mean a day in Phnom Penh.

export const moveDays = (day, days) => {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

// The first and last day of the week or month around one day.
export function periodOf(view, day) {
  if (view === 'week') {
    const daysAfterMonday = (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7;
    const monday = moveDays(day, -daysAfterMonday);
    return { from: monday, to: moveDays(monday, 6) };
  }
  if (view === 'month') {
    const first = `${day.slice(0, 7)}-01`;
    const firstOfNext = `${moveDays(first, 31).slice(0, 7)}-01`;
    return { from: first, to: moveDays(firstOfNext, -1) };
  }
  return { from: day, to: day };
}

// One entry for every day of the period, also for days without sales.
export function fillDays({ from, to }, days) {
  const found = new Map(days.map((one) => [one.day, one]));
  const all = [];
  for (let day = from; day <= to; day = moveDays(day, 1)) {
    const { orders = 0, salesCents = 0, refundCents = 0 } = found.get(day) ?? {};
    all.push({ day, orders, cents: salesCents - refundCents });
  }
  return all;
}

// The amounts beside the lines of the chart, from top to bottom, in cents.
// They are easy numbers: 1, 2 or 5, with zeros behind them. A day with more
// refunds than sales is below zero.
//
//   axisFor([0, 6250]) is [8000, 6000, 4000, 2000, 0]
export function axisFor(amounts) {
  const highest = Math.max(0, ...amounts);
  const lowest = Math.min(0, ...amounts);
  const smallestStep = Math.max((highest - lowest) / 4, 100); // Never less than $1.
  const zeros = 10 ** Math.floor(Math.log10(smallestStep));
  const step = [1, 2, 5, 10].map((number) => number * zeros).find((one) => one >= smallestStep);

  const bottom = Math.floor(lowest / step);
  const top = Math.max(Math.ceil(highest / step), bottom + 1);
  return Array.from({ length: top - bottom + 1 }, (_, index) => (top - index) * step);
}
