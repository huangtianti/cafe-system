// The sales chart of a week or a month: one bar for each day.
//
// It is made of normal page elements, without a chart library. A bar gets its
// place and height in percent, so the chart fits every screen.
import { element } from '/shared/dom.js';
import { text } from '/shared/language.js';
import { formatUsd } from '/shared/money.js';
import { axisFor } from './report-math.js';

// "days" has every day of the period: { day, orders, cents }.
export function salesChart(days, today) {
  const amounts = days.map((one) => one.cents);
  const axis = axisFor(amounts);
  const top = axis[0];
  const height = top - axis.at(-1);
  const percent = (cents) => `${(cents / height) * 100}%`;

  const best = amounts.indexOf(Math.max(...amounts));
  const last = days.findLastIndex((one) => one.day <= today); // Days after today cannot be chosen.
  const isWeek = days.length === 7;
  const weekdays = text('weekdays').split(' ');
  const nameOfDay = (index) => {
    const [, month, date] = days[index].day.split('-');
    return `${weekdays[(new Date(days[index].day).getUTCDay() + 6) % 7]} ${date}/${month}`;
  };

  const columns = days.map(({ cents }) => {
    const bar = element('span', { class: `bar ${cents < 0 ? 'is-minus' : ''}`, hidden: cents === 0 });
    bar.style.top = percent(top - Math.max(cents, 0));
    bar.style.height = percent(Math.abs(cents));
    return element('span', { class: 'column' }, bar);
  });
  const lines = axis.map((cents) => {
    const line = element('span', { class: `line ${cents === 0 ? 'is-zero' : ''}` });
    line.style.top = percent(top - cents);
    return line;
  });

  // The words above the chart are about one day. First this is the best day.
  // Point at another day, touch it, or use the arrow keys to read that one.
  // For a screen reader the chart is a slider that moves from day to day.
  const about = element('p', { class: 'chart-day' });
  const plot = element('div', {
    class: 'plot', tabindex: 0, role: 'slider', 'aria-label': text('salesEachDay'),
    'aria-valuemin': 1, 'aria-valuemax': last + 1,
    onpointerdown: (event) => choose(dayAt(event)),
    onpointermove: (event) => choose(dayAt(event)),
    onkeydown: (event) => {
      const target = {
        ArrowLeft: chosen - 1, ArrowDown: chosen - 1, ArrowRight: chosen + 1, ArrowUp: chosen + 1, Home: 0, End: last,
      }[event.key];
      if (target === undefined) return;
      event.preventDefault();
      choose(target);
    },
  }, lines, columns);

  const dayAt = (event) => {
    const box = plot.getBoundingClientRect();
    return Math.floor(((event.clientX - box.left) / box.width) * days.length);
  };

  let chosen = best;
  function choose(index) {
    columns[chosen].classList.remove('is-chosen');
    chosen = Math.min(Math.max(index, 0), last);
    columns[chosen].classList.add('is-chosen');

    const { cents, orders } = days[chosen];
    const name = `${nameOfDay(chosen)}${chosen === best ? `, ${text('bestDay')}` : ''}`;
    const count = `${text('paidOrders')}: ${orders}`;
    about.replaceChildren(element('strong', {}, formatUsd(cents)), element('span', {}, name), element('span', {}, count));
    plot.setAttribute('aria-valuenow', chosen + 1);
    plot.setAttribute('aria-valuetext', `${name}, ${formatUsd(cents)}, ${count}`);
  }
  choose(best);

  return element('section', { class: 'block report' },
    element('h2', {}, text('salesEachDay')),
    about,
    element('div', { class: 'chart' },
      element('div', { class: 'axis', 'aria-hidden': 'true' }, axis.map((cents) => (
        element('span', {}, formatUsd(cents).replace('.00', ''))))),
      plot,
      element('div', { class: 'dates', 'aria-hidden': 'true' }, days.map(({ day }, index) => {
        const date = Number(day.slice(8));
        if (isWeek) return element('span', {}, weekdays[index], element('br'), date);
        return element('span', {}, date % 7 === 1 && date); // 1, 8, 15, 22 and 29 have room.
      }))));
}
