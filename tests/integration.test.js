import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';
import { applyResolution, describeFile, parseResolution } from '../src/widgets/integration/conflicts.js';
import { parseDescription } from '../src/widgets/integration/description.js';
import { createGit } from '../src/widgets/integration/git.js';
import { parseInput } from '../src/widgets/integration/input.js';
import { findOutputLinks } from '../src/widgets/jenkins/output-links.js';
import { startEnvironment } from './helpers.js';

let env;
before(async () => { env = await startEnvironment(); });
after(() => env.stop());

const branches = () => env.git('for-each-ref', '--format=%(refname:lstrip=2)', 'refs/heads', 'refs/tags').split('\n');

const FILE = 'src/voltage.h';
const choose = (choice, text) => ({ user: 'Phan Thanh An', files: { [FILE]: { blocks: [{ choice, text }] } } });

test('conflict: shows both versions, cancelling pushes nothing', async () => {
  const run = await env.integrate('TNR-102');
  assert.equal(run.status, 'paused');
  const [file] = run.prompt.files;
  assert.equal(file.path, FILE);
  assert.deepEqual(file.blocks.map(({ ours, theirs }) => ({ ours, theirs })),
    [{ ours: '#define VOLTAGE_LIMIT 11\n', theirs: '#define VOLTAGE_LIMIT 14\n' }]);
  assert.match(file.oursBy, /Lower VOLTAGE_LIMIT/);
  assert.deepEqual(run.prompt.related, []);
  assert.equal((await env.post('/api/integration/start', {})).status, 409);

  assert.equal((await env.answer('cancel', { promptId: run.prompt.id })).status, 'cancelled');
  assert.deepEqual(branches(), ['develop', 'main', 'release/2026.11', 'release/2026.12']);
});

