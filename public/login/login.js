// The staff login form.
import { api, showCafeName } from '/shared/api.js';
import { onLanguage, text } from '/shared/language.js';

const form = document.querySelector('#login-form');
const submit = document.querySelector('#submit');
const password = document.querySelector('#password');
const showPassword = document.querySelector('#show-password');
const problem = document.querySelector('#problem');

let problemCode = '';
onLanguage(() => { problem.textContent = problemCode && text(problemCode); });

function showProblem(code) {
  problemCode = code;
  problem.textContent = code && text(code);
}

showPassword.addEventListener('click', () => {
  const show = password.type === 'password';
  password.type = show ? 'text' : 'password';
  showPassword.dataset.text = show ? 'hidePassword' : 'showPassword';
  showPassword.textContent = text(showPassword.dataset.text);
});

form.addEventListener('submit', async (event) => {
  event.preventDefault();
  showProblem('');
  submit.disabled = true;
  try {
    const { homePage } = await api('/api/auth/login', {
      method: 'POST',
      body: Object.fromEntries(new FormData(form)),
    });
    location.replace(homePage);
  } catch (error) {
    showProblem(error.message);
    submit.disabled = false;
  }
});

showCafeName().catch((error) => showProblem(error.message));
