// Reads and writes .env and config/config.local.json, which are never committed.
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';

export const at = (path) => fileURLToPath(new URL(`../../${path}`, import.meta.url));
const envFile = at('.env');
const configFile = at('config/config.local.json');

export const readSettings = () => ({
  env: existsSync(envFile) ? parseEnv(readFileSync(envFile, 'utf8')) : {},
  config: existsSync(configFile) ? JSON.parse(readFileSync(configFile, 'utf8')) : {},
});

// env: the variables for .env. Jenkins is created with the ones added here, so they can be random.
// jenkinsUrl: a Jenkins that runs somewhere else. Its token is made from the password, as in tools/jenkins/setup.groovy.
export function saveSettings({ repo, site, project, env, allowedHosts, jenkinsUrl }) {
  const { config } = readSettings();
  const [owner, name] = repo.split('/');
  const webUrl = `https://github.com/${repo}`;
  Object.assign(config, {
    ...(allowedHosts && { allowedHosts }),
    repo: { owner, name, webUrl, cloneUrl: `${webUrl}.git` },
    github: { baseUrl: 'https://api.github.com' },
    jira: { baseUrl: site.replace(/\/$/, ''), searchPath: '/rest/api/2/search/jql', jql: `project = ${project} ORDER BY updated DESC` },
    jenkins: (!jenkinsUrl && config.jenkins) || { baseUrl: jenkinsUrl?.replace(/\/$/, '') || 'http://127.0.0.1:8080', path: 'sample-folder/copy-output', params: { source: 'SOURCE_URL', destination: 'DEST_PATH' } },
  });
  env.JENKINS_USER ||= 'tool';
  env.JENKINS_PASSWORD ||= randomBytes(12).toString('hex');
  if (jenkinsUrl) env.JENKINS_TOKEN = `11${createHash('sha256').update(`${env.JENKINS_USER}:${env.JENKINS_PASSWORD}`).digest('hex').slice(0, 32)}`;
  env.JENKINS_TOKEN ||= `11${randomBytes(16).toString('hex')}`;
  writeFileSync(configFile, `${JSON.stringify(config, null, 2)}\n`);
  writeFileSync(envFile, `${Object.entries(env).map(([key, value]) => `${key}=${value}`).join('\n')}\n`, { mode: 0o600 });
  mkdirSync(at('data/share'), { recursive: true });
}
