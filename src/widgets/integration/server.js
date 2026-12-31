import { projectName } from '../../web/projects.js';
import { HttpError } from '../../server/errors.js';
import { parseTicketKey } from '../../server/jira.js';
import { parseResolution } from './conflicts.js';
import { parseDescription } from './description.js';
import { checkIntegration, runIntegration } from './flow.js';
import { FIELDS, parseInput } from './input.js';
import { createRunLogs } from './run-log.js';

const ACTIVE = ['running', 'paused', 'review'];

export default function create({ config, github, jira, chain }) {
  const logs = createRunLogs(config.dataDir);
  // All runs share one workspace, so only one can be active at a time.
  let run = null;

  const start = (kind, body) => {
    if (run && ACTIVE.includes(run.status)) throw new HttpError(409, `${run.ticket} is still running. Wait for it to finish, then try again.`);
    const input = parseInput(body, config);
    const plan = kind === 'run' ? chain.parse(body.next, 'integration') : null;
    const current = {
      id: Date.now(), kind, ticket: input.ticket, status: 'running', lines: [], prompt: null, answer: null, report: null, error: null, branchUrl: null, canStop: true,
      // What the user submitted, so the page can tell when a report is out of date.
      form: Object.fromEntries(FIELDS.map((name) => [name, String(body[name] ?? '').trim()])),
    };
    const controller = new AbortController();
    current.stop = () => controller.abort();
    const file = logs.start(input.ticket, kind);
    run = current;
    const job = plan && chain.begin(input.ticket, input.releaseBranch, plan);
    const log = (type, text) => {
      current.lines.push({ type, text });
      file.write(type === 'command' ? `$ ${text}` : text);
    };
    if (body.project) log('note', `MPC4 · ${projectName(body)}`);
    let prompts = 0;
    const ask = (prompt) => new Promise((resolve, reject) => {
      const close = () => Object.assign(current, { status: 'running', prompt: null, answer: null });
      current.prompt = { ...prompt, id: ++prompts };
      current.status = prompt.type === 'review' ? 'review' : 'paused';
      current.answer = {
        accept(value) { close(); resolve(value); },
        cancel() { close(); reject(Object.assign(new Error('Cancelled. Nothing was pushed to GitHub.'), { cancelled: true })); },
      };
    });
    const finish = (status) => {
      file.finish(status);
      current.status = status;
    };
    const context = {
      input, config, github, log, ask,
      signal: controller.signal,
      // Once the push has started, stopping could leave the user unsure whether it arrived.
      beforePush() {
        controller.signal.throwIfAborted();
        current.canStop = false;
      },
    };
    const work = kind === 'check'
      ? checkIntegration(context).then((report) => { current.report = report; finish('checked'); })
      : runIntegration(context).then((sha) => {
        current.branchUrl = `${config.repo.webUrl}/tree/${input.releaseBranch}`;
        finish('success');
        if (job) chain.startBuild(job, sha);
      });
    work.catch((err) => {
      const stopped = controller.signal.aborted;
      current.error = stopped ? 'Stopped. Nothing was pushed to GitHub.' : err.message;
      log('error', current.error);
      const status = stopped || err.cancelled ? 'cancelled' : 'failure';
      finish(status);
      if (job?.status === 'active') chain.end(job, status, current.error);
    });
    return { ok: true };
  };

  // promptId stops an outdated page from answering a different question.
  const getPrompt = (body, type) => {
    const { prompt } = run ?? {};
    if (!prompt || prompt.id !== body.promptId || (type && prompt.type !== type)) {
      throw new HttpError(409, 'This step was already handled. Check the latest status.');
    }
    return prompt;
  };

  return {
    title: 'Trigger Integration',
    description: 'Create the release branch, apply PRs, update the config and push the tag.',
    page: 'mpc4',
    step: 1,
    actions: {},
    routes: {
      'GET /ticket': async ({ query }) => {
        const issue = await jira.getIssue(parseTicketKey(query.get('ticket')));
        const description = issue.fields.description ?? '';
        const { target, warnings, ...fields } = parseDescription(description);
        return { fields, target: Object.hasOwn(config.targets, target) ? target : '', warnings, description };
      },
      // from: number of console lines the page already has.
      'GET /run': ({ query }) => run && {
        id: run.id,
        kind: run.kind,
        ticket: run.ticket,
        status: run.status,
        active: ACTIVE.includes(run.status),
        canStop: run.status === 'running' && run.canStop,
        prompt: run.prompt,
        report: run.report,
        form: run.form,
        error: run.error,
        branchUrl: run.branchUrl,
        lines: run.lines.slice(Number(query.get('from')) || 0),
      },
      'POST /check': ({ body }) => start('check', body),
      'POST /start': ({ body }) => start('run', body),
      'POST /stop': ({ body }) => {
        if (run?.id !== body.runId || run.status !== 'running') throw new HttpError(409, 'This run is not active any more');
        if (!run.canStop) throw new HttpError(409, 'The push has already started and cannot be stopped');
        run.stop();
        return { ok: true };
      },
      'POST /resolve': ({ body }) => {
        const answer = parseResolution(body, getPrompt(body, 'conflict'));
        run.answer.accept(answer);
        return { ok: true };
      },
      'POST /confirm': ({ body }) => {
        getPrompt(body, 'review');
        const user = String(body.user ?? '').replace(/\s+/g, ' ').trim().slice(0, 100);
        if (!user) throw new HttpError(400, 'Enter your name');
        run.answer.accept({ user });
        return { ok: true };
      },
      'POST /cancel': ({ body }) => {
        getPrompt(body);
        run.answer.cancel();
        return { ok: true };
      },
      'GET /logs': () => logs.list(),
      'GET /log': ({ query }) => ({ text: logs.read(query.get('name')) }),
    },
  };
}
