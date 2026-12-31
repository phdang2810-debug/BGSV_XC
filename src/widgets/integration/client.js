import { projectKey } from '/web/project-picker.js';
import { formatTime, h, labeled, requiredNote, STATUS } from '/web/dom.js';
import { createContinueOptions, refreshChain } from '/web/chain.js';
import { createValueList } from '/web/value-list.js';
import { ticketText, valueTable } from '/web/ticket-text.js';
import { createTicketInput, getTicket, onTicketChange, onTicketOpen, refreshTicket } from '/web/ticket.js';
import { conflictPanel, reportPanel, reviewPanel } from '/widgets/integration/client-panels.js';

const STORE = 'integrationForm';
const LABELS = {
  baseBranch: 'Base branch', releaseBranch: 'Release branch', tag: 'Tag name',
  f195: 'F195', cherryPick: 'Cherry-pick', revert: 'Revert',
};
const HELP = {
  baseBranch: 'The existing branch to start from. The tool uses its latest commit on GitHub.',
  releaseBranch: 'The name of the new branch to create. It must not exist on GitHub yet.',
  tag: 'At most 16 characters. Written to every model config file, filled up with spaces to 18 characters including the quotes, and also pushed as a git tag.',
  bswPath: 'Where the BSW is stored. The tool puts it between the quotes of BSW_PATH="" in create_image.sh.',
  f195: 'Model, equals sign, then the decimal values. s6hc = 102 119 136 writes [102, 119, 136] to the byd_s6hc file. Values with 0x are converted. Press Enter for the next model.',
  cherryPick: 'PRs or commits to add to the release branch, applied from top to bottom. Press Enter for the next link.',
  revert: 'PRs or commits to undo on the release branch, after the cherry-picks.',
};
const EXAMPLES = {
  baseBranch: 'release/2026.12', releaseBranch: 'int/TNR-101', tag: 'SAMPLE_BSW_1.0.0', bswPath: '/srv/bsw/1.0.0',
  f195: 's6hc = 102 119 136', cherryPick: 'https://github.com/owner/repo/pull/12', revert: 'https://github.com/owner/repo/commit/67fde4d',
};
const NAMES = [...Object.keys(LABELS), 'bswPath'];
const INPUT_ORDER = ['baseBranch', 'releaseBranch', 'tag', 'bswPath', 'f195', 'cherryPick', 'revert'];

