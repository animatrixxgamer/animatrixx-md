/**
 * PANEL API
 * =========
 * Every route returns JSON. Handlers get `{ params, body, query, auth, ip }`
 * and either return a value (200) or throw `httpError(status, message)`.
 *
 * Auth is enforced centrally in server.js — everything under /api except
 * /api/login and /api/status requires a valid cookie.
 */

import fs from 'node:fs/promises';
import { runtime, bump, logLine, snapshot, saveMetrics } from '../lib/runtime.js';
import config from '../../config.js';
import {
  allCommands,
  loadCommands,
  commandCount,
  commandsByCategory,
} from '../commands/index.js';
import { chatConfig, setChatConfig, listWarns, clearWarns } from '../lib/guard.js';
import { leaderboard, save as saveWallet, wallet } from '../lib/economy.js';
import { listJobs } from '../lib/schedule.js';
import { allActivity } from '../lib/activity.js';
import { normalizeJid, isGroupJid } from '../lib/filters.js';

export function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

/* ------------------------------------------------------------------ */
/* helpers                                                            */
/* ------------------------------------------------------------------ */

/** Accepts `23480…`, `23480…@s.whatsapp.net`, a group JID, or an @lid. */
function targetJid(input = '') {
  const raw = String(input).trim();
  if (!raw) throw httpError(400, 'a target is required');
  if (raw.includes('@')) {
    const jid = raw.toLowerCase();
    if (/@(s\.whatsapp\.net|g\.us|lid)$/.test(jid)) return jid;
    throw httpError(400, `unsupported JID: ${raw}`);
  }
  const digits = raw.replace(/\D/g, '');
  if (digits.length < 7) throw httpError(400, 'that does not look like a phone number');
  return `${digits}@s.whatsapp.net`;
}

function requireSocket() {
  if (!runtime.sock || !runtime.connected) {
    throw httpError(503, 'the bot is not connected to WhatsApp right now');
  }
  return runtime.sock;
}

/** Group metadata, cached for a minute — it is a network round trip. */
let groupCache = { at: 0, data: {} };
async function groupMap(force = false) {
  const sock = runtime.sock;
  if (!sock?.groupFetchAllParticipating) return groupCache.data;
  if (!force && Date.now() - groupCache.at < 60_000) return groupCache.data;
  try {
    const data = await sock.groupFetchAllParticipating();
    groupCache = { at: Date.now(), data: data ?? {} };
  } catch (err) {
    logLine('warn', `[panel] group list failed: ${err.message}`);
  }
  return groupCache.data;
}

async function sendText(to, text) {
  if (!text || !String(text).trim()) throw httpError(400, 'message text is empty');
  const sock = requireSocket();
  const jid = targetJid(to);
  const res = await sock.sendMessage(jid, { text: String(text) });
  bump('msgsOut');
  return { jid, id: res?.key?.id ?? null };
}

const GUARD_FLAGS = ['antilink', 'antidelete', 'antiviewonce', 'flood', 'autoread'];

/* ------------------------------------------------------------------ */
/* routes                                                             */
/* ------------------------------------------------------------------ */

