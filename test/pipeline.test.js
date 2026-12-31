import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { startEnvironment } from './helpers.js';

let env;
before(async () => { env = await startEnvironment(); });
after(() => env.stop());

test('a sample ticket goes through all 3 widgets', async () => {
  // Widget 1
  const run = await env.integrate('TNR-101');
  assert.equal(run.status, 'success', JSON.stringify(run.lines, null, 1));
  const branch = 'int/TNR-101';
  const show = (file) => env.git('show', `refs/heads/${branch}:${file}`);
  assert.equal(env.git('log', '-1', '--format=%s', branch), 'TNR-101 SW INT trigger auto for SAMPLE_BSW_1.0.0');
  assert.equal(env.git('rev-parse', 'SAMPLE_BSW_1.0.0^{commit}'), env.git('rev-parse', branch));
  const config = (path) => JSON.parse(show(path.replace(/(\w+)$/, 'sample_params.model_$1.value.json')));
  const TAG = 'SAMPLE_TAG_NAME';
  // The tag is filled up with spaces to 18 characters including the quotes, and F195 is written in decimal.
  assert.deepEqual(config('byd/config/s6hc'), { SAMPLE_F195: [102, 119, 136], [TAG]: 'SAMPLE_BSW_1.0.0' });
  assert.deepEqual(config('byd/config/s7ev'), { SAMPLE_F195: [11, 22, 33], [TAG]: 'SAMPLE_BSW_1.0.0' });
  assert.equal(config('other/demo')[TAG].trim(), 'KEEP_ME');
  assert.match(show('byd/create_image.sh'), /^export BSW_PATH="\/srv\/bsw\/v1"$/m);
  assert.match(show('src/diagnostic.h'), /DIAG_LEVEL 2/); // PR 12
  assert.match(show('src/ota.h'), /OTA_RETRY 3/); // PR 13
  assert.match(show('src/can.h'), /CAN_TIMEOUT_MS 100/); // revert PR 10

  // Widget 3 has no output before GitHub Actions has run
  const query = `ticket=TNR-101&branch=${branch}`;
  assert.deepEqual(await env.get(`/api/jenkins/outputs?${query}`), { runs: [], outputs: [] });

  // Widget 2
  assert.deepEqual((await env.get('/api/github-actions/branches?ticket=tnr-101')).map((b) => b.name), [branch]);
  assert.equal((await env.post('/api/github-actions/trigger', { ticket: 'TNR-101', branch: 'main', target: 'KmsOn' })).status, 400);
  assert.equal((await env.post('/api/github-actions/trigger', { ticket: 'TNR-101', branch, target: 'KmsOn' })).status, 200);
  const request = { ticket: 'TNR-101', branch, target: 'KmsOn' };
  assert.deepEqual((await env.post('/api/github-actions/trigger', request)).data, { alreadyRunning: true });
  const [action] = await env.waitFor(
    () => env.get(`/api/github-actions/runs?branch=${branch}`), ([r]) => r?.status === 'success');
  assert.equal(action.target, 'KmsOn');
  assert.equal((await env.get(`/api/github-actions/runs?branch=${branch}`)).length, 1);
  assert.deepEqual((await env.post('/api/github-actions/trigger', { ...request, force: true })).data, { ok: true });
  await env.waitFor(() => env.get(`/api/github-actions/runs?branch=${branch}`), (l) => l.length === 2 && l.every((x) => !x.active));

  // Widget 3
  const { outputs: [output] } = await env.get(`/api/jenkins/outputs?${query}`);
  assert.equal(output.name, 'ota_package_KmsOn.zip');
  assert.match(output.url, /\/azure-blob\/.*\.zip\?sig=mock$/);
  const copy = async (destination) => {
    const { data } = await env.post('/api/jenkins/trigger', { ticket: 'TNR-101', branch, source: output.url, destination });
    const find = async () => (await env.get('/api/jenkins/builds')).find((b) => b.queueId === data.queueId);
    return env.waitFor(find, (b) => b && b.status !== 'in_progress');
  };
  const passed = await copy('/mnt/share');
  assert.equal(passed.status, 'success');
  const buildPage = await (await fetch(passed.url)).text();
  assert.ok(buildPage.includes(`<th>SOURCE_URL</th><td>${output.url}</td>`) && buildPage.includes('<th>DEST_PATH</th><td>/mnt/share</td>'));
  assert.match(buildPage, /Simulated Jenkins[\s\S]*Finished: SUCCESS/);
  const job = await env.get('/api/jenkins/job');
  assert.match(await (await fetch(job.url)).text(), /Pipeline copy-output[\s\S]*#1/);
  assert.equal((await copy('not-absolute')).status, 'failure');
  const other = await env.post('/api/jenkins/trigger', { ticket: 'TNR-101', branch, source: 'http://x/', destination: '/a' });
  assert.equal(other.status, 409);

  // Running again stops because the branch and tag exist
  const again = await env.integrate('TNR-101');
  assert.equal(again.status, 'failure');
  assert.match(again.lines.at(-1).text, /Already on GitHub/);
});

test('outputs of both targets can be copied', async () => {
  await env.integrate('TNR-104', { releaseBranch: 'int/TNR-104' });
  const branch = 'int/TNR-104';
  for (const target of ['KmsOn', 'KmsOff']) await env.post('/api/github-actions/trigger', { ticket: 'TNR-104', branch, target });
  const load = () => env.get(`/api/jenkins/outputs?ticket=TNR-104&branch=${branch}`);
  const { outputs } = await env.waitFor(load, (o) => o.runs.length === 2 && o.runs.every((r) => !r.active));
  assert.deepEqual(outputs.map((o) => [o.target, o.name]),
    [['KmsOn', 'ota_package_KmsOn.zip'], ['KmsOff', 'ota_package_KmsOff.zip']]);
});

const chainOf = async (ticket) => (await env.get('/api/chain')).find((j) => j.ticket === ticket);
const chainEnd = (ticket) => env.waitFor(() => chainOf(ticket), (j) => j && j.status !== 'active');

test('the chain continues through all steps, and can also start at step 2', async () => {
  const start = (next) => env.integrate('TNR-101', { releaseBranch: 'int/chain', tag: 'CHAIN', next });
  await assert.rejects(start({ target: 'nope' }), /Select KmsOn/);
  await assert.rejects(start({ target: 'KmsOn', copy: true, destination: ' ' }), /destination/);
  await start({ target: 'KmsOn', copy: true, destination: '/mnt/chain' });
  assert.match(env.git('show', 'int/chain:byd/config/sample_params.model_s7ev.value.json'), / "CHAIN {11}"\n/); // 18 with the quotes
  const job = await chainEnd('TNR-101');
  assert.equal(job.status, 'success', job.message);
  assert.deepEqual([job.step, job.run.status, job.build.status], ['jenkins', 'success', 'success']);
  assert.ok((await (await fetch(job.build.url)).text()).includes('<td>/mnt/chain</td>'));

  await env.post('/api/github-actions/trigger', {
    ticket: 'TNR-101', branch: 'int/chain', target: 'KmsOff', next: { copy: true, destination: 'relative' },
  });
  const second = await chainEnd('TNR-101');
  assert.notEqual(second.id, job.id);
  assert.deepEqual([second.status, second.step, second.build.status], ['failure', 'jenkins', 'failure']);
});

test('the chain ends at a failed build or when the user stops it', async () => {
  const builds = (await env.get('/api/jenkins/builds')).length;
  const next = { target: 'KmsOn', copy: true, destination: '/mnt/x' };
  await env.integrate('TNR-103', { releaseBranch: 'int/bad', tag: 'BAD', bswPath: '/fail', next });
  const failed = await chainEnd('TNR-103');
  assert.deepEqual([failed.status, failed.step], ['failure', 'github-actions']);

  await env.integrate('TNR-103', { releaseBranch: 'int/stopped', tag: 'STOPPED', next });
  assert.equal((await env.post('/api/chain/stop', { id: (await chainOf('TNR-103')).id })).status, 200);
  await env.waitFor(() => env.get('/api/github-actions/runs?branch=int/stopped'), (l) => l.every((x) => !x.active));
  await new Promise((resolve) => { setTimeout(resolve, 200); });
  assert.equal((await chainOf('TNR-103')).status, 'stopped');

  // A failed first step starts nothing.
  await env.integrate('TNR-103', { releaseBranch: 'int/stopped', tag: 'STOPPED', next });
  assert.deepEqual([(await chainOf('TNR-103')).status, (await chainOf('TNR-103')).step], ['failure', 'integration']);
  assert.equal((await env.get('/api/jenkins/builds')).length, builds);
});

test('a failed GitHub Actions run has no output to copy', async () => {
  await env.integrate('TNR-103', { bswPath: '/fail' });
  const branch = 'int/TNR-103';
  await env.post('/api/github-actions/trigger', { ticket: 'TNR-103', branch, target: 'KmsOff' });
  const load = () => env.get(`/api/jenkins/outputs?ticket=TNR-103&branch=${branch}`);
  const { runs: [run], outputs } = await env.waitFor(load, (o) => o.runs[0]?.status === 'failure');
  assert.equal(run.target, 'KmsOff');
  assert.deepEqual(outputs, []);
});

test('GitHub Actions only builds a tagged commit', async () => {
  const branch = 'int/no-tag';
  await env.integrate('TNR-106', { releaseBranch: branch, tag: 'LATER' });
  const request = { ticket: 'TNR-106', branch, target: 'KmsOn' };
  const tags = () => env.get(`/api/github-actions/tags?ticket=TNR-106&branch=${branch}`);
  env.git('tag', '-d', 'LATER');
  assert.deepEqual(await tags(), []);
  const refused = await env.post('/api/github-actions/trigger', request);
  assert.equal(refused.status, 409);
  assert.match(refused.data.error, /no tag yet/);
  assert.deepEqual(await env.get(`/api/github-actions/runs?branch=${branch}`), []);
  // More than one page of tags, on another commit.
  for (let i = 0; i < 100; i++) env.git('tag', `A${i}`, 'main');
  env.git('tag', 'LATER', branch);
  assert.deepEqual(await tags(), ['LATER']);
  assert.equal((await env.post('/api/github-actions/trigger', request)).status, 200);
});
