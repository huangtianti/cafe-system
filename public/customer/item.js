// The pop-up for one menu item: options, note and quantity.
import { button, element } from '/shared/dom.js';
import { openDialog } from '/shared/form.js';
import { nameOf, otherNameOf, text } from '/shared/language.js';
import { formatUsd } from '/shared/money.js';
import { groupsOf, MAX_NOTE, MAX_QUANTITY, readLine } from '/shared/order-line.js';

// "add" gets the finished line: { itemId, optionIds, quantity, note }.
export function openItem(menu, item, add) {
  let quantity = 1;
  const groups = groupsOf(menu, item).map((group) => optionGroup(group, showPrice));
  const note = element('input', { id: 'item-note', maxlength: MAX_NOTE, autocomplete: 'off', placeholder: text('itemNoteHint') });
  const price = element('span', { class: 'amount' });
  const count = element('output', {});
  const problem = element('p', { class: 'problem', role: 'alert' });

  const change = (step) => {
    quantity = Math.min(MAX_QUANTITY, Math.max(1, quantity + step));
    showPrice();
  };
  const currentLine = () => ({
    itemId: item.id,
    optionIds: groups.flatMap((group) => group.read()),
    quantity,
    note: note.value.trim(),
  });
  function showPrice() {
    const line = readLine(menu, currentLine());
    count.textContent = quantity;
    price.textContent = line ? formatUsd(line.totalCents) : '';
    if (line) problem.textContent = '';
  }

  const form = element('form', { onsubmit: (event) => {
    event.preventDefault();
    if (!readLine(menu, currentLine())) {
      problem.textContent = text('chooseOptions');
      return;
    }
    add(currentLine());
    dialog.close();
  } },
  element('div', { class: 'sheet-head' },
    element('div', {}, element('h2', {}, nameOf(item)), element('small', {}, otherNameOf(item))),
    button(text('close'), () => dialog.close())),
  item.photoUrl && element('img', { class: 'big-photo', src: item.photoUrl, alt: '' }),
  groups.map((group) => group.node),
  element('div', { class: 'note' }, element('label', { for: 'item-note' }, text('note')), note),
  problem,
  element('div', { class: 'sheet-end' },
    stepper(count, change),
    element('button', { class: 'button button-main' }, text('addToOrder'), ' ', price)));
  const dialog = openDialog(form);
  dialog.classList.add('sheet');
  showPrice();
}

// The − and + buttons around a number.
export function stepper(count, change) {
  const step = (label, sign, amount) => {
    const node = button(sign, () => change(amount));
    node.setAttribute('aria-label', text(label));
    return node;
  };
  return element('div', { class: 'stepper' }, step('less', '−', -1), count, step('more', '+', 1));
}

// One group, such as "Size". "Must choose one" starts with the first option,
// so most customers can press "Add to order" at once.
function optionGroup(group, onChange) {
  const mustChooseOne = group.minChoices === 1 && group.maxChoices === 1;
  const boxes = group.options.map((option, place) => element('input', {
    type: mustChooseOne ? 'radio' : 'checkbox', name: `group-${group.id}`, checked: mustChooseOne && place === 0,
  }));
  const chosen = () => boxes.filter((box) => box.checked);

  const update = (event) => {
    if (!mustChooseOne) {
      // With "may choose one", a new choice replaces the old one.
      if (group.maxChoices === 1) boxes.forEach((box) => { if (box !== event.target) box.checked = false; });
      else boxes.forEach((box) => { box.disabled = !box.checked && chosen().length >= group.maxChoices; });
    }
    onChange();
  };

  const rule = group.maxChoices > 1
    ? text('chooseUpTo', { count: group.maxChoices })
    : group.minChoices === 0 && text('optional');

  return {
    node: element('fieldset', { onchange: update },
      element('legend', {}, nameOf(group), ' ', element('small', {}, rule)),
      element('div', { class: 'choices' }, group.options.map((option, place) => element('label', {},
        boxes[place],
        element('span', {}, nameOf(option)),
        option.extraCents > 0 && element('small', {}, `+${formatUsd(option.extraCents)}`))))),
    read: () => group.options.filter((_, place) => boxes[place].checked).map((option) => option.id),
  };
}
