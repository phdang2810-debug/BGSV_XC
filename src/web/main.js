import { createChainBar, selectAllSteps } from '/web/chain.js';
import { h, labeled } from '/web/dom.js';
import { icon } from '/web/icons.js';
import { contactContent, guideContent, helpContent } from '/web/support.js';
import { setUpThemeButton } from '/web/theme.js';
import { createTicketInput, getTicket, onTicketChange } from '/web/ticket.js';
import { createWindow, startRouter } from '/web/windows.js';

async function request(path, options) {
  let res;
  try {
    res = await fetch(path, options);
  } catch {
    throw new Error('The tool is not responding. Check that it is still running.');
  }
  const data = await res.json();
  if (!res.ok) throw Object.assign(new Error(data.error), { field: data.field });
  return data;
}

const post = (path, body) => request(path, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});

const home = document.querySelector('#page-home');
const mpc4 = document.querySelector('#page-mpc4');
setUpThemeButton(document.querySelector('#theme'));
const enabled = new Set();
// Latest status of every widget: id -> { title, text, kind, detail }.
const statuses = new Map();

const statusListeners = [];

const showAttention = () => {
  const count = [...statuses.values()].filter((s) => s.kind === 'attention').length;
  document.title = count ? 'Action needed · BGSV XC Integration' : 'BGSV XC Integration';
};

// A step or tool on the MPC4 page.
function createCard({ id, title, description, step }) {
  const status = h('span', { className: 'card-status' });
  const card = h('a', { className: `card card-${id}`, href: `#${id}` },
    h('span', { className: 'card-head' }, icon(id), h('strong', {}, title)), h('span', { className: 'card-text' }, description), status);
  const el = h('li', {}, step ? h('span', { className: 'marker', ariaHidden: 'true' }, String(step)) : '', card);
  return {
    el,
    setStatus(text, kind) {
      status.textContent = text;
      el.dataset.kind = kind;
    },
    setTile() {},
  };
}

// A block on the home page. setTile(node) replaces the description with live content.
function createTile({ id, title, description }) {
  const status = h('span', { className: 'card-status' });
  const body = h('div', { className: 'card-text' }, description);
  const el = h('a', { className: `tile tile-${id}`, href: `#${id}` },
    h('span', { className: 'tile-head' }, icon(id), h('strong', {}, title)), body, status);
  return {
    el,
    setStatus(text, kind) {
      status.textContent = text;
      el.dataset.kind = kind;
    },
    setTile: (node) => body.replaceChildren(node ?? description),
  };
}

// Widgets stay loaded while their window is closed, so runs and unfinished edits are kept.
async function mount(widget) {
  const { id, title, page } = widget;
  const card = page === 'mpc4' ? createCard(widget) : createTile(widget);
  const window = createWindow(id, title, { page: page === 'mpc4' ? page : '' });
  const showListeners = [];
  window.el.addEventListener('window:show', () => showListeners.forEach((listener) => listener()));

  const setStatus = (text, kind = '', detail = '') => {
    card.setStatus(text, kind);
    window.setStatus(text, kind);
    statuses.set(id, { title, text, kind, detail });
    showAttention();
    statusListeners.forEach((listener) => listener());
  };
  const api = {
    get: (path) => request(`/api/${id}/${path}`),
    post: (path, body) => post(`/api/${id}/${path}`, body),
    hasWidget: (other) => enabled.has(other),
    // Targets for the automatic chain, or none when GitHub Actions is not enabled.
    getTargets: async () => (enabled.has('github-actions') ? request('/api/github-actions/targets') : []),
    // kind: '', 'active', 'success', 'failure' or 'attention'.
    setStatus,
    // Live content for the block on the home page. Without a node it shows the description.
    setTile: card.setTile,
    // Called whenever the widget's window opens.
    onShow: (listener) => showListeners.push(listener),
  };
  setStatus('Ready');

  import(`/widgets/${id}/client-help.js`).then((m) => window.setHelp(helpContent(m.default)), () => {});
  import(`/widgets/${id}/client.js`).then((m) => m.default(window.content, api)).catch((err) => {
    window.content.replaceChildren(h('p', { className: 'message bad' }, err.message));
    setStatus('Could not load', 'failure', err.message);
  });
  return card.el;
}

