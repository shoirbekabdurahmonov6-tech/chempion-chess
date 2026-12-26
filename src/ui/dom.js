// Small DOM helpers. Text is always inserted as text, never as markup.
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props ?? {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'style' && typeof v === 'object') for (const [p, x] of Object.entries(v)) el.style.setProperty(p, x);
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k in el && k !== 'list' && typeof v !== 'string') el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(3).filter(k => k != null && k !== false));
  return el;
}

const I = {
  first: 'M6 5v14M19 5l-9 7 9 7z', prev: 'M16 5l-9 7 9 7z', next: 'M8 5l9 7-9 7z', last: 'M18 5v14M5 5l9 7-9 7z',
  undo: 'M9 14L4 9l5-5M4 9h10a6 6 0 0 1 0 12h-3', hint: 'M9 18h6M10 21h4M12 3a6 6 0 0 0-4 10.5c.7.7 1 1.5 1 2.5h6c0-1 .3-1.8 1-2.5A6 6 0 0 0 12 3z',
  flip: 'M7 4v16M7 20l-3-3M7 20l3-3M17 20V4M17 4l-3 3M17 4l3 3', palette: 'M12 3a9 9 0 1 0 0 18c1.5 0 2-1 2-2 0-1.5-1-1.5-1-3 0-1 .8-2 2-2h2.5A3.5 3.5 0 0 0 21 10.5C21 6 17 3 12 3zM7.5 11h.01M10 7h.01M15 7h.01',
  close: 'M6 6l12 12M18 6L6 18', user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4.5 3.5-7 8-7s8 2.5 8 7z', upload: 'M12 16V4M12 4l-5 5M12 4l5 5M4 20h16', images: 'M4 6h13v13H4zM8 3h13v13M4 16l4-4 4 4 2-2 3 3', trash: 'M5 7h14M9 7V4h6v3M7 7l1 13h8l1-13',
  save: 'M12 4v12M12 16l-5-5M12 16l5-5M4 20h16', chart: 'M4 20V4M4 20h16M8 16l4-5 3 3 5-7', gear: 'M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM19 12l2-1.5-2-3.5-2.4.8-1.600-1L14.5 4h-5L9 6.8l-1.600 1L5 7l-2 3.5L5 12l-2 1.5L5 17l2.4-.8 1.600 1 .5 2.8h5l.5-2.8 1.600-1 2.4.8 2-3.5z',
  menu: 'M4 7h16M4 12h16M4 17h16', flag: 'M6 21V4M6 4h12l-3 4 3 4H6', equal: 'M5 9h14M5 15h14', full: 'M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5',
  plus: 'M12 5v14M5 12h14', list: 'M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01', text: 'M5 4h14v16H5zM9 9h6M9 13h6',
  people: 'M9 11.5a3.7 3.7 0 1 0 0-7.4 3.7 3.7 0 0 0 0 7.4zM2.5 20c0-3.7 2.8-5.8 6.5-5.8s6.5 2.1 6.5 5.8M16 4.4a3.7 3.7 0 0 1 0 6.8M18 14.7c2.2.8 3.5 2.6 3.5 5.3', exit: 'M10 4H5v16h5M14 8l4 4-4 4M18 12H9',
  eye: 'M2.5 12S6 5.5 12 5.5s9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5S2.500 12 2.500 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
};
export function icon(name) {
  const s = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  s.setAttribute('viewBox', '0 0 24 24'); s.setAttribute('class', 'ico'); s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(s.namespaceURI, 'path');
  p.setAttribute('d', I[name]); s.append(p);
  return s;
}
export const iconButton = (name, label, onclick, extra = {}) =>
  h('button', { type: 'button', class: 'ib', title: label, 'aria-label': label, onclick, ...extra }, icon(name));
/** An icon with a short word under it. `label` is the full name for screen readers and tooltips. */
export function toolButton(name, label, short, onclick) {
  const b = iconButton(name, label, onclick);
  b.append(h('small', {}, short));
  return b;
}
export const button = (label, onclick, cls = '') => h('button', { type: 'button', class: 'btn ' + cls, onclick }, label);

/** A row of mutually exclusive choices. */
export function choice(name, options, value, onpick, cls = '') {
  return h('div', { class: 'choice ' + cls, role: 'radiogroup', 'aria-label': name }, options.map(([v, label]) =>
    h('label', {}, h('input', { type: 'radio', name, id: `${name}-${v}`, value: v, checked: v === value, onchange: () => onpick(v) }), h('span', {}, label))));
}

/** Modal window. Returns {el, close, closed:Promise<value>}. */
export function dialog(title, body, { cls = '', onclose } = {}) {
  let result;
  const el = h('dialog', { class: 'dlg ' + cls, 'aria-label': title },
    h('header', {}, h('h2', {}, title), iconButton('close', '✕', () => close())),
    h('div', { class: 'dlg-body', tabindex: -1, autofocus: true }, body));
  const close = v => { result = v; el.close(); };
  el.addEventListener('click', e => { if (e.target === el) close(); });
  const closed = new Promise(r => el.addEventListener('close', () => { el.remove(); onclose?.(result); r(result); }));
  document.body.append(el);
  el.showModal();
  return { el, close, closed };
}
export function confirmBox(text, yes, no) {
  const d = dialog(text, h('div', { class: 'row2' }, button(no, () => d.close(false)), button(yes, () => d.close(true), 'primary')), { cls: 'small' });
  return d.closed;
}

let toastTimer;
/** @param {{label:string, fn:()=>void}} [action] optional button inside the message */
export function toast(text, ms = 3200, action) {
  const el = document.getElementById('toast');
  el.replaceChildren(text, ...(action ? [button(action.label, () => { el.classList.remove('on'); action.fn(); }, 'link')] : []));
  // The popover layer keeps the message above open dialogs.
  try { el.hidePopover(); el.showPopover(); } catch { /* old browser */ }
  requestAnimationFrame(() => el.classList.add('on'));
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('on'), ms);
}
