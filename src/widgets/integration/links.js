// Turns PR/commit links into the list of commits to apply.

export const parentsOf = async (git, sha) =>
  (await git.read('show', '-s', '--format=%P', sha))[0].split(' ').filter(Boolean);

const hasCommit = (git, sha) => git.check('cat-file', '-e', `${sha}^{commit}`);
const fetchCommit = async (git, sha) => {
  if (!await hasCommit(git, sha)) await git.run('fetch', 'origin', sha);
};

// The exact git command for one commit. A merge commit needs -m 1: compare with the branch it was merged into.
export async function commandFor(git, action, sha) {
  const mainline = (await parentsOf(git, sha)).length > 1 ? ['-m', '1'] : [];
  return [action, action === 'revert' ? '--no-edit' : '-x', ...mainline, sha];
}

// Turns a link into { title, shas } and shows in the console where it was merged and which commands follow.
// PRs and commits may come from any branch of the repo.
export async function resolveLink(git, github, item, action, { baseRef, log }) {
  let found; // { title, shas, note, isUnmergedPull }
  if (item.sha) found = await resolveCommit(git, github, item.sha);
  else {
    const pull = await github.getPull(item.pull);
    found = { title: pull.title, ...(pull.merged ? await resolveMerged(git, github, pull) : await resolveUnmerged(git, github, pull)) };
  }
  let { shas, note } = found;

  if (action === 'revert') {
    const base = baseRef.replace('refs/remotes/origin/', '');
    const onBase = await findOnBase(git, shas, baseRef);
    if (onBase.length) {
      if (onBase.some((sha) => !shas.includes(sha))) note += ` It was cherry-picked onto ${base}, so the commit on ${base} is reverted.`;
      if (onBase.length < shas.length) note += ` Only ${onBase.length} of ${shas.length} commits are on ${base}.`;
      shas = onBase;
    } else if (found.isUnmergedPull) {
      throw new Error(`PR ${item.pull} cannot be reverted: it is not merged and none of its commits are on ${base}`);
    } else log('warning', `${item.link} was not found on ${base}. Reverting it there may conflict or change nothing.`);
    shas = [...shas].reverse(); // backwards from the newest commit
  }
  const order = shas.length > 1 ? `, ${action === 'revert' ? 'newest' : 'oldest'} commit first` : '';
  log('note', `${note} Syntax${order}:`);
  for (const sha of shas) log('note', `  git ${(await commandFor(git, action, sha)).join(' ')}`);
  return { ...item, action, title: found.title, shas };
}

// The same changes as they exist on the base branch: the commit itself, or its copy made by cherry-pick -x.
async function findOnBase(git, shas, baseRef) {
  const found = [];
  for (const sha of shas) {
    const [copy] = await git.check('merge-base', '--is-ancestor', sha, baseRef)
      ? [sha]
      : await git.read('log', '-1', '--format=%H', '--fixed-strings', `--grep=cherry picked from commit ${sha}`, baseRef);
    if (copy) found.push(copy);
  }
  return found;
}

async function resolveCommit(git, github, sha) {
  await fetchCommit(git, sha);
  const [title] = await git.read('show', '-s', '--format=%s', sha);
  const isMerge = (await parentsOf(git, sha)).length > 1;
  // Only for the explanation, so a failed lookup must not stop the run.
  const pulls = await github.getCommitPulls(sha).catch(() => []);
  const pull = pulls.find((p) => p.merged_at) ?? pulls[0];
  let where;
  if (pull) where = `belongs to PR ${pull.number}, which is ${pull.merged_at ? 'merged' : `not merged (${pull.state})`} into ${pull.base.ref}`;
  else {
    const branches = await git.read('for-each-ref', '--format=%(refname:lstrip=3)', `--contains=${sha}`, 'refs/remotes/origin');
    where = `belongs to no PR and is on ${branches.filter((b) => b !== 'HEAD').join(', ') || 'no branch'}`;
  }
  return { title, shas: [sha], note: `Commit ${sha.slice(0, 10)} ${where}.${isMerge ? ' It is a merge commit.' : ''}` };
}

// How a merged PR ended up on the branch depends on the button used on GitHub.
async function resolveMerged(git, github, { number, merge_commit_sha: sha, commits, base }) {
  await fetchCommit(git, sha);
  const merged = `PR ${number} is merged into ${base.ref}`;
  if ((await parentsOf(git, sha)).length > 1) return { shas: [sha], note: `${merged} with a merge commit.` };
  if (commits === 1) return { shas: [sha], note: `${merged} as 1 commit.` };

  // What remains is a squash (1 commit) or a rebase (every PR commit, same titles).
  const titles = (await github.getPullCommits(number)).map((c) => c.commit.message.split('\n')[0]);
  const log = (await git.read('log', '--format=%H %s', '-n', String(titles.length), sha)).reverse();
  const isRebase = log.length === titles.length && log.every((l, i) => l.slice(41) === titles[i]);
  return isRebase
    ? { shas: log.map((l) => l.slice(0, 40)), note: `${merged} by rebase, so its ${titles.length} commits are separate.` }
    : { shas: [sha], note: `${merged} by squash, so its ${titles.length} commits became 1.` };
}

// The commits of an unmerged PR only exist on the PR itself, so they are fetched from there.
async function resolveUnmerged(git, github, { number, state, base }) {
  await git.run('fetch', 'origin', `refs/pull/${number}/head`);
  const shas = (await github.getPullCommits(number)).filter((c) => c.parents.length === 1).map((c) => c.sha);
  return {
    shas, isUnmergedPull: true,
    note: `PR ${number} into ${base.ref} is not merged (${state}), so its ${shas.length} commit(s) are fetched from the PR.`,
  };
}

// Changes to the same files that may explain a conflict:
// - cherry-pick: made before this commit but missing on the release branch, may need cherry-picking first.
// - revert: made after this commit on the base branch, may need reverting first.
export async function findRelated(git, github, { action, sha, files, baseRef, known, webUrl }) {
  const range = action === 'revert'
    ? [`${sha}..${baseRef}`]
    : ['--cherry-pick', '--right-only', `HEAD...${sha}^1`];
  const lines = await git.read('log', '--no-merges', '--format=%H%x09%an%x09%s', '-n', '10', ...range, '--', ...files);
  if (action !== 'revert') lines.reverse();

  const related = new Map();
  for (const line of lines) {
    const [commit, author, subject] = line.split('\t');
    const pull = (await github.getCommitPulls(commit)).find((p) => p.merged_at);
    if (pull ? known.some((k) => k.pull === pull.number) : known.some((k) => k.sha && commit.startsWith(k.sha))) continue;
    const link = pull ? `${webUrl}/pull/${pull.number}` : `${webUrl}/commit/${commit}`;
    related.set(link, { link, author, title: pull ? `PR ${pull.number}: ${pull.title}` : subject });
  }
  return [...related.values()];
}
