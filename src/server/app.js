import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { createChain } from './chain.js';
import { HttpError } from './errors.js';
import { createGithub } from './github.js';
import { createJira } from './jira.js';

const root = new URL('../', import.meta.url);
const TYPES = { html: 'text/html', js: 'text/javascript', css: 'text/css', svg: 'image/svg+xml' };

export async function createApp(config, env) {
  // Shared by every widget, so they also share the GitHub cache.
  const services = { config, env, github: createGithub({ config, env }), jira: createJira({ config, env }) };
  const widgets = new Map();
  services.chain = createChain({ config, github: services.github, getActions: (id) => widgets.get(id)?.actions });
  for (const id of config.widgets) {
    const { default: create } = await import(`../widgets/${id}/server.js`);
    widgets.set(id, create(services));
  }

  // Only answer under known names, so a foreign website cannot reach the tool through its own domain name.
  const hosts = new Set(['localhost', '127.0.0.1', '[::1]', config.host, ...(config.allowedHosts ?? [])]);

  return http.createServer(async (req, res) => {
    try {
      const { hostname } = new URL(`http://${req.headers.host}`);
      if (!hosts.has(hostname)) throw new HttpError(403, `Add ${hostname} to allowedHosts in the config to use this address`);
      const url = new URL(req.url, 'http://localhost');
      if (url.pathname.startsWith('/api/')) {
        sendJson(res, 200, await handleApi(widgets, services, req, url));
      } else {
        await sendStatic(widgets, req, res, url.pathname);
      }
    } catch (err) {
      if (!(err instanceof HttpError)) console.error(err);
      sendJson(res, err.status ?? 500, { error: err.status ? err.message : 'Server error', field: err.field });
    }
  });
}

async function handleApi(widgets, { config, chain }, req, url) {
  if (req.method === 'GET' && url.pathname === '/api/widgets') {
    return [...widgets].map(([id, w]) => ({
      id, title: w.title, description: w.description, page: w.page ?? 'home', step: w.step ?? null,
    }));
  }
  if (req.method === 'GET' && url.pathname === '/api/contact') return config.contact ?? {};
  if (url.pathname === '/api/chain' && req.method === 'GET') return chain.list();
  if (url.pathname === '/api/chain/stop' && req.method === 'POST') return chain.stop((await readJson(req)).id);
  const [, , id, ...rest] = url.pathname.split('/');
  const routes = widgets.get(id)?.routes ?? {};
  const key = `${req.method} /${rest.join('/')}`;
  if (!Object.hasOwn(routes, key)) throw new HttpError(404, 'Not found');
  const body = req.method === 'POST' ? await readJson(req) : undefined;
  // Older API clients omit project and use this server's existing BYD setup.
  if (body && widgets.get(id).page === 'mpc4' && ((body.project ?? 'BYD') !== 'BYD' || body.variant)) {
    throw new HttpError(400, 'This server is configured for BYD only.');
  }
  return routes[key]({ query: url.searchParams, body });
}

async function readJson(req) {
  // Requiring JSON stops other websites from posting cross-site forms to the tool.
  if (!req.headers['content-type']?.startsWith('application/json')) {
    throw new HttpError(415, 'Content-Type must be application/json');
  }
  let raw = '';
  for await (const chunk of req.setEncoding('utf8')) {
    raw += chunk;
    if (raw.length > 100_000) throw new HttpError(413, 'Request is too large');
  }
  let body;
  try {
    body = JSON.parse(raw);
  } catch {
    throw new HttpError(400, 'Invalid JSON');
  }
  if (!body || typeof body !== 'object') throw new HttpError(400, 'JSON must be an object');
  return body;
}

async function sendStatic(widgets, req, res, path) {
  if (req.method !== 'GET') throw new HttpError(405, 'Not supported');
  const widgetId = path.match(/^\/widgets\/([\w-]+)\/client(-[\w-]+)?\.js$/)?.[1];
  let file;
  if (path === '/') file = 'web/index.html';
  else if (widgets.has(widgetId)) file = path.slice(1);
  else if (/^\/web\/[\w-]+\.(js|css|svg)$/.test(path)) file = path.slice(1);
  else throw new HttpError(404, 'Not found');

  let content;
  try {
    content = await readFile(new URL(file, root));
  } catch {
    throw new HttpError(404, 'Not found');
  }
  res.writeHead(200, { 'Content-Type': `${TYPES[file.split('.').pop()]}; charset=utf-8` });
  res.end(content);
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}
