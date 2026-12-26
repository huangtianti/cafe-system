// Owner: cafe name, color, exchange rate, logo and KHQR picture.
import { api } from '/shared/api.js';
import { element } from '/shared/dom.js';
import { buildFields, savePicture } from '/shared/form.js';
import { text } from '/shared/language.js';

export const load = () => api('/api/owner/settings');

export function draw(settings) {
  const built = buildFields([
    { name: 'nameKm', label: text('nameKm'), lang: 'km', maxLength: 60 },
    { name: 'nameEn', label: text('nameEn'), lang: 'en', maxLength: 60 },
    { name: 'exchangeRate', type: 'number', label: text('exchangeRate') },
    { name: 'maxDiscountPercent', type: 'number', label: text('maxDiscount'), help: text('maxDiscountHelp') },
    { name: 'brandColor', type: 'color', label: text('brandColor') },
    { name: 'logoUrl', type: 'picture', label: text('logo') },
    { name: 'khqrUrl', type: 'picture', label: text('khqrPicture'), help: text('khqrHelp') },
  ], settings);
  const problem = element('p', { class: 'problem', role: 'alert' });
  const save = element('button', { class: 'button button-main' }, text('save'));

  async function saveAll({ logoUrl: logoChange, khqrUrl: khqrChange, ...body }) {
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
    element('form', { class: 'block page-form', novalidate: true, onsubmit: async (event) => {
      event.preventDefault();
      problem.textContent = '';
      built.clearErrors();
      save.disabled = true;
      try {
        await saveAll(built.read());
        location.reload(); // The new name, color and logo are also in the top bar.
      } catch (error) {
        save.disabled = false;
        if (!built.showError(error)) problem.textContent = text(error.message);
      }
    } }, built.nodes, problem, save),
  ];
}
