// Owner: categories and menu items.
import { api } from '/shared/api.js';
import { button, element } from '/shared/dom.js';
import { openForm, savePicture } from '/shared/form.js';
import { nameOf, otherNameOf, text } from '/shared/language.js';
import { centsToRiel, formatRiel, formatUsd } from '/shared/money.js';
import { showProblem } from '/shared/problem.js';

export async function load() {
  const [menu, settings] = await Promise.all([api('/api/owner/menu'), api('/api/owner/settings')]);
  return { ...menu, exchangeRate: settings.exchangeRate };
}

export function draw(data, reload) {
  const { categories, items } = data;
  return [
    element('div', { class: 'section-head' },
      element('h1', {}, text('menu')),
      button(text('addCategory'), () => editCategory(null, reload)),
      categories.length > 0 && button(text('addItem'), () => editItem(null, data, reload), 'button-main')),
    categories.length === 0 && element('p', { class: 'empty' }, text('emptyMenu')),
    ...categories.map((category) => {
      const own = items.filter((item) => item.categoryId === category.id);
      return element('section', { class: 'block' },
        element('div', { class: 'block-head' },
          element('h2', {}, nameOf(category), ' ', element('small', {}, otherNameOf(category))),
          moveButtons('categories', categories, category, reload),
          button(text('edit'), () => editCategory(category, reload), 'button-small')),
        own.length === 0 && element('p', { class: 'row help' }, text('emptyCategory')),
        own.map((item) => itemRow(item, own, data, reload)));
    }),
  ].filter(Boolean);
}

function itemRow(item, itemsInCategory, data, reload) {
  // The two quick switches save at once.
  const statusButton = (key, label) => {
    const node = button(text(label), async () => {
      node.disabled = true;
      try {
        await api(`/api/owner/items/${item.id}/status`, {
          method: 'PUT',
          body: { isHidden: item.isHidden, isSoldOut: item.isSoldOut, [key]: !item[key] },
        });
        await reload();
      } catch (error) {
        node.disabled = false;
        showProblem(error);
      }
    }, 'button-small switch');
    node.setAttribute('aria-pressed', String(item[key]));
    return node;
  };

  return element('div', { class: `row item ${item.isHidden ? 'is-hidden' : ''}` },
    item.photoUrl
      ? element('img', { class: 'thumb', src: item.photoUrl, alt: '', loading: 'lazy' })
      : element('span', { class: 'thumb' }),
    element('div', { class: 'names' },
      element('strong', {}, nameOf(item)),
      element('span', { class: 'help' }, otherNameOf(item))),
    element('div', { class: 'price' },
      element('strong', {}, formatUsd(item.priceCents)),
      element('span', { class: 'help' }, formatRiel(centsToRiel(item.priceCents, data.exchangeRate)))),
    element('div', { class: 'row-buttons' },
      statusButton('isSoldOut', 'soldOut'),
      statusButton('isHidden', 'hidden'),
      moveButtons('items', itemsInCategory, item, reload),
      button(text('edit'), () => editItem(item, data, reload), 'button-small')));
}

// Up and down buttons. "list" holds the things that share one order.
function moveButtons(path, list, thing, reload) {
  const place = list.indexOf(thing);
  const move = (label, arrow, newPlace) => {
    const node = button(arrow, async () => {
      const ids = list.map((one) => one.id);
      ids.splice(newPlace, 0, ...ids.splice(place, 1));
      try {
        await api(`/api/owner/${path}/order`, { method: 'PUT', body: { ids } });
        await reload();
      } catch (error) {
        showProblem(error);
      }
    }, 'button-small');
    node.disabled = newPlace < 0 || newPlace >= list.length;
    node.setAttribute('aria-label', text(label, { name: nameOf(thing) }));
    return node;
  };
  return element('span', { class: 'move' }, move('moveUp', '↑', place - 1), move('moveDown', '↓', place + 1));
}

const nameFields = () => [
  { name: 'nameKm', label: text('nameKm'), lang: 'km' },
  { name: 'nameEn', label: text('nameEn'), lang: 'en' },
];

function editCategory(category, reload) {
  openForm({
    title: text(category ? 'editCategory' : 'addCategory'),
    fields: nameFields(),
    values: category ?? {},
    async save(body) {
      if (category) await api(`/api/owner/categories/${category.id}`, { method: 'PUT', body });
      else await api('/api/owner/categories', { method: 'POST', body });
      await reload();
    },
    remove: category && {
      question: text('deleteQuestion', { name: nameOf(category) }),
      async run() {
        await api(`/api/owner/categories/${category.id}`, { method: 'DELETE' });
        await reload();
      },
    },
  });
}

function editItem(item, data, reload) {
  // If the item is saved but its photo is not, pressing Save again must
  // change this item, not add a second one. So remember its id.
  let id = item?.id;
  openForm({
    title: text(item ? 'editItem' : 'addItem'),
    fields: [
      ...nameFields(),
      { name: 'categoryId', type: 'select', label: text('category'),
        choices: data.categories.map((category) => ({ value: category.id, label: nameOf(category) })) },
      { name: 'priceCents', type: 'money', label: text('price') },
      { name: 'photoUrl', type: 'picture', label: text('photo') },
      { name: 'optionGroupIds', type: 'checkboxes', label: text('itemOptions'), emptyText: text('noOptionsYet'),
        choices: data.optionGroups.map((group) => ({ value: group.id, label: nameOf(group) })) },
    ],
    values: item ?? {},
    async save({ photoUrl: photoChange, ...body }) {
      const saved = id
        ? await api(`/api/owner/items/${id}`, { method: 'PUT', body })
        : await api('/api/owner/items', { method: 'POST', body });
      id = saved.id;
      try {
        await savePicture(`/api/owner/items/${id}/photo`, photoChange);
      } catch (error) {
        throw Object.assign(error, { field: 'photoUrl' });
      } finally {
        await reload();
      }
    },
    remove: item && {
      question: text('deleteQuestion', { name: nameOf(item) }),
      async run() {
        await api(`/api/owner/items/${item.id}`, { method: 'DELETE' });
        await reload();
      },
    },
  });
}
