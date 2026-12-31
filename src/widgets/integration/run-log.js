import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { HttpError } from '../../server/errors.js';

const RESULT = 'Result: ';

// Every run writes a log file to data/logs for later review.
export function createRunLogs(dataDir) {
  const dir = join(dataDir, 'logs');
  const names = () => (existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith('.log')).sort().reverse() : []);
  return {
    start(ticket, kind) {
      mkdirSync(dir, { recursive: true });
      const file = join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}_${ticket}_${kind}.log`);
      const write = (text) => appendFileSync(file, `${new Date().toISOString()} ${text}\n`);
      return { write, finish: (status) => write(RESULT + status) };
    },
    list: () => names().slice(0, 20).map((name) => {
      const [time, ticket, kind] = name.slice(0, -4).split('_');
      const last = readFileSync(join(dir, name), 'utf8').trimEnd().split('\n').at(-1);
      const status = last.includes(` ${RESULT}`) ? last.split(RESULT).at(-1) : 'unfinished';
      return { name, ticket, kind, status, startedAt: time.replace(/T(\d+)-(\d+)-(\d+)-(\d+)Z/, 'T$1:$2:$3.$4Z') };
    }),
    read(name) {
      if (!names().includes(name)) throw new HttpError(404, 'Log not found');
      return readFileSync(join(dir, name), 'utf8');
    },
  };
}
