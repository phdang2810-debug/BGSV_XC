import { h, labeled, poll } from '/web/dom.js';
import { createTicketInput, getTicket, onTicketChange } from '/web/ticket.js';

const RETRY_MS = 30_000;

// The ticket box and the branches found from that ticket. onChange is called when the branch changes.
export function createBranchPicker(api, onChange) {
  const branch = h('select', { disabled: true, ariaRequired: 'true', onchange: () => onChange() });
  const info = h('small', { role: 'status' });
  let latest = 0;
  let searching = false;

  const setBranches = (names) => {
    branch.replaceChildren(...names.map((name) => h('option', { value: name }, name)));
    branch.disabled = !names.length;
    onChange();
  };
  // quiet: a repeated search, which only changes the page when it finds something.
  const find = async (quiet = false) => {
    const request = ++latest;
    if (!quiet) {
      searching = Boolean(getTicket());
      info.textContent = searching ? 'Looking for the branch' : '';
      setBranches([]);
    }
    if (!getTicket()) return;
    let names = [];
    let message = '';
    try {
      names = (await api.get(`branches?ticket=${encodeURIComponent(getTicket())}`)).map((b) => b.name);
      if (names.length > 1) message = 'This ticket has several branches. Select the right one.';
    } catch (err) {
      message = `${err.message}. After a push, Jira can take a few minutes to show the commit.`;
    }
    if (request !== latest) return;
    searching = false;
    info.textContent = message;
    if (names.length || !quiet) setBranches(names);
  };
  onTicketChange(() => find());

  return {
    ticketField: labeled('Ticket', createTicketInput()),
    branchField: labeled('Branch of this ticket', branch,
      'Found through the commits linked to the ticket in Jira. The tool keeps looking until it finds one.', info,
      h('button', { type: 'button', className: 'plain small', onclick: () => find() }, 'Search again')),
    branch: () => branch.value,
    // Why there is no branch yet, or '' when there is one.
    reason: () => {
      if (branch.value) return '';
      if (!getTicket()) return 'Enter a ticket first';
      return searching ? 'Looking for the branch' : 'This ticket has no branch yet';
    },
    start() {
      let first = true;
      poll(async () => {
        if (first) await find();
        else if (getTicket() && !branch.value && !searching) await find(true);
        first = false;
      }, () => RETRY_MS, () => {});
    },
  };
}
