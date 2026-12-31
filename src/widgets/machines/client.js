import { icon } from '/web/icons.js';
import { formatTime, h, labeled, poll } from '/web/dom.js';

export default async function render(el, api) {
  const message = h('p', { className: 'message', role: 'status' });
  const user = h('input', { autocomplete: 'name', ariaRequired: 'true', value: localStorage.getItem('user') ?? '' });
  user.onchange = () => localStorage.setItem('user', user.value.trim());
  const note = h('input');
  const rows = h('tbody');

  const act = async (action, body) => {
    message.textContent = '';
    try {
      show(await api.post(action, body));
      return true;
    } catch (err) {
      message.textContent = err.message;
      show(await api.get('list'));
      return false;
    }
  };

  const show = (machines) => {
    const free = machines.filter((m) => !m.usedBy).length;
    const preview = h('ul', { className: 'machine-list' },
      ...machines.slice(0, 3).map((m) => h('li', { title: m.usedBy ? `In use by ${m.usedBy}` : m.type },
        icon('display'), h('strong', {}, m.name),
        h('span', { className: m.usedBy ? 'availability busy' : 'availability free' }, m.usedBy || 'Free'))));
    if (machines.length > 3) preview.append(h('li', {}, `+${machines.length - 3} more`));
    api.setTile(machines.length ? preview : h('p', {}, 'Add a machine to start booking.'));
    api.setStatus(`${free} of ${machines.length} free`);
    rows.replaceChildren(...machines.map((m) => {
    const buttons = m.usedBy
      ? [h('button', {
          onclick: () => confirm(`Return ${m.name}? It is in use by ${m.usedBy}.`) && act('release', { id: m.id }),
        }, 'Return')]
      : [
          h('button', { onclick: () => act('reserve', { id: m.id, user: user.value, note: note.value }) }, 'Reserve'),
          h('button', {
            className: 'plain',
            onclick: () => confirm(`Remove ${m.name} from the list?`) && act('remove', { id: m.id }),
          }, 'Remove'),
        ];
    return h('tr', {},
      h('td', {}, h('strong', {}, m.name), h('small', {}, `${m.type}, ${m.address}`)),
      h('td', {}, m.usedBy ?? 'Free',
        m.usedBy ? h('small', {}, [m.note, `since ${formatTime(m.since)}`].filter(Boolean).join(', ')) : ''),
      h('td', { className: 'actions' }, ...buttons));
  }));
  };

  const field = (name, label) => labeled(label, h('input', { name, required: true }));
  const form = h('form', { className: 'fields with-button' },
    field('name', 'Machine name'), field('address', 'Address'), field('type', 'Type'), h('button', {}, 'Add'));
  form.onsubmit = async (event) => {
    event.preventDefault();
    if (await act('add', Object.fromEntries(new FormData(form)))) form.reset();
  };

  el.append(
    h('div', { className: 'fields' }, labeled('Your name', user), labeled('Purpose (optional)', note)),
    message,
    h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Machine'), h('th', {}, 'User'), h('th'))), rows),
    h('details', {}, h('summary', {}, 'Add a machine'), form),
  );
  // Other people reserve machines too.
  const updates = poll(async () => show(await api.get('list')), () => 15_000, (err) => { message.textContent = err.message; });
  api.onShow(updates.now);
}
