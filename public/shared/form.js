// Pop-up forms and questions. The owner screens describe their fields, and
// this file draws them, reads them, and shows errors next to the right field.
import { api } from './api.js';
import { button, element } from './dom.js';
import { text } from './language.js';
import { showDone } from './message.js';
import { parseUsd } from './money.js';

const badField = (field) => Object.assign(new Error('bad_field'), { field });

let lastId = 0;
const newId = () => `field-${lastId += 1}`;

// "suggestions" are ready answers. One press fills them in.
const withSuggestions = (input, { suggestions }) => (suggestions
  ? element('div', {}, input, element('div', { class: 'suggestions' },
    suggestions.map((words) => button(words, () => { input.value = words; }))))
  : input);

// Each kind of field gives back its element, and a function that reads its value.
const fieldTypes = {
  text(field, value = '') {
    const input = element('input', {
      id: field.id, value, maxlength: field.maxLength ?? 80, lang: field.lang,
      autocomplete: field.autocomplete ?? 'off', autocapitalize: field.autocapitalize, spellcheck: 'false',
    });
    return { node: withSuggestions(input, field), read: () => input.value };
  },

  password(field) {
    const input = element('input', { id: field.id, type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false' });
    return { node: input, read: () => input.value };
  },

  // Shows dollars, gives back cents.
  money(field, cents) {
    const input = moneyInput(cents, field.id);
    return { node: input, read: () => readMoney(input, field.name) };
  },

  number(field, value = '') {
    const input = element('input', { id: field.id, value, inputmode: 'numeric' });
    return {
      node: withSuggestions(input, field),
      read() {
        const digits = input.value.replaceAll(/[,\s]/g, '');
        if (!/^\d+$/.test(digits)) throw badField(field.name);
        return Number(digits);
      },
    };
  },

  color(field, value) {
    const input = element('input', { id: field.id, type: 'color', value });
    return { node: input, read: () => input.value };
  },

  // choices: [{ value, label }]
  select(field, value) {
    const select = element('select', { id: field.id }, field.choices.map((choice) => (
      element('option', { value: choice.value, selected: choice.value === value }, choice.label)
    )));
    return { node: select, read: () => field.choices[select.selectedIndex].value };
  },

  yesNo(field, value) {
    const input = element('input', { id: field.id, type: 'checkbox', checked: value });
    return { node: input, read: () => input.checked };
  },

  checkboxes(field, values = []) {
    const boxes = field.choices.map((choice) => ({
      value: choice.value,
      input: element('input', { type: 'checkbox', checked: values.includes(choice.value) }),
      label: choice.label,
    }));
    return {
      node: element('div', { class: 'checkboxes' }, field.choices.length === 0
        ? element('p', { class: 'help' }, field.emptyText)
        : boxes.map((box) => element('label', {}, box.input, box.label))),
      read: () => boxes.filter((box) => box.input.checked).map((box) => box.value),
    };
  },

  // Gives back { file } for a new picture, { remove: true }, or {} for no change.
  picture(field, url) {
    let change = {};
    const preview = element('img', { alt: '', class: field.isQr ? 'preview qr' : 'preview' });
    const none = element('span', { class: 'no-picture' }, text('noPicture'));
    const input = element('input', { id: field.id, type: 'file', accept: 'image/jpeg,image/png,image/webp', class: 'file-input' });
    const remove = button(text('removePicture'), () => { change = { remove: true }; show(null); });
    function show(address) {
      preview.hidden = !address;
      none.hidden = Boolean(address);
      remove.hidden = !address;
      if (address) preview.src = address;
    }
    input.addEventListener('change', () => {
      const file = input.files[0];
      input.value = ''; // So the same file can be chosen again.
      if (!file) return;
      change = { file };
      show(URL.createObjectURL(file));
    });
    show(url);
    return {
      node: element('div', { class: 'picture' }, preview, none, element('div', { class: 'picture-buttons' },
        element('label', { class: 'button', for: field.id }, input, text('choosePicture')), remove)),
      read: () => change,
    };
  },

  // For special fields: build(value, badField) gives back { node, read }.
  custom: (field, value) => field.build(value, () => badField(field.name)),
};

export const moneyInput = (cents, id) => element('input', {
  id, inputmode: 'decimal', autocomplete: 'off', placeholder: '0.00',
  value: cents === undefined ? '' : (cents / 100).toFixed(2),
});

export function readMoney(input, fieldName) {
  const cents = parseUsd(input.value);
  if (cents === null) throw badField(fieldName);
  return cents;
}

// Draws the fields. "read" gives back all values, or throws an error that
// "showError" can show next to the right field.
export function buildFields(fields, values = {}) {
  const parts = fields.map((field) => {
    const withId = { ...field, id: newId() };
    const part = fieldTypes[field.type ?? 'text'](withId, values[field.name]);
    const problem = element('p', { class: 'problem', role: 'alert' });
    const isGroup = ['checkboxes', 'picture', 'custom'].includes(field.type);
    const label = isGroup
      ? element('span', { class: 'label' }, field.label)
      : element('label', { for: withId.id }, field.label);
    const node = element('div', { class: `field field-${field.type ?? 'text'}` },
      label, part.node, field.help && element('p', { class: 'help' }, field.help), problem);
    return { name: field.name, type: field.type ?? 'text', node, read: part.read, problem };
  });

  return {
    nodes: parts.map((part) => part.node),
    read: () => Object.fromEntries(parts.map((part) => [part.name, part.read()])),
    clearErrors: () => parts.forEach((part) => { part.problem.textContent = ''; }),
    // Returns false when the error does not belong to one field.
    showError(error) {
      const part = parts.find((one) => one.name === error.field);
      if (!part) return false;
      const input = part.node.querySelector('input, select');
      // The server only says "bad_field". Say what is wrong when we know it.
      const isEmpty = part.type === 'text' && input.value.trim() === '';
      const clearer = isEmpty ? 'empty_field' : { money: 'bad_price', number: 'bad_number' }[part.type];
      part.problem.textContent = text(error.message === 'bad_field' && clearer ? clearer : error.message);
      input?.focus();
      return true;
    },
  };
}

export function openDialog(...content) {
  const dialog = element('dialog', {}, ...content);
  dialog.addEventListener('close', () => dialog.remove());
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}

// Asks before something that cannot be undone. Gives back true or false.
export function ask(question, actionLabel) {
  return new Promise((resolve) => {
    let answer = false;
    const dialog = openDialog(
      element('p', { class: 'question' }, question),
      element('div', { class: 'dialog-buttons' },
        button(text('cancel'), () => dialog.close()),
        button(actionLabel, () => { answer = true; dialog.close(); }, 'button-danger')),
    );
    dialog.addEventListener('close', () => resolve(answer));
  });
}

// Opens a form. "save" gets the values. If it throws an error, the form stays
// open and shows it. "remove" is { question, run }, and adds a Delete button.
// "help" is a text, or an element that can change while the form is open.
export function openForm({
  title, help, fields, values, save, remove, saveLabel = text('save'), cancelLabel = text('cancel'),
}) {
  const built = buildFields(fields, values);
  const problem = element('p', { class: 'problem', role: 'alert' });

  async function run(action) {
    problem.textContent = '';
    built.clearErrors();
    const buttons = [...dialog.querySelectorAll('button')];
    buttons.forEach((one) => { one.disabled = true; });
    try {
      await action();
      dialog.close();
      showDone(text('saved'));
    } catch (error) {
      buttons.forEach((one) => { one.disabled = false; });
      if (!built.showError(error)) problem.textContent = text(error.message);
    }
  }

  const form = element('form', { novalidate: true, onsubmit: (event) => {
    event.preventDefault();
    run(() => save(built.read()));
  } },
  element('h2', {}, title),
  help instanceof Node ? help : help && element('p', { class: 'form-help' }, help),
  built.nodes,
  problem,
  element('div', { class: 'dialog-buttons' },
    remove && button(text('delete'), async () => {
      if (await ask(remove.question, text('delete'))) run(remove.run);
    }, 'button-delete'),
    button(cancelLabel, () => dialog.close()),
    element('button', { class: 'button button-main' }, saveLabel)));
  const dialog = openDialog(form);
}

// The Khmer and the English name. One of them may stay empty.
export const nameFields = () => [
  { name: 'nameKm', label: text('nameKm'), lang: 'km' },
  { name: 'nameEn', label: text('nameEn'), lang: 'en', help: text('oneNameHelp') },
];
export const fillNames = (body) => ({
  ...body,
  nameKm: body.nameKm.trim() || body.nameEn,
  nameEn: body.nameEn.trim() || body.nameKm,
});

// Sends the change from a "picture" field to the server.
export async function savePicture(path, change) {
  if (change.file) await api(path, { method: 'PUT', body: change.file });
  if (change.remove) await api(path, { method: 'DELETE' });
}
