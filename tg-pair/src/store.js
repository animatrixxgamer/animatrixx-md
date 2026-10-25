import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Small JSON-backed registry.
 *
 * Keyed by phone number, because that is the stable identity for a WhatsApp
 * session: `2347045257764 -> { jid, chatId, pairedAt, status }`.
 *
 * Writes are serialised through a promise chain so two updates arriving in
 * the same tick cannot interleave and lose data.
 */
export function createRegistry(file) {
  let data = { sessions: {} };
  let loaded = false;
  let writing = Promise.resolve();

  async function ensureLoaded() {
    if (loaded) return;
    try {
      const raw = JSON.parse(await fs.readFile(file, 'utf8'));
      if (raw && typeof raw === 'object' && typeof raw.sessions === 'object') {
        data = raw;
      }
    } catch {
      // First run, or corrupt file: start empty rather than crash the bot.
      data = { sessions: {} };
    }
    loaded = true;
  }

  function flush() {
    writing = writing
      .then(async () => {
        await fs.mkdir(path.dirname(file), { recursive: true });
        await fs.writeFile(file, JSON.stringify(data, null, 2));
      })
      .catch((err) => console.error('[registry] write failed:', err.message));
    return writing;
  }

  return {
    async get(number) {
      await ensureLoaded();
      return data.sessions[number] ?? null;
    },

    async all() {
      await ensureLoaded();
      return { ...data.sessions };
    },

    async put(number, entry) {
      await ensureLoaded();
      data.sessions[number] = { ...data.sessions[number], ...entry, updatedAt: new Date().toISOString() };
      await flush();
      return data.sessions[number];
    },

    async remove(number) {
      await ensureLoaded();
      delete data.sessions[number];
      await flush();
    },

    async count() {
      await ensureLoaded();
      return Object.keys(data.sessions).length;
    },

    /** Every chat id that should be notified about a session's lifecycle. */
    async chatsFor(number) {
      await ensureLoaded();
      const entry = data.sessions[number];
      return entry?.chatId ? [entry.chatId] : [];
    },

    /** Wait for any pending write to finish — used by tests and shutdown. */
    async flush() {
      await ensureLoaded();
      await writing;
    },
  };
}

/**
 * Normalise anything a human types into a WhatsApp pairing number:
 * digits only, country code first, no `+`, spaces or dashes.
 *
 *   '+234 704 525 7764' -> '2347045257764'
 */
export function normalizeNumber(input) {
  const digits = String(input ?? '').replace(/\D/g, '');
  if (digits.length < 7 || digits.length > 15) return null;
  if (digits.startsWith('00')) return digits.slice(2); // 00234... international form
  return digits;
}