test('conflict: every block must be resolved, and pushing needs confirmation', async () => {
  const { prompt } = await env.integrate('TNR-102');
  const promptId = prompt.id;
  await assert.rejects(env.answer('resolve', { promptId, user: 'Phan Thanh An', files: {} }), /Block 1 of .* is not resolved/);
  await assert.rejects(env.answer('resolve', { promptId, ...choose('ours'), user: ' ' }), /your name/);
  await assert.rejects(env.answer('resolve', { promptId, ...choose('custom', '<<<<<<< x\n') }), /conflict markers/);
  await assert.rejects(env.answer('resolve', { promptId: 99, ...choose('ours') }), /already handled/);

  const review = await env.answer('resolve', { promptId, ...choose('custom', '#define VOLTAGE_LIMIT 13 // agreed ±1') });
  assert.equal(review.status, 'review', JSON.stringify(review.lines, null, 1));
  assert.match(review.prompt.items[0].original, /\+#define VOLTAGE_LIMIT 14/);
  assert.match(review.prompt.items[0].result, /\+#define VOLTAGE_LIMIT 13/);
  assert.ok(!branches().includes('int/TNR-102'));

  const run = await env.answer('confirm', { promptId: review.prompt.id, user: 'Phan Thanh An' });
  assert.equal(run.status, 'success', JSON.stringify(run.lines, null, 1));
  assert.equal(env.git('show', `int/TNR-102:${FILE}`), '#define VOLTAGE_LIMIT 13 // agreed ±1');
  assert.match(env.git('show', 'int/TNR-102:byd/config/sample_params.model_s7ev.value.json'), /"SAMPLE_F195": \[68, 85, 102\]/);
  assert.match(env.git('log', '-1', '--format=%B', 'int/TNR-102~1'), /Conflict-resolved-by: Phan Thanh An\nConflict-files: src\/voltage\.h/);

  const [log] = await env.get('/api/integration/logs');
  assert.deepEqual([log.ticket, log.kind, log.status], ['TNR-102', 'run', 'success']);
  assert.match((await env.get(`/api/integration/log?name=${log.name}`)).text, /\$ git push/);
  assert.equal((await env.post('/api/integration/confirm', { promptId: review.prompt.id, user: 'Phan Thanh An' })).status, 409);
  const bad = await fetch(`${env.base}/api/integration/log?name=..%2Fmachines.json`);
  assert.equal(bad.status, 404);
});

test('conflict: keeping the release version skips the commit but still needs confirmation', async () => {
  const { prompt } = await env.integrate('TNR-102', { releaseBranch: 'int/keep', tag: 'KEEP' });
  const review = await env.answer('resolve', { promptId: prompt.id, ...choose('ours') });
  assert.equal(review.status, 'review', JSON.stringify(review.lines, null, 1));
  assert.equal(review.prompt.items[0].result, '');
  assert.equal((await env.answer('cancel', { promptId: review.prompt.id })).status, 'cancelled');
  assert.ok(!branches().includes('int/keep'));
});

test('check, revert: suggests the PR to revert first', async () => {
  // PR 17 changes timer.h and PR 18 changes it again, so reverting PR 17 conflicts and suggests PR 18 first.
  const changes = { releaseBranch: 'int/rev', tag: 'REV', revert: `${env.webUrl}/pull/17` };
  const { report } = await env.integrate('TNR-103', changes, 'check');
  assert.equal(report.items[0].status, 'conflict');
  assert.deepEqual(report.items[0].related.map((r) => r.link), [`${env.webUrl}/pull/18`]);
});

test('check: reports conflicts, suggests missing PRs, pushes nothing', async () => {
  const before = branches();
  const pull = (n) => `${env.webUrl}/pull/${n}`;
  const { status, report } = await env.integrate('TNR-105', {}, 'check');
  assert.equal(status, 'checked');
  assert.deepEqual(report.items.map((i) => i.status), ['applied', 'conflict']);
  assert.deepEqual(report.items[1].files, ['src/timer.h']);
  assert.deepEqual(report.items[1].related.map((r) => r.link), [pull(17)]);

  const fixed = await env.integrate('TNR-105', { cherryPick: [12, 17, 18].map(pull).join(';') }, 'check');
  assert.deepEqual(fixed.report.items.map((i) => i.status), ['applied', 'applied', 'applied']);
  assert.deepEqual(fixed.report.problems, []);

  const many = await env.integrate('TNR-105', {
    cherryPick: [18, 999, 12].map(pull).join(';'), f195: 'missing = 11 22', releaseBranch: 'main2', tag: 'T2',
  }, 'check');
  assert.deepEqual(many.report.items.map((i) => [i.status, i.uncertain]), [['conflict', false], ['error', true], ['applied', true]]);
  assert.match(many.report.problems[0], /missing/);
  assert.deepEqual(branches(), before);
});

test('writing resolutions: several blocks, CRLF, non-UTF-8 files, file deleted on one side', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'radas-conflict-'));
  const git = createGit(dir, () => {});
  const write = (name, text) => writeFileSync(join(dir, name), text, 'latin1');
  const commit = async (message) => { await git.run('add', '-A'); await git.run('commit', '-qm', message); };
  try {
    await git.run('init', '-q', '-b', 'main');
    for (const [k, v] of [['user.name', 'T'], ['user.email', 't@example.invalid'], ['core.autocrlf', 'false']]) await git.run('config', k, v);
    const body = (a, b) => `${a}\r\n1\r\n2\r\n3\r\n4\r\n5\r\n${b}\r\n`;
    write('crlf.h', body('a', 'b')); write('sjis.h', '\x83\x65=0\n'); write('gone.h', 'x\n');
    await commit('base');
    await git.run('switch', '-qc', 'pr');
    write('crlf.h', body('a-pr', 'b-pr')); write('sjis.h', '\x83\x65=2\n'); write('gone.h', 'y\n');
    await commit('pr');
    await git.run('switch', '-q', 'main');
    write('crlf.h', body('a-rel', 'b-rel')); write('sjis.h', '\x83\x65=1\n'); rmSync(join(dir, 'gone.h'));
    await commit('release');
    assert.equal(await git.code('cherry-pick', 'pr'), 1);

    const paths = await git.read('diff', '--name-only', '--diff-filter=U');
    const files = await Promise.all(paths.map((p) => describeFile(git, dir, p)));
    const find = (p) => files.find((f) => f.path === p);
    assert.equal(find('crlf.h').blocks.length, 2);
    assert.equal(find('sjis.h').editable, false);
    assert.deepEqual(find('gone.h'), { path: 'gone.h', blocks: null, ours: false, theirs: true });

    const conflict = { files };
    const answer = (sjis) => ({ user: 'Phan Thanh An', files: {
      'crlf.h': { blocks: [{ choice: 'custom', text: 'é\nmới' }, { choice: 'both' }] },
      'sjis.h': { blocks: [sjis] }, 'gone.h': { side: 'ours' },
    } });
    assert.throws(() => parseResolution(answer({ choice: 'custom', text: 'x' }), conflict), /UTF-8/);
    await applyResolution(git, dir, conflict, parseResolution(answer({ choice: 'theirs' }), conflict), () => {});
    assert.equal(readFileSync(join(dir, 'crlf.h'), 'utf8'), 'é\r\nmới\r\n1\r\n2\r\n3\r\n4\r\n5\r\nb-rel\r\nb-pr\r\n');
    assert.equal(readFileSync(join(dir, 'sjis.h'), 'latin1'), '\x83\x65=2\n');
    assert.ok(!existsSync(join(dir, 'gone.h')));
    assert.deepEqual(await git.read('diff', '--name-only', '--diff-filter=U'), []);
  } finally {
    rmSync(dir, { recursive: true });
  }
});

