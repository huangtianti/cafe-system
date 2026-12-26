// Shows an error at the bottom of the screen, for buttons outside a form.
import { element } from '/shared/dom.js';
import { text } from '/shared/language.js';

let message;
let timer;

export function showProblem(error) {
  message ??= document.body.appendChild(element('p', { class: 'toast', role: 'alert' }));
  message.textContent = text(error.message);
  message.hidden = false;
  clearTimeout(timer);
  timer = setTimeout(() => { message.hidden = true; }, 6000);
}
