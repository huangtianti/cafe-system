// Dark mode, part 2: the button at the top of every screen. See theme.js.
import { onLanguage, text } from './language.js';

const button = document.querySelector('.theme');

// Our own fixed pictures, so innerHTML is safe here.
button.innerHTML = `
  <svg class="moon" viewBox="0 0 24 24" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>
  <svg class="sun" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4"/></svg>`;

function showLabel() {
  const label = text(document.documentElement.dataset.theme === 'dark' ? 'lightMode' : 'darkMode');
  button.title = label;
  button.setAttribute('aria-label', label);
}

button.addEventListener('click', () => {
  const isDark = document.documentElement.dataset.theme === 'dark';
  localStorage.setItem('theme', isDark ? 'light' : 'dark');
  showSavedTheme();
  showLabel();
});

// Another open tab changed it: follow.
addEventListener('storage', () => { showSavedTheme(); showLabel(); });

onLanguage(showLabel);
