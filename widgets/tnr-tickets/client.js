import { h, formatTime } from '/web/dom.js';
import { ticketText } from '/web/ticket-text.js';
import { openTicket } from '/web/ticket.js';

export default async function render(el, api) {
  let tickets = [];
  const search = h('input', { type: 'search', placeholder: 'Search tickets', ariaLabel: 'Search tickets' });
  const status = h('select', { ariaLabel: 'Status' });
  const message = h('p', { className: 'message', role: 'status' });
  const list = h('div', { className: 'tickets' });
  const reload = h('button', { className: 'plain' }, 'Reload');

  const show = () => {
    const keyword = search.value.trim().toLowerCase();
    const found = tickets.filter((t) =>
      (!status.value || t.status === status.value)
      && `${t.id} ${t.title} ${t.assignee ?? ''}`.toLowerCase().includes(keyword));
    message.textContent = `${found.length} of ${tickets.length} tickets`;
    list.replaceChildren(...found.map((t) => h('details', {},
      h('summary', {}, h('strong', {}, t.id), ` ${t.title}`,
        h('small', {}, `${t.status}, ${t.priority} priority, ${t.assignee ?? 'unassigned'}`)),
      h('div', { className: 'ticket-box' }, ticketText(t.description)),
      h('button', { className: 'small', onclick: () => openTicket(t.id) }, 'Use this ticket'),
      h('p', {}, h('a', { href: t.url, target: '_blank', rel: 'noreferrer' }, 'Open in TnR'),
        ` updated ${formatTime(t.updatedAt)}`))));
  };

  const load = async () => {
    reload.disabled = true;
    try {
      tickets = await api.get('list');
      const selected = status.value;
      const names = [...new Set(tickets.map((t) => t.status))];
      status.replaceChildren(h('option', { value: '' }, 'All statuses'),
        ...names.map((name) => h('option', { value: name }, name)));
      if (names.includes(selected)) status.value = selected;
      show();
      api.setStatus(`${tickets.length} tickets`);
    } catch (err) {
      message.textContent = err.message;
    } finally {
      reload.disabled = false;
    }
  };

  search.oninput = show;
  status.onchange = show;
  reload.onclick = load;
  el.append(h('div', { className: 'fields' }, search, status, reload), message, list);
  await load();
}