test('a run can be stopped before the push, and the next run still works', async () => {
  const { fields } = await env.get('/api/integration/ticket?ticket=TNR-103');
  const form = { ...fields, ticket: 'TNR-103', bswPath: '/a', releaseBranch: 'int/stop', tag: 'STOP' };
  await env.post('/api/integration/start', form);
  const { id } = await env.get('/api/integration/run');
  assert.equal((await env.post('/api/integration/stop', { runId: id + 1 })).status, 409);
  assert.equal((await env.post('/api/integration/stop', { runId: id })).status, 200);
  const run = await env.settled();
  assert.equal(run.status, 'cancelled');
  assert.match(run.error, /Nothing was pushed/);
  assert.ok(!branches().includes('int/stop'));
  assert.equal((await env.integrate('TNR-103', { releaseBranch: 'int/stop', tag: 'STOP' })).status, 'success');
});

test('rebased PR, unmerged PR, commit link and already applied commit', async () => {
  const existing = env.git('rev-parse', 'refs/pull/10/head');
  const run = await env.integrate('TNR-103', {
    baseBranch: 'release/2026.12', releaseBranch: 'int/mixed', tag: 'MIXED',
    cherryPick: [`${env.webUrl}/pull/15`, `${env.webUrl}/pull/16/files`, `${env.webUrl}/commit/${existing}`].join(';'),
  });
  assert.equal(run.status, 'success', JSON.stringify(run.lines, null, 1));
  assert.match(env.git('show', 'int/mixed:src/log.h'), /LOG_LEVEL 2/);
  assert.match(env.git('show', 'int/mixed:src/watchdog.h'), /WATCHDOG_MS 80/);
  assert.ok(run.lines.some((l) => l.text.startsWith(`Skipped ${existing.slice(0, 10)}`)));
});

