import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { projects, storageKey, validSelection } from '../src/web/projects.js';

test('Pages serves one self-contained document and only publishes the version and lazy replay data alongside it', (t) => {
  const work = mkdtempSync(join(tmpdir(), 'bgsv-pages-'));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const site = join(work, 'BGSV_XC');
  const build = fileURLToPath(new URL('../demo/build.js', import.meta.url));
  execFileSync(process.execPath, [build, site, '/BGSV_XC', 'v1'], { cwd: work });

  const html = readFileSync(join(site, 'index.html'), 'utf8');
  assert.equal(readFileSync(join(site, 'version.txt'), 'utf8'), 'v1');
  assert.deepEqual(readdirSync(site).sort(), ['.nojekyll', 'index.html', 'v1', 'version.txt']);
  assert.deepEqual(readdirSync(join(site, 'v1')), ['runs.json']);
  assert.ok(html.includes('/BGSV_XC/version.txt') && html.includes('/BGSV_XC/v1/runs.json'));
  const recording = JSON.parse(readFileSync(new URL('../demo/pages/recording.json', import.meta.url)));
  assert.deepEqual(JSON.parse(readFileSync(join(site, 'v1/runs.json'))), recording.runs);

  // No network imports, style sheets or blocking image requests on the critical path.
  assert.ok(!/<script[^>]* src=|rel="stylesheet"|\bimport\s*\(|<img[^>]*src="(?!data:)/.test(html));
  assert.ok(html.includes('data:image/svg+xml') && html.includes('.dashboard') && html.includes('.demo-label'));
  assert.ok(gzipSync(html).length < 70 * 1024, 'Keep initial HTML below 70 KiB compressed');
  const scripts = [...html.matchAll(/<script(?: type="module")?>([\s\S]*?)<\/script>/g)];
  assert.equal(scripts.length, 3);
  for (const [, source] of scripts) {
    execFileSync(process.execPath, ['--input-type=module', '--check'], { input: source });
  }
  const { widgets } = JSON.parse(readFileSync(new URL('../config/config.sample.json', import.meta.url)));
  for (const id of widgets) {
    for (const file of ['client', 'server', 'client-help']) assert.ok(html.includes(`widgets/${id}/${file}.js`), id);
  }
});

test('MPC4 accepts only the requested combinations and keeps each ticket and draft separate', () => {
  const choices = [
    { project: 'BYD', variant: '' },
    { project: 'Chery', variant: 'ev0a' }, { project: 'Chery', variant: 't18d' },
    { project: 'DFL', variant: 'pk2c' }, { project: 'DFL', variant: 'l42p' },
  ];
  assert.deepEqual(Object.keys(projects), ['BYD', 'Chery', 'DFL']);
  for (const project of ['', ...Object.keys(projects), 'unknown', 'constructor']) {
    for (const variant of [...choices.map(c => c.variant), 'other']) {
      assert.equal(validSelection({ project, variant }), choices.some(c => c.project === project && c.variant === variant));
    }
  }
  for (const key of ['ticket', 'integrationForm']) {
    assert.equal(storageKey(key, choices[0]), key);
    assert.equal(new Set(choices.map(c => storageKey(key, c))).size, choices.length);
  }
});
