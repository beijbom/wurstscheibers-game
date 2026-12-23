import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createApp } from './app.js';
import { openStore } from './store.js';

const here = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT ?? 4747);
const host = process.env.HOST ?? '127.0.0.1'; // HOST=0.0.0.0 to allow other machines
const dataDir = process.env.DATA_DIR ?? path.join(here, '..', 'data', 'replays');

createApp(await openStore(dataDir)).listen(port, host, () => {
  console.log(`Wurstscheibers: http://localhost:${port}`);
});
