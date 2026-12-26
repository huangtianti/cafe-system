// The Khmer and English switch. The choice is remembered on this device.
//
// In HTML:  <span data-text="logIn"></span>      shows words.en.logIn or words.km.logIn
//           <div class="language"></div>         becomes the switch
import { words } from './words.js';

const listeners = [];
let language = readSavedLanguage();

function readSavedLanguage() {
  const saved = localStorage.getItem('language');
  if (saved === 'en' || saved === 'km') return saved;
  return navigator.language.startsWith('km') ? 'km' : 'en';
}

export const getLanguage = () => language;

// text('deleteQuestion', { name: 'Latte' }) puts "Latte" where the text has {name}.
// An unknown error code shows the general error message.
export function text(key, values = {}) {
  const found = words[language][key] ?? words[language].server_error;
  return found.replace(/\{(\w+)\}/g, (_, name) => values[name] ?? '');
}

// The name of a menu item, category, option or cafe in the chosen language.
export const nameOf = (thing) => (language === 'km' ? thing.nameKm : thing.nameEn);
export const otherNameOf = (thing) => (language === 'km' ? thing.nameEn : thing.nameKm);

// Runs now, and again each time the language changes.
export function onLanguage(show) {
  listeners.push(show);
  show();
}

function showWords() {
  document.documentElement.lang = language;
  for (const element of document.querySelectorAll('[data-text]')) {
    element.textContent = text(element.dataset.text);
  }
}

for (const box of document.querySelectorAll('.language')) {
  box.setAttribute('role', 'group');
  for (const [code, name] of [['km', 'ខ្មែរ'], ['en', 'English']]) {
    const button = document.createElement('button');
    button.type = 'button';
    button.lang = code;
    button.textContent = name;
    button.addEventListener('click', () => {
      language = code;
      localStorage.setItem('language', code);
      listeners.forEach((show) => show());
    });
    box.append(button);
    onLanguage(() => {
      button.setAttribute('aria-pressed', String(language === code));
      box.setAttribute('aria-label', text('language'));
    });
  }
}
onLanguage(showWords);
