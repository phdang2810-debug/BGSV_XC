import { h, labeled, poll } from '/web/dom.js';
import { compareNames } from '/web/names.js';

const ME = 'teamMember';
const LABELS = { office: 'Office', wfh: 'WFH', leave: 'Leave' };
const NEXT = { office: 'wfh', wfh: 'leave', leave: 'office' };
const WEEKS = 2;

// Calendar dates as "2026-12-30", in this computer's time zone.
const toIso = (date) => [date.getFullYear(), date.getMonth() + 1, date.getDate()].map((n) => String(n).padStart(2, '0')).join('-');
const toDate = (iso) => new Date(`${iso}T12:00:00`);
const addDays = (iso, count) => {
  const date = toDate(iso);
  date.setDate(date.getDate() + count);
  return toIso(date);
};
const mondayOf = (iso) => addDays(iso, -((toDate(iso).getDay() + 6) % 7));
const format = (iso, options) => toDate(iso).toLocaleDateString('en-GB', options);
const isWeekend = (iso) => [0, 6].includes(toDate(iso).getDay());
const statusOn = (member, iso) => member.days[iso] ?? 'office';

export default async function render(el, api) {
  let me = localStorage.getItem(ME) ?? '';
  let team = [];
  let offset = 0; // first week shown, counted from this week
  let shown = '';

  const message = h('p', { className: 'message', role: 'status' });
  const today = h('div');
  const grid = h('div', { className: 'team-scroll' });
  const range = h('strong');
  const identity = h('select', {});
  const act = async (action, body, done = '') => {
    try {
      const result = await api.post(action, body);
      message.textContent = typeof done === 'function' ? done(result) : done;
      await load();
      return true;
    } catch (err) {
      message.textContent = err.message;
      return false;
    }
  };

  // ---------- today
  // The dot says "in the office today", which needs no action: it is there unless the day is marked WFH or Leave.
  const person = (member, now, note) => h('span', { className: `person${!isWeekend(now) && statusOn(member, now) === 'office' ? ' here' : ''}` },
    member.name, note ? h('small', {}, note) : '');
  // "until Fri 2 Jan", or "today only". Only looks at the days that are loaded.
  const until = (member, day) => {
    let last = day;
    for (let next = addDays(day, 1); isWeekend(next) || statusOn(member, next) === statusOn(member, day); next = addDays(next, 1)) {
      if (!isWeekend(next)) last = next;
      if (next > addDays(day, 20)) break;
    }
    return last === day ? 'today only' : `until ${format(last, { weekday: 'short', day: 'numeric', month: 'short' })}`;
  };
  // Use the live calendar data for the compact directory on the home page.
  const showDirectory = (day) => {
    const weekend = isWeekend(day);
    const counts = { office: 0, wfh: 0, leave: 0 };
    const members = team.map(member => {
      const status = statusOn(member, day);
      counts[status]++;
      const initials = member.name.split(/\s+/).slice(-2).map(word => word[0]).join('').toUpperCase();
      return h('li', {}, h('span', { className: 'avatar', ariaHidden: 'true' }, initials),
        h('span', { className: 'member-name' }, member.name),
        weekend ? '' : h('span', { className: `presence ${status}` }, LABELS[status]));
    });
    const summary = h('div', { className: 'team-counts' });
    if (weekend) summary.textContent = 'Weekend';
    else for (const [key, label] of [['office', 'In office'], ['wfh', 'WFH'], ['leave', 'On leave']]) {
      summary.append(h('span', { className: key }, h('strong', {}, String(counts[key])), label));
    }
    api.setTile(h('div', { className: 'directory' }, summary,
      members.length ? h('ul', { className: 'roster' }, ...members) : h('p', {}, 'Add a team member to get started.')));
  };
  const showToday = (day) => {
    showDirectory(day);
    const heading = h('h3', { className: 'today' }, format(day, { weekday: 'long', day: 'numeric', month: 'long' }));
    if (isWeekend(day)) {
      today.replaceChildren(heading, h('p', {}, 'It is the weekend.'));
      api.setStatus('Weekend');
      return;
    }
    const away = team.filter((m) => statusOn(m, day) !== 'office').length;
    const headline = () => h('p', { className: 'headline' },
      ...(away ? [h('span', {}, String(away)), ' not in the office'] : ['Everyone is in the office']));
    // One seat per person, always in the same place, so an empty seat is found by position and colour.
    const seats = (nameOf, noteOf) => h('ul', { className: 'seats' }, ...team.map((m) => {
      const status = statusOn(m, day);
      return h('li', { className: `seat ${status}${status === 'office' ? ' here' : ''}`, title: `${m.name}: ${LABELS[status]}` },
        h('strong', {}, nameOf(m)), h('span', {}, noteOf(m, status)));
    }));
    today.replaceChildren(heading, headline(),
      seats((m) => m.name, (m, status) => (status === 'office' ? 'Office' : `${LABELS[status]}, ${until(m, day)}`)));
    api.setStatus(away ? `${away} free ${away === 1 ? 'seat' : 'seats'} today` : 'No free seats today');
  };

  // ---------- calendar
  const cell = (member, day, now) => {
    const status = statusOn(member, day);
    const text = status === 'office' ? '' : LABELS[status];
    const label = `${member.name}, ${format(day, { weekday: 'long', day: 'numeric', month: 'long' })}: ${LABELS[status]}`;
    const props = { className: `day ${status}`, title: LABELS[status] };
    const content = member.id === me
      ? h('button', {
        ...props, type: 'button', ariaLabel: `${label}. Change to ${LABELS[NEXT[status]]}`,
        onclick: async () => {
          await act('plan', { id: me, from: day, to: day, status: NEXT[status] });
          grid.querySelector(`[data-day="${day}"] button`)?.focus();
        },
      }, text || '+')
      : h('span', props, text || h('span', { className: 'sr-only' }, 'Office'));
    const td = h('td', { className: day === now ? 'now' : '' }, content);
    if (member.id === me) td.dataset.day = day;
    return td;
  };
  const showGrid = (days, now) => {
    const inOffice = (day) => team.filter((m) => statusOn(m, day) === 'office').length;
    // Your own row comes first.
    const rows = [...team].sort((a, b) => (b.id === me) - (a.id === me));
    grid.replaceChildren(h('table', { className: 'team' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Name'), ...days.map((day) => h('th', { className: day === now ? 'now' : '' },
        day === now ? 'Today' : format(day, { weekday: 'short' }), h('small', {}, format(day, { day: 'numeric', month: 'short' })))))),
      h('tbody', {}, ...rows.map((m) => h('tr', { className: m.id === me ? 'me' : '' },
        h('th', { scope: 'row' }, person(m, now, m.id === me ? 'You' : '')), ...days.map((day) => cell(m, day, now))))),
      h('tfoot', {}, h('tr', {}, h('th', { scope: 'row' }, 'In the office'),
        ...days.map((day) => h('td', { className: day === now ? 'now' : '' }, `${inOffice(day)}/${team.length}`))))));
  };

  const load = async () => {
    const now = toIso(new Date());
    const first = addDays(mondayOf(now), offset * 7);
    const last = addDays(first, WEEKS * 7 - 1);
    const from = first < now ? first : now;
    const horizon = addDays(now, 22); // far enough to say until when someone is away
    team = await api.get(`list?from=${from}&to=${last > horizon ? last : horizon}`);
    team.sort((a, b) => compareNames(a.name, b.name));
    const key = JSON.stringify([now, first, me, team]);
    if (key === shown) return; // keeps the focus where it is
    shown = key;
    if (!team.some((m) => m.id === me)) me = '';
    identity.replaceChildren(h('option', { value: '' }, 'Select your name'), ...team.map((m) => h('option', { value: m.id, selected: m.id === me }, m.name)));
    planForm.hidden = removeButton.hidden = !me;
    tip.textContent = me ? 'Click a day in your row to change it: Office, WFH, Leave.' : 'Select your name to plan your days.';
    range.textContent = `${format(first, { day: 'numeric', month: 'short' })} to ${format(addDays(first, WEEKS * 7 - 3), { day: 'numeric', month: 'short', year: 'numeric' })}`;
    showToday(now);
    showGrid(Array.from({ length: WEEKS * 7 }, (_, i) => addDays(first, i)).filter((d) => !isWeekend(d)), now);
  };
  const move = (weeks) => () => {
    offset = weeks ? offset + weeks : 0;
    updates.now();
  };

  // ---------- who am I, planning, members
  identity.onchange = () => {
    me = identity.value;
    localStorage.setItem(ME, me);
    message.textContent = '';
    updates.now();
  };
  const tip = h('p', { className: 'muted' });
  const status = h('select', { required: true }, h('option', { value: 'leave' }, 'Leave'), h('option', { value: 'wfh' }, 'WFH'), h('option', { value: 'office' }, 'Office'));
  const from = h('input', { type: 'date', required: true, value: toIso(new Date()) });
  const to = h('input', { type: 'date', required: true, value: toIso(new Date()) });
  from.onchange = () => { if (to.value < from.value) to.value = from.value; };
  const planForm = h('form', { className: 'plan with-button', hidden: true }, h('h3', {}, 'Plan several days'),
    h('div', { className: 'fields' }, labeled('Status', status), labeled('First day', from), labeled('Last day', to),
      h('button', {}, 'Save')));
  planForm.onsubmit = (event) => {
    event.preventDefault();
    act('plan', { id: me, from: from.value, to: to.value, status: status.value },
      ({ count }) => `Saved ${LABELS[status.value]} for ${count} working ${count === 1 ? 'day' : 'days'}. Weekends are skipped.`);
  };
  const name = h('input', { required: true, maxLength: 60, autocomplete: 'off' });
  const addForm = h('form', { className: 'fields with-button' }, labeled('New member', name), h('button', { className: 'plain' }, 'Add'));
  addForm.onsubmit = async (event) => {
    event.preventDefault();
    if (await act('add', { name: name.value }, `Added ${name.value.trim()}.`)) name.value = '';
  };
  const removeButton = h('button', { type: 'button', className: 'plain', hidden: true }, 'Remove me from the list');
  removeButton.onclick = () => {
    const member = team.find((m) => m.id === me);
    if (confirm(`Remove ${member.name} and all their planned days?`)) act('remove', { id: me }, `Removed ${member.name}.`);
  };

  el.append(
    h('div', { className: 'team-head' }, today, labeled('I am', identity)),
    h('div', { className: 'week-bar' }, range,
      h('div', { className: 'choices' },
        h('button', { type: 'button', className: 'plain small', onclick: move(-1) }, 'Previous week'),
        h('button', { type: 'button', className: 'plain small', onclick: move(0) }, 'This week'),
        h('button', { type: 'button', className: 'plain small', onclick: move(1) }, 'Next week'))),
    tip, grid, message, planForm,
    h('details', {}, h('summary', {}, 'Manage the list'), addForm, removeButton));

  const updates = poll(load, () => 30_000, (err) => { message.textContent = err.message; });
  api.onShow(updates.now);
}
