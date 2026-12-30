// A bar with a way back, only for staff who look at the customer's pages.
// Their links end with "#staff" (shared/customer-view.js), and this browser tab
// remembers it. Customers come from a QR code, so they never see the bar.
import { button, element } from '/shared/dom.js';
import { onLanguage, text } from '/shared/language.js';

if (location.hash === '#staff') {
  sessionStorage.setItem('staff-view', 'yes');
  history.replaceState(history.state, '', location.pathname);
}

if (sessionStorage.getItem('staff-view')) {
  const words = element('span');
  const back = button('', () => {
    close(); // Back to the tab that opened this one.
    // Some browsers do not close it. The login page sends staff to their own screen.
    setTimeout(() => location.replace('/login/'), 300);
  });
  onLanguage(() => {
    words.textContent = text('customerView');
    back.textContent = text('backToStaff');
  });
  document.body.prepend(element('div', { class: 'staff-bar' }, words, back));
}
