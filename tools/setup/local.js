// Asks for everything the tool needs to use real systems from your own computer or server.
//   npm run setup
// Writes .env and config/config.local.json, which are never committed. Run it again to change an answer.
import { createInterface } from 'node:readline/promises';
import { Writable } from 'node:stream';
import { styleText } from 'node:util';
import { readSettings, saveSettings } from './settings.js';

const { env, config } = readSettings();

let isHidden = false;
const output = new Writable({ write(chunk, encoding, done) { if (!isHidden) process.stdout.write(chunk); done(); } });
const input = createInterface({ input: process.stdin, output, terminal: process.stdin.isTTY });
const lines = input[Symbol.asyncIterator]();

// current: kept when the answer is empty. secret: not shown while typing.
async function ask(label, { current = '', required = false, secret = false, pattern = /^\S+$/, example = '' }) {
  const name = required ? `${styleText('bold', label)} ${styleText('red', '*')}` : `${label} (optional)`;
  const known = current ? ` [${secret ? 'already set' : current}]` : example && ` (${example})`;
  for (;;) {
    process.stdout.write(`${name}${known}: `);
    isHidden = secret;
    const { value, done } = await lines.next();
    isHidden = false;
    if (secret) process.stdout.write('\n');
    if (done) {
      console.error('\nStopped. Nothing was saved.');
      process.exit(1);
    }
    const answer = value.trim() || current;
    if (!answer && !required) return '';
    if (pattern.test(answer)) return answer;
    console.log(answer ? '  This does not look right. Try again.' : '  This is required.');
  }
}

console.log(`${styleText('red', '*')} Required. Press Enter to keep the value in [ ].\n\nGitHub`);
const repo = await ask('Repo', { required: true, current: config.repo && `${config.repo.owner}/${config.repo.name}`, pattern: /^[\w.-]+\/[\w.-]+$/, example: 'owner/sample-bsw' });
env.GITHUB_TOKEN = await ask('Token', { required: true, secret: true, current: env.GITHUB_TOKEN });
console.log('\nJira');
const site = await ask('Site', { required: true, current: config.jira?.baseUrl, pattern: /^https:\/\/[\w.-]+\/?$/, example: 'https://your-name.atlassian.net' });
const project = await ask('Project key', { required: true, current: config.jira?.jql.match(/^project = (\w+)/)?.[1] ?? 'TNR', pattern: /^[A-Z][A-Z0-9_]*$/ });
env.JIRA_USER = await ask('Email of your Jira account', { required: true, current: env.JIRA_USER, pattern: /^\S+@\S+$/ });
env.JIRA_TOKEN = await ask('Token', { required: true, secret: true, current: env.JIRA_TOKEN });
input.close();

saveSettings({ repo, site, project, env });

console.log(`
Saved. Next:
  npm run jenkins               starts Jenkins with its job (needs Docker). http://127.0.0.1:8080
                                user ${env.JENKINS_USER}, password: JENKINS_PASSWORD in .env
  ${`node tools/setup/jira.js ${project}`.padEnd(36)} creates the sample tickets
  npm run check                 tests every connection without changing anything
  npm start                     starts the tool`);
