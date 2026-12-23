// Talks to the replay server. Games that can't be uploaded wait in this
// browser and are sent the next time the page loads.
const PENDING = 'wurst.pending';

const readPending = () => {
  try { return JSON.parse(localStorage.getItem(PENDING)) ?? []; } catch { return []; }
};
const writePending = (list) => {
  try { localStorage.setItem(PENDING, JSON.stringify(list)); return true; } catch { return false; }
};
export const saveForLater = (replay) => writePending([...readPending(), replay].slice(-50));

async function upload(replay) {
  const res = await fetch('/api/replays', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(replay),
  });
  if (res.ok) return (await res.json()).id;
  const error = new Error((await res.json().catch(() => ({}))).error ?? `Server said ${res.status}`);
  error.rejected = res.status === 422 || res.status === 413; // retrying won't help
  throw error;
}

export async function saveReplay(replay) {
  try {
    return await upload(replay);
  } catch (error) {
    if (!error.rejected) error.queued = saveForLater(replay);
    throw error;
  }
}

export async function sendPending() {
  const waiting = readPending();
  if (!waiting.length) return;
  writePending([]);
  for (const replay of waiting) await saveReplay(replay).catch((e) => console.warn(e.message));
}

export async function loadReplay(id) {
  const res = await fetch(`/api/replays/${encodeURIComponent(id)}`);
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Server said ${res.status}`);
  return res.json();
}

export async function recentReplays() {
  const res = await fetch('/api/replays');
  if (!res.ok) throw new Error(`Server said ${res.status}`);
  return res.json();
}
