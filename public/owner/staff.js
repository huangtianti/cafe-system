// Owner: staff accounts.
import { api } from '/shared/api.js';
import { button, element } from '/shared/dom.js';
import { openForm } from '/shared/form.js';
import { text } from '/shared/language.js';

export const load = () => api('/api/owner/staff');

const roleField = () => ({
  name: 'role', type: 'select', label: text('role'),
  choices: ['cashier', 'kitchen', 'owner'].map((role) => ({ value: role, label: text(role) })),
});

export function draw(people, reload) {
  return [
    element('div', { class: 'section-head' },
      element('h1', {}, text('staff')),
      button(text('addStaff'), () => addPerson(reload), 'button-main')),
    element('section', { class: 'block' }, people.map((person) => (
      element('div', { class: `row ${person.isActive ? '' : 'is-hidden'}` },
        element('div', { class: 'names' },
          element('strong', {}, person.displayName),
          element('span', { class: 'help' }, person.username)),
        element('span', { class: 'role-name' }, person.isActive ? text(person.role) : text('accountOff')),
        element('div', { class: 'row-buttons' },
          button(text('changePassword'), () => changePassword(person), 'button-small'),
          button(text('edit'), () => editPerson(person, reload), 'button-small')))
    ))),
  ];
}

function addPerson(reload) {
  openForm({
    title: text('addStaff'),
    fields: [
      { name: 'displayName', label: text('displayName'), maxLength: 60 },
      { name: 'username', label: text('username'), maxLength: 30, autocapitalize: 'none', help: text('usernameRule') },
      { name: 'password', type: 'password', label: text('password'), help: text('passwordRule') },
      roleField(),
    ],
    async save(body) {
      await api('/api/owner/staff', { method: 'POST', body });
      await reload();
    },
  });
}

function editPerson(person, reload) {
  openForm({
    title: text('editStaff'),
    fields: [
      { name: 'displayName', label: text('displayName'), maxLength: 60 },
      roleField(),
      { name: 'isActive', type: 'yesNo', label: text('accountIsOn') },
    ],
    values: person,
    async save(body) {
      await api(`/api/owner/staff/${person.id}`, { method: 'PUT', body });
      await reload();
    },
  });
}

function changePassword(person) {
  openForm({
    title: `${text('changePassword')}: ${person.displayName}`,
    fields: [{ name: 'password', type: 'password', label: text('newPassword'), help: text('passwordRule') }],
    save: (body) => api(`/api/owner/staff/${person.id}/password`, { method: 'PUT', body }),
  });
}