test('shows the git syntax for each way a PR or commit was merged, and runs exactly that', async () => {
  const run = await env.integrate('TNR-106');
  assert.equal(run.status, 'success', JSON.stringify(run.lines, null, 1));
  const texts = (type) => run.lines.filter((l) => l.type === type).map((l) => l.text);
  const notes = texts('note');
  for (const text of [
    /^PR 12 is merged into main with a merge commit\. Syntax:$/, /^PR 13 is merged into main by squash, so its 2 commits became 1/,
    /^PR 15 is merged into main by rebase.*oldest commit first/, /^PR 16 into main is not merged \(open\).*fetched from the PR/,
    /^PR 10 is merged/, /^PR 19 into main is not merged.*cherry-picked onto release\/2026\.12/,
  ]) assert.ok(notes.some((n) => text.test(n)), `${text}\n${notes.join('\n')}`);
  const shown = notes.filter((n) => n.startsWith('  git ')).map((n) => n.trim());
  const commands = texts('command');
  assert.deepEqual(commands.filter((c) => /^git (cherry-pick|revert) /.test(c)), shown);
  assert.equal(shown.length, 8);
  assert.match(shown[0], /^git cherry-pick -x -m 1 [0-9a-f]{40}$/);
  assert.match(shown[1], /^git cherry-pick -x [0-9a-f]{40}$/);
  assert.match(shown[6], /^git revert --no-edit -m 1 [0-9a-f]{40}$/);

  const base = 'release/2026.12';
  const order = [`git checkout -B ${base} refs/remotes/origin/${base}`, `git pull --ff-only origin ${base}`,
    'git fetch origin refs/pull/16/head', `git checkout --no-track -B int/TNR-106 refs/remotes/origin/${base}`].map((c) => commands.indexOf(c));
  assert.ok(order[0] > 0 && order.every((n, i) => !i || n > order[i - 1]), `${order}`);
  assert.ok(!env.git('ls-tree', '-r', '--name-only', 'int/TNR-106').includes('src/brownout.h'));
  assert.match(env.git('show', 'int/TNR-106:src/watchdog.h'), /WATCHDOG_MS 80/);

  const commits = await env.integrate('TNR-107');
  assert.equal(commits.status, 'success', JSON.stringify(commits.lines, null, 1));
  assert.ok(commits.lines.some((l) => /belongs to PR 17, which is merged into main\. Syntax/.test(l.text)));
  assert.ok(commits.lines.some((l) => /belongs to PR 19, which is not merged \(open\) into main\. Syntax/.test(l.text)));

  const refused = await env.integrate('TNR-103', { releaseBranch: 'int/refused', tag: 'REFUSED', revert: `${env.webUrl}/pull/16` });
  assert.match(refused.error, /PR 16 cannot be reverted: it is not merged/);
});

test('PRs from other branches: cherry-pick, and revert of the copy on the base branch', async () => {
  const run = await env.integrate('TNR-108');
  assert.equal(run.status, 'success', JSON.stringify(run.lines, null, 1));
  const notes = run.lines.filter((l) => l.type === 'note').map((l) => l.text).join('\n');
  assert.match(notes, /PR 20 is merged into develop with a merge commit/);
  assert.match(notes, /PR 22 into develop is not merged \(open\)/);
  assert.match(notes, /PR 21 is merged into release\/2026\.11 by squash.*cherry-picked onto release\/2026\.12/);
  assert.match(env.git('show', 'int/TNR-108:src/crash.h'), /CRASH_LIMIT 5/);
  assert.match(env.git('show', 'int/TNR-108:src/boot.h'), /900/);
  const files = env.git('ls-tree', '-r', '--name-only', 'int/TNR-108');
  assert.ok(env.git('ls-tree', '-r', '--name-only', 'release/2026.12').includes('src/sleep.h') && !files.includes('src/sleep.h'));

  // Merged, but not on the base branch: warn instead of guessing.
  const missing = await env.integrate('TNR-103', { baseBranch: 'release/2026.12', releaseBranch: 'int/missing', tag: 'MISSING', revert: `${env.webUrl}/pull/20` }, 'check');
  assert.ok(missing.lines.some((l) => l.type === 'warning' && /was not found on release\/2026\.12/.test(l.text)));
});

