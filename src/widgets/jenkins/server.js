import { callApi } from '../../server/call-api.js';
import { HttpError } from '../../server/errors.js';
import { listTargetRuns } from '../../server/github.js';
import { findOutputLinks } from './output-links.js';
import { findTicketBranches, getTicketBranch } from '../../server/ticket-branches.js';

export default function create({ config, env, github, jira }) {
  const { baseUrl, path, params } = config.jenkins;
  const services = { github, jira, webUrl: config.repo.webUrl };
  const basic = Buffer.from(`${env.JENKINS_USER}:${env.JENKINS_TOKEN}`).toString('base64');
  const headers = env.JENKINS_TOKEN ? { Authorization: `Basic ${basic}` } : {};
  // "folder/job" -> /job/folder/job/job
  const jobUrl = baseUrl + path.split('/').map((p) => `/job/${encodeURIComponent(p)}`).join('');

  // The page polls, so remember the links found instead of downloading the logs again.
  const linkCache = new Map();
  const getLinks = async (run) => {
    const key = `${run.id}/${run.attempt}`;
    if (linkCache.has(key)) return linkCache.get(key);
    const links = findOutputLinks(await github.getLogs(run.id), config.outputLinkPattern);
    if (links.length) linkCache.set(key, links);
    return links;
  };

  // The page refreshes the outputs often, but the branch of a ticket rarely changes.
  const BRANCH_MS = 60_000;
  let known = { key: '', expires: 0, branch: null };
  const findBranch = async (ticket, name, fresh) => {
    const key = `${ticket} ${name}`;
    if (fresh || known.key !== key || known.expires < Date.now()) {
      known = { key, branch: await getTicketBranch(services, ticket, name), expires: Date.now() + BRANCH_MS };
    }
    return known.branch;
  };

  // The latest run of each target, counting only runs on the branch's current commit, and the outputs
  // of the runs that passed. fresh: look the branch up again instead of using the remembered one.
  const findOutputs = async (ticket, branchName, fresh = false) => {
    const { name, sha } = await findBranch(ticket, branchName, fresh);
    const all = await listTargetRuns(github, config.targets, { branch: name, head_sha: sha });
    const runs = Object.keys(config.targets).map((t) => all.find((r) => r.target === t)).filter(Boolean);
    const links = await Promise.all(runs.filter((r) => r.status === 'success')
      .map(async (r) => (await getLinks(r)).map((link) => ({ ...link, target: r.target }))));
    return { runs, outputs: links.flat() };
  };

  // Returns the queue number, which identifies our own build.
  const startCopy = async (source, destination) => {
    const res = await callApi('Jenkins', `${jobUrl}/buildWithParameters`, {
      method: 'POST',
      headers,
      body: new URLSearchParams({ [params.source]: source, [params.destination]: destination }),
    });
    return Number(res.headers.get('location')?.match(/\/queue\/item\/(\d+)/)?.[1]) || null;
  };
  const listBuilds = async () => {
    const tree = encodeURIComponent('builds[number,result,building,timestamp,url,queueId]{0,30}');
    const res = await callApi('Jenkins', `${jobUrl}/api/json?tree=${tree}`, { headers });
    const { builds = [] } = await res.json();
    return builds.map((b) => ({
      label: `#${b.number}`,
      queueId: b.queueId,
      status: b.building ? 'in_progress' : (b.result ?? 'unknown').toLowerCase(),
      url: b.url,
      startedAt: new Date(b.timestamp).toISOString(),
    }));
  };

  return {
    title: 'Jenkins Copy',
    description: 'Copy the build output to a destination path through the Jenkins pipeline.',
    page: 'mpc4',
    step: 3,
    actions: { getLinks, startCopy, listBuilds },
    routes: {
      'GET /branches': ({ query }) => findTicketBranches(services, query.get('ticket')),
      'GET /outputs': ({ query }) => findOutputs(query.get('ticket'), query.get('branch')),
      'POST /trigger': async ({ body }) => {
        const destination = String(body.destination ?? '').trim();
        if (!destination || /[\r\n]/.test(destination)) throw new HttpError(400, 'Enter a destination path');
        const { outputs } = await findOutputs(body.ticket, body.branch, true);
        const output = outputs.find((o) => o.url === body.source);
        if (!output) throw new HttpError(409, 'This output is no longer from the latest run. Select it again.');
        return { queueId: await startCopy(output.url, destination) };
      },
      'GET /job': () => ({ url: `${jobUrl}/`, name: path }),
      'GET /builds': listBuilds,
    },
  };
}
