import fs from 'node:fs/promises';
import path from 'node:path';

import makeWASocket, {
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  DisconnectReason,
  Browsers,
} from '@whiskeysockets/baileys';
import pino from 'pino';

import { normalizeNumber } from './store.js';

const logger = pino({ level: 'silent' });

/**
 * One WhatsApp socket per phone number.
 *
 * This is the whole trick behind "get a pairing code from Telegram":
 *
 *   1. we open a Baileys socket for a directory that has no credentials yet
 *   2. WhatsApp emits a `qr` event once the socket is ready to pair
 *   3. instead of showing that QR, we call `requestPairingCode(number)`
 *   4. WhatsApp returns an 8-character code, we send it to the user's chat
 *   5. they type the code on their phone, the socket becomes registered,
 *      and we notify them
 *
 * The socket then stays up so their session survives.
 */
export class SessionManager {
  /**
   * @param {object} opts
   * @param {string} opts.sessionsDir   root folder, one subdir per number
   * @param {object} opts.registry      from createRegistry()
   * @param {(event: object) => void} opts.onEvent  status callback
   */
  constructor({ sessionsDir, registry, onEvent = () => {}, maxSessions = 25 }) {
    this.sessionsDir = sessionsDir;
    this.registry = registry;
    this.onEvent = onEvent;
    this.maxSessions = maxSessions;
    /** @type {Map<string, {sock: any, chatId: string|null, status: string, code: string|null, requested: boolean, closing: boolean}>} */
    this.sessions = new Map();
  }

  dirFor(number) {
    return path.join(this.sessionsDir, number);
  }

  status(number) {
    const s = this.sessions.get(number);
    return s ? { status: s.status, code: s.code, chatId: s.chatId } : null;
  }

  count() {
    return this.sessions.size;
  }

  /** Numbers currently held in memory. */
  list() {
    return [...this.sessions.keys()];
  }

  /**
   * Start (or resume) the session for a number and emit a pairing code.
   * @returns {Promise<{ok: boolean, code?: string, reason?: string, alreadyPaired?: boolean}>}
   */
  async pair(number, chatId) {
    const normalized = normalizeNumber(number);
    if (!normalized) return { ok: false, reason: 'That is not a valid phone number. Use country code + number, e.g. 2347045257764' };

    const existing = this.sessions.get(normalized);
    if (existing) {
      if (existing.status === 'paired') {
        return { ok: true, alreadyPaired: true, reason: 'That number is already linked.' };
      }
      if (existing.code) {
        // Re-send the code we already have instead of burning a new request.
        return { ok: true, code: existing.code, reason: 'Here is your code again.' };
      }
      return { ok: false, reason: 'A pairing is already in progress for that number. Wait for the code.' };
    }

    if (this.sessions.size >= this.maxSessions) {
      return { ok: false, reason: 'Too many live sessions right now. Try again later.' };
    }

    const entry = await this.registry.get(normalized);
    const alreadyRegistered = await this.#hasCredentials(normalized);

    const record = {
      sock: null,
      chatId: entry?.chatId ?? chatId ?? null,
      status: alreadyRegistered ? 'resuming' : 'waiting',
      code: null,
      requested: false,
      closing: false,
      retries: 0,
    };
    this.sessions.set(normalized, record);

    try {
      record.sock = await this.#createSocket(normalized, record);
    } catch (err) {
      this.sessions.delete(normalized);
      return { ok: false, reason: `Could not start a session: ${err.message}` };
    }

    await this.registry.put(normalized, {
      chatId: record.chatId,
      status: record.status,
    });

    if (alreadyRegistered) {
      return { ok: true, alreadyPaired: true, reason: 'Resuming the existing session…' };
    }

    return { ok: true, reason: 'Ask me for the code in a moment…' };
  }

  /** Tear a session down and delete its credentials. */
  async logout(number) {
    const normalized = normalizeNumber(number);
    if (!normalized) return { ok: false, reason: 'Not a valid number.' };

    const record = this.sessions.get(normalized);
    if (record) {
      record.closing = true;
      try {
        await record.sock?.logout?.();
      } catch {
        // Already logged out or socket half-dead; deleting the files is enough.
      }
      this.sessions.delete(normalized);
    }

    await this.registry.remove(normalized);
    await fs.rm(this.dirFor(normalized), { recursive: true, force: true });
    return { ok: true };
  }

