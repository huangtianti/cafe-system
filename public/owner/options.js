// Owner: option groups, such as Size (Small, Large) or Sugar (0%, 50%, 100%).
import { api } from '/shared/api.js';
import { button, element } from '/shared/dom.js';
import { moneyInput, openForm, readMoney } from '/shared/form.js';
import { nameOf, otherNameOf, text } from '/shared/language.js';
import { formatUsd } from '/shared/money.js';

export const load = () => api('/api/owner/menu');

// The server stores the smallest and largest number of choices. The owner sees three simple rules.
const ruleOf = (group) => {
  if (group.minChoices > 0) return 'ruleMustOne';
  return group.maxChoices === 1 ? 'ruleMayOne' : 'ruleMayMany';
};

const countItems = (group, items) => items.filter((item) => item.optionGroupIds.includes(group.id)).length;

export function draw({ optionGroups, items }, reload) {
  return [
    element('div', { class: 'section-head' },
      element('h1', {}, text('options')),
      button(text('addGroup'), () => editGroup(null, items, reload), 'button-main')),
    ...(optionGroups.length === 0 ? [element('p', { class: 'empty' }, text('emptyOptions'))] : []),
    ...optionGroups.map((group) => element('section', { class: 'block' },
      element('div', { class: 'block-head' },
        element('h2', {}, nameOf(group), ' ', element('small', {}, otherNameOf(group))),
        button(text('edit'), () => editGroup(group, items, reload), 'button-small')),
      element('div', { class: 'row group' },
        element('p', { class: 'help' },
          `${text(ruleOf(group))} · ${text('usedByItems', { count: countItems(group, items) })}`),
        element('ul', { class: 'chips' }, group.options.map((option) => (
          element('li', {}, nameOf(option), option.extraCents > 0 && ` +${formatUsd(option.extraCents)}`)
        )))))),
  ];
}

function editGroup(group, items, reload) {
  openForm({
    title: text(group ? 'editGroup' : 'addGroup'),
    fields: [
      { name: 'nameKm', label: text('nameKm'), lang: 'km' },
      { name: 'nameEn', label: text('nameEn'), lang: 'en' },
      { name: 'rule', type: 'select', label: text('rule'),
        choices: ['ruleMustOne', 'ruleMayOne', 'ruleMayMany'].map((rule) => ({ value: rule, label: text(rule) })) },
      { name: 'options', type: 'custom', label: text('choices'), build: buildChoices },
    ],
    values: group ? { ...group, rule: ruleOf(group) } : { rule: 'ruleMustOne' },
    async save({ rule, ...values }) {
      const body = {
        ...values,
        minChoices: rule === 'ruleMustOne' ? 1 : 0,
        maxChoices: rule === 'ruleMayMany' ? values.options.length : 1,
      };
      if (group) await api(`/api/owner/option-groups/${group.id}`, { method: 'PUT', body });
      else await api('/api/owner/option-groups', { method: 'POST', body });
      await reload();
    },
    remove: group && {
      question: text('deleteGroupQuestion', { name: nameOf(group), count: countItems(group, items) }),
      async run() {
        await api(`/api/owner/option-groups/${group.id}`, { method: 'DELETE' });
        await reload();
      },
    },
  });
}

// The list of choices in the form: one row each, with an Add button below.
function buildChoices(options = [{}, {}], badField) {
  let rows = [];
  const list = element('div');

  function addRow(option) {
    const nameKm = element('input', { value: option.nameKm, lang: 'km', maxlength: 80, 'aria-label': text('nameKm'), placeholder: 'ខ្មែរ' });
    const nameEn = element('input', { value: option.nameEn, lang: 'en', maxlength: 80, 'aria-label': text('nameEn'), placeholder: 'English' });
    const extra = moneyInput(option.extraCents ?? 0);
    extra.setAttribute('aria-label', text('extraPrice'));
    const remove = button('✕', () => {
      rows = rows.filter((one) => one !== row);
      row.node.remove();
    });
    remove.setAttribute('aria-label', text('removeChoice'));
    const row = {
      node: element('div', { class: 'choice-row' }, nameKm, nameEn, extra, remove),
      nameKm,
      read() {
        if (!nameKm.value.trim() || !nameEn.value.trim()) throw badField();
        return { id: option.id, nameKm: nameKm.value, nameEn: nameEn.value, extraCents: readMoney(extra, 'options') };
      },
    };
    rows.push(row);
    list.append(row.node);
    return row;
  }
  options.forEach(addRow);

  return {
    node: element('div', {},
      element('div', { class: 'choice-row choice-titles' },
        element('span', {}, text('nameKm')), element('span', {}, text('nameEn')), element('span', {}, text('extraPrice'))),
      list,
      button(text('addChoice'), () => addRow({}).nameKm.focus())),
    read() {
      if (rows.length === 0) throw badField();
      return rows.map((row) => row.read());
    },
  };
}
