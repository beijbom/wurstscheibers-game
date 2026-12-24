// Saving and loading replays, on whichever backend this build uses.
// save() resolves once the replay is stored; load() gives null if it's missing;
// recent() gives the latest replays by anyone, newest first. Loaded
// replays carry their id and createdAt.
import { BACKEND } from './env.js';

class SaveError extends Error {
  constructor(message, status) {
    super(message);
    this.rejected = [400, 403, 413, 422].includes(status); // retrying won't help
  }
}

async function reason(res) {
  const body = await res.json().catch(() => null);
  return body?.error?.message ?? body?.error ?? `Server said ${res.status}`;
}

/** 409 means an earlier attempt got through but we never heard back. */
async function checkSaved(res) {
  if (!res.ok && res.status !== 409) throw new SaveError(await reason(res), res.status);
}

const server = {
  async save(id, replay) {
    await checkSaved(await fetch(`/api/replays/${id}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(replay),
    }));
  },
  async load(id) {
    const res = await fetch(`/api/replays/${id}`);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(await reason(res));
    return res.json();
  },
  async recent() {
    const res = await fetch('/api/replays');
    if (!res.ok) throw new Error(await reason(res));
    return res.json();
  },
};

// Firestore's plain HTTP API, so the game needs no SDK. firestore.rules decides
// what is allowed: anyone may add or read replays, nobody can change them.
const FIRESTORE = 'https://firestore.googleapis.com/v1/';
let settings;

async function firebaseSettings() {
  if (!settings) {
    const res = await fetch('/__/firebase/init.json'); // provided by Firebase Hosting
    if (!res.ok) throw new Error('Firebase settings are missing');
    const { projectId, apiKey } = await res.json();
    settings = {
      documents: `projects/${projectId}/databases/(default)/documents`,
      key: `?key=${encodeURIComponent(apiKey)}`,
    };
  }
  return settings;
}

/** The id and time come from Firestore itself, not from what was uploaded. */
const fromDocument = ({ name, fields }) => ({
  ...JSON.parse(fields.data.stringValue), id: name.split('/').pop(), createdAt: fields.createdAt?.timestampValue,
});

const firebase = {
  async save(id, replay) {
    const { documents, key } = await firebaseSettings();
    const write = {
      update: {
        name: `${documents}/replays/${id}`,
        fields: {
          simVersion: { integerValue: String(replay.simVersion) },
          data: { stringValue: JSON.stringify(replay) },
        },
      },
      currentDocument: { exists: false },
      updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }],
    };
    await checkSaved(await fetch(`${FIRESTORE}${documents}:commit${key}`, {
      method: 'POST', body: JSON.stringify({ writes: [write] }),
    }));
  },
  async load(id) {
    const { documents, key } = await firebaseSettings();
    const res = await fetch(`${FIRESTORE}${documents}/replays/${id}${key}`);
    if (res.status === 404) return null;
    if (!res.ok) throw new Error(await reason(res));
    return fromDocument(await res.json());
  },
  async recent() {
    const { documents, key } = await firebaseSettings();
    const query = {
      from: [{ collectionId: 'replays' }],
      orderBy: [{ field: { fieldPath: 'createdAt' }, direction: 'DESCENDING' }],
      limit: 12, // the most firestore.rules allows
    };
    const res = await fetch(`${FIRESTORE}${documents}:runQuery${key}`, {
      method: 'POST', body: JSON.stringify({ structuredQuery: query }),
    });
    if (!res.ok) throw new Error(await reason(res));
    return (await res.json()).flatMap(({ document: found }) => {
      if (!found) return [];
      try {
        return [fromDocument(found)];
      } catch {
        return []; // not one of ours
      }
    });
  },
};

export const { save, load, recent } = BACKEND === 'firebase' ? firebase : server;
