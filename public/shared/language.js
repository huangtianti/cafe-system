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

// An unknown error code shows the general error message.
export const text = (key) => words[language][key] ?? words[language].server_error;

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
