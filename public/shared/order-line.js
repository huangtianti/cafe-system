// The rules for one line of an order. The server and the phone both use this
// file. The phone shows the price, but only the server's answer is saved.

export const MAX_LINES = 30;
export const MAX_QUANTITY = 20;
export const MAX_NOTE = 200;

// line: { itemId, optionIds, quantity }
// Gives back the item, the chosen options and the prices. Gives back null when
// the line does not fit the menu: sold out, gone, or with wrong options.
export function readLine(menu, { itemId, optionIds, quantity }) {
  const item = menu.items.find((one) => one.id === itemId);
  if (!item || item.isSoldOut) return null;

  const choices = [];
  for (const group of groupsOf(menu, item)) {
    const chosen = group.options.filter((option) => optionIds.includes(option.id));
    if (chosen.length < group.minChoices || chosen.length > group.maxChoices) return null;
    choices.push(...chosen.map((option) => ({ group, option })));
  }
  if (choices.length !== optionIds.length) return null; // An option that this item does not have.

  const extraCents = choices.reduce((sum, { option }) => sum + option.extraCents, 0);
  return { item, choices, totalCents: (item.priceCents + extraCents) * quantity };
}

export const groupsOf = (menu, item) => (
  menu.optionGroups.filter((group) => item.optionGroupIds.includes(group.id))
);
