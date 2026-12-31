import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createMockGithub } from '../demo/mock/github.js';
import { createMockJenkins } from '../demo/mock/jenkins.js';
import { createMockJira } from '../demo/mock/jira.js';
import { createSampleRepo, gitRead } from '../demo/mock/sample-repo.js';
import { createApp } from '../src/server/app.js';
import { loadSampleConfig } from '../src/server/config.js';

// The tool with the mock systems, on random ports and in its own temp folder.
export async function startEnvironment() {
  const dataDir = mkdtempSync(join(tmpdir(), 'radas-'));
  const repoDir = join(dataDir, 'sample.git');
  createSampleRepo(repoDir);
  const servers = [];
  const start = async (server) => {
    servers.push(server);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    return `http://127.0.0.1:${server.address().port}`;
  };
  const fast = { queueMs: 0, runMs: 100 };
  const sample = loadSampleConfig();
  const githubUrl = await start(createMockGithub({ repoDir, ...fast }));
  const webUrl = `${githubUrl}/sample-org/sample-bsw`;
  const config = {
    ...sample,
    dataDir,
    chainPollMs: 30,
    repo: { ...sample.repo, webUrl, cloneUrl: repoDir },
    github: { baseUrl: githubUrl, cacheMs: 0 },
    jenkins: { ...sample.jenkins, baseUrl: await start(createMockJenkins(fast)) },
    jira: { ...sample.jira, baseUrl: await start(createMockJira({ repoDir, webUrl })) },
  };
  const base = await start(await createApp(config, {}));

  const request = async (path, options) => {
    const res = await fetch(base + path, options);
    return { status: res.status, data: await res.json() };
  };
  const get = async (path) => (await request(path)).data;
  const post = (path, body) => request(path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const waitFor = async (load, done) => {
    const deadline = Date.now() + 20_000;
    for (;;) {
      const value = await load();
      if (done(value)) return value;
      if (Date.now() > deadline) throw new Error(`Timed out: ${JSON.stringify(value)}`);
      await new Promise((r) => setTimeout(r, 30));
    }
  };

  return {
    base, config, webUrl, get, post, waitFor,
    startApp: async () => start(await createApp(config, {})),
    git: (...args) => gitRead(repoDir, ...args),
    async integrate(ticket, changes = {}, action = 'start') {
      const { fields } = await get(`/api/integration/ticket?ticket=${ticket}`);
      const started = await post(`/api/integration/${action}`, { ...fields, ticket, releaseBranch: `int/${ticket}`, bswPath: '/srv/bsw/v1', ...changes });
      if (started.status !== 200) throw new Error(started.data.error);
      return this.settled();
    },
    async answer(action, body) {
      const { status, data } = await post(`/api/integration/${action}`, body);
      if (status !== 200) throw new Error(data.error);
      return this.settled();
    },
    settled: () => waitFor(() => get('/api/integration/run'), (run) => run.status !== 'running'),
    stop() {
      for (const server of servers) {
        server.close();
        server.closeAllConnections();
      }
      rmSync(dataDir, { recursive: true });
    },
  };
}
