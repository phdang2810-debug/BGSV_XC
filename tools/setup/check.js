// Checks the connection to every real system. Only reads: it starts and changes nothing.
//   npm run check
import '../../src/server/env.js';
import { spawnSync } from 'node:child_process';
import { loadConfig } from '../../src/server/config.js';
import { createGithub } from '../../src/server/github.js';
import { createJira } from '../../src/server/jira.js';
import { findTicketBranches } from '../../src/server/ticket-branches.js';
import { createClient } from './api.js';

const config = loadConfig();
const { GITHUB_TOKEN, JIRA_USER, JIRA_TOKEN, JENKINS_USER, JENKINS_TOKEN } = process.env;
const basic = (user, token) => `Basic ${Buffer.from(`${user}:${token}`).toString('base64')}`;
const { owner, name, cloneUrl } = config.repo;
const github = createClient(`${config.github.baseUrl}/repos/${owner}/${name}`, { ...(GITHUB_TOKEN && { Authorization: `Bearer ${GITHUB_TOKEN}` }) });
const jira = createClient(config.jira.baseUrl, { ...(JIRA_TOKEN && { Authorization: JIRA_USER ? basic(JIRA_USER, JIRA_TOKEN) : `Bearer ${JIRA_TOKEN}` }) });
const jenkins = createClient(config.jenkins.baseUrl, { ...(JENKINS_TOKEN && { Authorization: basic(JENKINS_USER, JENKINS_TOKEN) }) });

let failed = false;
const check = async (label, work) => {
  try {
    console.log(`OK      ${label}: ${await work()}`);
  } catch (err) {
    failed = true;
    console.log(`FAILED  ${label}: ${err.cause?.code ?? err.message}`);
  }
};

await check('git access', () => {
  const env = { ...process.env, GIT_TERMINAL_PROMPT: '0' };
  const { status, stdout, stderr } = spawnSync('git', ['ls-remote', '--heads', cloneUrl], { encoding: 'utf8', env, timeout: 30_000 });
  if (status !== 0) throw new Error(stderr.trim());
  return `${stdout.trim().split('\n').length} branches`;
});
await check('GitHub PRs', async () => `${(await github('/pulls?state=all&per_page=100')).length} PRs`);
for (const [target, file] of Object.entries(config.targets)) {
  await check(`GitHub Actions ${target}`, async () => `${file} is ${(await github(`/actions/workflows/${file}`)).state}`);
}
let tickets = [];
await check('Jira tickets', async () => {
  const query = new URLSearchParams({ jql: config.jira.jql, fields: 'summary', maxResults: 50 });
  tickets = (await jira(`${config.jira.searchPath}?${query}`)).issues;
  return `${tickets.length} found`;
});
await check('Jira linked commits', async () => {
  if (!tickets.length) throw new Error('no ticket to try');
  for (const { id, key } of tickets) {
    const { summary } = await jira(`/rest/dev-status/1.0/issue/summary?issueId=${id}`);
    const types = Object.keys(summary?.repository?.byInstanceType ?? {});
    if (!types.length) continue;
    const services = { jira: createJira({ config, env: process.env }), github: createGithub({ config, env: process.env }), webUrl: config.repo.webUrl };
    const branches = await findTicketBranches(services, key).then((list) => list.map((b) => b.name).join(', '));
    return `${key} -> ${branches} (through ${types.join(', ')})`;
  }
  return 'the API answers, but no ticket has commits yet. Run step 1 for a ticket, then check again';
});
// Read-only details that decide whether people see the commits when they open a ticket.
await check('Jira development panel', async () => {
  const project = tickets[0]?.key.replace(/-\d+$/, '');
  if (!project) throw new Error('no ticket to try');
  const { style, projectTypeKey } = await jira(`/rest/api/2/project/${project}`);
  const { permissions } = await jira(`/rest/api/2/mypermissions?projectKey=${project}&permissions=VIEW_DEV_TOOLS`);
  const { features = [] } = await jira(`/rest/api/3/project/${project}/features`).catch(() => ({}));
  const counts = [];
  for (const { id, key } of tickets) {
    const { summary } = await jira(`/rest/dev-status/1.0/issue/summary?issueId=${id}`);
    const found = Object.entries(summary ?? {}).filter(([, v]) => v.overall?.count).map(([name, v]) => `${v.overall.count} ${name}`);
    if (found.length) counts.push(`${key} ${found.join(', ')}`);
  }
  return `${style} ${projectTypeKey} project, View development tools: ${permissions.VIEW_DEV_TOOLS?.havePermission}, `
    + `features: ${features.map((f) => `${f.feature} ${f.state}`).join(', ') || 'not listed'}; ${counts.join('; ') || 'nothing linked'}`;
});
await check('Jenkins job', async () => {
  const path = config.jenkins.path.split('/').map((p) => `/job/${encodeURIComponent(p)}`).join('');
  const { buildable, property } = await jenkins(`${path}/api/json?tree=buildable,property[parameterDefinitions[name]]`);
  const names = property.flatMap((p) => p.parameterDefinitions ?? []).map((p) => p.name);
  const missing = Object.values(config.jenkins.params).filter((p) => !names.includes(p));
  if (!buildable || missing.length) throw new Error(missing.length ? `parameters missing in the job: ${missing.join(', ')}` : 'the job is disabled');
  return `can be started with ${names.join(', ')}`;
});
process.exitCode = failed ? 1 : 0;
