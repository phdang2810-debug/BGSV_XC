import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// One JSON file in the data folder. initial() creates the content when the file does not exist yet.
export function createStore(dataDir, name, initial) {
  const file = join(dataDir, name);
  const data = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : initial();
  return {
    data,
    save() {
      mkdirSync(dataDir, { recursive: true });
      // Rename so that a crash halfway never leaves a broken file.
      writeFileSync(`${file}.tmp`, JSON.stringify(data, null, 2));
      renameSync(`${file}.tmp`, file);
    },
  };
}
