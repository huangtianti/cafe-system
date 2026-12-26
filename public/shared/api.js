// Talks to the server. Every screen uses these functions.
import { nameOf, onLanguage } from './language.js';

// Returns the answer, or throws an Error whose message is a code in words.js.
// "body" can be data, or a File for a picture.
export async function api(path, { method = 'GET', body } = {}) {
  const isFile = body instanceof Blob;
  let response;
  try {
    response = await fetch(path, {
      method,
      headers: body && !isFile ? { 'Content-Type': 'application/json' } : {},
      body: body && !isFile ? JSON.stringify(body) : body,
    });
  } catch {
    throw new Error('no_connection');
  }
  const data = await response.json().catch(() => ({ error: 'server_error' }));
  if (!response.ok) throw Object.assign(new Error(data.error), { field: data.field });
  return data;
}

// Puts the cafe's name in every element with the "data-cafe-name" attribute,
// and its logo in every image with "data-cafe-logo".
export async function showCafeName() {
  const cafe = await api('/api/cafe');
  for (const image of document.querySelectorAll('[data-cafe-logo]')) {
    image.hidden = !cafe.logoUrl;
    if (cafe.logoUrl) image.src = cafe.logoUrl;
  }
  onLanguage(() => {
    document.title = nameOf(cafe);
    for (const element of document.querySelectorAll('[data-cafe-name]')) element.textContent = nameOf(cafe);
  });
}

// A random name for one order. If the internet stops and somebody presses Send
// again, the server sees the same name and does not save the order twice.
export const makeRequestKey = () => (
  [...crypto.getRandomValues(new Uint8Array(16))].map((byte) => byte.toString(16).padStart(2, '0')).join('')
);
