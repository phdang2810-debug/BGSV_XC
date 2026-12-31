import { canOpen, markOpened, selection } from '/web/project-picker.js';
import { projectName } from '/web/projects.js';
import { h } from '/web/dom.js';
import { icon } from '/web/icons.js';

// Pages (#mpc4) and the pop-up windows on top of them (#integration). The address decides what is
// open, so links, reload and the browser's Back button all work.
const windows = new Map();
let current = null;
let currentPage = '';

// page: the page behind the window ('' for home). null keeps the page the user is on.
export function createWindow(id, title, { narrow = false, page = null } = {}) {
  const status = h('span', { className: 'window-status', role: 'status' });
  const helpButton = h('button', { type: 'button', className: 'plain', hidden: true, ariaExpanded: 'false' }, 'Help');
  const close = h('button', { type: 'button', className: 'plain close', ariaLabel: `Close ${title}` }, '×');
  const back = h('button', { type: 'button', className: 'plain back' }, icon('back'), 'Back');
  const heading = h('h2', { id: `title-${id}` }, title);
  const context = h('span', { className: 'window-project' });
  if (page === 'mpc4') heading.append(context);
  const help = h('aside', { hidden: true, ariaLabel: `${title} help` });
  const content = h('div', { className: 'content' });
  const el = h('dialog', { id: `widget-${id}`, className: narrow ? 'narrow' : '' },
    h('div', { className: 'window-head' }, back, heading, status, helpButton, close),
    h('div', { className: 'window-body' }, help, content));
  el.setAttribute('aria-labelledby', heading.id);

  helpButton.onclick = () => {
    help.hidden = !help.hidden;
    helpButton.ariaExpanded = String(!help.hidden);
    if (!help.hidden) help.scrollIntoView({ block: 'nearest' });
  };
  close.onclick = back.onclick = () => el.close();
  // A click on the dark area around the window. mousedown, so that selecting text and
  // releasing the mouse outside does not close it.
  el.onmousedown = (event) => { if (event.target === el) el.close(); };
  el.onclose = () => {
    if (current?.el !== el) return;
    const { returnTo } = current;
    current = null;
    location.hash = returnTo;
  };

  document.body.append(el);
  const window = {
    el, content, page, context, returnTo: '',
    setStatus(text, kind) {
      status.textContent = text;
      status.dataset.kind = kind;
    },
    setHelp(node) {
      help.replaceChildren(node);
      helpButton.hidden = false;
    },
  };
  windows.set(id, window);
  return window;
}

function showPage(name) {
  const isNew = name !== currentPage;
  currentPage = name;
  for (const el of document.querySelectorAll('.page')) el.hidden = el.id !== `page-${name || 'home'}`;
  if (isNew) scrollTo(0, 0);
}

function route() {
  const hash = location.hash.slice(1);
  const requested = windows.get(hash);
  // Keep the requested hash until the picker is complete, including on direct links.
  const waiting = requested?.page === 'mpc4' && !canOpen();
  const next = waiting ? null : requested ?? null;
  if (waiting) showPage('mpc4');
  else if (!next) showPage(document.querySelector(`#page-${CSS.escape(hash)}`) ? hash : '');
  // Direct links use their default page. Dashboard shortcuts return to the dashboard.
  else if (next.page !== null && document.querySelector('#page-home').hidden) showPage(next.page);
  else showPage(currentPage);
  if (next === current) return;
  const previous = current;
  current = next;
  previous?.el.close();
  if (!next) return;
  // Help and contact go back to the window they were opened from.
  const isSupport = (w) => w === windows.get('help') || w === windows.get('contact');
  const from = [...windows].find(([, w]) => w === previous)?.[0] ?? '';
  next.returnTo = isSupport(next) && previous && !isSupport(previous) ? from : currentPage;
  if (next.page === 'mpc4') {
    markOpened();
    next.context.textContent = projectName(selection());
  }
  next.el.showModal();
  next.el.dispatchEvent(new Event('window:show'));
}

export function resumeShortcut() {
  if (windows.get(location.hash.slice(1))?.page === 'mpc4') route();
}

export function startRouter() {
  addEventListener('hashchange', route);
  route();
}
