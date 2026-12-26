// Runs on every staff screen: cafe name, who is logged in, and logout.
import { api, showCafeName } from './api.js';
import './language.js';

const goToLogin = () => location.replace('/login/');

document.querySelector('#log-out').addEventListener('click', async () => {
  try {
    await api('/api/auth/logout', { method: 'POST' });
    goToLogin();
  } catch {
    // Still logged in, so stay here. The person can press the button again.
  }
});

try {
  const [me] = await Promise.all([api('/api/auth/me'), showCafeName()]);
  document.querySelector('#staff-name').textContent = me.displayName;
  document.body.dataset.role = me.role; // Some buttons are only for the owner.
  // Only the owner may open the other screens.
  const otherScreens = document.querySelector('#other-screens');
  if (otherScreens) otherScreens.hidden = me.role !== 'owner';
} catch (error) {
  if (error.message === 'login_required') goToLogin();
}
