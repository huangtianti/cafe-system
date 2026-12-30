// Dark mode, part 1: runs before the page is drawn, so a dark page never
// flashes white. That is why this file is not a module. Dark is the first mode:
// to start with light, swap 'dark' and 'light' in the line below.
// The choice is remembered on this device. The button is in theme-button.js.
function showSavedTheme() {
  document.documentElement.dataset.theme = localStorage.getItem('theme') === 'light' ? 'light' : 'dark';
}
showSavedTheme();
