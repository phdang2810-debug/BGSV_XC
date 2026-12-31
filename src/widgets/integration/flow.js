import { existsSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { applyResolution, describeFile } from './conflicts.js';
import { applyEdits } from './edits.js';
import { createGit } from './git.js';
import { commandFor, findRelated, resolveLink } from './links.js';

// Runs the whole integration flow and returns the pushed commit. Only the final push changes GitHub.
// ask(prompt) waits for the user's answer on the web page and throws if the user cancels.
export async function runIntegration(context) {
  const { input, config, log, ask } = context;
  const { repo, integration: options } = config;
  const { ticket, baseBranch, releaseBranch, tag } = input;
  const workspace = await prepare(context);
  const { git, dir, baseRef } = workspace;
  const existing = await findExisting(git, input);
  if (existing.length) throw new Error(`Already on GitHub: ${existing.join(', ')}. Use another name or delete it on GitHub first.`);

  // Resolve every commit first, so a wrong link stops the run early.
  const items = [];
  await checkoutBase(context, workspace);
  for (const [action, link] of listLinks(input)) {
    log('step', `Look up ${action} ${link.link}`);
    items.push(await resolveLink(git, context.github, link, action, { baseRef, log }));
  }

  log('step', `Create ${releaseBranch} from the latest commit of ${baseBranch}`);
  await git.run('checkout', '--no-track', '-B', releaseBranch, baseRef);

  const resolved = [];
  for (const item of items) {
    log('step', `${item.action} ${item.link} (${item.title})`);
    for (const sha of item.shas) await applyWithHelp(context, workspace, item, sha, resolved);
  }

  log('step', 'Update tag name, F195 and BSW path');
  const changed = await editFiles(context, workspace);
  await git.run('diff', '-U0', '--', ...changed);

  log('step', 'Commit and create tag');
  const message = `${ticket} SW INT trigger auto for ${tag}`;
  await git.run('add', '--', ...changed);
  await git.run('commit', '-m', message);
  await git.run('tag', '-f', '-a', tag, '-m', message);

  if (resolved.length) {
    log('step', 'Conflicts were resolved, waiting for confirmation before pushing');
    await git.run('diff', '--stat', baseRef, 'HEAD');
    const { user } = await ask({ type: 'review', items: resolved, releaseBranch, tag });
    log('output', `Confirmed by ${user}`);
  }
  context.beforePush();
  log('step', 'Push branch and tag');
  // --atomic: branch and tag are pushed together or not at all.
  await git.run('push', '--atomic', 'origin', `refs/heads/${releaseBranch}`, `refs/tags/${tag}`);
  log('step', `Done: ${repo.webUrl}/tree/${releaseBranch}`);
  return (await git.read('rev-parse', 'HEAD'))[0];
}

// Dry run: commits to no branch and pushes nothing. Returns a report for each link.
export async function checkIntegration(context) {
  const { input, github, log } = context;
  const workspace = await prepare(context);
  const { git, baseRef } = workspace;
  const problems = (await findExisting(git, input)).map((name) => `${name} already exists on GitHub`);
  await checkoutBase(context, workspace);
  await git.run('checkout', '--detach', baseRef);

  const items = [];
  // After a failing link, later links run on a branch without it, so their results are only estimates.
  let uncertain = false;
  for (const [action, link] of listLinks(input)) {
    log('step', `Try ${action} ${link.link}`);
    const result = { action, link: link.link, title: '', uncertain, related: [] };
    items.push(result);
    try {
      const item = await resolveLink(git, github, link, action, { baseRef, log });
      result.title = item.title;
      Object.assign(result, await tryItem(context, workspace, item));
    } catch (err) {
      log('error', err.message);
      Object.assign(result, { status: 'error', message: err.message });
    }
    if (['conflict', 'error'].includes(result.status)) uncertain = true;
  }

  log('step', 'Try updating tag name, F195 and BSW path');
  try {
    await git.run('diff', '-U0', '--', ...await editFiles(context, workspace));
  } catch (err) {
    problems.push(err.message);
  }
  await git.run('reset', '--hard');
  log('step', 'Check finished, nothing was pushed');
  return { items, problems };
}

const listLinks = (input) => [
  ...input.cherryPick.map((link) => ['cherry-pick', link]),
  ...input.revert.map((link) => ['revert', link]),
];

async function prepare({ input, config, log, signal }) {
  const { repo, integration: options } = config;
  const workspaces = resolve(config.dataDir, 'workspaces');
  const dir = join(workspaces, repo.name);
  const git = createGit(dir, log, signal);

  log('step', `Prepare ${input.ticket}`);
  const cloneUrl = /:/.test(repo.cloneUrl) ? repo.cloneUrl : resolve(repo.cloneUrl);
  if (existsSync(dir)) {
    // Left behind when git was killed. No other run uses this workspace.
    rmSync(join(dir, '.git', 'index.lock'), { force: true });
    await git.run('remote', 'set-url', 'origin', cloneUrl);
    await git.run('fetch', '--prune', 'origin');
    await git.run('reset', '--hard');
    await git.run('clean', '-fd');
  } else {
    mkdirSync(workspaces, { recursive: true });
    // Clone next to the final folder first, so an interrupted clone is never mistaken for a workspace.
    const partial = `${dir}.partial`;
    rmSync(partial, { recursive: true, force: true });
    await git.clone(cloneUrl, partial, workspaces);
    renameSync(partial, dir);
  }
  const settings = {
    ...(options.gitUser && { 'user.name': options.gitUser.name, 'user.email': options.gitUser.email }),
    // The tool reads "merge" style markers and never reapplies old resolutions by itself.
    'merge.conflictStyle': 'merge',
    'rerere.enabled': 'false',
    'core.quotePath': 'false',
  };
  for (const [name, value] of Object.entries(settings)) await git.check('config', name, value);
  return { git, dir, baseRef: `refs/remotes/origin/${input.baseBranch}` };
}

// -B: a local base branch left by an earlier run is replaced by the one on GitHub.
async function checkoutBase({ input: { baseBranch }, log }, { git, baseRef }) {
  log('step', `Check out ${baseBranch} and pull the latest commit`);
  await git.run('checkout', '-B', baseBranch, baseRef);
  await git.run('pull', '--ff-only', 'origin', baseBranch);
  await git.run('log', '-1', '--format=Latest commit: %h %s (%an, %ad)', '--date=iso');
}

async function findExisting(git, { releaseBranch, tag }) {
  const lines = await git.run('ls-remote', 'origin', `refs/heads/${releaseBranch}`, `refs/tags/${tag}`);
  return lines.map((l) => l.split('\t')[1].replace(/^refs\/(heads|tags)\//, (_, type) => (type === 'heads' ? 'branch ' : 'tag ')));
}

async function editFiles({ input, config, log }, { git, dir }) {
  const tracked = (await git.read('ls-files', '-z')).join('\n').split('\0').filter(Boolean);
  return applyEdits(dir, tracked, input, config.integration, (text) => log('warning', text));
}

const markerOf = (action) => (action === 'revert' ? 'REVERT_HEAD' : 'CHERRY_PICK_HEAD');
const listUnmerged = (git) => git.read('diff', '--name-only', '--diff-filter=U');

// Returns { status: 'applied' | 'empty' | 'conflict', files }. Throws if git fails for another reason.
async function applyCommit(git, action, sha) {
  const code = await git.code(...await commandFor(git, action, sha));
  const files = await listUnmerged(git);
  if (files.length) return { status: 'conflict', files };
  return { status: await finishCommit(git, action, sha, code) };
}

async function finishCommit(git, action, sha, code) {
  if (code === 0) return 'applied';
  // Empty commit: exit code 1 and no changes (other errors use 128). An empty revert leaves no REVERT_HEAD.
  const isClean = !(await listUnmerged(git)).length && await git.check('diff', '--quiet', 'HEAD');
  const pending = await git.check('rev-parse', '-q', '--verify', markerOf(action));
  if (code !== 1 || !isClean || (!pending && action !== 'revert')) throw new Error(`git ${action} ${sha} failed`);
  if (pending) await git.run(action, '--skip');
  return 'empty';
}

// Suggestions are optional, so a failed lookup must not break the run.
async function suggest({ input, config, github, log }, { git, baseRef }, action, sha, files) {
  try {
    return await findRelated(git, github, {
      action, sha, files, baseRef,
      known: action === 'revert' ? input.revert : input.cherryPick,
      webUrl: config.repo.webUrl,
    });
  } catch (err) {
    log('warning', `Could not look up related PRs: ${err.message}`);
    return [];
  }
}

async function tryItem(context, workspace, item) {
  const { git } = workspace;
  const [before] = await git.read('rev-parse', 'HEAD');
  const statuses = [];
  for (const sha of item.shas) {
    const { status, files } = await applyCommit(git, item.action, sha);
    if (status === 'conflict') {
      const related = await suggest(context, workspace, item.action, sha, files);
      await git.run('reset', '--hard', before);
      return { status, files, related };
    }
    statuses.push(status);
  }
  return { status: statuses.every((s) => s === 'empty') ? 'empty' : 'applied' };
}

async function applyWithHelp(context, workspace, item, sha, resolved) {
  const { log, ask } = context;
  const { git, dir } = workspace;
  const { action, link, title } = item;
  const { status, files } = await applyCommit(git, action, sha);
  const logEmpty = () => log('warning', `Skipped ${sha.slice(0, 10)}: it makes no changes on the current branch`);
  if (status === 'empty') logEmpty();
  if (status !== 'conflict') return;

  await git.run('status', '--short');
  await git.run('diff');
  const lastChange = async (ref, path) => (await git.read('log', '-1', '--format=%an: %s', ref, '--', path))[0] ?? '';
  const conflict = { type: 'conflict', action, link, title, sha, files: [] };
  for (const path of files) {
    conflict.files.push({
      ...await describeFile(git, dir, path),
      oursBy: await lastChange('HEAD', path),
      theirsBy: await lastChange(sha, path),
    });
  }
  conflict.related = await suggest(context, workspace, action, sha, files);
  const answer = await ask(conflict);

  log('step', `Conflict resolved by ${answer.user}`);
  await applyResolution(git, dir, conflict, answer, log);
  const result = await finishCommit(git, action, sha, await git.code(action, '--continue'));
  if (result === 'empty') logEmpty();
  else {
    await git.run('commit', '--amend', '--no-edit', '--quiet',
      '--trailer', `Conflict-resolved-by: ${answer.user}`, '--trailer', `Conflict-files: ${files.join(', ')}`);
  }
  // Two diffs to compare in the review: the original change and the change after resolving.
  const range = action === 'revert' ? [sha, `${sha}^1`] : [`${sha}^1`, sha];
  resolved.push({
    action, link, title, files, user: answer.user,
    original: (await git.read('diff', ...range, '--', ...files)).join('\n'),
    result: result === 'empty' ? '' : (await git.read('diff', 'HEAD^1', 'HEAD', '--', ...files)).join('\n'),
  });
}
