import { validSelection } from '../web/projects.js';
// The relative imports below resolve in the published directory assembled by demo/build.js.
// Runs the tool's server code inside the browser, for GitHub Pages. See demo/build.js.
const realFetch = window.fetch.bind(window);
window.Buffer = { from: (text) => ({ toString: () => btoa(text) }) }; // only used for the Jenkins login header

// main.js starts right after this file, so its requests wait here until the app is ready.
window.fetch = async (address, options = {}) => {
  const path = String(address);
  if (path.startsWith('/api/')) return (await app).handle(path, options);
  if (/^https:\/\/\w+\.demo\.invalid\//.test(path)) return (await services).answer(path, options);
  return realFetch(address, options);
};
const services = import('./services.js');
const app = start();

async function start() {
  const { URLS, recording, describeLink, renderJenkinsLink } = await services;
  const [{ createChain }, { createGithub }, { createJira }] = await Promise.all([
    import('../server/chain.js'), import('../server/github.js'), import('../server/jira.js')]);
  const sample = await (await realFetch(new URL('../config/config.sample.json', import.meta.url))).json();
  const config = {
    ...sample, chainPollMs: 1000, repo: { ...recording.repo }, outputLinkPattern: `${URLS.storage}/[^\\s"'<>]+`,
    github: { baseUrl: URLS.github, cacheMs: 0 }, jenkins: { ...sample.jenkins, baseUrl: URLS.jenkins }, jira: { ...sample.jira, baseUrl: URLS.jira },
  };
  const shared = { config, env: {}, github: createGithub({ config, env: {} }), jira: createJira({ config, env: {} }) };
  const widgets = new Map();
  shared.chain = createChain({ config, github: shared.github, getActions: (id) => widgets.get(id)?.actions });
  for (const id of config.widgets) widgets.set(id, (await import(`../widgets/${id}/server.js`)).default(shared));

  document.addEventListener('click', (event) => {
    const href = event.target.closest?.('a')?.href ?? '';
    if (renderJenkinsLink(href)) {
      event.preventDefault();
      showPage(href, renderJenkinsLink);
      return;
    }
    const text = describeLink(href);
    if (!text) return;
    event.preventDefault();
    showText(text);
  });

  const routes = {
    'GET /api/widgets': () => [...widgets].map(([id, w]) => ({ id, title: w.title, description: w.description, page: w.page ?? 'home', step: w.step ?? null })),
    'GET /api/contact': () => config.contact,
    'GET /api/chain': () => shared.chain.list(),
    'POST /api/chain/stop': ({ body }) => shared.chain.stop(body.id),
  };
  return {
    async handle(path, { method = 'GET', body } = {}) {
      const url = new URL(path, location.origin);
      const [, , id, ...rest] = url.pathname.split('/');
      const route = routes[`${method} ${url.pathname}`] ?? widgets.get(id)?.routes[`${method} /${rest.join('/')}`];
      try {
        if (!route) throw Object.assign(new Error('Not found'), { status: 404 });
        const input = body && JSON.parse(body);
        if (method === 'POST' && widgets.get(id)?.page === 'mpc4' && !validSelection(input ?? {})) {
          throw Object.assign(new Error('Select a valid project and variant.'), { status: 400 });
        }
        // JSON text, like over the network, so the page never shares objects with the server code.
        return new Response(JSON.stringify(await route({ query: url.searchParams, body: input }) ?? null));
      } catch (err) {
        if (!err.status) console.error(err);
        return new Response(JSON.stringify({ error: err.status ? err.message : 'Demo error', field: err.field }), { status: err.status ?? 500 });
      }
    },
  };
}

function showText(text) {
  const note = Object.assign(document.createElement('p'), { textContent: 'Simulated in this demo' });
  showDialog(note, Object.assign(document.createElement('pre'), { textContent: text }));
}

// The simulated Jenkins, with working links between its pages.
function showPage(address, render) {
  const frame = Object.assign(document.createElement('iframe'), { title: 'Simulated Jenkins', srcdoc: render(address) });
  frame.onload = () => frame.contentDocument.addEventListener('click', (event) => {
    const href = event.target.closest('a')?.href;
    if (!href) return;
    event.preventDefault();
    frame.srcdoc = render(href);
  });
  showDialog(frame).classList.add('wide');
}

function showDialog(...content) {
  const dialog = document.createElement('dialog');
  dialog.className = 'demo-dialog';
  const close = Object.assign(document.createElement('button'), { textContent: 'Close', onclick: () => dialog.close() });
  dialog.append(...content, close);
  dialog.onclose = () => dialog.remove();
  document.body.append(dialog);
  dialog.showModal();
  return dialog;
}
