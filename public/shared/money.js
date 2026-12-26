// Money rules. The server and the screens both use this file.
// US dollars are always whole cents, and riel are always whole riel.

// 250 cents at 4,100 riel per dollar is 10,250 riel, rounded to 10,300.
export function centsToRiel(cents, exchangeRate) {
  return Math.round((cents * exchangeRate) / 10_000) * 100;
}

// 10 percent of $2.25 is 23 cents, rounded to a whole cent.
export const discountOf = (cents, percent) => Math.round((cents * percent) / 100);

export const formatUsd = (cents) => `$${(cents / 100).toFixed(2)}`;

export const formatRiel = (riel) => `${riel.toLocaleString('en-US')} ៛`;

// "2.5" becomes 250. Returns null when the text is not a price.
export function parseUsd(text) {
  const match = /^\$?(\d{1,6})(?:\.(\d{1,2}))?$/.exec(text.trim());
  if (!match) return null;
  return Number(match[1]) * 100 + Number((match[2] ?? '').padEnd(2, '0'));
}
