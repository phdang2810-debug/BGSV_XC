import { HttpError } from '../../server/errors.js';
import { listTargetRuns } from '../../server/github.js';
import { parseTicketKey } from '../../server/jira.js';
import { findTicketBranches, getTicketBranch } from '../../server/ticket-branches.js';

export default function create({ config, github, jira, chain }) {
  const services = { github, jira, webUrl: config.repo.webUrl };

  // GitHub lists a new run a few seconds after the dispatch, so remember recent dispatches too.
  const dispatched = new Map();
  const isRunning = async (branch, target) => {
    const runs = (await listTargetRuns(github, { [target]: config.targets[target] }, { branch }));
    const sentAt = dispatched.get(`${branch} ${target}`) ?? 0;
    const isListed = runs.some((r) => Date.parse(r.startedAt) > sentAt - 5000);
    return runs.some((r) => r.active) || (Date.now() - sentAt < 30_000 && !isListed);
  };

  // Only a tagged commit may be built. Trigger Integration pushes the tag together with the branch.
  // Tags stay, so remember the ones that were found.
  const tagged = new Map();
  const getTags = async (sha) => {
    if (!tagged.has(sha)) {
      const tags = await github.getTagsAt(sha);
      if (!tags.length) return tags;
      tagged.set(sha, tags);
    }
    return tagged.get(sha);
  };

  // Returns the ids of the runs that existed before, so the new run can be recognised.
  const startRun = async (branch, target) => {
    const before = await listTargetRuns(github, { [target]: config.targets[target] }, { branch });
    await github.dispatch(config.targets[target], branch);
    dispatched.set(`${branch} ${target}`, Date.now());
    return before.map((r) => r.id);
  };

  return {
    title: 'GitHub Actions',
    description: 'Build the release branch with KmsOn or KmsOff and follow the result.',
    page: 'mpc4',
    step: 2,
    actions: { startRun },
    routes: {
      'GET /targets': () => Object.keys(config.targets),
      'GET /branches': ({ query }) => findTicketBranches(services, query.get('ticket')),
      'GET /runs': ({ query }) => listTargetRuns(github, config.targets, { branch: query.get('branch') }),
      'GET /tags': async ({ query }) => getTags((await getTicketBranch(services, query.get('ticket'), query.get('branch'))).sha),
      'POST /trigger': async ({ body }) => {
        if (!Object.hasOwn(config.targets, body.target)) throw new HttpError(400, 'Select a target');
        const plan = chain.parse(body.next && { ...body.next, target: body.target }, 'github-actions');
        const branch = await getTicketBranch(services, body.ticket, body.branch);
        if (!(await getTags(branch.sha)).length) {
          throw new HttpError(409, `The latest commit of ${branch.name} has no tag yet. Push the tag first, then run GitHub Actions.`);
        }
        // force: the user has confirmed that they want a second run.
        if (!body.force && await isRunning(branch.name, body.target)) return { alreadyRunning: true };
        const before = await startRun(branch.name, body.target);
        if (plan) chain.followBuild(chain.begin(parseTicketKey(body.ticket), branch.name, plan), branch.sha, before);
        return { ok: true };
      },
    },
  };
}
