// Creates the sample tickets in a real Jira project, with links to the real PRs in the config's repo.
//   node tools/setup/jira.js <PROJECT KEY>
// Uses config/config.local.json and .env. Tickets that already exist (same summary) are skipped.
import '../../src/server/env.js';
import { loadConfig } from '../../src/server/config.js';
import { PULLS } from '../../demo/mock/sample-repo.js';
import { createTickets } from '../../demo/mock/tickets.js';
import { parseDescription } from '../../src/widgets/integration/description.js';
import { createClient } from './api.js';

const [project] = process.argv.slice(2);
if (!/^[A-Z][A-Z0-9_]*$/.test(project ?? '')) throw new Error('Usage: node tools/setup/jira.js <PROJECT KEY>');
const config = loadConfig();
const { GITHUB_TOKEN, JIRA_USER, JIRA_TOKEN } = process.env;
const { owner, name, webUrl } = config.repo;
const github = createClient(`${config.github.baseUrl}/repos/${owner}/${name}`, { Authorization: `Bearer ${GITHUB_TOKEN}` });
const jira = createClient(config.jira.baseUrl, {
  Authorization: JIRA_USER ? `Basic ${Buffer.from(`${JIRA_USER}:${JIRA_TOKEN}`).toString('base64')}` : `Bearer ${JIRA_TOKEN}`,
});

// Real PR numbers differ from the sample ones, so match by title.
const real = await github('/pulls?state=all&per_page=100');
const find = (number) => {
  const { title } = PULLS.find((p) => p.number === number);
  const pull = real.find((p) => p.title === title);
  if (!pull) throw new Error(`PR "${title}" is missing in ${owner}/${name}. Run tools/setup/github.js first.`);
  return pull;
};
const tickets = createTickets({
  pr: (number) => `${webUrl}/pull/${find(number).number}`,
  commit: (number) => `${webUrl}/commit/${find(number).head.sha}`,
}); // stops here if a PR is missing, before anything is created

const query = new URLSearchParams({ jql: `project = "${project}"`, fields: 'summary', maxResults: 100 });
const existing = (await jira(`${config.jira.searchPath}?${query}`)).issues;
const { issueTypes } = await jira(`/rest/api/2/project/${project}`);
const type = issueTypes.find((t) => t.name === 'Task') ?? issueTypes.find((t) => !t.subtask);

for (const { summary, description } of tickets) {
  let key = existing.find((i) => i.fields.summary === summary)?.key;
  const found = Boolean(key);
  if (!found) {
    ({ key } = await jira('/rest/api/2/issue', {
      method: 'POST', body: { fields: { project: { key: project }, issuetype: { id: type.id }, summary, description } },
    }));
  }
  // Jira converts the text when it stores it, so make sure the tool still reads the same values.
  const stored = parseDescription((await jira(`/rest/api/2/issue/${key}?fields=description`)).fields.description);
  const expected = parseDescription(description);
  const changed = Object.keys(expected).filter((name) => JSON.stringify(stored[name]) !== JSON.stringify(expected[name]));
  console.log(`${key}  ${found ? 'already exists' : 'created'}  ${summary}`);
  for (const name of changed) console.log(`    DIFFERENT ${name}: ${JSON.stringify(stored[name])} instead of ${JSON.stringify(expected[name])}`);
}