  /** Bring every previously paired session back up after a restart. */
  async resumeAll() {
    const all = await this.registry.all();
    const numbers = Object.keys(all);
    if (!numbers.length) return { resumed: 0 };

    console.log(`[sessions] resuming ${numbers.length} previously paired session(s)…`);
    let resumed = 0;
    for (const number of numbers) {
      try {
        const result = await this.pair(number, all[number].chatId);
        if (result.ok) resumed++;
      } catch (err) {
        console.error(`[sessions] could not resume ${number}: ${err.message}`);
      }
    }
    return { resumed };
  }

  /** Stop everything cleanly so the process can exit. */
  shutdown() {
    for (const [number, record] of this.sessions) {
      record.closing = true;
      try {
        record.sock?.end?.(undefined);
      } catch {
        /* best effort */
      }
      this.sessions.delete(number);
    }
  }

  // ---------------------------------------------------------------- private

  async #hasCredentials(number) {
    try {
      const raw = JSON.parse(await fs.readFile(path.join(this.dirFor(number), 'creds.json'), 'utf8'));
      return Boolean(raw?.registered);
    } catch {
      return false;
    }
  }

  async #createSocket(number, record) {
    const dir = this.dirFor(number);
    const { state, saveCreds } = await useMultiFileAuthState(dir);
    const { version } = await fetchLatestBaileysVersion();

    const sock = makeWASocket({
      version,
      auth: state,
      logger,
      browser: Browsers.ubuntu('Chrome'),
      markOnlineOnConnect: false,
      syncFullHistory: false,
      generateHighQualityLinkPreview: false,
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', async (update) => {
      const { qr, connection, lastDisconnect } = update;

      // The `qr` event is the readiness signal: the socket is now able to
      // pair. We ask for a code instead of rendering that QR.
      if (qr && !state.creds.registered && !record.requested) {
        record.requested = true;
        try {
          const code = await sock.requestPairingCode(number);
          record.code = code;
          record.status = 'code_issued';
          await this.registry.put(number, { status: record.status, chatId: record.chatId });
          this.onEvent({
            type: 'code',
            number,
            chatId: record.chatId,
            code,
            ttlSeconds: 120,
          });
        } catch (err) {
          record.status = 'error';
          this.onEvent({ type: 'error', number, chatId: record.chatId, message: err.message });
        }
      }

      if (connection === 'open') {
        record.status = 'paired';
        record.code = null;
        const jid = sock.user?.id ?? `${number}@s.whatsapp.net`;
        await this.registry.put(number, {
          status: 'paired',
          jid,
          chatId: record.chatId,
          pairedAt: new Date().toISOString(),
        });
        this.onEvent({ type: 'paired', number, chatId: record.chatId, jid });
      }

      if (connection === 'close') {
        if (record.closing) return;

        const code =
          lastDisconnect?.error?.output?.statusCode ??
          lastDisconnect?.error?.statusCode;

        const fatal = code === DisconnectReason.loggedOut || code === 401 || code === 440;

        if (fatal) {
          record.status = 'logged_out';
          this.sessions.delete(number);
          await this.registry.remove(number);
          this.onEvent({
            type: 'logged_out',
            number,
            chatId: record.chatId,
            message: 'That number was unlinked from WhatsApp. Pair again to reconnect.',
          });
          return;
        }

        // Transient drop: reconnect with a small backoff.
        record.retries += 1;
        if (record.retries > 8) {
          this.sessions.delete(number);
          this.onEvent({
            type: 'error',
            number,
            chatId: record.chatId,
            message: 'Could not reconnect after 8 attempts.',
          });
          return;
        }
        const delay = Math.min(30_000, 1000 * 2 ** (record.retries - 1));
        console.warn(`[sessions] ${number} dropped (code ${code ?? '?'}), retry ${record.retries} in ${delay}ms`);
        setTimeout(() => {
          if (record.closing) return;
          this.#createSocket(number, record)
            .then((s) => { record.sock = s; })
            .catch((err) => console.error(`[sessions] reconnect failed for ${number}: ${err.message}`));
        }, delay);
      }
    });

    sock.ev.on('error', (err) => {
      console.error(`[sessions] socket error for ${number}:`, err?.message ?? err);
    });

    return sock;
  }
}
