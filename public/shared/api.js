// Talks to the server. Every screen uses these functions.
import { getLanguage, onLanguage } from './language.js';

// Returns the answer, or throws an Error whose message is a code in words.js.
export async function api(path, { method = 'GET', body } = {}) {
  let response;
  try {
    response = await fetch(path, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : {},
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error('no_connection');
  }
  const data = await response.json().catch(() => ({ error: 'server_error' }));
  if (!response.ok) throw new Error(data.error);
  return data;
}

// Puts the cafe's name in every element with the "data-cafe-name" attribute.
export async function showCafeName() {
  const cafe = await api('/api/cafe');
  onLanguage(() => {
    const name = getLanguage() === 'km' ? cafe.nameKm : cafe.nameEn;
    document.title = name;
    for (const element of document.querySelectorAll('[data-cafe-name]')) element.textContent = name;
  });
}
