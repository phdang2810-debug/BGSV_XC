// Records real git runs of the sample tickets for the GitHub Pages demo, which cannot run git itself.
//   GITHUB_TOKEN=... node demo/record.js <owner>/<repo>
// Reads the real repo, but pushes only to a temporary local copy of it. Writes demo/pages/recording.json.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PULLS } from './mock/sample-repo.js';
import { createTickets } from './mock/tickets.js';
import { loadSampleConfig } from '../src/server/config.js';
import { createGithub } from '../src/server/github.js';
import { parseDescription } from '../src/widgets/integration/description.js';
import { checkIntegration, runIntegration } from '../src/widgets/integration/flow.js';
import { parseInput } from '../src/widgets/integration/input.js';
import { PLACEHOLDERS, choiceKey, inputKey } from './pages/keys.js';

const [repo] = process.argv.slice(2);
if (!/^[\w.-]+\/[\w.-]+$/.test(repo ?? '')) throw new Error('Usage: node demo/record.js <owner>/<repo>');
const [owner, name] = repo.split('/');
const webUrl = `https://github.com/${repo}`;
const dataDir = mkdtempSync(join(tmpdir(), 'demo-record-'));
const mirror = join(dataDir, 'mirror.git');
const git = (dir, ...args) => execFileSync('git', ['-C', dir, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
git(dataDir, 'clone', '-q', '--mirror', `${webUrl}.git`, mirror);

const config = { ...loadSampleConfig(), dataDir, repo: { owner, name, webUrl, cloneUrl: mirror }, github: { baseUrl: 'https://api.github.com', cacheMs: 600_000 } };
const github = createGithub({ config, env: process.env });
// GitHub puts the name and email of the person who merged into the commits. The demo is public, so hide them.
const people = String(git(mirror, 'log', '--all', '--format=%an%x09%ae%n%cn%x09%ce')).split('\n').filter(Boolean).map((line) => line.split('\t'));
const realNames = [...new Set(people.filter(([, email]) => !/\.invalid$|@github\.com$/.test(email)).map(([person]) => person))];
const hidePeople = (text) => realNames.reduce((result, person) => result.replaceAll(person, 'Sample User'), text)
  .replace(/[\w.+-]+@(?![\w.-]+\.invalid)[\w-]+(\.[\w-]+)+/g, 'user@example.invalid');
const clean = (text) => text.replaceAll(mirror, `${webUrl}.git`).replaceAll(dataDir, 'data');

const context = (input, lines, ask) => ({
  input, config, github, ask, beforePush() {}, signal: new AbortController().signal,
  log: (type, text) => lines.push([type, clean(text)]),
});
const undoPush = () => {
  const { releaseBranch, tag } = PLACEHOLDERS;
  for (const ref of [`refs/heads/${releaseBranch}`, `refs/tags/${tag}`]) git(mirror, 'update-ref', '-d', ref);
  const workspace = join(dataDir, 'workspaces', name);
  for (const ref of [`refs/remotes/origin/${releaseBranch}`, `refs/tags/${tag}`]) git(workspace, 'update-ref', '-d', ref);
};

// Every combination of the three ready-made choices for a conflict.
const combinations = (files) => {
  let list = [[]];
  for (const file of files) {
    for (const block of file.blocks ?? [null]) {
      const options = block ? ['ours', 'theirs', 'both'] : ['ours', 'theirs'];
      list = list.flatMap((done) => options.map((option) => [...done, option]));
    }
  }
  return list.map((options) => {
    const rest = [...options];
    return {
      user: PLACEHOLDERS.user,
      files: files.map((f) => (f.blocks ? { path: f.path, choices: f.blocks.map(() => ({ choice: rest.shift() })) } : { path: f.path, side: rest.shift() })),
    };
  });
};

// A run is a tree: lines, then either the end, or a question with one branch for each answer.
async function recordRun(input, answers = []) {
  const lines = [];
  const remaining = [...answers];
  let skip = 0; // lines already recorded by the parent
  let question;
  const ask = async (prompt) => {
    skip = remaining.length ? lines.length : skip;
    if (remaining.length) return remaining.shift();
    question = prompt;
    throw new Error('Recorded up to here');
  };
  let end;
  try {
    end = { sha: await runIntegration(context(input, lines, ask)) };
    undoPush();
  } catch (err) {
    if (!question) end = { error: err.message };
  }
  const node = { lines: lines.slice(skip), ...end };
  if (question) {
    node.prompt = question;
    node.next = {};
    const options = question.type === 'review' ? [{ user: PLACEHOLDERS.user }] : combinations(question.files);
    for (const answer of options) node.next[choiceKey(answer)] = await recordRun(input, [...answers, answer]);
  }
  return node;
}

const real = await (await fetch(`https://api.github.com/repos/${repo}/pulls?state=all&per_page=100`, {
  headers: { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` },
})).json();
const find = (number) => real.find((p) => p.title === PULLS.find((s) => s.number === number).title);
const tickets = createTickets({
  pr: (number) => `${webUrl}/pull/${find(number).number}`,
  commit: (number) => `${webUrl}/commit/${find(number).head.sha}`,
}).map(({ number, ...ticket }) => ({ ...ticket, key: `TNR-${number}` }));

const runs = {};
const prepared = parseInput({ ...parseDescription(tickets[0].description), ...PLACEHOLDERS }, config);
await checkIntegration(context(prepared, [])); // the first run clones, the recorded ones update that clone
for (const { key, description } of tickets) {
  const input = parseInput({ ...parseDescription(description), ...PLACEHOLDERS }, config);
  const lines = [];
  const report = await checkIntegration(context(input, lines));
  runs[inputKey(input)] = { check: { lines, report }, run: await recordRun(input) };
  console.log(`${key}: check ${report.items.map((i) => i.status).join(', ') || 'has no links'}`);
}
rmSync(dataDir, { recursive: true, force: true });
writeFileSync(new URL('pages/recording.json', import.meta.url), `${hidePeople(JSON.stringify({ repo: { owner, name, webUrl }, tickets, runs }, null, 1))}\n`);
