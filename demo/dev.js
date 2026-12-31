// Runs the tool with mock GitHub, Jenkins and Jira. Always uses the sample config and reads no tokens,
// so a trial run never touches real systems.
import { createMockGithub } from './mock/github.js';
import { createMockJenkins } from './mock/jenkins.js';
import { createMockJira } from './mock/jira.js';
import { createSampleRepo } from './mock/sample-repo.js';
import { createApp } from '../src/server/app.js';
import { loadTrialConfig } from '../src/server/config.js';

const config = loadTrialConfig();
const repoDir = config.repo.cloneUrl;
createSampleRepo(repoDir);
createMockGithub({ repoDir }).listen(4001, '127.0.0.1');
createMockJenkins().listen(4002, '127.0.0.1');
createMockJira({ repoDir, webUrl: config.repo.webUrl }).listen(4003, '127.0.0.1');

const app = await createApp(config, {});
app.listen(config.port, config.host, () => console.log(`Open http://${config.host}:${config.port}`));
