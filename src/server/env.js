import { existsSync } from 'node:fs';

// Reads .env when it exists. Variables that are already set win.
const file = new URL('../../.env', import.meta.url);
if (existsSync(file)) process.loadEnvFile(file);
