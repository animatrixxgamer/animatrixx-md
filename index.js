import fs from 'node:fs/promises';
import makeWASocket, {
  useMultiFileAuthState,
  fetchLatestBaileysVersion,
  DisconnectReason,
  Browsers,
} from '@whiskeysockets/baileys';
import { Boom } from '@hapi/boom';
import pino from 'pino';
import qrcode from 'qrcode-terminal';

import config from './config.js';
import { createStore } from './src/lib/store.js';
import {
  createMessageHandler,
  createParticipantHandler,
  printBanner,
} from './src/handlers/messages.js';
import { attachGuard } from './src/lib/guard.js';
import { startScheduler } from './src/lib/schedule.js';
import { loadCommands } from './src/commands/index.js';
import {
  runtime,
  setSock,
  setQr,
  setConnected,
  setDisconnected,
  setPairing,
} from './src/lib/runtime.js';
import { startPanel } from './src/web/server.js';

/**
 * `--pair 2347045257764` or `PAIR_NUMBER=2347045257764 npm start`
 * requests a pairing code instead of showing a QR.
 */
const argv = process.argv.slice(2);
const flagIndex = argv.indexOf('--pair');
const PAIR_NUMBER =
  (flagIndex !== -1 ? argv[flagIndex + 1] : process.env.PAIR_NUMBER)?.replace(/\D/g, '') ||
  null;

/**
 * Guards recovery from an incomplete pairing: once we've wiped a half-written
 * ./auth we must never do it again, or a persistent 401 would loop forever.
 * Declared at module scope because `startBot()` recurses on reconnect.
 */
let wiped = false;

/**
 * Follow the configured channel.
 *
 * WhatsApp Channels are called "newsletters" inside the protocol. A channel
 * URL gives us the *invite code*, not the channel JID, so we resolve it
 * through `newsletterMetadata` first and then follow the real id.
 */
async function followChannel(sock) {
  if (!config.channel.autoFollow) return;
  try {
    const meta = await sock.newsletterMetadata('invite', config.channel.invite);
    if (!meta?.id) throw new Error('could not resolve channel id');
    if (meta.followed) {
      console.log(`[channel] already following ${meta.name ?? config.channel.name}`);
      return;
    }
    await sock.newsletterFollow(meta.id);
    console.log(`[channel] ✔ followed ${meta.name ?? config.channel.name}`);
  } catch (err) {
    // Never let a cosmetic feature kill the bot.
    console.warn(`[channel] follow failed: ${err.message}`);
  }
}

async function startBot() {
  loadCommands();

  const { state, saveCreds } = await useMultiFileAuthState(config.session.dir);
  const { version, isLatest } = await fetchLatestBaileysVersion();
  const startedAt = Date.now();

  const sock = makeWASocket({
    version,
    auth: state,
    logger: pino({ level: 'silent' }),
    browser: Browsers.ubuntu('Chrome'),
    markOnlineOnConnect: config.presence.markOnline,
    // Full history sync on every login is slow and mostly useless for a bot.
    syncFullHistory: false,
    generateHighQualityLinkPreview: false,
    shouldIgnoreJid: (jid) => /@newsletter$/.test(jid),
  });

  let pairingRequested = false;

  // Everything outside this function looks the socket up on `runtime`.
  setSock(sock);
  runtime.restart = () => startBot();
  runtime.logout = async () => {
    await fs.rm(config.session.dir, { recursive: true, force: true }).catch(() => {});
    setTimeout(() => startBot(), 600);
  };

  sock.ev.on('creds.update', saveCreds);

  sock.ev.on('connection.update', async (update) => {
    const { connection, lastDisconnect, qr } = update;

    if (qr) setQr(qr);

    // --- pairing-code login -------------------------------------------
    // The `qr` event is the signal that the socket is ready to pair. In
    // code mode we ask for a code instead of showing that QR.
    if (qr && !state.creds.registered && PAIR_NUMBER && !pairingRequested) {
      pairingRequested = true;
      try {
        const code = await sock.requestPairingCode(PAIR_NUMBER);
        setPairing(code, PAIR_NUMBER);
        printBanner({ registered: false, pairingCode: code, isLatest, version });
      } catch (err) {
        console.error(`[pairing] failed: ${err.message} — falling back to QR`);
      }
    } else if (qr && !state.creds.registered && !pairingRequested) {
      pairingRequested = true;
      printBanner({ registered: false, isLatest, version });
      qrcode.generate(qr, { small: true });
    }

    if (connection === 'open') {
      setConnected(sock.user);
      printBanner({ registered: true, isLatest, version });
      console.log(`  ✅ connected as ${sock.user?.id ?? 'unknown'}\n`);
      await followChannel(sock);
    }

    if (connection === 'close') {
      setDisconnected();
      // Boom wraps the WebSocket close error; the status code tells us
      // whether reconnecting would even help.
      const code = lastDisconnect?.error instanceof Boom
        ? lastDisconnect.error.output?.statusCode
        : undefined;

      const fatal = code === DisconnectReason.loggedOut || code === 401 || code === 440;

      if (fatal) {
        // Two very different situations share this status code:
        //
        //  • pairing was started but never finished (you asked for a code,
        //    then killed the process). The creds on disk are worthless, so
        //    throw them away and show a fresh QR/code instead of dying.
        //  • a genuinely linked session was revoked from your phone.
        //    Then the user has to decide — tell them, don't guess.
        if (!state.creds.registered && !wiped) {
          wiped = true;
          console.warn('\n[connection] incomplete pairing — clearing ./auth and starting over.');
          await fs.rm(config.session.dir, { recursive: true, force: true }).catch(() => {});
          setTimeout(() => startBot().catch((e) => {
            console.error('[connection] restart failed:', e.message);
            process.exit(1);
          }), 800);
          return;
        }

        console.error('\n[connection] logged out — the linked session was revoked.');
        console.error('  Delete ./auth and pair again (or re-link from your phone).\n');
        process.exit(1);
      }

      const wait = Math.min(5000, 1000 + (code ?? 0));
      console.warn(`[connection] closed (code ${code ?? '?'}), reconnecting in ${wait}ms…`);
      setTimeout(() => startBot().catch((e) => {
        console.error('[connection] reconnect failed:', e.message);
        process.exit(1);
      }), wait);
    }
  });

  // The guard listens first: it caches every message (needed for antidelete
  // and view-once capture) before the command pipeline ever runs.
  attachGuard({ sock, store });
  // Reminders are persisted, so this just resumes the queue after a reconnect.
  startScheduler({ sock, store });

  sock.ev.on('messages.upsert', createMessageHandler({ sock, store, startedAt }));
  sock.ev.on('group-participants.update', createParticipantHandler({ sock, store }));

  sock.ev.on('error', (err) => console.error('[socket]', err?.message ?? err));

  return sock;
}

/**
 * One store for the whole process: the panel and the bot must see the same
 * data, so it is created here and handed to both.
 */
const store = createStore(config.session.state);
runtime.store = store;

console.log('\n⚡ starting ANIMATRIXX-MD…');

// The panel comes up first, so pairing can happen in a browser instead of the
// terminal. A failure here must never stop the bot from connecting.
if (config.panel.enabled) {
  startPanel({ store, port: config.panel.port, host: config.panel.host }).catch((err) => {
    console.error(`[panel] failed to start: ${err.message}`);
  });
}

startBot().catch((err) => {
  console.error('❌ failed to start:', err);
  process.exit(1);
});