// Dark mode, part 1: runs before the page is drawn, so a dark page never
// flashes white. That is why this file is not a module. Light is the normal mode.
// The choice is remembered on this device. The button is in theme-button.js.
function showSavedTheme() {
  document.documentElement.dataset.theme = localStorage.getItem('theme') === 'dark' ? 'dark' : 'light';
}
showSavedTheme();
