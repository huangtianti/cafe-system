// A link back to the owner screen. Only for an owner who pressed "Open menu"
// on the Tables page: tables.js leaves a mark in this browser tab. Customers
// come from a QR code, so they never have the mark.
import { element } from '/shared/dom.js';
import { onLanguage, text } from '/shared/language.js';

if (sessionStorage.getItem('opened-by-owner')) {
  const link = element('a', { class: 'owner-link', href: '/owner/#tables' });
  onLanguage(() => { link.textContent = `← ${text('backToOwner')}`; });
  document.body.prepend(link);
}
