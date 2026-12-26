// Live orders for the cashier and kitchen screens: asks the server for the open
// orders every 3 seconds, draws them when something changed, and plays a sound.
import { api } from './api.js';
import { onLanguage, text } from './language.js';

const THREE_SECONDS = 3000;
const REPEAT_AFTER = 30_000;

// draw(orders)      shows the orders
// alertKey(order)   gives back a name when this order needs a sound, or nothing.
//                   Each name rings once.
// repeats           rings again every 30 seconds while such an order is there
export function startBoard({ draw, alertKey, repeats = false }) {
  const problem = document.querySelector('#board-problem');
  let orders = null;
  let lastAnswer = '';
  let heard = null; // The alert names that already had their sound.
  let lastRing = 0;
  let timer;

  async function load() {
    clearTimeout(timer);
    try {
      orders = await api('/api/staff/orders/open');
      problem.hidden = true;
      ringForNewOrders();
      const answer = JSON.stringify(orders);
      if (answer !== lastAnswer) draw(orders);
      lastAnswer = answer;
    } catch (error) {
      if (error.message === 'login_required') return location.replace('/login/');
      problem.textContent = text(error.message === 'no_connection' ? 'connectionLost' : error.message);
      problem.hidden = false;
    }
    clearTimeout(timer); // Another load may have finished first.
    timer = setTimeout(load, THREE_SECONDS);
  }

  function ringForNewOrders() {
    const names = orders.map(alertKey).filter(Boolean);
    const isNew = heard && names.some((name) => !heard.has(name));
    const isRepeat = repeats && names.length > 0 && Date.now() - lastRing > REPEAT_AFTER;
    if (isNew || isRepeat) {
      ring();
      lastRing = Date.now();
    }
    heard = new Set([...heard ?? [], ...names]);
  }

  onLanguage(() => { if (orders) draw(orders); });
  prepareSound();
  keepScreenOn();
  load();
  return { load };
}

// ---- Sound ----
// Browsers allow sound only after the person has touched the page. Until then,
// the "Turn on sound" button is on the screen.
let audio;

function prepareSound() {
  const soundButton = document.querySelector('#sound');
  audio = new AudioContext();
  const update = () => { soundButton.hidden = audio.state === 'running'; };
  audio.addEventListener('statechange', update);
  document.addEventListener('click', () => { if (audio.state !== 'running') audio.resume(); });
  soundButton.addEventListener('click', async () => {
    await audio.resume();
    ring(); // So the person hears that it works.
  });
  update();
}

// Two bells, made by the browser. No sound file is needed.
function ring() {
  if (audio.state !== 'running') return;
  for (const [delay, tone] of [[0, 880], [0.22, 1175], [0.6, 880], [0.82, 1175]]) {
    const start = audio.currentTime + delay;
    const volume = audio.createGain();
    volume.gain.setValueAtTime(0.6, start);
    volume.gain.exponentialRampToValueAtTime(0.001, start + 0.5);
    const bell = audio.createOscillator();
    bell.frequency.value = tone;
    bell.connect(volume).connect(audio.destination);
    bell.start(start);
    bell.stop(start + 0.5);
  }
}

// A sleeping tablet makes no sound. Works only on https sites and localhost.
function keepScreenOn() {
  const request = () => {
    if (document.visibilityState === 'visible') navigator.wakeLock?.request('screen').catch(() => {});
  };
  document.addEventListener('visibilitychange', request);
  request();
}
