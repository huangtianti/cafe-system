// Lets the staff look at the customer's pages. They open in a new tab, so the
// staff screen stays where it was. "#staff" tells the page to show a way back
// (customer/staff-bar.js). Customers come from a QR code, without "#staff".
import { api } from './api.js';
import { button, element } from './dom.js';
import { openDialog } from './form.js';
import { text } from './language.js';
import { showProblem } from './message.js';
import { tableTitle } from './tickets.js';

// "path" is /t/<code of a table> or /o/<code of an order>.
export const customerLink = (path, label, style = '') => (
  element('a', { class: `button ${style}`, href: `${path}#staff`, target: '_blank', rel: 'opener' }, label)
);

// Asks which table. Only the owner may see the codes of the tables.
export async function chooseCustomerTable() {
  try {
    const tables = await api('/api/owner/tables');
    const dialog = openDialog(
      element('h2', {}, text('whichTable')),
      element('p', { class: 'form-help' }, text('whichTableHelp')),
      element('div', { class: 'table-links', onclick: (event) => { if (event.target.closest('a')) dialog.close(); } },
        tables.map((table) => customerLink(`/t/${table.code}`, tableTitle(table)))),
      element('div', { class: 'dialog-buttons' }, button(text('close'), () => dialog.close())));
  } catch (error) {
    showProblem(error);
  }
}
