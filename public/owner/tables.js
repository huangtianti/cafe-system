// Owner: tables and their QR codes.
import { api } from '/shared/api.js';
import { customerLink } from '/shared/customer-view.js';
import { button, element } from '/shared/dom.js';
import { ask, openForm } from '/shared/form.js';
import { text } from '/shared/language.js';
import { showDone, showProblem } from '/shared/message.js';
import { tableTitle } from '/shared/tickets.js';

export const load = () => api('/api/owner/tables');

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
      element('h2', {}, tableTitle(table)),
      element('img', { class: 'qr', src: qrPicture(table), alt: `QR: ${tableTitle(table)}`, width: 200, height: 200 }),
      element('div', { class: 'row-buttons' },
        customerLink(`/t/${table.code}`, `${text('openMenu')} ↗`, 'button-small'),
        button(text('print'), () => printTables(`?id=${table.id}`), 'button-small'),
        // Every other table has "New QR code" in its Edit form.
        table.isTakeaway ? button(text('newCode'), () => makeNewCode(table, reload), 'button-small') : button(text('edit'), () => editTable(table, reload), 'button-small'))))),
  ];
}

async function makeNewCode(table, reload) {
  if (!await ask(text('newCodeQuestion', { name: tableTitle(table) }), text('newCode'))) return;
  try {
    await api(`/api/owner/tables/${table.id}/new-code`, { method: 'POST' });
    await reload();
    showDone(text('saved'));
  } catch (error) {
    showProblem(error);
  }
}

function editTable(table, reload) {
  openForm({
    title: text(table ? 'editTable' : 'addTable'),
    fields: [
      { name: 'name', label: text('tableName'), maxLength: 30 },
      ...(table ? [{ name: 'code', type: 'custom', label: 'QR', help: text('newCodeHelp'), build: () => ({
        node: button(text('newCode'), () => makeNewCode(table, reload)), read: () => undefined,
      }) }] : []),
    ],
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
