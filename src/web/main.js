import { createProjectPicker, withProject } from '/web/project-picker.js';
import { createChainBar, selectAllSteps } from '/web/chain.js';
import { h, labeled } from '/web/dom.js';
import { icon } from '/web/icons.js';
import { contactContent, guideContent, helpContent } from '/web/support.js';
import { setUpThemeButton } from '/web/theme.js';
import { createTicketInput, getTicket, onTicketChange } from '/web/ticket.js';
import { createWindow, resumeShortcut, startRouter } from '/web/windows.js';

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
for (const name of ['help', 'contact']) document.querySelector(`.top a[href="#${name}"]`).prepend(icon(name));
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
    h('span', { className: 'card-head' }, h('span', { className: 'tile-icon' }, icon(id)), h('strong', {}, title), icon('diagonal')),
    h('span', { className: 'card-text' }, description), status);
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

// Home links use the same widgets as the dialogs, including their live data.
function createTile({ id, title, description }) {
  const status = h('span', { className: 'tile-status' });
  const body = h('div', { className: 'tile-body' }, description);
  const head = h('div', { className: 'tile-head' },
    h('span', { className: 'tile-icon' }, icon(id)), h('h2', {}, title), status, icon('diagonal'));
  const el = h('a', { className: `tile tile-${id}`, href: `#${id}` }, head, body);
  if (id === 'team') el.append(h('span', { className: 'schedule-link' }, icon('date'), 'View team calendar', icon('arrow')));
  if (id === 'radar') {
    body.replaceChildren(h('span', {}, 'Coming soon'), h('span', { className: 'suggest' }, 'Suggest a feature', icon('arrow')));
  }
  return {
    el,
    setStatus(text, kind) {
      el.dataset.kind = kind;
      status.textContent = text;
      status.hidden = !kind && (id === 'team' || id === 'radar' || text === 'Ready');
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
    post: (path, body) => post(`/api/${id}/${path}`, page === 'mpc4' ? withProject(body) : body),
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

  import(`../widgets/${id}/client-help.js`).then((m) => window.setHelp(helpContent(m.default)), () => {});
  import(`../widgets/${id}/client.js`).then((m) => m.default(window.content, api)).catch((err) => {
    window.content.replaceChildren(h('p', { className: 'message bad' }, err.message));
    setStatus('Could not load', 'failure', err.message);
  });
  return card.el;
}

// Each shortcut opens a step without starting a run.
function createMpc4Tile(steps) {
  const items = steps.map(({ id, title, step }) => {
    const label = h('span', { className: 'step-label' }, `Step 0${step}`);
    const link = h('a', { href: `#${id}`, className: `shortcut shortcut-${id}` },
      h('span', { className: 'tile-icon' }, icon(id)), h('span', {}, label, h('strong', {}, title)));
    return { id, step, label, link };
  });
  const status = h('span', { className: 'pipeline-status', role: 'status' });
  const tickets = h('a', { href: '#tnr-tickets', className: 'ticket-link-home' }, icon('tnr-tickets'), 'TnR Tickets');
  const update = () => {
    for (const { id, link, label, step } of items) {
      const state = statuses.get(id);
      link.dataset.kind = state?.kind ?? '';
      link.title = state?.text ?? '';
      label.textContent = ({ active: 'Active', success: 'Passed', failure: 'Failed', attention: 'Review' })[state?.kind] ?? `Step 0${step}`;
    }
    const waiting = steps.map(({ id }) => statuses.get(id)).find((s) => s?.kind === 'attention');
    status.textContent = waiting?.text ?? getTicket();
    status.hidden = !status.textContent;
  };
  statusListeners.push(update);
  onTicketChange(update);
  update();
  const hero = h('div', { className: 'pipeline-hero' },
    h('div', { className: 'pipeline-caption' }, icon('layers'), 'Release pipeline', status),
    h('h2', {}, 'MPC4'),
    h('p', {}, 'Integrate code, build releases and copy outputs.'),
    h('div', { className: 'pipeline-links' },
      h('a', { href: '#mpc4', className: 'launch' }, 'Open MPC4', icon('arrow')),
      enabled.has('tnr-tickets') ? tickets : ''));
  const shortcuts = h('ol', { className: 'shortcuts' }, ...items.map(({ link }) =>
    h('li', {}, link, icon('chevron'))));
  return h('section', { className: 'pipeline' }, hero, ...(items.length ? [shortcuts] : []));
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
    const tools = h('ul', { className: 'tools' }, ...await cards(onMpc4.filter((w) => !w.step)));
    const run = h('button', { type: 'button', onclick: runAll }, 'Run all 3 steps');
    const picker = createProjectPicker(createTicketInput(), (ready) => {
      run.disabled = flow.inert = tools.inert = !ready;
      if (ready && !mpc4.hidden) resumeShortcut();
    });
    mpc4.append(
      h('div', { className: 'intro' },
        h('div', {}, h('a', { className: 'back', href: '#' }, icon('back'), 'Back to home'), h('h1', {}, 'MPC4'),
          h('p', {}, 'Release pipeline · ', h('a', { href: '#help' }, 'View guide')))),
      picker.panel,
      h('div', { className: 'flow-head' }, picker.notice, steps.length === 3 ? run : ''),
      flow, bar, tools);
  }

  // ---------- home page
  const widgetsAtHome = widgets.filter((w) => w.page !== 'mpc4');
  const tiles = await cards(widgetsAtHome);
  const byId = new Map(widgetsAtHome.map((w, i) => [w.id, tiles[i]]));
  const tools = tiles.filter((tile) => tile !== byId.get('team') && tile !== byId.get('radar'));
  if (byId.has('radar')) tools.push(byId.get('radar'));
  const dashboard = h('div', { className: 'dashboard' });
  if (onMpc4.length) dashboard.append(createMpc4Tile(steps));
  if (tools.length) dashboard.append(h('div', { className: 'resources' }, ...tools));
  if (byId.has('team')) dashboard.append(byId.get('team'));
  const date = h('time', { className: 'overview-date' });
  const showDate = () => date.replaceChildren(icon('date'), new Date().toLocaleDateString('en-GB',
    { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }));
  showDate();
  document.addEventListener('visibilitychange', showDate);
  setInterval(showDate, 60_000);
  home.append(h('div', { className: 'overview' }, h('h1', {}, h('span', { className: 'sr-only' }, 'BGSV XC Integration '), 'Overview'), date), dashboard);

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
