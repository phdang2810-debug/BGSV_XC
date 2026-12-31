import { h, labeled, poll, STATUS } from '/web/dom.js';
import { getTicket, onTicketChange, refreshTicket } from '/web/ticket.js';

// The settings of the automatic chain, shared by the three step windows.
// Cleared for a new ticket, so nothing is copied to the previous ticket's folder.
const destinations = [];
let destinationTicket = getTicket();
const setDestination = (value) => destinations.forEach((input) => { input.value = value; });
onTicketChange((ticket) => {
  if (ticket === destinationTicket) return;
  destinationTicket = ticket;
  setDestination('');
});

export function createDestinationInput() {
  const input = h('input', { autocomplete: 'off', value: destinations[0]?.value ?? '' });
  input.dataset.example = '/mnt/share/ota';
  input.addEventListener('input', () => setDestination(input.value));
  destinations.push(input);
  return input;
}

const DESTINATION_HELP = 'The folder to copy into, as Jenkins sees it. Use an absolute path. It is cleared when the ticket changes.';
export const destinationField = (input) => labeled('Destination path', input, DESTINATION_HELP);

const selectAll = [];
export const selectAllSteps = () => selectAll.forEach((select) => select());

// "Continue automatically" options. targets: given only in step 1, where the target must be chosen too.
export function createContinueOptions({ targets, onChange }) {
  const change = () => {
    if (targets && copy.checked && !build.checked) copy.checked = false;
    buildFields.hidden = !build.checked;
    copyRow.hidden = targets && !build.checked;
    copyFields.hidden = !copy.checked;
    onChange();
  };
  const checkbox = () => h('input', { type: 'checkbox', onchange: change });
  const build = checkbox();
  const copy = checkbox();
  const target = h('select', { ariaRequired: 'true' }, h('option', { value: '' }, 'Select'), ...(targets ?? []).map((t) => h('option', { value: t }, t)));
  const destination = createDestinationInput();
  destination.ariaRequired = 'true';
  const buildFields = h('div', { className: 'option-fields', hidden: true },
    labeled('Target', target, 'KmsOn builds with byd.yaml, KmsOff builds with OTA.yaml.'));
  const copyFields = h('div', { className: 'option-fields', hidden: true }, destinationField(destination));
  const copyRow = h('label', { className: 'option', hidden: Boolean(targets) }, copy,
    targets ? 'When that passes too, start Jenkins Copy' : 'When this passes, start Jenkins Copy');
  const el = h('fieldset', {}, h('legend', {}, 'Continue automatically (optional)'),
    ...(targets ? [h('label', { className: 'option' }, build, 'When this passes, start GitHub Actions'), buildFields] : []),
    copyRow, copyFields);
  if (targets) {
    selectAll.push(() => {
      build.checked = copy.checked = true;
      change();
    });
  }
  return {
    el,
    // Number of steps that follow.
    count: () => Number(build.checked) + Number(copy.checked),
    value: () => (build.checked || copy.checked
      ? { target: target.value, copy: copy.checked, destination: destination.value } : null),
    setTarget(name) { target.value = name; },
    showError(field) {
      target.ariaInvalid = String(field === 'target');
      destination.ariaInvalid = String(field === 'destination');
      ({ target, destination })[field]?.focus();
    },
  };
}

// ---------- progress
const NAMES = { integration: 'Trigger Integration', 'github-actions': 'GitHub Actions', jenkins: 'Jenkins Copy' };
const listeners = [];
// Called with the current ticket's job whenever it changes.
export const onChainChange = (listener) => listeners.push(listener);
let updates;
export const refreshChain = () => updates?.now();

// Shows the automatic runs on the MPC4 page. setLinks(ids): the steps that will start automatically.
export function createChainBar(request, setLinks) {
  const el = h('div', { role: 'status' });
  let jobs = [];
  let shown = '';
  let lastStep = '';
  const link = (item, text) => (item ? h('a', { href: item.url, target: '_blank', rel: 'noreferrer' }, text) : '');

  const row = (job) => {
    const number = job.steps.indexOf(job.step) + 1;
    const following = job.steps.slice(number).map((id) => NAMES[id]).join(', then ');
    const text = job.status === 'active'
      ? `Step ${number} of ${job.steps.length}, ${NAMES[job.step]}, is running.${following ? ` Next: ${following}.` : ''}`
      : job.message;
    const error = h('span', { className: 'bad' });
    const stop = h('button', { type: 'button', className: 'plain small' }, 'Stop after this step');
    stop.onclick = async () => {
      stop.disabled = true;
      try {
        await request('/api/chain/stop', { id: job.id });
      } catch (err) {
        error.textContent = err.message;
      }
      updates.now();
    };
    return h('div', { className: `chain ${job.status}` },
      h('strong', {}, `${job.ticket} automatic run${job.status === 'active' ? '' : `: ${STATUS[job.status] ?? job.status}`}`),
      h('span', {}, text), link(job.run, `${job.target} ${job.run?.label}`), link(job.build, `Copy ${job.build?.label}`),
      job.status === 'failure' ? h('a', { href: `#${job.step}` }, `Open ${NAMES[job.step]} to retry`) : '',
      job.canStop ? stop : '', error);
  };
  const show = () => {
    const mine = jobs.find((j) => j.ticket === getTicket());
    const visible = jobs.filter((j) => j === mine || j.status === 'active');
    const key = JSON.stringify([getTicket(), visible]);
    if (key === shown) return;
    shown = key;
    el.replaceChildren(...visible.map(row));
    setLinks(mine?.status === 'active' ? mine.steps.slice(1) : []);
    // A new step started, so let the windows look for the branch and the runs again.
    const step = mine ? `${mine.id} ${mine.step}` : '';
    if (step !== lastStep) {
      lastStep = step;
      if (mine && mine.step !== mine.steps[0]) refreshTicket();
    }
    listeners.forEach((listener) => listener(mine));
  };
  onTicketChange(show);
  updates = poll(async () => {
    jobs = await request('/api/chain');
    show();
  }, () => (jobs.some((j) => j.status === 'active') ? 2000 : 15_000), () => {});
  return el;
}
