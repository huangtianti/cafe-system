// Makes page elements. Text is always added as text, never as HTML, so a name
// like "<script>" is only shown and never runs.
//
//   element('button', { class: 'button', type: 'button', onclick: save }, text('save'))
export function element(tag, attributes = {}, ...children) {
  const node = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === undefined || value === null || value === false) continue;
    if (name.startsWith('on')) node.addEventListener(name.slice(2), value);
    else node.setAttribute(name, value === true ? '' : value);
  }
  node.append(...children.flat().filter((child) => child !== null && child !== undefined && child !== false));
  return node;
}

export const button = (label, onclick, style = '') => (
  element('button', { type: 'button', class: `button ${style}`, onclick }, label)
);