test('reverting a rebased PR with several commits, and a second revert is skipped', async () => {
  const link = `${env.webUrl}/pull/15`;
  const run = await env.integrate('TNR-103', { releaseBranch: 'int/revert', tag: 'REVERT', revert: link });
  assert.equal(run.status, 'success', JSON.stringify(run.lines, null, 1));
  assert.ok(!env.git('ls-tree', '-r', '--name-only', 'int/revert').includes('src/log.h'));

  const pr10 = `${env.webUrl}/pull/10`;
  const twice = await env.integrate('TNR-103', { releaseBranch: 'int/twice', tag: 'TWICE', revert: `${pr10};${pr10}` });
  assert.equal(twice.status, 'success', JSON.stringify(twice.lines, null, 1));
});

test('F195 for a model without a file fails and pushes nothing', async () => {
  const run = await env.integrate('TNR-103', { releaseBranch: 'int/x', tag: 'X', f195: 'missing = 11 22 33' });
  assert.equal(run.status, 'failure');
  assert.match(run.lines.at(-1).text, /model_missing\.json.*found 0/);
  assert.ok(!branches().includes('int/x'));
});

test('validates input', () => {
  const valid = { ticket: 'TNR-1', baseBranch: 'main', releaseBranch: 'int/a', tag: 'T1', bswPath: '/a b' };
  const parse = (changes) => parseInput({ ...valid, ...changes }, env.config);
  assert.deepEqual(parse({ f195: 's6hc = [66, 0x77, 88]' }).f195, [{ model: 's6hc', bytes: [66, 119, 88] }]);
  assert.equal(parse({ tag: 'T'.repeat(16) }).tag.length, 16);
  for (const bad of [
    { ticket: '1' }, { baseBranch: '--upload-pack=x' }, { releaseBranch: 'a..b' }, { tag: '' },
    { bswPath: '$(id)' }, { bswPath: '' }, { f195: 's6hc = zz' }, { f195: 's6hc = 256' }, { f195: 's6hc = 9C' }, { tag: 'T'.repeat(17) }, { cherryPick: 'https://example.com/a/b/pull/1' },
  ]) assert.throws(() => parse(bad), { status: 400 }, JSON.stringify(bad));
});

test('errors name the form field, and reports keep what was checked', async () => {
  const bad = await env.post('/api/integration/check', {
    ticket: 'TNR-103', baseBranch: 'main', releaseBranch: 'int/f', tag: 'F', bswPath: '/a', f195: 's6hc 66-77',
  });
  assert.deepEqual([bad.status, bad.data.field], [400, 'f195']);
  const missing = await env.get('/api/integration/ticket?ticket=TNR-999');
  assert.match(missing.error, /TNR-999 was not found/);
  const run = await env.integrate('TNR-103', { tag: ' SPACED ' }, 'check');
  assert.equal(run.form.tag, 'SPACED');
  assert.equal(run.form.ticket, 'TNR-103');
});

test('reads a description in Vietnamese', () => {
  const parsed = parseDescription('Tag name là V2, base branch = main\nNhờ cherry pick https://h/o/r/pull/1 sau đó revert https://h/o/r/pull/2');
  assert.deepEqual([parsed.tag, parsed.baseBranch, parsed.cherryPick, parsed.revert],
    ['V2', 'main', 'https://h/o/r/pull/1', 'https://h/o/r/pull/2']);
});

test('reads a description with Jira formatting', () => {
  const parsed = parseDescription('*Tag name:* V1\r\n*Cherry-pick:* [PR|https://h/o/r/pull/1]; https://h/o/r/pull/2');
  assert.equal(parsed.tag, 'V1');
  assert.equal(parsed.cherryPick, 'https://h/o/r/pull/1; https://h/o/r/pull/2');
});

