// Collects the static files for Firebase Hosting in dist/.
import { cp, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
await rm(dist, { recursive: true, force: true });
await cp(path.join(root, 'client'), path.join(dist, 'client'), { recursive: true });
await cp(path.join(root, 'shared'), path.join(dist, 'shared'), { recursive: true });
await cp(path.join(root, 'client/index.html'), path.join(dist, 'index.html'));
await writeFile(path.join(dist, 'client/env.js'), "export const BACKEND = 'firebase';\n");
console.log('Built dist/');
