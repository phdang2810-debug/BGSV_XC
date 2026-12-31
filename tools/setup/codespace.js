// Runs the tool and a real Jenkins in a GitHub Codespace. Started by .devcontainer/devcontainer.json at every start.
// Codespaces provides GITHUB_TOKEN and git access. The Jira values are Codespaces secrets.
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { at, readSettings, saveSettings } from './settings.js';

// A workflow passes a value that is not set as an empty text, which would hide the one in .env.
for (const name of ['JENKINS_URL', 'JENKINS_PASSWORD']) if (!process.env[name]) delete process.env[name];
const { BSW_REPO, JIRA_SITE = '', JIRA_USER, JIRA_TOKEN, GITHUB_TOKEN = '', JENKINS_URL, JENKINS_PASSWORD, CODESPACE_NAME, GITHUB_CODESPACES_PORT_FORWARDING_DOMAIN: domain } = process.env;
const project = process.env.JIRA_PROJECT || 'TNR';
const hasJira = Boolean(JIRA_SITE && JIRA_USER && JIRA_TOKEN);
const hostOf = (port) => `${CODESPACE_NAME}-${port}.${domain}`;
const urlOf = (port) => (CODESPACE_NAME ? `https://${hostOf(port)}` : `http://127.0.0.1:${port}`);

const waitFor = async (what, seconds, isReady) => {
  for (let i = 0; i < seconds; i++) {
    if (await isReady()) return;
    await new Promise((resolve) => { setTimeout(resolve, 1000); });
  }
  throw new Error(`${what} did not start within ${seconds} seconds`);
};
const answers = (url) => fetch(url).then((res) => res.status < 500, () => false);
const run = (...command) => spawnSync(command[0], command.slice(1), { cwd: at('.'), stdio: 'inherit' }).status === 0;

const { env } = readSettings();
if (JENKINS_URL && !JENKINS_PASSWORD) throw new Error('JENKINS_URL also needs JENKINS_PASSWORD');
if (JENKINS_URL) env.JENKINS_PASSWORD = JENKINS_PASSWORD;
saveSettings({
  repo: BSW_REPO, project, site: hasJira ? JIRA_SITE.replace(/^(?!https?:)/, 'https://') : 'https://jira-is-not-set-up.invalid',
  // The token changes at every start. Jenkins needs it to download the build output of a private repo.
  env: { ...env, OUTPUT_TOKEN: GITHUB_TOKEN, JENKINS_PUBLIC_URL: `${urlOf(8080)}/` },
  jenkinsUrl: JENKINS_URL,
  allowedHosts: CODESPACE_NAME ? [hostOf(3000)] : [],
});
chmodSync(at('data/share'), 0o777); // Jenkins runs as another user

if (!JENKINS_URL) {
  console.log('Starting Jenkins. The first time takes a few minutes.');
  await waitFor('Docker', 60, () => spawnSync('docker', ['info'], { stdio: 'ignore' }).status === 0);
  if (!run('npm', 'run', '--silent', 'jenkins')) throw new Error('Jenkins could not be built, see above');
}
const jenkinsUrl = JENKINS_URL?.replace(/\/$/, '') ?? 'http://127.0.0.1:8080';
await waitFor('Jenkins', 180, () => answers(`${jenkinsUrl}/login`));

const ticketsCreated = at('data/jira-tickets-created');
if (hasJira && !existsSync(ticketsCreated) && run('node', 'tools/setup/jira.js', project)) writeFileSync(ticketsCreated, '');

const pidFile = at('data/tool.pid');
if (existsSync(pidFile)) {
  try { process.kill(Number(readFileSync(pidFile, 'utf8'))); } catch { /* it already stopped */ }
  rmSync(pidFile);
  await new Promise((resolve) => { setTimeout(resolve, 1000); });
}
const log = openSync(at('data/tool.log'), 'a');
const tool = spawn('node', ['src/server/index.js'], { cwd: at('.'), detached: true, stdio: ['ignore', log, log] });
tool.unref();
writeFileSync(pidFile, String(tool.pid));
await waitFor('The tool (see data/tool.log)', 20, () => answers('http://127.0.0.1:3000'));

console.log('\nConnections:');
run('node', 'tools/setup/check.js');
console.log(`
Tool      ${urlOf(3000)}
Jenkins   ${JENKINS_URL ?? urlOf(8080)}   user ${readSettings().env.JENKINS_USER}, password: JENKINS_PASSWORD in .env
${hasJira ? '' : '\nJira is not set up yet: add the secrets JIRA_SITE, JIRA_USER and JIRA_TOKEN, then restart the codespace.'}`);
