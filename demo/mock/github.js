// Mocks the parts of the GitHub REST API the tool uses, backed by the sample git repo.
// A workflow fails when BSW_PATH is empty or contains "fail".
import { createMockServer, json, page, stateOf } from './http.js';
import { gitRead, readPulls } from './sample-repo.js';

export function createMockGithub({ repoDir, queueMs = 2000, runMs = 8000 }) {
  const runs = [];
  const git = (...args) => gitRead(repoDir, ...args);
  const succeeds = (n) => /BSW_PATH="(?!.*fail)[^"]+"/.test(git('show', `${n.sha}:byd/create_image.sh`));

  return createMockServer(({ req, res, url, origin, body }) => {
    const match = url.pathname.match(/^(\/repos)?(\/[^/]+\/[^/]+)(\/.*)$/);
    if (url.pathname.startsWith('/azure-blob/')) return page(res, 'Mock output file');
    if (!match) return false;
    const [, isApi, repo, path] = match;
    if (!isApi) return page(res, `Mock GitHub page\n${repo}${path}`);
    let m;

    if ((m = path.match(/^\/pulls\/(\d+)(\/commits)?$/))) {
      const pull = readPulls(repoDir).find((p) => p.number === Number(m[1]));
      if (!pull) return false;
      const { shas, landed, ...info } = pull;
      return json(res, !m[2] ? { ...info, commits: shas.length } : shas.map((sha) => ({
        sha,
        commit: { message: git('show', '-s', '--format=%B', sha) },
        parents: git('show', '-s', '--format=%P', sha).split(' ').map((p) => ({ sha: p })),
      })));
    }
    if ((m = path.match(/^\/commits\/([0-9a-f]+)\/pulls$/))) {
      const found = readPulls(repoDir).filter((p) => p.shas.includes(m[1]) || p.landed.includes(m[1]));
      return json(res, found.map(({ number, title, merged, state, base }) => ({ number, title, state, base, merged_at: merged ? '2026-12-01T00:00:00Z' : null })));
    }
    if ((m = path.match(/^\/commits\/([0-9a-f]+)\/branches-where-head$/))) {
      const names = git('for-each-ref', '--format=%(refname:lstrip=2)', `--points-at=${m[1]}`, 'refs/heads');
      return json(res, names.split('\n').filter(Boolean).map((name) => ({ name, commit: { sha: m[1] } })));
    }
    if (path === '/tags') {
      const all = git('for-each-ref', '--format=%(refname:lstrip=2) %(objectname) %(*objectname)', 'refs/tags').split('\n').filter(Boolean);
      const size = Number(url.searchParams.get('per_page')) || 30;
      const start = (Number(url.searchParams.get('page') ?? 1) - 1) * size;
      return json(res, all.map((line) => line.split(' ')).map(([name, sha, target]) => ({ name, commit: { sha: target || sha } })).slice(start, start + size));
    }
    if ((m = path.match(/^\/actions\/workflows\/([^/]+)\/dispatches$/)) && req.method === 'POST') {
      const { ref } = JSON.parse(body);
      let sha;
      try {
        sha = git('rev-parse', '--verify', `refs/heads/${ref}`);
        git('cat-file', '-e', `${sha}:.github/workflows/${m[1]}`);
      } catch {
        return json(res, { message: 'No ref or workflow found' }, 422);
      }
      const number = runs.filter((r) => r.workflow === m[1]).length + 1;
      runs.unshift({ id: runs.length + 1, number, workflow: m[1], branch: ref, sha, startedAt: Date.now() });
      return res.writeHead(204).end();
    }
    if ((m = path.match(/^\/actions\/workflows\/([^/]+)\/runs$/))) {
      const { branch, head_sha: sha } = Object.fromEntries(url.searchParams);
      const list = runs.filter((r) => r.workflow === m[1] && (!branch || r.branch === branch) && (!sha || r.sha === sha));
      return json(res, {
        total_count: list.length,
        workflow_runs: list.slice(0, Number(url.searchParams.get('per_page')) || 30).map((r) => {
          const status = stateOf(r.startedAt, { queueMs, runMs });
          return {
            id: r.id, run_attempt: 1, run_number: r.number, head_branch: r.branch, head_sha: r.sha, status,
            conclusion: status === 'completed' ? (succeeds(r) ? 'success' : 'failure') : null,
            html_url: `${origin}${repo}/actions/runs/${r.id}`,
            created_at: new Date(r.startedAt).toISOString(),
          };
        }),
      });
    }
    // Each run has exactly one job with the same id.
    if ((m = path.match(/^\/actions\/runs\/(\d+)\/jobs$/))) {
      return json(res, { total_count: 1, jobs: [{ id: Number(m[1]), name: 'build', conclusion: 'success' }] });
    }
    if ((m = path.match(/^\/actions\/jobs\/(\d+)\/logs$/))) {
      const run = runs.find((r) => r.id === Number(m[1]));
      if (!run) return false;
      const target = run.workflow === 'byd.yaml' ? 'KmsOn' : 'KmsOff';
      const time = new Date(run.startedAt).toISOString();
      return page(res, [
        '##[group]Run echo "Output: $BLOB_URL/$FILE"',
        `Uploading ota_package_${target}.zip`,
        `Output: ${origin}/azure-blob/ota/${run.sha.slice(0, 10)}/ota_package_${target}.zip?sig=mock`,
      ].map((line) => `${time} ${line}`).join('\n'));
    }
    return false;
  });
}
