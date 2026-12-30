// A short message at the bottom of the screen, for buttons outside a form.
import { button, element } from '/shared/dom.js';
import { text } from '/shared/language.js';

const SIX_SECONDS = 6000;
let box;
let timer;

function show(style, role, ...content) {
  box?.remove(); // A new element, so a screen reader reads each message.
  box = document.body.appendChild(element('div', { class: `toast ${style}`, role }, ...content));
  clearTimeout(timer);
  timer = setTimeout(hide, SIX_SECONDS);
}
const hide = () => box.remove();

export const showProblem = (error) => show('is-problem', 'alert', text(error.message));

// "undo" is optional. It adds a button that takes the last step back.
export const showDone = (message, undo) => show('', 'status',
  element('span', {}, message),
  undo && button(text('undo'), () => { hide(); undo(); }));

// Shows the message on the next page, for actions that open another page.
export const showDoneLater = (key, values = {}) => (
  sessionStorage.setItem('message', JSON.stringify({ key, values }))
);
const waiting = sessionStorage.getItem('message');
if (waiting) {
  sessionStorage.removeItem('message');
  const { key, values } = JSON.parse(waiting);
  showDone(text(key, values));
}
