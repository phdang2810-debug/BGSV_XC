import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { projects, storageKey, validSelection } from '../src/web/projects.js';

test('Pages build keeps the public paths and excludes local tools and settings', (t) => {
  const work = mkdtempSync(join(tmpdir(), 'bgsv-pages-'));
  t.after(() => rmSync(work, { recursive: true, force: true }));
  const site = join(work, 'BGSV_XC');
  const build = fileURLToPath(new URL('../demo/build.js', import.meta.url));
  execFileSync(process.execPath, [build, site, '/BGSV_XC', 'v1'], { cwd: work });

  const html = readFileSync(join(site, 'index.html'), 'utf8');
  assert.equal(readFileSync(join(site, 'version.txt'), 'utf8'), 'v1');
  for (const path of ['web/main.js', 'web/style.css', 'web/dashboard.css', 'web/mark.svg', 'demo/app.js', 'demo/demo.css']) {
    assert.ok(html.includes(`"/BGSV_XC/v1/${path}"`), path);
  }
  const config = JSON.parse(readFileSync(join(site, 'v1/config/config.sample.json'), 'utf8'));
  const imports = JSON.parse(html.match(/<script type="importmap">(.+?)<\/script>/)[1]).imports;
  for (const path of Object.values(imports)) {
    assert.ok(path.startsWith('/BGSV_XC/v1/') && existsSync(join(work, path)), path);
  }
  for (const path of ['web/main.js', 'web/style.css', 'web/dashboard.css', 'web/mark.svg', 'demo/app.js', 'demo/demo.css',
    'web/project-picker.js', 'web/projects.js', 'web/pipeline.svg', 'web/radar.svg', 'demo/recording.json', 'mock/jenkins-page.js', 'server/chain.js',
    ...config.widgets.flatMap(id => [`widgets/${id}/client.js`, `widgets/${id}/server.js`])]) {
    assert.ok(existsSync(join(site, 'v1', path)), path);
  }
  for (const path of ['.env', 'config/config.local.json', 'demo/build.js', 'demo/record.js', 'tools', 'tests', 'data']) {
    assert.ok(!existsSync(join(site, 'v1', path)), path);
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
