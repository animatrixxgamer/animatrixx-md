import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * A tiny JSON file store.
 *
 * Bots need memory: "is antilink on in this group?", "who did I welcome?".
 * Instead of pulling in a database, everything is kept in one JSON file and
 * flushed to disk on change. Good enough for a learning project — swap it for
 * SQLite/Redis if you outgrow it.
 */
export function createStore(file) {
  let data = {};
  let loaded = false;
  let writing = Promise.resolve();

  async function ensureLoaded() {
    if (loaded) return;
    try {
      data = JSON.parse(await fs.readFile(file, 'utf8'));
    } catch {
      data = {};
    }
    loaded = true;
  }

  function flush() {
    // Serialise writes so two rapid changes can't clobber each other.
    writing = writing.then(async () => {
      await fs.mkdir(path.dirname(file), { recursive: true });
      await fs.writeFile(file, JSON.stringify(data, null, 2));
    }).catch((err) => console.error('[store] write failed:', err.message));
    return writing;
  }

  return {
    async get(key, fallback = undefined) {
      await ensureLoaded();
      return key in data ? data[key] : fallback;
    },

    async set(key, value) {
      await ensureLoaded();
      data[key] = value;
      await flush();
      return value;
    },

    async update(key, mutate) {
      await ensureLoaded();
      const next = mutate(data[key]);
      data[key] = next;
      await flush();
      return next;
    },

    async delete(key) {
      await ensureLoaded();
      delete data[key];
      await flush();
    },

    /** Every key starting with `prefix` — used for leaderboards and stats. */
    async keys(prefix = '') {
      await ensureLoaded();
      return Object.keys(data).filter((k) => k.startsWith(prefix));
    },

    /** `{ key: value }` for every key starting with `prefix`. */
    async entries(prefix = '') {
      await ensureLoaded();
      const out = {};
      for (const [k, v] of Object.entries(data)) {
        if (k.startsWith(prefix)) out[k] = v;
      }
      return out;
    },
  };
}
