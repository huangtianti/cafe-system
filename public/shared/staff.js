// Runs on every staff screen: cafe name, the links to the other screens, who is
// logged in, and logout.
import { api, showCafeName } from './api.js';
import { chooseCustomerTable } from './customer-view.js';
import { button, element } from './dom.js';
import { onLanguage, text } from './language.js';

const goToLogin = () => location.replace('/login/');
const thisScreen = location.pathname.split('/')[1]; // owner, cashier or kitchen

document.querySelector('#log-out').addEventListener('click', async () => {
  try {
    await api('/api/auth/logout', { method: 'POST' });
    goToLogin();
  } catch {
    // Still logged in, so stay here. The person can press the button again.
  }
});

// The owner can open every screen. Other staff only see the name of their own.
function drawScreens(isOwner) {
  const screens = document.querySelector('#screens');
  screens.setAttribute('aria-label', text('screens'));
  if (!isOwner) return screens.replaceChildren(element('span', {}, text(thisScreen)));
  screens.replaceChildren(
    ...['owner', 'cashier', 'kitchen'].map((name) => element('a', {
      href: `/${name}/`, 'aria-current': name === thisScreen && 'page',
    }, text(name))),
    button(`${text('customer')} ↗`, chooseCustomerTable));
}

try {
  const [me] = await Promise.all([api('/api/auth/me'), showCafeName()]);
  document.querySelector('#staff-name').textContent = me.displayName;
  document.body.dataset.role = me.role; // Some buttons are only for the owner.
  onLanguage(() => drawScreens(me.role === 'owner'));
} catch (error) {
  if (error.message === 'login_required') goToLogin();
}
