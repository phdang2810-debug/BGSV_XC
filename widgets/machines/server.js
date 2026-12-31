import { randomUUID } from 'node:crypto';
import { HttpError } from '../../server/errors.js';
import { createStore } from '../../server/store.js';

export default function create({ config }) {
  const newMachine = ({ name, address, type }) => ({
    id: randomUUID(), name, address, type, usedBy: null, note: '', since: null,
  });
  const store = createStore(config.dataDir, 'machines.json', () => config.machines.seed.map(newMachine));
  const machines = store.data;
  const save = () => {
    store.save();
    return machines;
  };
  const find = (id) => {
    const machine = machines.find((m) => m.id === id);
    if (!machine) throw new HttpError(404, 'This machine is no longer in the list');
    return machine;
  };

  return {
    title: 'Machines',
    description: 'See who is using which machine, and reserve or return one.',
    routes: {
      'GET /list': () => machines,
      'POST /add': ({ body }) => {
        const name = text(body.name, 'a machine name');
        if (machines.some((m) => m.name === name)) throw new HttpError(409, 'This machine name already exists');
        machines.push(newMachine({
          name, address: text(body.address, 'an address'), type: text(body.type, 'a machine type'),
        }));
        return save();
      },
      'POST /remove': ({ body }) => {
        const machine = find(body.id);
        if (machine.usedBy) throw new HttpError(409, `This machine is in use by ${machine.usedBy}`);
        machines.splice(machines.indexOf(machine), 1);
        return save();
      },
      'POST /reserve': ({ body }) => {
        const machine = find(body.id);
        if (machine.usedBy) throw new HttpError(409, `This machine is in use by ${machine.usedBy}`);
        const usedBy = text(body.user, 'your name');
        const note = String(body.note ?? '').trim().slice(0, 200);
        Object.assign(machine, { usedBy, note, since: new Date().toISOString() });
        return save();
      },
      'POST /release': ({ body }) => {
        Object.assign(find(body.id), { usedBy: null, note: '', since: null });
        return save();
      },
    },
  };
}

function text(value, label) {
  const result = typeof value === 'string' ? value.trim() : '';
  if (!result || result.length > 100) throw new HttpError(400, `Enter ${label} (100 characters at most)`);
  return result;
}
