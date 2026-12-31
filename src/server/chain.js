import { HttpError } from './errors.js';
import { listTargetRuns } from './github.js';

const NAMES = { integration: 'Trigger Integration', 'github-actions': 'GitHub Actions', jenkins: 'Jenkins Copy' };
const RUN_LISTED_MS = 120_000;
const MAX_WAIT_MS = 24 * 3600_000;
const MAX_POLL_ERRORS = 10;

// Continues automatically from one step to the next when the user asked for it. It runs on the server,
// so closing the page does not break the chain. Every step can still be started on its own.
// getActions(id): what a widget offers to the chain.
export function createChain({ config, github, getActions }) {
  const pollMs = config.chainPollMs ?? 5000;
  const jobs = new Map(); // ticket -> its newest job

  const end = (job, status, message) => Object.assign(job, { status, message });
  const canStop = (job) => job.status === 'active' && job.step !== job.steps.at(-1);
  const assertActive = (job) => { if (job.status !== 'active') throw new Error('Stopped'); };

  // Repeats load until it returns a value. A short network problem does not end the chain.
  const waitFor = async (job, load, limitMs, timeoutMessage) => {
    const deadline = Date.now() + limitMs;
    let errors = 0;
    while (Date.now() < deadline) {
      assertActive(job);
      try {
        const value = await load();
        if (value) return value;
        errors = 0;
      } catch (err) {
        if (++errors >= MAX_POLL_ERRORS) throw err;
      }
      await new Promise((resolve) => { setTimeout(resolve, pollMs); });
    }
    throw new Error(timeoutMessage);
  };

  const followBuild = async (job, sha, before) => {
    const { branch, target } = job;
    const list = () => listTargetRuns(github, { [target]: config.targets[target] }, { branch, head_sha: sha });
    const { id } = await waitFor(job, async () => (await list()).filter((r) => !before.includes(r.id)).at(-1),
      RUN_LISTED_MS, 'GitHub did not list the new run. Check it on GitHub.');
    await waitFor(job, async () => {
      job.run = (await list()).find((r) => r.id === id) ?? job.run;
      return job.run && !job.run.active;
    }, MAX_WAIT_MS, 'GitHub Actions took more than 24 hours.');
    if (job.run.status !== 'success') throw new Error(`${target} ${job.run.label} did not pass.`);
  };

  const copy = async (job, sha) => {
    const jenkins = getActions('jenkins');
    const heads = await github.getBranchesAtHead(sha);
    if (!heads.some((b) => b.name === job.branch)) throw new Error('The branch has newer commits, so this build was not copied.');
    const links = await jenkins.getLinks(job.run);
    if (links.length !== 1) {
      throw new Error(links.length ? 'The build has several outputs. Select one in Jenkins Copy.' : 'No output link was found in the log.');
    }
    assertActive(job);
    job.step = 'jenkins';
    const queueId = await jenkins.startCopy(links[0].url, job.destination);
    if (!queueId) throw new Error('The copy was requested, but Jenkins gave no queue number. Check it in Jenkins.');
    job.queueId = queueId;
    await waitFor(job, async () => {
      job.build = (await jenkins.listBuilds()).find((b) => b.queueId === queueId) ?? null;
      return job.build && job.build.status !== 'in_progress';
    }, MAX_WAIT_MS, 'The copy took more than 24 hours.');
    if (job.build.status !== 'success') throw new Error(`Copy ${job.build.label} did not pass.`);
  };

  const attempt = async (job, work) => {
    try {
      await work();
      if (job.status === 'active') end(job, 'success', 'All selected steps passed.');
    } catch (err) {
      if (job.status === 'active') end(job, 'failure', err.message);
    }
  };
  const afterBuildStart = async (job, sha, before) => {
    await followBuild(job, sha, before);
    if (job.destination) await copy(job, sha);
  };

  return {
    // What to do after the first step: { target, destination }, or null to do only that step.
    parse(next, firstStep) {
      if (!next) return null;
      const target = String(next.target ?? '');
      const destination = String(next.destination ?? '').trim();
      if (!Object.hasOwn(config.targets, target)) throw new HttpError(400, 'Select KmsOn or KmsOff for GitHub Actions', 'target');
      if (next.copy && (!destination || /[\r\n]/.test(destination))) throw new HttpError(400, 'Enter a destination path for Jenkins Copy', 'destination');
      const steps = [...new Set([firstStep, 'github-actions', ...(next.copy ? ['jenkins'] : [])])];
      const missing = steps.find((id) => !getActions(id));
      if (missing) throw new HttpError(400, `${NAMES[missing]} is not enabled in this tool`);
      return { steps, target, destination: next.copy ? destination : null };
    },
    begin(ticket, branch, plan) {
      const previous = jobs.get(ticket);
      if (previous?.status === 'active') end(previous, 'stopped', 'Replaced by a newer run.');
      const job = { id: crypto.randomUUID(), ticket, branch, ...plan, step: plan.steps[0], status: 'active', message: '', run: null, build: null, queueId: null };
      jobs.delete(ticket);
      jobs.set(ticket, job);
      const oldest = [...jobs.values()].find((j) => j.status !== 'active');
      if (jobs.size > 50 && oldest) jobs.delete(oldest.ticket);
      return job;
    },
    end,
    // Step 1 passed: start the build, then follow it.
    startBuild: (job, sha) => attempt(job, async () => {
      assertActive(job);
      job.step = 'github-actions';
      const before = await getActions('github-actions').startRun(job.branch, job.target);
      await afterBuildStart(job, sha, before);
    }),
    // The build was started by the user: follow it. before: ids of the runs that already existed.
    followBuild: (job, sha, before) => attempt(job, () => afterBuildStart(job, sha, before)),
    list: () => [...jobs.values()].reverse().map((job) => ({ ...job, canStop: canStop(job) })),
    // Lets the current step finish, but does not start the next one.
    stop(id) {
      const job = [...jobs.values()].find((j) => j.id === id);
      if (!job || !canStop(job)) throw new HttpError(409, 'There is no next step left to stop');
      end(job, 'stopped', `Stopped. ${NAMES[job.step]} still finishes, but nothing starts after it.`);
      return { ok: true };
    },
  };
}
