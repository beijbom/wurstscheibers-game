// Browser storage that never throws: it can be full, or blocked altogether.
export function loadText(key) {
  try { return localStorage.getItem(key); } catch { return null; }
}

/** False if it could not be stored. */
export function saveText(key, text) {
  try { localStorage.setItem(key, text); return true; } catch { return false; }
}

export function loadJson(key, fallback) {
  try { return JSON.parse(loadText(key)) ?? fallback; } catch { return fallback; }
}

export const saveJson = (key, value) => saveText(key, JSON.stringify(value));
