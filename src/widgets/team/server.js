import { randomUUID } from 'node:crypto';
import { HttpError } from '../../server/errors.js';
import { createStore } from '../../server/store.js';

// Without an entry for a day, a person is in the office.
const AWAY = ['wfh', 'leave'];
const MAX_DAYS = 100;
const DAY_MS = 24 * 3600_000;

export default function create({ config }) {
  // members: [{ id, name }]. days: { "2026-12-30": { <member id>: "wfh" | "leave" } }.
  const store = createStore(config.dataDir, 'team.json', () => ({
    members: (config.team?.seed ?? []).map((name) => ({ id: randomUUID(), name })), days: {},
  }));
  const { members, days } = store.data;

  const find = (id) => {
    const member = members.find((m) => m.id === id);
    if (!member) throw new HttpError(404, 'This person is no longer in the list');
    return member;
  };

  return {
    title: 'INT Team',
    description: 'See who is in the office, and plan your leave and WFH days.',
    routes: {
      // Everyone, with their days from "from" up to and including "to".
      'GET /list': ({ query }) => {
        const dates = listDates(query.get('from'), query.get('to'));
        return members.map((m) => ({
          ...m,
          days: Object.fromEntries(dates.filter((d) => days[d]?.[m.id]).map((d) => [d, days[d][m.id]])),
        }));
      },
      // status: "wfh", "leave" or "office". Weekends inside a longer period are skipped.
      'POST /plan': ({ body }) => {
        const { id } = find(body.id);
        if (![...AWAY, 'office'].includes(body.status)) throw new HttpError(400, 'Select a status');
        const dates = listDates(body.from, body.to);
        const workdays = dates.filter((d) => ![0, 6].includes(new Date(d).getUTCDay()));
        if (!workdays.length) throw new HttpError(400, 'This period has no working days', 'from');
        for (const date of workdays) {
          days[date] = { ...days[date], [id]: body.status };
          if (body.status === 'office') delete days[date][id];
          if (!Object.keys(days[date]).length) delete days[date];
        }
        store.save();
        return { count: workdays.length };
      },
      'POST /add': ({ body }) => {
        const name = String(body.name ?? '').normalize('NFC').replace(/\s+/g, ' ').trim();
        if (!name || name.length > 60) throw new HttpError(400, 'Enter a name (60 characters at most)');
        if (members.some((m) => m.name.toLowerCase() === name.toLowerCase())) throw new HttpError(409, `${name} is already in the list`);
        const member = { id: randomUUID(), name };
        members.push(member);
        store.save();
        return member;
      },
      'POST /remove': ({ body }) => {
        const member = find(body.id);
        members.splice(members.indexOf(member), 1);
        for (const date of Object.keys(days)) {
          delete days[date][member.id];
          if (!Object.keys(days[date]).length) delete days[date];
        }
        store.save();
        return { ok: true };
      },
    },
  };
}

// Calendar dates without a time zone: the page decides which day is today.
function listDates(from, to) {
  const [start, end] = [from, to].map((value, i) => {
    const time = /^\d{4}-\d\d-\d\d$/.test(value ?? '') ? Date.parse(value) : NaN;
    if (Number.isNaN(time) || new Date(time).toISOString().slice(0, 10) !== value) throw new HttpError(400, 'Enter a valid date', i ? 'to' : 'from');
    return time;
  });
  if (end < start) throw new HttpError(400, 'The last day must not be before the first day', 'to');
  const count = Math.round((end - start) / DAY_MS) + 1;
  if (count > MAX_DAYS) throw new HttpError(400, `Select ${MAX_DAYS} days at most`, 'to');
  return Array.from({ length: count }, (_, i) => new Date(start + i * DAY_MS).toISOString().slice(0, 10));
}
