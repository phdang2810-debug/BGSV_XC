// Runs the real Jenkins pipeline once, the way the tool does: copies the newest sample output of the BSW repo to
// /mnt/share/try-copy, which is data/share/try-copy here, and compares the two files.
// A Jenkins on another server compares the files itself, in the stage Verify.
//   npm run try-copy
import '../../src/server/env.js';
import { appendFileSync, readFileSync, rmSync } from 'node:fs';
import { loadConfig } from '../../src/server/config.js';
import createJenkins from '../../src/widgets/jenkins/server.js';
import { createClient } from './api.js';
import { at } from './settings.js';

const config = loadConfig();
const { GITHUB_TOKEN } = process.env;
const auth = GITHUB_TOKEN ? { Authorization: `Bearer ${GITHUB_TOKEN}` } : {};
const { owner, name } = config.repo;
const releases = await createClient(`${config.github.baseUrl}/repos/${owner}/${name}`, auth)('/releases');
const asset = releases.flatMap((r) => r.assets).sort((a, b) => b.created_at.localeCompare(a.created_at))[0];
if (!asset) throw new Error(`${owner}/${name} has no output yet. Run its KmsOn workflow (step 2) first.`);

const folder = at('data/share/try-copy');
rmSync(`${folder}/${asset.name}`, { force: true }); // an old copy must not count
const { startCopy, listBuilds } = createJenkins({ config, env: process.env }).actions;
console.log(`Copying ${asset.name} to /mnt/share/try-copy`);
const queueId = await startCopy(`${asset.url}?name=${encodeURIComponent(asset.name)}`, '/mnt/share/try-copy');

let build;
for (let i = 0; i < 60 && !(build && build.status !== 'in_progress'); i++) {
  await new Promise((resolve) => { setTimeout(resolve, 2000); });
  build = (await listBuilds()).find((b) => b.queueId === queueId);
}
if (build && process.env.GITHUB_STEP_SUMMARY) { // shows the Jenkins console on the page of the GitHub Actions run
  const { baseUrl, path } = config.jenkins;
  const { JENKINS_USER, JENKINS_TOKEN } = process.env;
  const log = await fetch(`${baseUrl}/${path.split('/').map((p) => `job/${p}`).join('/')}/${build.label.slice(1)}/consoleText`, {
    headers: { Authorization: `Basic ${Buffer.from(`${JENKINS_USER}:${JENKINS_TOKEN}`).toString('base64')}` },
  });
  appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## Jenkins build [${build.label}](${build.url}): ${build.status}\n\n\`\`\`\n${await log.text()}\n\`\`\`\n`);
}
if (build?.status !== 'success') throw new Error(`Jenkins build ${build ? `${build.label}: ${build.status}, see ${build.url}console` : 'did not start'}`);
if (!/^http:\/\/127\.0\.0\.1:/.test(config.jenkins.baseUrl)) {
  console.log(`OK      Jenkins build ${build.label} copied and compared the file: ${build.url}`);
  process.exit();
}
const source = await fetch(asset.url, { headers: { ...auth, Accept: 'application/octet-stream' } });
if (!source.ok) throw new Error(`GitHub answered ${source.status} for ${asset.name}`);
const copied = readFileSync(`${folder}/${asset.name}`);
if (!copied.equals(Buffer.from(await source.arrayBuffer()))) throw new Error('The copied file differs from the source');
console.log(`OK      Jenkins build ${build.label} copied ${copied.length} bytes, identical to the source`);
