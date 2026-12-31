import { projectKey } from '/web/project-picker.js';
import { h } from '/web/dom.js';

// One ticket shared by every widget: entering it in one place fills in the others.
// It is kept for this tab only, like the integration form, so a new visit starts empty.
for (const key of ['ticket', 'integrationForm']) localStorage.removeItem(key); // kept by older versions
let current = sessionStorage.getItem(projectKey('ticket')) ?? '';
const changeListeners = [];
const openListeners = [];

export const getTicket = () => current;
// Asks listeners to look the ticket up again, e.g. after its branch was pushed.
export const refreshTicket = () => changeListeners.forEach((listener) => listener(current));

export function setTicket(value) {
  const ticket = value.trim().toUpperCase();
  const isNew = ticket !== current;
  current = ticket;
  sessionStorage.setItem(projectKey('ticket'), ticket);
  if (isNew) refreshTicket();
}

// Selects a ticket and asks the integration widget to load its details.
export function openTicket(ticket) {
  setTicket(ticket);
  openListeners.forEach((listener) => listener());
}

export const onTicketChange = (listener) => changeListeners.push(listener);
export const onTicketOpen = (listener) => openListeners.push(listener);

export function createTicketInput() {
  const input = h('input', { value: current, required: true, autocomplete: 'off' });
  input.dataset.example = 'TNR-101';
  input.onchange = () => {
    setTicket(input.value);
    input.value = current;
  };
  onTicketChange((ticket) => { input.value = ticket; });
  return input;
}
