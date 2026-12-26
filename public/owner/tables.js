// Owner: tables and their QR codes.
import { api } from '/shared/api.js';
import { button, element } from '/shared/dom.js';
import { ask, openForm } from '/shared/form.js';
import { text } from '/shared/language.js';
import { showProblem } from '/shared/problem.js';

export const load = () => api('/api/owner/tables');

export const tableName = (table) => (table.isTakeaway ? text('takeaway') : table.name);

// The QR code opens the address that the owner is using now. The code at the
// end makes the browser load a new picture after "New QR code".
export const qrPicture = (table) => (
  `/api/owner/tables/${table.id}/qr.svg?site=${encodeURIComponent(location.origin)}&code=${table.code}`
);

const isLocalAddress = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
const printTables = (query = '') => open(`print-tables.html${query}`, '_blank');

export function draw(tables, reload) {
  return [
    element('div', { class: 'section-head' },
      element('h1', {}, text('tables')),
      button(text('printAll'), () => printTables()),
      button(text('addTable'), () => editTable(null, reload), 'button-main')),
    element('p', { class: isLocalAddress ? 'notice' : 'help' },
      text(isLocalAddress ? 'localAddress' : 'qrAddress', { address: location.origin })),
    element('div', { class: 'tables' }, tables.map((table) => element('section', { class: 'block table' },
      element('h2', {}, tableName(table)),
      element('img', { src: qrPicture(table), alt: `QR: ${tableName(table)}`, width: 180, height: 180 }),
      element('div', { class: 'row-buttons' },
        element('a', {
          class: 'button button-small', href: `/t/${table.code}`,
          // The menu page then shows a link back to here.
          onclick: () => sessionStorage.setItem('opened-by-owner', 'yes'),
        }, text('openMenu')),
        button(text('print'), () => printTables(`?id=${table.id}`), 'button-small'),
        button(text('newCode'), () => makeNewCode(table, reload), 'button-small'),
        !table.isTakeaway && button(text('edit'), () => editTable(table, reload), 'button-small'))))),
  ];
}

async function makeNewCode(table, reload) {
  if (!await ask(text('newCodeQuestion', { name: tableName(table) }), text('newCode'))) return;
  try {
    await api(`/api/owner/tables/${table.id}/new-code`, { method: 'POST' });
    await reload();
  } catch (error) {
    showProblem(error);
  }
}

function editTable(table, reload) {
  openForm({
    title: text(table ? 'editTable' : 'addTable'),
    fields: [{ name: 'name', label: text('tableName'), maxLength: 30 }],
    values: table ?? {},
    async save(body) {
      if (table) await api(`/api/owner/tables/${table.id}`, { method: 'PUT', body });
      else await api('/api/owner/tables', { method: 'POST', body });
      await reload();
    },
    remove: table && {
      question: text('deleteQuestion', { name: table.name }),
      async run() {
        await api(`/api/owner/tables/${table.id}`, { method: 'DELETE' });
        await reload();
      },
    },
  });
}