export default async function render(el, api) {
  // ---------- form
  const errors = {};
  const controls = {}; // every field by name, each with a value
  const field = (name, label, control) => {
    control.name = name;
    if (EXAMPLES[name]) control.dataset.example = EXAMPLES[name];
    controls[name] = control;
    errors[name] = h('span', { className: 'field-error' });
    return labeled(label, control, HELP[name], errors[name]);
  };
  const listField = (name, label, options) => {
    controls[name] = createValueList(label, options);
    Object.assign(controls[name].el.dataset, { field: name, example: EXAMPLES[name] });
    errors[name] = h('span', { className: 'field-error' });
    return labeled(`${label} (optional)`, controls[name].el, HELP[name], errors[name]);
  };
  const text = () => h('input', { required: true, autocomplete: 'off' });
  const links = { separator: /[;\s]+/ };
  const ticket = createTicketInput();
  const loadButton = h('button', { type: 'button', className: 'plain' }, 'Load details from ticket');
  const clearButton = h('button', { type: 'button', className: 'plain', hidden: true }, 'Clear form');
  const loadMessage = h('p', { className: 'message', role: 'status' });
  const check = h('button', { className: 'plain', value: 'check' }, 'Check');
  const submit = h('button', { value: 'start' }, 'Run and push');
  const stop = h('button', { type: 'button', className: 'plain', hidden: true }, 'Stop');
  const hint = h('span', { role: 'status' });
  const options = createContinueOptions({
    targets: await api.getTargets(),
    onChange() {
      submit.textContent = ['Run and push', 'Run steps 1 and 2', 'Run all 3 steps'][options.count()];
    },
  });
  const outcome = h('p', { className: 'message', role: 'status' });
  const mismatchText = h('p');
  const mismatchLoad = h('button', { type: 'button' });
  const mismatchClear = h('button', { type: 'button', className: 'plain' }, 'Clear the form');
  const mismatch = h('div', { className: 'panel alert', hidden: true }, mismatchText,
    h('div', { className: 'choices' }, mismatchLoad, mismatchClear));
  const form = h('form', {}, requiredNote(),
    h('div', { className: 'fields' }, field('ticket', 'Ticket', ticket)),
    h('div', { className: 'choices' }, loadButton, clearButton), loadMessage, h('h3', {}, 'Release'),
    h('div', { className: 'fields' },
      field('baseBranch', 'Base branch', text()), field('releaseBranch', 'Release branch', text()),
      field('tag', 'Tag name', text()), field('bswPath', 'BSW path', text())),
    h('h3', {}, 'Changes'),
    listField('f195', 'F195', { separator: /[;\n]+/, addLabel: 'Add F195' }),
    listField('cherryPick', 'Cherry-pick links', { ...links, addLabel: 'Add cherry-pick' }), listField('revert', 'Revert links', { ...links, addLabel: 'Add revert' }),
    options.el, mismatch, h('div', { className: 'choices' }, check, submit, stop, hint), outcome);

  const valueOf = (name) => controls[name].value.trim();
  const hasValues = () => NAMES.some(valueOf);

  // owner: the ticket these details belong to. loaded: the values read from that ticket.
  let { owner = '', loaded = {}, values = {} } = JSON.parse(sessionStorage.getItem(projectKey(STORE)) ?? '{}');
  for (const name of NAMES) controls[name].value = values[name] ?? '';
  const save = () => {
    values = Object.fromEntries(NAMES.map((name) => [name, controls[name].value]));
    sessionStorage.setItem(projectKey(STORE), JSON.stringify({ owner, loaded, values }));
  };
  const isEdited = () => Object.keys(LABELS).some((name) => valueOf(name) && valueOf(name) !== (loaded[name] ?? ''));
  const isMismatch = () => hasValues() && owner !== getTicket();
  const showErrors = (field, message) => {
    for (const [name, error] of Object.entries(errors)) {
      error.textContent = name === field ? message : '';
      if (controls[name].setError) controls[name].setError(error.textContent);
      else controls[name].ariaInvalid = String(name === field);
    }
    if (errors[field] && !controls[field].setError) controls[field].focus();
  };

  // ---------- ticket, console and history
  const ticketDetails = h('div', { className: 'ticket-box', tabIndex: 0, role: 'group', ariaLabel: 'Original ticket text' });
  const inputValues = h('div', { className: 'ticket-box' });
  const inputBox = h('section', { hidden: true, ariaLabel: 'Your input' }, h('h3', {}, 'Your input'), inputValues);
  const ticketTitle = h('summary');
  const ticketBox = h('details', { hidden: true }, ticketTitle, ticketDetails);
  const state = h('span', { className: 'status' }, 'No run yet');
  const output = h('pre', { className: 'console', tabIndex: 0, ariaLabel: 'Console output', hidden: true });
  const logs = h('ul', { className: 'runs' });
  const logText = h('pre', { className: 'console', hidden: true, tabIndex: 0 });
  const history = h('details', {}, h('summary', {}, 'Logs of previous runs'), logs, logText);
  const panel = h('div');

  let run = null;
  let shown = { id: null, count: 0, status: null };
  let panelKey = '';
  let report = null;
  let timer;

  const update = () => {
    const wrongTicket = isMismatch();
    clearButton.hidden = inputBox.hidden = !hasValues();
    inputValues.replaceChildren(valueTable(INPUT_ORDER.filter(valueOf).map((name) => [LABELS[name] ?? 'BSW path', valueOf(name)])));
    mismatch.hidden = !wrongTicket;
    if (wrongTicket) {
      mismatchText.textContent = getTicket()
        ? `These details belong to ${owner}, but the ticket is ${getTicket()}.`
        : `These details belong to ${owner}, but no ticket is entered.`;
      mismatchLoad.textContent = `Load details from ${getTicket()}`;
      mismatchLoad.hidden = !getTicket();
    }
    check.disabled = submit.disabled = Boolean(run?.active) || wrongTicket;
    stop.hidden = !run?.canStop;
    hint.textContent = run?.active ? `${run.ticket}: ${STATUS[run.status]}` : wrongTicket ? 'Fix the ticket mismatch first' : '';
    if (report) {
      report.setOutdated(valueOf('ticket').toUpperCase() !== run.form.ticket.toUpperCase()
        || NAMES.some((name) => valueOf(name) !== run.form[name]));
    }
  };
  const setValues = (next) => {
    for (const name of NAMES) controls[name].value = next[name] ?? '';
    showErrors();
    save();
    update();
  };

  const showDescription = (description) => {
    ticketDetails.replaceChildren(ticketText(description));
    ticketTitle.textContent = `Original text of ${owner} on Jira`;
    ticketBox.hidden = false;
  };
  const load = async () => {
    const key = getTicket();
    if (!key) {
      loadMessage.textContent = 'Enter a ticket first';
      return;
    }
    if (isEdited() && !confirm(`Replace your edits with the details from ${key}?`)) return;
    loadMessage.textContent = `Loading ${key}`;
    try {
      const { fields, target, warnings, description } = await api.get(`ticket?ticket=${encodeURIComponent(key)}`);
      if (key !== getTicket()) return;
      const bswPath = owner === key ? controls.bswPath.value : '';
      owner = key;
      loaded = fields;
      setValues({ ...fields, bswPath });
      showDescription(description);
      options.setTarget(target);
      const missing = Object.keys(LABELS).filter((name) => !fields[name]).map((name) => LABELS[name]);
      loadMessage.textContent = `Loaded ${key}. Compare with the original text on the right${bswPath ? '' : ', then enter the BSW path'}.`
        + (missing.length ? ` Not in the ticket: ${missing.join(', ')}.` : '')
        + (target ? ` The ticket asks for ${target}.` : '');
      if (warnings.length) loadMessage.append(h('ul', { className: 'warnings' }, ...warnings.map((text) => h('li', {}, text))));
    } catch (err) {
      if (key === getTicket()) loadMessage.textContent = err.message;
    }
  };
  loadButton.onclick = load;
  mismatchLoad.onclick = load;
  const clear = () => {
    owner = getTicket();
    loaded = {};
    loadMessage.textContent = '';
    ticketBox.hidden = true;
    setValues({});
  };
  mismatchClear.onclick = clear;
  clearButton.onclick = () => {
    if (!(isEdited() || valueOf('bswPath')) || confirm('Clear everything except the ticket?')) clear();
  };

  form.oninput = (event) => {
    // The message belongs to what was submitted before this edit.
    if (outcome.classList.contains('bad')) outcome.textContent = '';
    if (event.target === ticket) return;
    if (!owner || !hasValues()) owner = getTicket();
    if (!hasValues()) ticketBox.hidden = true; // an empty form next to a full ticket looks filled in
    const name = event.target.closest('[data-field]')?.dataset.field ?? event.target.name;
    if (errors[name]) errors[name].textContent = '';
    if (!controls[name]?.setError) event.target.ariaInvalid = 'false';
    save();
    update();
  };
  onTicketChange((key) => {
    // Details typed before a ticket was entered belong to the first ticket.
    if (!owner || !hasValues()) owner = key;
    if (owner !== key) {
      ticketBox.hidden = true;
      loadMessage.textContent = '';
    }
    save();
    update();
    showStatus();
  });
  onTicketOpen(() => {
    location.hash = 'integration';
    load();
  });
  stop.onclick = async () => {
    stop.disabled = true;
    try {
      await api.post('stop', { runId: run.id });
      await refresh();
    } catch (err) {
      hint.textContent = err.message;
    } finally {
      stop.disabled = false;
    }
  };

  form.onsubmit = async (event) => {
    event.preventDefault();
    if (run?.active || isMismatch()) return;
    showErrors();
    outcome.textContent = '';
    outcome.className = 'message';
    options.showError();
    check.disabled = submit.disabled = true;
    const action = event.submitter?.value ?? 'check';
    try {
      await api.post(action, {
        ...(action === 'start' && { next: options.value() }),
        ...Object.fromEntries(NAMES.map((name) => [name, valueOf(name)])), ticket: getTicket(),
      });
      refreshChain();
      await refresh();
    } catch (err) {
      outcome.textContent = `Not started. ${err.message}`;
      outcome.className = 'message bad';
      update();
      showErrors(err.field, err.message);
      options.showError(err.field);
    }
  };

  // ---------- current run
  const refresh = async () => {
    clearTimeout(timer);
    try {
      let next = await api.get(`run?from=${shown.count}`);
      if (next && next.id !== shown.id) {
        output.replaceChildren();
        shown = { id: next.id, count: 0, status: null };
        next = await api.get('run?from=0');
      }
      if (next) showRun(next);
    } catch (err) {
      state.textContent = err.message;
    }
    timer = setTimeout(refresh, run?.status === 'running' ? 500 : 3000);
  };
  const showRun = (next) => {
    run = next;
    const atBottom = output.scrollHeight - output.scrollTop - output.clientHeight < 40;
    output.hidden = false;
    output.append(...run.lines.map(({ type, text: line }) =>
      h('span', { className: type }, `${type === 'command' ? '$ ' : ''}${line}\n`)));
    if (atBottom) output.scrollTop = output.scrollHeight;
    shown.count += run.lines.length;
    if (run.status !== shown.status) {
      // The branch now exists, so the other widgets can find it.
      if (run.status === 'success' && shown.status) refreshTicket();
      shown.status = run.status;
      showOutcome();
    }
    showPanel();
    update();
  };
  // On the home page the chain is about the current ticket, so a finished run of another one is not shown.
  const showStatus = () => {
    if (!run || (!run.active && run.ticket !== getTicket())) {
      api.setStatus(getTicket() ? 'Ready' : 'Enter a ticket first');
      return;
    }
    const kinds = { success: 'success', failure: 'failure', paused: 'attention', review: 'attention', running: 'active' };
    const text = run.kind === 'check' && run.status === 'running' ? 'Checking' : STATUS[run.status] ?? run.status;
    api.setStatus(`${run.ticket}: ${text}`, kinds[run.status], run.error);
  };
  const showOutcome = () => {
    const label = `${run.ticket}: ${STATUS[run.status] ?? run.status}`;
    state.textContent = label;
    state.className = `status ${run.status}`;
    outcome.className = `message status ${run.status}`;
    outcome.replaceChildren(run.active ? '' : `${label}. ${run.error ?? ''}`,
      run.branchUrl ? h('a', { href: run.branchUrl, target: '_blank', rel: 'noreferrer' }, 'Open the branch on GitHub') : '',
      run.branchUrl ? h('a', { className: 'next', href: '#github-actions' }, 'Next: GitHub Actions') : '',
      run.status === 'failure' ? h('a', { href: '#contact' }, 'Get help') : '');
    showStatus();
  };

  // Only redraw for a new step, so the user's unfinished edits are kept.
  const showPanel = () => {
    const { id, prompt } = run;
    const key = prompt ? `${id}/${prompt.id}` : run.report ? `${id}/report` : '';
    if (key === panelKey) return;
    panelKey = key;
    report = null;
    const send = (action) => async (body) => {
      await api.post(action, body);
      await refresh();
    };
    const cancel = () => send('cancel')({ promptId: prompt.id });
    if (!key) {
      panel.replaceChildren();
      return;
    }
    if (prompt?.type === 'conflict') panel.replaceChildren(conflictPanel(prompt, { submit: send('resolve'), cancel }));
    else if (prompt) panel.replaceChildren(reviewPanel(prompt, { submit: send('confirm'), cancel }));
    else {
      report = reportPanel(run.report, run.form, addLink);
      panel.replaceChildren(report.el);
    }
    panel.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  };
  // Puts a suggested link right before the link that conflicts.
  const addLink = (action, link, before) => {
    const list = controls[action === 'revert' ? 'revert' : 'cherryPick'];
    const links = list.value.split('; ').filter(Boolean);
    if (links.includes(link)) return;
    const index = links.indexOf(before);
    links.splice(index < 0 ? links.length : index, 0, link);
    list.value = links.join('; ');
    save();
    update();
  };

  history.ontoggle = async () => {
    if (!history.open) return;
    try {
      const list = await api.get('logs');
      const open = async (name) => {
        logText.hidden = false;
        try {
          logText.textContent = (await api.get(`log?name=${encodeURIComponent(name)}`)).text;
        } catch (err) {
          logText.textContent = err.message;
        }
      };
      logs.replaceChildren(...(list.length ? list.map((l) => h('li', {},
        h('button', { type: 'button', className: 'plain small', onclick: () => open(l.name) },
          `${l.ticket} ${l.kind === 'check' ? 'check' : 'run'}`),
        h('span', { className: `status ${l.status}` }, STATUS[l.status] ?? l.status),
        h('small', {}, formatTime(l.startedAt)))) : [h('li', {}, 'No logs yet')]));
    } catch (err) {
      logs.replaceChildren(h('li', {}, err.message));
    }
  };

  el.append(
    h('div', { className: 'split' }, form,
      h('div', {}, inputBox, ticketBox, h('h3', {}, 'Console output'), state, output, history)),
    panel);
  if (!hasValues()) owner = getTicket();
  update();
  showStatus();
  if (owner && owner === getTicket() && hasValues()) {
    api.get(`ticket?ticket=${encodeURIComponent(owner)}`).then((t) => {
      if (owner === getTicket() && hasValues()) showDescription(t.description);
    }, () => {});
  }
  // The console cannot scroll while its window is closed.
  api.onShow(() => { output.scrollTop = output.scrollHeight; });
  await refresh();
}
