// HTTP: serves the game and stores replays. Online play will add a WebSocket
// endpoint here, running shared/session.js as the referee.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { REPLAY_ID, verifyReplay } from '../shared/replay.js';
import { rulesFor } from '../shared/versions.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml',
};
const MAX_BODY = 1_000_000;

export function createApp(store) {
  return http.createServer((req, res) => {
    handle(req, res, store).catch((error) => {
      console.error(error);
      if (!res.headersSent) json(res, 500, { error: 'Something broke on the server' });
      else res.end();
    });
  });
}

async function handle(req, res, store) {
  const { pathname } = new URL(req.url, 'http://localhost');
  const get = req.method === 'GET' || req.method === 'HEAD';

  const id = pathname.match(/^\/api\/replays\/([^/]+)$/)?.[1];
  if (id && req.method === 'PUT') {
    if (!REPLAY_ID.test(id)) return json(res, 400, { error: 'Bad replay id' });
    const body = await readBody(req);
    if (body === null) return json(res, 413, { error: 'Replay too large' });
    let replay;
    try {
      const raw = JSON.parse(body);
      replay = verifyReplay(raw, await rulesFor(raw?.simVersion) ?? undefined);
    } catch (error) {
      return json(res, 422, { error: error.message });
    }
    return await store.save(id, replay) ? json(res, 201, { id }) : json(res, 409, { error: 'Already saved' });
  }
  if (pathname === '/api/replays' && get) return json(res, 200, await store.recent());
  if (id && get) {
    const replay = await store.load(id);
    return replay ? json(res, 200, replay) : json(res, 404, { error: 'No such replay' });
  }
  if (pathname.startsWith('/api/')) return json(res, 404, { error: 'Not found' });
  if (!get) return json(res, 405, { error: 'Method not allowed' });

  // Only client/ and shared/ are ever readable from outside.
  if (pathname === '/' || pathname.startsWith('/r/')) return file(res, 'client/index.html');
  if (/^\/(client|shared)\/[\w-]+\.\w+$/.test(pathname)) return file(res, pathname.slice(1));
  return json(res, 404, { error: 'Not found' });
}

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size <= MAX_BODY) chunks.push(chunk);
  }
  return size > MAX_BODY ? null : Buffer.concat(chunks).toString('utf8');
}

async function file(res, relative) {
  let content;
  try {
    content = await readFile(path.join(ROOT, relative));
  } catch {
    return json(res, 404, { error: 'Not found' });
  }
  res.writeHead(200, {
    'Content-Type': TYPES[path.extname(relative)] ?? 'application/octet-stream',
    'Cache-Control': 'no-cache',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(content);
}

function json(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(data));
}
