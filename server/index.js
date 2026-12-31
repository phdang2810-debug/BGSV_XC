import './env.js';
import { createApp } from './app.js';
import { loadConfig } from './config.js';

const config = loadConfig();
const app = await createApp(config, process.env);
app.listen(config.port, config.host, () => console.log(`Open http://${config.host}:${config.port}`));
