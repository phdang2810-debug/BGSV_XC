// Takes the place of widgets/integration/flow.js on GitHub Pages: plays recorded git runs.
import { PLACEHOLDERS, choiceKey, inputKey } from './keys.js';
import { addBranch, hasBranch } from './services.js';

const LINE_MS = 35;
const ONLY_RECORDED = 'This demo cannot run git. It replays the sample tickets, so keep their base branch, F195 and PR/commit links as loaded.';

const createFill = (input) => (value) => {
  let text = JSON.stringify(value);
  // In the config files the tag is filled up with spaces to a fixed length.
  text = text.replace(new RegExp(`\\\\"(${PLACEHOLDERS.tag} *)\\\\"`, 'g'), (_, field) => `\\"${input.tag.padEnd(field.length)}\\"`);
  for (const name of Object.keys(PLACEHOLDERS)) {
    text = text.replaceAll(PLACEHOLDERS[name], () => JSON.stringify(input[name] ?? PLACEHOLDERS[name]).slice(1, -1));
  }
  return JSON.parse(text);
};

async function play({ log, signal }, lines) {
  for (const [type, text] of lines) {
    signal.throwIfAborted();
    log(type, text);
    await new Promise((resolve) => { setTimeout(resolve, LINE_MS); });
  }
  signal.throwIfAborted();
}

// Only a check or an integration needs the git replay. Retry after a transient failure.
let runs;
const findRecorded = async ({ input, log, signal }) => {
  if (!runs) {
    const res = await fetch(DEMO_RUNS_URL, { signal });
    if (!res.ok) throw new Error('Could not load the demo runs. Refresh the page and try again.');
    runs = await res.json();
  }
  signal.throwIfAborted();
  log('note', 'Demo: replaying a recorded run. Nothing is pushed to GitHub.');
  const found = runs[inputKey(input)];
  if (!found) throw new Error(ONLY_RECORDED);
  return found;
};

export async function runIntegration(context) {
  const { input, ask } = context;
  let node = (await findRecorded(context)).run;
  if (hasBranch(input.releaseBranch)) throw new Error(`Already on GitHub: branch ${input.releaseBranch}. Use another name or delete it on GitHub first.`);
  const names = { ...input };
  while (node.prompt) {
    const fill = createFill(names);
    await play(context, fill(node.lines));
    const answer = await ask(fill(node.prompt));
    names.user = answer.user;
    node = node.next[choiceKey(answer)];
    if (!node) throw new Error('This demo cannot apply a result edited by hand. Run again and choose one of the ready-made versions.');
  }
  await play(context, createFill(names)(node.lines));
  if (node.error) throw new Error(node.error);
  context.beforePush();
  addBranch({ name: input.releaseBranch, sha: node.sha, tag: input.tag, ticket: input.ticket, bswPath: input.bswPath });
  return node.sha;
}

export async function checkIntegration(context) {
  const { check } = await findRecorded(context);
  const { lines, report } = createFill(context.input)(check);
  await play(context, lines);
  const exists = hasBranch(context.input.releaseBranch) ? [`branch ${context.input.releaseBranch} already exists on GitHub`] : [];
  return { ...report, problems: [...exists, ...report.problems] };
}