export function buildApi({ auth }) {
  return [
    /* ----------------------------- auth ---------------------------- */
    {
      method: 'POST',
      path: '/api/login',
      public: true,
      async handler({ body, ip, setCookie }) {
        if (auth.disabled) return { ok: true, authDisabled: true };
        if (auth.locked(ip)) {
          throw httpError(429, 'too many attempts — wait 15 minutes');
        }
        if (!auth.check(body?.password ?? '')) {
          const n = auth.recordFail(ip);
          throw httpError(401, `wrong password (${n}/${8} before lockout)`);
        }
        auth.resetFails(ip);
        setCookie(auth.cookieHeader(auth.issue()));
        logLine('info', `[panel] login from ${ip}`);
        return { ok: true };
      },
    },
    {
      method: 'POST',
      path: '/api/logout',
      async handler({ setCookie }) {
        setCookie(auth.cookieHeader('', { clear: true }));
        return { ok: true };
      },
    },
    {
      method: 'GET',
      path: '/api/me',
      public: true,
      async handler({ req }) {
        return {
          authed: auth.authed(req),
          authDisabled: auth.disabled,
          version: config.bot.version,
          botName: config.bot.name,
        };
      },
    },

    /* ---------------------------- status --------------------------- */
    {
      method: 'GET',
      path: '/api/status',
      public: true,
      async handler({ req }) {
        // Public shape is deliberately thin: no JIDs, no numbers, no config.
        if (!auth.authed(req)) {
          return { ok: true, up: true, uptimeMs: Date.now() - runtime.startedAt };
        }
        return snapshot();
      },
    },

    /* --------------------------- commands -------------------------- */
    {
      method: 'GET',
      path: '/api/commands',
      async handler() {
        const list = allCommands().map((c) => ({
          name: c.name,
          aliases: c.aliases ?? [],
          category: c.category ?? 'main',
          description: c.description ?? '',
          usage: c.usage ?? `${config.bot.prefix}${c.name}`,
          ownerOnly: !!c.ownerOnly,
          adminOnly: !!c.adminOnly,
          groupOnly: !!c.groupOnly,
        }));
        return { total: commandCount(), prefix: config.bot.prefix, commands: list, categories: Object.keys(commandsByCategory()) };
      },
    },
    {
      method: 'POST',
      path: '/api/commands/reload',
      async handler() {
        loadCommands();
        runtime.commands = {
          total: commandCount(),
          categories: Object.fromEntries(
            Object.entries(commandsByCategory()).map(([k, v]) => [k, v.length])
          ),
        };
        logLine('info', `[panel] command registry reloaded (${commandCount()} commands)`);
        return { ok: true, total: commandCount() };
      },
    },

    /* ----------------------------- chats --------------------------- */
    {
      method: 'GET',
      path: '/api/chats',
      async handler() {
        const groups = await groupMap();
        const configured = Object.keys(await runtime.store.entries('guard:')).map((k) =>
          k.slice('guard:'.length)
        );

        const rows = new Map();
        for (const [jid, meta] of Object.entries(groups)) {
          rows.set(jid, {
            jid,
            name: meta?.subject ?? jid,
            group: true,
            size: meta?.participants?.length ?? 0,
            configured: configured.includes(jid),
          });
        }
        for (const jid of configured) {
          if (rows.has(jid)) continue;
          rows.set(jid, { jid, name: jid, group: isGroupJid(jid), size: 0, configured: true });
        }
        return { chats: [...rows.values()].sort((a, b) => a.name.localeCompare(b.name)) };
      },
    },
    {
      method: 'GET',
      path: '/api/chats/:jid',
      async handler({ params }) {
        const jid = decodeURIComponent(params.jid);
        if (!/@(s\.whatsapp\.net|g\.us|lid)$/.test(jid)) throw httpError(400, 'bad JID');
        const groups = await groupMap();
        return {
          jid,
          name: groups[jid]?.subject ?? jid,
          isGroup: isGroupJid(jid),
          members: groups[jid]?.participants?.length ?? 0,
          guard: await chatConfig(runtime.store, jid),
          flags: GUARD_FLAGS,
          warns: await listWarns(runtime.store, jid),
          filters: (await runtime.store.get(`filter:${jid}`)) ?? [],
          settings: (await runtime.store.get(`settings:${jid}`)) ?? {},
        };
      },
    },
    {
      method: 'POST',
      path: '/api/chats/:jid/guard',
      async handler({ params, body }) {
        const jid = decodeURIComponent(params.jid);
        const patch = {};
        for (const flag of GUARD_FLAGS) {
          if (body?.[flag] !== undefined) patch[flag] = !!body[flag];
        }
        if (!Object.keys(patch).length) throw httpError(400, 'no guard flags supplied');
        const next = await setChatConfig(runtime.store, jid, patch);
        logLine('info', `[panel] guard ${jid} → ${JSON.stringify(patch)}`);
        return { ok: true, guard: next };
      },
    },
    {
      method: 'POST',
      path: '/api/chats/:jid/filters',
      async handler({ params, body }) {
        const jid = decodeURIComponent(params.jid);
        const key = `filter:${jid}`;
        const words = (await runtime.store.get(key)) ?? [];
        const word = String(body?.word ?? '').trim().toLowerCase();
        const action = body?.action ?? 'add';

        if (action === 'clear') {
          await runtime.store.set(key, []);
          return { ok: true, words: [] };
        }
        if (!word) throw httpError(400, 'word is required');

        let next;
        if (action === 'add') {
          next = words.includes(word) ? words : [...words, word];
        } else if (action === 'remove') {
          next = words.filter((w) => w !== word);
        } else {
          throw httpError(400, 'action must be add, remove or clear');
        }
        await runtime.store.set(key, next);
        return { ok: true, words: next };
      },
    },
    {
      method: 'POST',
      path: '/api/chats/:jid/warns/clear',
      async handler({ params, body }) {
        const jid = decodeURIComponent(params.jid);
        if (body?.member) {
          await clearWarns(runtime.store, jid, body.member);
        } else {
          await runtime.store.set(`warns:${jid}`, {});
        }
        return { ok: true, warns: await listWarns(runtime.store, jid) };
      },
    },
    {
      method: 'DELETE',
      path: '/api/chats/:jid',
      async handler({ params }) {
        const jid = decodeURIComponent(params.jid);
        await runtime.store.delete(`guard:${jid}`);
        await runtime.store.delete(`filter:${jid}`);
        await runtime.store.delete(`warns:${jid}`);
        logLine('info', `[panel] reset settings for ${jid}`);
        return { ok: true };
      },
    },

    /* ---------------------------- messages -------------------------- */
    {
      method: 'POST',
      path: '/api/send',
      async handler({ body }) {
        const out = await sendText(body?.to, body?.text);
        logLine('info', `[panel] message sent to ${out.jid}`);
        return { ok: true, ...out };
      },
    },
    {
      method: 'POST',
      path: '/api/broadcast',
      async handler({ body }) {
        const text = String(body?.text ?? '').trim();
        if (!text) throw httpError(400, 'message text is empty');
        const onlyGroups = body?.onlyGroups !== false;
        const limit = Math.min(Number(body?.limit) || 50, 200);
        const delay = Math.max(Number(body?.delay) || 1200, 600);

        const groups = await groupMap(true);
        const targets = Object.entries(groups)
          .filter(([, meta]) => (onlyGroups ? true : true) && meta)
          .slice(0, limit);

        if (!targets.length) throw httpError(400, 'no groups to broadcast to');
        requireSocket();

        const result = { sent: 0, failed: 0, errors: [] };
        for (const [jid] of targets) {
          try {
            await runtime.sock.sendMessage(jid, { text });
            bump('msgsOut');
            result.sent += 1;
          } catch (err) {
            result.failed += 1;
            result.errors.push({ jid, error: err.message });
          }
          await new Promise((r) => setTimeout(r, delay));
        }
        logLine('info', `[panel] broadcast: ${result.sent} sent, ${result.failed} failed`);
        return { ok: true, ...result };
      },
    },

    /* ---------------------------- economy -------------------------- */
    {
      method: 'GET',
      path: '/api/economy',
      async handler() {
        const board = await leaderboard(runtime.store, 25);
        return { currency: config.economy.currency, leaderboard: board };
      },
    },
    {
      method: 'POST',
      path: '/api/economy/:jid',
      async handler({ params, body }) {
        const jid = normalizeJid(decodeURIComponent(params.jid));
        const w = await wallet(runtime.store, jid);
        if (body?.set !== undefined) w.bal = Math.max(0, Math.round(Number(body.set) || 0));
        if (body?.add !== undefined) w.bal = Math.max(0, Math.round(w.bal + Number(body.add)));
        await saveWallet(runtime.store, jid, w);
        return { ok: true, jid, wallet: w };
      },
    },

    /* ----------------------------- logs ---------------------------- */
    {
      method: 'GET',
      path: '/api/logs',
      async handler({ query }) {
        const since = Number(query.since) || 0;
        const limit = Math.min(Number(query.limit) || 300, 400);
        return {
          logs: runtime.logs.filter((l) => l.t > since).slice(-limit),
          now: Date.now(),
        };
      },
    },
    {
      method: 'GET',
      path: '/api/events',
      public: true,
      raw: true,
      async handler({ req, res }) {
        if (!auth.authed(req)) throw httpError(401, 'not signed in');
        res.writeHead(200, {
          'Content-Type': 'text/event-stream',
          'Cache-Control': 'no-cache, no-transform',
          Connection: 'keep-alive',
          'X-Accel-Buffering': 'no',
        });

        let lastLog = Date.now();
        const push = (event, data) => {
          res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
        };
        push('status', snapshot());

        const timer = setInterval(() => {
          push('status', snapshot());
          const fresh = runtime.logs.filter((l) => l.t > lastLog);
          if (fresh.length) {
            lastLog = fresh[fresh.length - 1].t;
            push('logs', fresh);
          }
        }, 3000);

        // Keep proxies from closing an idle stream.
        const ping = setInterval(() => res.write(': ping\n\n'), 20_000);

        const done = () => {
          clearInterval(timer);
          clearInterval(ping);
          res.end();
        };
        req.on('close', done);
        req.on('error', done);

        // Never resolve — the stream owns the connection now.
        await new Promise(() => {});
      },
    },

    /* --------------------------- session --------------------------- */
    {
      method: 'POST',
      path: '/api/pair',
      async handler({ body }) {
        if (runtime.registered) throw httpError(400, 'this session is already linked');
        const sock = runtime.sock;
        if (!sock?.requestPairingCode) throw httpError(503, 'socket is not ready yet — try again');

        const number = String(body?.number ?? '').replace(/\D/g, '');
        if (number.length < 7) throw httpError(400, 'enter the full number with country code');
        if (Date.now() - runtime.pairing.at < 15_000 && runtime.pairing.code) {
          return { ok: true, code: runtime.pairing.code, cached: true };
        }

        const code = await sock.requestPairingCode(number);
        runtime.pairing = { code, number, at: Date.now() };
        logLine('info', `[panel] pairing code requested for +${number}`);
        return { ok: true, code };
      },
    },
    {
      method: 'GET',
      path: '/api/qr',
      async handler() {
        if (runtime.registered) throw httpError(400, 'already linked');
        if (!runtime.qr) throw httpError(404, 'no QR right now — the socket is not waiting for one');
        const QRCode = (await import('qrcode')).default;
        const dataUrl = await QRCode.toDataURL(runtime.qr, { margin: 1, width: 320 });
        return { ok: true, dataUrl, ageMs: Date.now() - runtime.qrAt };
      },
    },
    {
      method: 'POST',
      path: '/api/session/restart',
      async handler() {
        if (!runtime.restart) throw httpError(501, 'restart hook is not wired');
        logLine('warn', '[panel] socket restart requested');
        try {
          runtime.sock?.end?.(undefined);
        } catch {
          /* already dead */
        }
        setTimeout(() => runtime.restart?.(), 400);
        return { ok: true };
      },
    },
    {
      method: 'POST',
      path: '/api/session/logout',
      async handler({ body }) {
        if (String(body?.confirm ?? '') !== 'LOGOUT') {
          throw httpError(400, 'send confirm: "LOGOUT" to unlink this session');
        }
        logLine('warn', '[panel] session unlink requested — credentials will be deleted');
        if (runtime.logout) {
          await runtime.logout();
        } else {
          await fs.rm(config.session.dir, { recursive: true, force: true });
          setTimeout(() => runtime.restart?.(), 400);
        }
        return { ok: true };
      },
    },

    /* --------------------------- settings -------------------------- */
    {
      method: 'GET',
      path: '/api/settings',
      async handler() {
        return {
          mode: config.bot.mode,
          prefix: config.bot.prefix,
          autoReact: config.presence.autoReact,
          autoRead: config.presence.autoRead,
          markOnline: config.presence.markOnline,
          aiModel: config.ai.model,
          aiConfigured: !!config.ai.apiKey,
          owner: `${config.owner.number.slice(0, 4)}••••${config.owner.number.slice(-2)}`,
          version: config.bot.version,
        };
      },
    },
    {
      method: 'POST',
      path: '/api/settings',
      async handler({ body }) {
        const patch = {};
        if (body?.mode !== undefined) {
          if (!['public', 'self', 'group'].includes(body.mode)) throw httpError(400, 'bad mode');
          config.bot.mode = body.mode;
          patch.mode = body.mode;
        }
        if (body?.prefix !== undefined) {
          const p = String(body.prefix);
          if (!p || p.length > 3) throw httpError(400, 'prefix must be 1–3 characters');
          config.bot.prefix = p;
          patch.prefix = p;
        }
        for (const key of ['autoReact', 'autoRead', 'markOnline']) {
          if (body?.[key] !== undefined) {
            config.presence[key] = !!body[key];
            patch[key] = !!body[key];
          }
        }
        const saved = { ...((await runtime.store.get('settings:bot')) ?? {}), ...patch };
        await runtime.store.set('settings:bot', saved);
        logLine('info', `[panel] settings updated: ${JSON.stringify(patch)}`);
        return { ok: true, settings: saved };
      },
    },

    /* --------------------------- analytics -------------------------- */
    {
      method: 'GET',
      path: '/api/analytics',
      async handler() {
        // runtime.history holds finished days; today is still live.
        const days = Object.entries(runtime.history)
          .map(([date, m]) => ({ date, ...m }))
          .sort((a, b) => a.date.localeCompare(b.date))
          .slice(-29);
        days.push({ date: runtime.metrics.date, ...runtime.metrics, today: true });

        const sum = (field) => days.reduce((n, d) => n + (Number(d[field]) || 0), 0);

        const commands = Object.entries(runtime.commandCounts)
          .sort((a, b) => b[1] - a[1])
          .slice(0, 12)
          .map(([name, count]) => ({ name, count }));

        const pending = await listJobs(runtime.store);
        const activity = await allActivity(runtime.store, 7);
        const busiest = Object.entries(activity)
          .map(([jid, a]) => ({ jid, total: a.total, people: a.activeSenders }))
          .sort((a, b) => b.total - a.total)
          .slice(0, 8);

        return {
          days,
          commands,
          totals: {
            msgsIn: sum('msgsIn'),
            msgsOut: sum('msgsOut'),
            commands: sum('commands'),
            guardActions: sum('guardActions'),
            errors: sum('errors'),
          },
          reminders: pending.length,
          busiest,
        };
      },
    },

    /* ---------------------------- backup --------------------------- */
    {
      method: 'GET',
      path: '/api/backup',
      async handler() {
        const data = await runtime.store.entries('');
        saveMetrics();
        return {
          exportedAt: new Date().toISOString(),
          version: config.bot.version,
          metrics: runtime.metrics,
          store: data,
        };
      },
    },
  ];
}