// Shows the three steps and their live status without opening the page.
function createMpc4Tile(steps) {
  const items = steps.map(({ id, title, step }) => ({ id, el: h('li', {}, h('span', { className: 'marker' }, String(step)), h('span', {}, title)) }));
  const status = h('span', { className: 'card-status' });
  const update = () => {
    for (const { id, el } of items) el.dataset.kind = statuses.get(id)?.kind ?? '';
    const waiting = steps.map(({ id }) => statuses.get(id)).find((s) => s?.kind === 'attention');
    status.textContent = waiting?.text ?? (getTicket() ? `Current ticket: ${getTicket()}` : 'No ticket selected');
  };
  statusListeners.push(update);
  onTicketChange(update);
  update();
  return h('a', { className: 'tile tile-mpc4', href: '#mpc4' },
    h('span', { className: 'tile-head' }, icon('mpc4'), h('strong', {}, 'MPC4')),
    h('div', { className: 'card-text' }, 'Integrate, build and copy a release, from Jira ticket to destination folder.'),
    h('ol', { className: 'mini-flow' }, ...items.map((i) => i.el)), status);
}

try {
  const [widgets, contact] = await Promise.all([request('/api/widgets'), request('/api/contact')]);
  widgets.forEach((w) => enabled.add(w.id));
  const onMpc4 = widgets.filter((w) => w.page === 'mpc4');
  const steps = onMpc4.filter((w) => w.step).sort((a, b) => a.step - b.step);
  const cards = async (list) => Promise.all(list.map(mount));

  // ---------- MPC4 page
  if (onMpc4.length) {
    const flow = h('ol', { className: 'flow' }, ...await cards(steps));
    const bar = createChainBar((path, body) => (body ? post(path, body) : request(path)), (automatic) => {
      steps.forEach(({ id }, i) => {
        const next = steps[i + 1];
        flow.children[i].dataset.link = next && automatic.includes(next.id) ? 'automatic' : '';
      });
    });
    // Opens step 1 with the whole chain selected. Nothing starts until the user submits the form.
    const runAll = () => {
      selectAllSteps();
      location.hash = 'integration';
    };
    mpc4.append(
      h('div', { className: 'intro' },
        h('div', {}, h('a', { className: 'back', href: '#' }, icon('back'), 'Back to home'), h('h1', {}, 'MPC4'),
          h('p', {}, 'From Jira ticket to copied build. ', h('a', { href: '#help' }, 'New here? Read the guide'))),
        h('div', { className: 'current-ticket' }, labeled('Current ticket', createTicketInput()))),
      h('div', { className: 'flow-head' },
        h('p', {}, 'Run the whole chain, or open any step on its own to run or retry only that one.'),
        steps.length === 3 ? h('button', { type: 'button', onclick: runAll }, 'Run all 3 steps') : ''),
      flow, bar,
      h('ul', { className: 'tools' }, ...await cards(onMpc4.filter((w) => !w.step))));
  }

  // ---------- home page
  const tiles = await cards(widgets.filter((w) => w.page !== 'mpc4'));
  if (onMpc4.length) tiles.splice(Math.min(1, tiles.length), 0, createMpc4Tile(steps));
  home.append(
    h('div', { className: 'intro' }, h('div', {}, h('h1', {}, 'BGSV XC Integration'),
      h('p', {}, new Date().toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })))),
    h('div', { className: 'tiles' }, ...tiles));

  createWindow('help', 'Help', { narrow: true }).content.append(guideContent(steps));
  const contactWindow = createWindow('contact', 'Contact', { narrow: true });
  contactWindow.el.addEventListener('window:show', () => {
    contactWindow.content.replaceChildren(contactContent(contact, statuses));
  });
  startRouter();
} catch (err) {
  home.hidden = false;
  home.replaceChildren(h('p', { className: 'message bad' }, err.message));
}
