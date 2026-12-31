import { h, labeled, poll, pollSpeed, requiredNote, runItem, STATUS } from '/web/dom.js';
import { createDestinationInput, destinationField, onChainChange } from '/web/chain.js';
import { createBranchPicker } from '/web/branch-picker.js';
import { getTicket } from '/web/ticket.js';

export default async function render(el, api) {
  const destination = createDestinationInput();
  destination.required = true;
  const source = h('select', { required: true });
  const sourceInfo = h('p', { className: 'message', role: 'status' });
  const button = h('button', { disabled: true }, 'Run copy');
  const message = h('p', { className: 'message', role: 'status' });
  const builds = h('ul', { className: 'runs' });
  // The copy started from this page: { ticket, queueId, status }.
  let mine = null;
  let isBuilding = false;
  // The home page is about the current ticket, so a copy of another ticket is only shown in this window.
  const isMineShown = () => mine?.ticket === getTicket();
  const isCopying = () => ['queued', 'in_progress'].includes(mine?.status);

  const clearOutputs = (reason) => {
    source.replaceChildren();
    button.disabled = true;
    sourceInfo.textContent = reason;
    if (!isMineShown()) api.setStatus(reason);
  };
  const loadOutputs = async () => {
    const branch = picker.branch();
    if (!branch) {
      clearOutputs(picker.reason());
      return;
    }
    const query = new URLSearchParams({ ticket: getTicket(), branch });
    const { runs, outputs } = await api.get(`outputs?${query}`);
    if (branch !== picker.branch()) return; // the branch changed while waiting
    isBuilding = runs.some((r) => r.active);
    const selected = source.value;
    source.replaceChildren(...outputs.map((o) => h('option', { value: o.url }, `${o.target}: ${o.name}`)));
    if (outputs.some((o) => o.url === selected)) source.value = selected;
    button.disabled = !outputs.length;
    const noLink = runs.some((r) => r.status === 'success') && !outputs.length ? '. No output link was found in the log' : '';
    sourceInfo.textContent = runs.length
      ? `GitHub Actions: ${runs.map((r) => `${r.target} ${r.label} ${STATUS[r.status] ?? r.status}`).join(', ')}${noLink}`
      : 'GitHub Actions has not run on the latest commit of this branch';
    if (!isMineShown()) api.setStatus(outputs.length ? 'Output ready to copy' : 'Waiting for a passed build', outputs.length ? 'active' : '');
  };
  const loadBuilds = async () => {
    const list = await api.get('builds');
    const build = mine?.queueId && list.find((b) => b.queueId === mine.queueId);
    if (build) {
      mine.status = build.status;
      message.textContent = `Your ${mine.ticket} copy (${build.label}): ${STATUS[build.status] ?? build.status}`;
      if (isMineShown()) api.setStatus(`Copy ${build.label}: ${STATUS[build.status] ?? build.status}`,
        isCopying() ? 'active' : build.status === 'success' ? 'success' : 'failure');
    }
    builds.replaceChildren(...(list.length
      ? list.slice(0, 5).map((b) => runItem(b, b.label))
      : [h('li', {}, 'No builds yet')]));
  };
  const picker = createBranchPicker(api, () => {
    if (!isCopying()) mine = null;
    clearOutputs(picker.reason());
    outputUpdates.now();
  });
  const outputUpdates = poll(loadOutputs, () => pollSpeed(isBuilding), (err) => clearOutputs(err.message));
  const buildUpdates = poll(loadBuilds, () => pollSpeed(isCopying()), (err) => builds.replaceChildren(h('li', {}, err.message)));

  const form = h('form', {}, requiredNote(),
    h('div', { className: 'fields' }, picker.ticketField, destinationField(destination)),
    picker.branchField, labeled('Output', source, 'Read from the log of the latest passed build of each target, on the current commit of the branch.'), sourceInfo, button);
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (isCopying() && !confirm('Your previous copy has not finished. Start another one?')) return;
    button.disabled = true;
    message.textContent = '';
    const ticket = getTicket();
    try {
      const { queueId } = await api.post('trigger', {
        ticket, branch: picker.branch(), source: source.value, destination: destination.value,
      });
      // Without a queue number the build cannot be recognised, so do not track it.
      mine = queueId ? { ticket, queueId, status: 'queued' } : null;
      message.textContent = 'Copy requested, waiting for Jenkins';
      api.setStatus('Copy requested', 'active');
      buildUpdates.now();
    } catch (err) {
      message.textContent = err.message;
    } finally {
      button.disabled = !source.value;
    }
  };

  const job = await api.get('job');
  el.append(form, message, h('h3', {}, 'Jenkins status'), builds,
    h('a', { href: job.url, target: '_blank', rel: 'noreferrer' }, `Open ${job.name} in Jenkins`));
  // Follow a copy that was started by the automatic chain as if it was started here.
  onChainChange((job) => {
    if (!job?.queueId || job.queueId === mine?.queueId) return;
    mine = { ticket: job.ticket, queueId: job.queueId, status: 'queued' };
    buildUpdates.now();
  });
  // The build may have passed since the last refresh.
  api.onShow(() => { outputUpdates.now(); buildUpdates.now(); });
  picker.start();
}
