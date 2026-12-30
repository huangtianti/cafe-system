// Money rules. The server and the screens both use this file.
// US dollars are always whole cents, and riel are always whole riel.

// 250 cents at 4,100 riel per dollar is 10,250 riel, rounded to 10,300.
// An amount below zero is rounded the same way.
export function centsToRiel(cents, exchangeRate) {
  return Math.sign(cents) * Math.round((Math.abs(cents) * exchangeRate) / 10_000) * 100;
}

// 10 percent of $2.25 is 23 cents, rounded to a whole cent.
export const discountOf = (cents, percent) => Math.round((cents * percent) / 100);

// The change for cash in dollars, riel, or both. Gives back null when the money
// is not enough. Dollars come first, and only the rest is turned into riel.
//
// $5 for an order of $2.25 at 4,000: 11,000 riel, or $2 and 3,000 riel.
export function changeFor({ totalCents, usdCents, riel, exchangeRate, useDollars }) {
  // The riel to give back when this many dollar notes also go back.
  const rielBack = (dollarNotes) => (
    riel - centsToRiel(totalCents - usdCents + dollarNotes * 100, exchangeRate)
  );
  if (rielBack(0) < 0) return null;
  let dollarNotes = 0;
  if (useDollars) {
    dollarNotes = Math.floor(rielBack(0) / exchangeRate);
    if (rielBack(dollarNotes + 1) >= 0) dollarNotes += 1; // Rounding can hide the last dollar.
  }
  return { usdCents: dollarNotes * 100, riel: Math.max(0, rielBack(dollarNotes)) };
}

export const formatUsd = (cents) => `${cents < 0 ? '−' : ''}$${(Math.abs(cents) / 100).toFixed(2)}`;

export const formatRiel = (riel) => `${riel.toLocaleString('en-US')} ៛`;

// "2.5" becomes 250. Returns null when the text is not a price.
export function parseUsd(text) {
  const match = /^\$?(\d{1,6})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}
