import { existsSync, readFileSync } from 'node:fs';

const read = (name) => JSON.parse(readFileSync(new URL(`../../config/${name}`, import.meta.url), 'utf8'));

export const loadSampleConfig = () => read('config.sample.json');

// config.local.json (not committed) overrides each top-level key of config.sample.json.
const loadLocal = () =>
  (existsSync(new URL('../../config/config.local.json', import.meta.url)) ? read('config.local.json') : {});

export const loadConfig = () => ({ ...loadSampleConfig(), ...loadLocal() });

// For trial runs: only the contact details come from the local config, so no real system is used.
export const loadTrialConfig = () => {
  const sample = loadSampleConfig();
  return { ...sample, contact: loadLocal().contact ?? sample.contact };
};
