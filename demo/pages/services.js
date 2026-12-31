import { repo, tickets } from './recording.json';
// Simulated GitHub Actions, Jenkins and Jira for GitHub Pages. They answer the same API paths as the real ones.
import { renderJenkins, simulateCopy } from '../mock/jenkins-page.js';

export const URLS = { github: 'https://github.demo.invalid', jenkins: 'https://jenkins.demo.invalid', jira: 'https://jira.demo.invalid', storage: 'https://storage.demo.invalid' };
const QUEUE_MS = 2000;
const RUN_MS = 6000;

// Named imports keep the recorded git runs out of the startup bundle.
export const recording = { repo, tickets };

const branches = [];
export const hasBranch = (name) => branches.some((b) => b.name === name);
export const addBranch = (branch) => branches.push({ ...branch, time: new Date().toISOString() });

const runs = [];
const builds = [];
const stateOf = ({ startedAt }) => {
  const age = Date.now() - startedAt;
  if (age < QUEUE_MS) return 'queued';
  return age < QUEUE_MS + RUN_MS ? 'in_progress' : 'completed';
};
const json = (data, status = 200, headers = {}) => new Response(data === null ? null : JSON.stringify(data), { status, headers });
const notFound = () => json({ message: 'Not Found' }, 404);

// Like the sample workflow, a build fails when the BSW path contains "fail".
const passes = (run) => !/fail/.test(run.branch.bswPath);
const targetOf = (run) => (run.workflow === 'byd.yaml' ? 'KmsOn' : 'KmsOff');

function github(path, query, options) {
  let m;
  if ((m = path.match(/\/commits\/(\w+)\/branches-where-head$/))) {
    return json(branches.filter((b) => b.sha === m[1]).map((b) => ({ name: b.name, commit: { sha: b.sha } })));
  }
  if (path.endsWith('/tags')) return json(branches.map((b) => ({ name: b.tag, commit: { sha: b.sha } })));
  if ((m = path.match(/\/workflows\/([^/]+)\/dispatches$/))) {
    const branch = branches.find((b) => b.name === JSON.parse(options.body).ref);
    if (!branch) return json({ message: 'No ref found' }, 422);
    const number = runs.filter((r) => r.workflow === m[1]).length + 1;
    runs.unshift({ id: runs.length + 1, number, workflow: m[1], branch, startedAt: Date.now() });
    return json(null, 204);
  }
  if ((m = path.match(/\/workflows\/([^/]+)\/runs$/))) {
    const [branch, sha] = [query.get('branch'), query.get('head_sha')];
    const found = runs.filter((r) => r.workflow === m[1] && (!branch || r.branch.name === branch) && (!sha || r.branch.sha === sha));
    return json({
      workflow_runs: found.slice(0, 5).map((r) => ({
        id: r.id, run_attempt: 1, run_number: r.number, status: stateOf(r),
        conclusion: stateOf(r) === 'completed' ? (passes(r) ? 'success' : 'failure') : null,
        html_url: `${URLS.github}/runs/${r.id}`, created_at: new Date(r.startedAt).toISOString(),
      })),
    });
  }
  if ((m = path.match(/\/runs\/(\d+)\/jobs$/))) return json({ jobs: [{ id: Number(m[1]), conclusion: 'success' }] });
  if ((m = path.match(/\/jobs\/(\d+)\/logs$/))) return new Response(runLog(runs.find((r) => r.id === Number(m[1]))));
  return notFound();
}
const runLog = (run) => [`Build ${targetOf(run)} from ${run.branch.name}`, `BSW_PATH="${run.branch.bswPath}"`,
  ...(passes(run) ? [`Output: ${URLS.storage}/ota/${run.branch.sha.slice(0, 10)}/ota_package_${targetOf(run)}.zip`] : ['Error: BSW_PATH does not exist'])].join('\n');

function jenkins(path, query, options) {
  if (path.endsWith('/buildWithParameters')) {
    const params = Object.fromEntries(new URLSearchParams(options.body));
    const queueId = 100 + builds.length;
    builds.unshift({ number: builds.length + 1, queueId, params, startedAt: Date.now(), ...simulateCopy(params) });
    return json(null, 201, { Location: `${URLS.jenkins}/queue/item/${queueId}/` });
  }
  if (!path.endsWith('/api/json')) return notFound();
  return json({
    builds: builds.filter((b) => stateOf(b) !== 'queued').map((b) => ({
      number: b.number, queueId: b.queueId, timestamp: b.startedAt, building: stateOf(b) !== 'completed',
      result: stateOf(b) === 'completed' ? b.result : null, url: `${URLS.jenkins}${path.replace(/api\/json$/, '')}${b.number}/`,
    })),
  });
}

const updated = new Date().toISOString();
const toIssue = ({ key, summary, description, status, priority, assignee }) => ({
  id: key, key, fields: { summary, description, updated, status: { name: status }, priority: { name: priority }, assignee: assignee && { displayName: assignee } },
});
function jira(path, query) {
  if (path.endsWith('/search')) return json({ issues: recording.tickets.map(toIssue) });
  if (path.endsWith('/issue/summary')) return json({ summary: { repository: { byInstanceType: { GitHub: {} } } } });
  if (path.endsWith('/issue/detail')) {
    const commits = branches.filter((b) => b.ticket === query.get('issueId'))
      .map((b) => ({ id: b.sha, authorTimestamp: b.time, url: `${recording.repo.webUrl}/commit/${b.sha}` }));
    return json({ detail: [{ repositories: [{ commits }] }] });
  }
  const ticket = recording.tickets.find((t) => t.key === path.split('/').at(-1));
  return ticket ? json(toIssue(ticket)) : notFound();
}

const SERVICES = { [URLS.github]: github, [URLS.jenkins]: jenkins, [URLS.jira]: jira };
export function answer(address, options) {
  const { origin, pathname, searchParams } = new URL(address);
  return SERVICES[origin](pathname, searchParams, options);
}

// Text shown for a link that only exists in the demo, or undefined for a real link.
export function describeLink(href) {
  const id = Number(href.split('/').at(-1));
  if (href.startsWith(`${URLS.github}/runs/`)) return `GitHub Actions run\n\n${runLog(runs.find((r) => r.id === id))}`;
  if (href.startsWith(`${URLS.jira}/browse/`)) {
    const ticket = recording.tickets.find((t) => t.key === href.split('/').at(-1));
    return ticket && `Jira ticket ${ticket.key}\n${ticket.summary}\n\n${ticket.description}`;
  }
  if (href.startsWith(URLS.storage)) return `Build output\n${href}\n\nThis file does not exist in the demo.`;
  const branch = branches.find((b) => href === `${recording.repo.webUrl}/tree/${b.name}`);
  return branch && `Branch ${branch.name}\n\nThe real tool pushes this branch to GitHub. The demo does not.`;
}

// The page of the simulated Jenkins for a link to it, as HTML, or undefined for another link.
export function renderJenkinsLink(href) {
  const [, job, number] = href.match(/^(https:\/\/jenkins\.demo\.invalid(?:\/job\/[^/]+)+)\/(?:(\d+)\/)?$/) ?? [];
  if (!job) return undefined;
  const jobPath = job.split('/job/').slice(1).map(decodeURIComponent).join('/');
  return renderJenkins({ jobUrl: job, jobPath, builds: builds.map((b) => ({ ...b, state: stateOf(b) })), number: Number(number) });
}
