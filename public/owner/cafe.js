// Owner: cafe name, color, exchange rate, logo and KHQR picture.
import { api } from '/shared/api.js';
import { element } from '/shared/dom.js';
import { buildFields, fillNames, nameFields, savePicture } from '/shared/form.js';
import { text } from '/shared/language.js';
import { showDoneLater } from '/shared/message.js';

export const load = () => api('/api/owner/settings');

export function draw(settings) {
  // One form in three parts.
  const parts = [
    { title: 'settingsLook', fields: [
      ...nameFields().map((field) => ({ ...field, maxLength: 60 })),
      { name: 'brandColor', type: 'color', label: text('brandColor') },
      { name: 'logoUrl', type: 'picture', label: text('logo') },
    ] },
    { title: 'settingsMoney', fields: [
      { name: 'exchangeRate', type: 'number', label: text('exchangeRate') },
      { name: 'maxDiscountPercent', type: 'number', label: text('maxDiscount'), help: text('maxDiscountHelp') },
    ] },
    { title: 'settingsKhqr', fields: [
      { name: 'khqrUrl', type: 'picture', isQr: true, label: text('khqrPicture'), help: text('khqrHelp') },
    ] },
  ].map(({ title, fields }) => ({ title, built: buildFields(fields, settings) }));
  const problem = element('p', { class: 'problem', role: 'alert' });
  const save = element('button', { class: 'button button-main' }, text('save'));

  async function saveAll({ logoUrl: logoChange, khqrUrl: khqrChange, ...values }) {
    const body = fillNames(values);
    await api('/api/owner/settings', { method: 'PUT', body });
    for (const [kind, change] of [['logo', logoChange], ['khqr', khqrChange]]) {
      try {
        await savePicture(`/api/owner/settings/${kind}`, change);
      } catch (error) {
        throw Object.assign(error, { field: `${kind}Url` });
      }
    }
  }

  return [
    element('div', { class: 'section-head' }, element('h1', {}, text('cafeDetails'))),
    element('form', { class: 'settings', novalidate: true, onsubmit: async (event) => {
      event.preventDefault();
      problem.textContent = '';
      parts.forEach(({ built }) => built.clearErrors());
      save.disabled = true;
      try {
        await saveAll(Object.assign({}, ...parts.map(({ built }) => built.read())));
        showDoneLater('saved');
        location.reload(); // The new name, color and logo are also in the top bar.
      } catch (error) {
        save.disabled = false;
        if (!parts.some(({ built }) => built.showError(error))) problem.textContent = text(error.message);
      }
    } },
    parts.map(({ title, built }) => element('section', { class: 'block page-form' }, element('h2', {}, text(title)), built.nodes)),
    element('div', { class: 'save-bar' }, problem, save)),
  ];
}
