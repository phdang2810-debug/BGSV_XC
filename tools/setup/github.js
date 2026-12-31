// Fills an EMPTY GitHub repo with the sample base SW, real PRs and real merges. Running it again adds missing PRs.
//   GITHUB_TOKEN=... node tools/setup/github.js <owner>/<repo>
// The token needs Contents, Pull requests and Workflows (read and write). Git uses the access already set up on this machine.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BASE_BRANCH, BASE_COMMIT, PULLS, createWork, openWork } from '../../demo/mock/sample-repo.js';
import { createClient } from './api.js';

const [repo] = process.argv.slice(2);
if (!/^[\w.-]+\/[\w.-]+$/.test(repo ?? '')) throw new Error('Usage: node tools/setup/github.js <owner>/<repo>');
const api = createClient(`https://api.github.com/repos/${repo}`, { Authorization: `Bearer ${process.env.GITHUB_TOKEN}` });
const wait = (ms) => new Promise((resolve) => { setTimeout(resolve, ms); });

// Fill an empty repo, or add what is missing to a repo filled earlier. Never touch any other repo.
const isEmpty = !(await api('/branches')).length;
const existing = new Set(isEmpty ? [] : (await api('/pulls?state=all&per_page=100')).map((p) => p.title));
if (!isEmpty && !existing.has(PULLS[0].title)) throw new Error(`${repo} has other content. Nothing was changed.`);

const work = mkdtempSync(join(tmpdir(), 'sample-bsw-'));
const url = `https://github.com/${repo}.git`;
const { git, commit } = isEmpty ? createWork(work) : openWork(work);
if (isEmpty) {
  git('remote', 'add', 'origin', url);
  git('push', '-q', 'origin', 'main');
} else git('clone', '-q', url, '.');

const merge = async (number, method) => {
  // GitHub needs a moment to work out whether a new PR can be merged.
  for (let attempt = 1; ; attempt++) {
    try {
      await api(`/pulls/${number}/merge`, { method: 'PUT', body: { merge_method: method } });
      return;
    } catch (err) {
      if (attempt === 10 || ![405, 409].includes(err.status)) throw err;
      await wait(2000);
    }
  }
};

const hasBranch = (name) => git('ls-remote', '--heads', 'origin', `refs/heads/${name}`) !== '';
for (const { title, method, commits, into = 'main', onBase } of PULLS) {
  if (existing.has(title)) continue;
  if (!hasBranch(into)) git('push', '-q', 'origin', `main:refs/heads/${into}`);
  git('fetch', '-q', 'origin');
  const before = git('rev-parse', `origin/${into}`);
  const branch = `feature/${title.toLowerCase().replaceAll(' ', '-')}`;
  git('switch', '-q', '--no-track', '-c', branch, before);
  for (const args of commits) commit(...args);
  git('push', '-q', 'origin', branch);
  const body = `Sample PR. Merge method: ${method === 'open' ? 'not merged, keep it open' : method}.`;
  const { number, html_url: link } = await api('/pulls', { method: 'POST', body: { title, head: branch, base: into, body } });
  if (method !== 'open') await merge(number, method);
  git('fetch', '-q', 'origin');
  git('switch', '-q', 'main');
  git('merge', '-q', '--ff-only', 'origin/main');
  if (title === PULLS[0].title) {
    git('switch', '-qc', BASE_BRANCH);
    commit(...BASE_COMMIT);
    git('push', '-q', 'origin', BASE_BRANCH);
  }
  if (onBase) {
    git('switch', '-q', BASE_BRANCH);
    git('cherry-pick', '-x', `${before}..${method === 'open' ? branch : `origin/${into}`}`);
    git('push', '-q', 'origin', BASE_BRANCH);
  }
  console.log(`${link}  ${method.padEnd(6)}  into ${into}  ${title}`);
}
rmSync(work, { recursive: true, force: true });
