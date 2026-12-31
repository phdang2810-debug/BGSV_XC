import { callApi } from './call-api.js';

export function createGithub({ config, env }) {
  const { owner, name } = config.repo;
  const base = `${config.github.baseUrl}/repos/${owner}/${name}`;
  const headers = {
    Accept: 'application/vnd.github+json',
    'User-Agent': 'internal-tool',
    ...(env.GITHUB_TOKEN && { Authorization: `Bearer ${env.GITHUB_TOKEN}` }),
  };
  // Several widgets and browser tabs poll the same data. Reusing answers for a few seconds keeps
  // the tool well below GitHub's hourly request limit.
  const cacheMs = config.github.cacheMs ?? 4000;
  const cache = new Map();
  const get = (path, notFound) => {
    const now = Date.now();
    for (const [key, entry] of cache) if (entry.expires <= now) cache.delete(key);
    if (!cache.has(path)) {
      const data = callApi('GitHub', base + path, { headers, notFound }).then((res) => res.json());
      cache.set(path, { data, expires: now + cacheMs });
      data.catch(() => cache.delete(path));
    }
    return cache.get(path).data;
  };

  return {
    getPull: (number) => get(`/pulls/${number}`, `PR ${number} was not found on GitHub`),
    getPullCommits: (number) => get(`/pulls/${number}/commits?per_page=100`),
    getCommitPulls: (sha) => get(`/commits/${sha}/pulls`),
    // Branches whose latest commit is this one.
    getBranchesAtHead: (sha) => get(`/commits/${sha}/branches-where-head`),
    // Tags on this commit. GitHub has no direct question for this, so look through the list of all tags.
    async getTagsAt(sha) {
      for (let page = 1; ; page++) {
        const tags = await get(`/tags?per_page=100&page=${page}`);
        const found = tags.filter((t) => t.commit.sha === sha).map((t) => t.name);
        if (found.length || tags.length < 100) return found;
      }
    },
    async dispatch(workflow, ref) {
      await callApi('GitHub', `${base}/actions/workflows/${workflow}/dispatches`, {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ref }),
      });
      cache.clear();
    },
    async listRuns(workflow, filter) {
      const query = new URLSearchParams({ ...filter, per_page: 5 });
      const { workflow_runs: runs } = await get(`/actions/workflows/${workflow}/runs?${query}`);
      return runs.map((r) => ({
        id: r.id,
        attempt: r.run_attempt,
        label: `#${r.run_number}`,
        active: r.status !== 'completed',
        status: r.status === 'completed' ? r.conclusion : r.status,
        url: r.html_url,
        startedAt: r.created_at,
      }));
    },
    // Logs of every job in the run.
    async getLogs(runId) {
      const { jobs } = await get(`/actions/runs/${runId}/jobs?per_page=100`);
      const logs = await Promise.all(jobs.filter((j) => j.conclusion === 'success').map(async ({ id }) => {
        const options = { headers, signal: AbortSignal.timeout(60_000) };
        return (await callApi('GitHub', `${base}/actions/jobs/${id}/logs`, options)).text();
      }));
      return logs.join('\n');
    },
  };
}

// Runs of every target, newest first.
export async function listTargetRuns(github, targets, filter) {
  const lists = await Promise.all(Object.entries(targets).map(async ([target, workflow]) =>
    (await github.listRuns(workflow, filter)).map((run) => ({ ...run, target }))));
  return lists.flat().sort((a, b) => b.startedAt.localeCompare(a.startedAt) || b.id - a.id);
}
