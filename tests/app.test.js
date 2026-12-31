import assert from 'node:assert/strict';
import http from 'node:http';
import { after, before, test } from 'node:test';
import { createGithub } from '../src/server/github.js';
import { compareNames, shortNames } from '../src/web/names.js';
import { startEnvironment } from './helpers.js';

let env;
before(async () => { env = await startEnvironment(); });
after(() => env.stop());

test('reserving a machine: no double booking, data survives a restart', async () => {
  const [{ id }] = await env.get('/api/machines/list');
  assert.equal((await env.post('/api/machines/reserve', { id, user: 'Phan Thanh An' })).status, 200);
  assert.equal((await env.post('/api/machines/reserve', { id, user: 'Dinh Thi Thu Thuy' })).status, 409);
  assert.equal((await env.post('/api/machines/remove', { id })).status, 409);

  const again = await env.startApp();
  const [saved] = await (await fetch(`${again}/api/machines/list`)).json();
  assert.equal(saved.usedBy, 'Phan Thanh An');

  const released = await env.post('/api/machines/release', { id });
  assert.equal(released.data[0].usedBy, null);
});

test('team: planning days, weekends, presence and removal', async () => {
  const from = '2026-12-28';
  const list = (to = '2027-01-10') => env.get(`/api/team/list?from=${from}&to=${to}`);
  const [{ id, name }, other] = await list();
  const plan = (body) => env.post('/api/team/plan', { id, status: 'leave', from: '2026-12-31', to: '2027-01-04', ...body });
  assert.deepEqual((await plan()).data, { count: 3 }); // Thursday, Friday, Monday
  assert.deepEqual((await list())[0].days, { '2026-12-31': 'leave', '2027-01-01': 'leave', '2027-01-04': 'leave' });
  await plan({ status: 'office', to: '2026-12-31' });
  await plan({ status: 'wfh', from: '2027-01-01', to: '2027-01-01' });
  assert.deepEqual((await list())[0].days, { '2027-01-01': 'wfh', '2027-01-04': 'leave' });
  assert.deepEqual((await list())[1].days, {});
  for (const wrong of [{ status: 'x' }, { from: '2026-02-30' }, { to: '2026-12-01' }, { to: '2028-01-01' }, { from: '2027-01-02', to: '2027-01-03' }]) {
    assert.equal((await plan(wrong)).status, 400, JSON.stringify(wrong));
  }

  assert.equal((await env.post('/api/team/add', { name: other.name.toUpperCase() })).status, 409);
  assert.equal((await env.post('/api/team/remove', { id })).status, 200);
  assert.equal((await env.post('/api/team/add', { name })).status, 200);
  const saved = await (await fetch(`${await env.startApp()}/api/team/list?from=${from}&to=${from}`)).json();
  assert.ok(saved.some((m) => m.name === name) && !saved.some((m) => m.id === id));
});

test('reads tickets from Jira', async () => {
  const tickets = await env.get('/api/tnr-tickets/list');
  assert.deepEqual(tickets.map((t) => t.id), ['TNR-101', 'TNR-102', 'TNR-103', 'TNR-104', 'TNR-105', 'TNR-106', 'TNR-107', 'TNR-108']);
  assert.match(tickets[0].url, /\/browse\/TNR-101$/);
});

test('rejects non-JSON POSTs and files outside the web folder', async () => {
  const res = await fetch(`${env.base}/api/machines/release`, { method: 'POST', body: '{}' });
  assert.equal(res.status, 415);
  for (const path of ['/config/config.sample.json', '/widgets/machines/server.js', '/widgets/integration/conflicts.js', '/web/..%2fpackage.json']) {
    assert.equal((await fetch(env.base + path)).status, 404);
  }
});

test('only answers under known host names', async () => {
  const status = (host) => new Promise((resolve, reject) => {
    http.get(`${env.base}/api/widgets`, { headers: { host } }, (res) => { res.resume(); resolve(res.statusCode); }).on('error', reject);
  });
  assert.equal(await status('localhost:3000'), 200);
  assert.equal(await status('evil.example'), 403);
});

test('GitHub answers are reused for a short time', async () => {
  let calls = 0;
  const server = http.createServer((req, res) => { calls++; res.end('{"workflow_runs":[]}'); });
  await new Promise((resolve) => { server.listen(0, '127.0.0.1', resolve); });
  const github = createGithub({
    config: { ...env.config, github: { baseUrl: `http://127.0.0.1:${server.address().port}`, cacheMs: 200 } }, env: {},
  });
  await Promise.all([github.listRuns('a.yaml', {}), github.listRuns('a.yaml', {})]);
  assert.equal(calls, 1);
  await new Promise((resolve) => { setTimeout(resolve, 250); });
  await github.listRuns('a.yaml', {});
  assert.equal(calls, 2);
  server.close();
  server.closeAllConnections();
});

test('short Vietnamese names stay unique and sort by given name', () => {
  const names = env.config.team.seed;
  assert.deepEqual([...shortNames(names).values()], [
    'Huu Dang', 'Thu Thuy', 'Thanh An', 'Trong Tam', 'Binh An', 'Minh Huy', 'Dinh Long',
  ]);
  assert.deepEqual([...names].sort(compareNames).map((n) => n.split(' ').at(-1)), ['An', 'An', 'Dang', 'Huy', 'Long', 'Tam', 'Thuy']);
  const shared = names.slice(0, 2).map(name => name + ' A B');
  assert.deepEqual([...shortNames(shared).values()], ['Dang A B', 'Thuy A B']);
});

test('dashboard styles and illustrations are available from the local server', async () => {
  for (const asset of ['dashboard.css', 'mark.svg', 'pipeline.svg', 'radar.svg']) {
    const response = await fetch(`${env.base}/web/${asset}`);
    assert.equal(response.status, 200, asset);
    assert.equal(response.headers.get('content-type').split(';')[0], asset.endsWith('.svg') ? 'image/svg+xml' : 'text/css');
  }
});

test('a different MPC4 project cannot dispatch to the BYD server', async () => {
  for (const step of ['integration/start', 'integration/check', 'github-actions/trigger', 'jenkins/trigger']) {
    const result = await env.post(`/api/${step}`, { project: 'DFL', variant: 'pk2c' });
    assert.equal(result.status, 400);
    assert.match(result.data.error, /BYD only/);
  }
});
