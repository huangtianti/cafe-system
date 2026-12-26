// The page that prints QR cards. "?id=3" prints one table. Without it, all tables.
// Cards always show both languages, because every customer can see them.
import { api } from '/shared/api.js';
import { element } from '/shared/dom.js';
import '/shared/language.js';
import { words } from '/shared/words.js';
import { qrPicture } from './tables.js';

const onlyId = Number(new URLSearchParams(location.search).get('id'));

try {
  const [cafe, tables] = await Promise.all([api('/api/cafe'), api('/api/owner/tables')]);
  document.querySelector('#cards').append(...tables
    .filter((table) => !onlyId || table.id === onlyId)
    .map((table) => element('section', { class: 'card' },
      element('div', { class: 'krama' }),
      element('div', { class: 'cafe' }, cafe.nameKm, element('br'), cafe.nameEn),
      element('div', { class: 'table-name' },
        table.isTakeaway ? `${words.km.takeaway} · ${words.en.takeaway}` : table.name),
      element('img', { src: qrPicture(table), alt: 'QR' }),
      element('div', { class: 'scan' },
        element('span', { lang: 'km' }, words.km.scanToOrder), element('br'), words.en.scanToOrder))));
} catch {
  location.replace('/owner/#tables'); // That page explains what is wrong.
}

document.querySelector('#print').addEventListener('click', () => print());