test('reads the tables of an integration request', () => {
  const pr = (n) => `https://h/o/r/pull/${n}`;
  const text = (f195, commit = 'latest commit') => [
    '{*}Pls integrate the X CSW pkg{*}, and put it into Artifactory', '||Input||Content||\n|*Internal SW version*|SAMPLE\\_TASK|',
    '* _update the Data in F195_', `| |*M1X*|S7|\n|*EcuVersion*|1.0| |\n|*F195*|${f195}|0x01,0x02|`,
    `|Component|Branch|Last commit|Tag |\n|xxx|release/1|${commit}|SAMPLE_TASK|`, 'cherrypick following PR',
    // The word "Revert" in a change point must not turn the PRs into reverts.
    `||PR||Resp||Change point||\n|[${pr(1)}|${pr(1)}|smart-link]|A|A parameter|\n|${pr(2)}|B|D Revert|\n|${pr(3)}|C|tuning|`,
    `revert following PR\n||PR||Resp||Change point||\n|[PR 4|${pr(4)}]|A|tuning|\n|pr_Sample_b|B|cherry-pick again|`,
    '*SW INT：*\n# KMSOff + OTA', `For reference: ${pr(9)}`,
  ].join('\r\n\r\n');
  const { warnings, ...values } = parseDescription(text('*0x0A,0x0B,0x0C*\n10 11 12   '));
  assert.deepEqual(values, {
    baseBranch: 'release/1', releaseBranch: '', tag: 'SAMPLE_TASK', f195: 'M1X = 10 11 12; S7 = 1 2',
    cherryPick: [1, 2, 3].map(pr).join('; '), revert: pr(4), target: 'KmsOff',
  });
  assert.deepEqual(warnings, ['"pr_Sample_b" in the revert table is not a PR or commit link.']);
  const odd = parseDescription(text('*0x0A,0x0B*\\\\ 10 12', 'abc1234')).warnings.join();
  assert.match(odd, /hexadecimal and the decimal.*names commit "abc1234"/);
});

test('free-form ticket', async () => {
  const { fields } = await env.get('/api/integration/ticket?ticket=TNR-104');
  assert.deepEqual(fields, {
    baseBranch: 'release/2026.12', releaseBranch: '', tag: 'SAMPLE_BSW_1.2.0', f195: 's7ev = 77 88 99',
    cherryPick: `${env.webUrl}/pull/12; ${env.webUrl}/pull/15`, revert: `${env.webUrl}/pull/10`,
  });
});

test('F195 and link variants', () => {
  const f195 = (text) => parseDescription(text).f195;
  assert.equal(f195('F195: s6hc = 66 77 88; s7ev = 11 22 33'), 's6hc = 66 77 88; s7ev = 11 22 33');
  assert.equal(f195('F195:\n- s6hc: {66,77,88}\n- s7ev -> 0x11 0x22 0x33'), 's6hc = 66 77 88; s7ev = 17 34 51');
  assert.equal(f195('F195: s6hc = 102 119 9C'), ''); // hexadecimal without 0x is not guessed
  assert.equal(f195('|s6hc|F195|66 77 88|'), 's6hc = 66 77 88');
  assert.equal(f195('F195 đổi thành 66 77 88'), '');
  assert.equal(f195('F195 của s7ev đổi thành 77 88 99'), 's7ev = 77 88 99');
  assert.equal(f195('F195 changes to 66 77 88'), '');
  assert.equal(f195('Set F195 for s6hc to 66 77 88'), 's6hc = 66 77 88');
  assert.equal(f195('Họp lúc 10 30 với s6hc 11 22'), '');
  const { cherryPick } = parseDescription('Cherry-pick:\n\n- https://h/o/r/pull/1\n- https://h/o/r/commit/abc1234\n\nSee https://h/o/r/pull/9');
  assert.equal(cherryPick, 'https://h/o/r/pull/1; https://h/o/r/commit/abc1234');
});

test('finds Azure links in a log', () => {
  const base = 'https://acc.blob.core.windows.net/ota';
  const log = [
    `echo "Output: ${base}/$FILE"`, `\x1b[32mOutput: ${base}/a/b.zip?sv=1&sig=x%2B\x1b[0m`,
    `again ${base}/a/b.zip?sv=1&sig=x%2B.`, `${base}/c.zip?sig=***`, 'https://example.com/d.zip',
  ].join('\n');
  assert.deepEqual(findOutputLinks(log, env.config.outputLinkPattern), [{ name: 'b.zip', url: `${base}/a/b.zip?sv=1&sig=x%2B` }]);
});
