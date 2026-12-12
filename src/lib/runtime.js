/**
 * RUNTIME STATE
 * =============
 * One place that both the WhatsApp bot and the web panel read from.
 *
 * The bot reconnects a lot (network drops, re-pairing, `startBot()` recursion),
 * so the *current* socket can't be captured in a closure and handed around —
 * everything that needs it has to look it up here each time.
 *
 * It also keeps the numbers the dashboard shows: how many messages came in,
 * which commands fired, and the last few hundred log lines. Those live in
 * memory and are flushed to ./data/metrics.json every minute so a restart
 * doesn't wipe today's counters.
 */

import fs from 'node:fs';
import path from 'node:path';

const MAX_LOG = 400;

/** YYYY-MM-DD in the machine's local time — one bucket per day. */
export function todayKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

const blankDay = () => ({
  msgsIn: 0,
  msgsOut: 0,
  commands: 0,
  errors: 0,
  guardActions: 0,
});

export const runtime = {
  /** Live Baileys socket — null while reconnecting. */
  sock: null,
  /** Shared JSON store. */
  store: null,
  /** Process start. */
  startedAt: Date.now(),
  /** When this particular session connected. */
  sessionStartedAt: 0,

  connected: false,
  registered: false,
  /** `{ id, name }` of the linked account once connected. */
  me: null,

  /** Latest pairing QR string (raw, not an image) and when it arrived. */
  qr: null,
  qrAt: 0,
  /** Latest pairing code requested through the panel. */
  pairing: { code: null, number: null, at: 0 },

  /** Hooks wired by index.js so the panel can drive the bot lifecycle. */
  restart: null,
  logout: null,

  /** Today's counters + the last 30 days, newest last. */
  metrics: { date: todayKey(), ...blankDay() },
  history: {},
  commandCounts: {},

  /** Ring buffer of log lines: `{ t, level, msg }`. */
  logs: [],

  /** Populated by the command registry after loadCommands(). */
  commands: { total: 0, categories: {} },
};

/* ------------------------------------------------------------------ */
/* counters                                                           */
/* ------------------------------------------------------------------ */

/** Roll the day over when the clock crosses midnight. */
function checkDay() {
  const key = todayKey();
  if (runtime.metrics.date === key) return;
  runtime.history[runtime.metrics.date] = {
    msgsIn: runtime.metrics.msgsIn,
    msgsOut: runtime.metrics.msgsOut,
    commands: runtime.metrics.commands,
    errors: runtime.metrics.errors,
    guardActions: runtime.metrics.guardActions,
  };
  runtime.metrics = { date: key, ...blankDay() };
}

/**
 * Bump a counter.
 *   bump('msgsIn')            — increment by one
 *   bump('commands', 'kick')  — increment and count the command name
 */
export function bump(kind, name) {
  checkDay();
  if (kind in runtime.metrics && kind !== 'date') {
    runtime.metrics[kind] += 1;
  }
  if (kind === 'commands' && name) {
    runtime.commandCounts[name] = (runtime.commandCounts[name] ?? 0) + 1;
  }
}

/* ------------------------------------------------------------------ */
/* log capture                                                        */
/* ------------------------------------------------------------------ */

/**
 * Tee console output into the ring buffer so the panel's log tab sees
 * everything the bot prints — including crash traces.
 */
export function installLogCapture() {
  if (runtime._captured) return;
  runtime._captured = true;

  const push = (level, args) => {
    const msg = args
      .map((a) => {
        if (a instanceof Error) return a.stack ?? a.message;
        if (typeof a === 'string') return a;
        try {
          return JSON.stringify(a);
        } catch {
          return String(a);
        }
      })
      .join(' ');
    runtime.logs.push({ t: Date.now(), level, msg: msg.slice(0, 4000) });
    if (runtime.logs.length > MAX_LOG) runtime.logs.splice(0, runtime.logs.length - MAX_LOG);
    if (level === 'error') bump('errors');
  };

  // Keep the originals so a future caller (or a test) can restore them.
  const original = {
    log: console.log.bind(console),
    warn: console.warn.bind(console),
    error: console.error.bind(console),
  };
  runtime._console = original;

  console.log = (...a) => {
    push('info', a);
    original.log(...a);
  };
  console.warn = (...a) => {
    push('warn', a);
    original.warn(...a);
  };
  console.error = (...a) => {
    push('error', a);
    original.error(...a);
  };
}

/** Append a line that doesn't come from console (e.g. a panel action). */
export function logLine(level, msg) {
  runtime.logs.push({ t: Date.now(), level, msg: String(msg).slice(0, 4000) });
  if (runtime.logs.length > MAX_LOG) runtime.logs.splice(0, runtime.logs.length - MAX_LOG);
}

/* ------------------------------------------------------------------ */
/* persistence                                                        */
/* ------------------------------------------------------------------ */

const METRICS_FILE = () => process.env.METRICS_FILE || './data/metrics.json';

export function loadMetrics() {
  try {
    const raw = JSON.parse(fs.readFileSync(METRICS_FILE(), 'utf8'));
    if (raw?.metrics?.date === todayKey()) {
      runtime.metrics = { ...blankDay(), ...raw.metrics };
    } else if (raw?.metrics) {
      runtime.history[raw.metrics.date] = raw.metrics;
    }
    runtime.history = { ...(raw?.history ?? {}), ...runtime.history };
    runtime.commandCounts = raw?.commandCounts ?? {};
  } catch {
    // No file yet — start clean.
  }
}

export function saveMetrics() {
  try {
    checkDay();
    const file = METRICS_FILE();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const days = Object.keys(runtime.history).sort().slice(-30);
    const history = Object.fromEntries(days.map((d) => [d, runtime.history[d]]));
    fs.writeFileSync(
      file,
      JSON.stringify(
        {
          updatedAt: Date.now(),
          metrics: runtime.metrics,
          history,
          commandCounts: runtime.commandCounts,
        },
        null,
        2
      )
    );
  } catch (err) {
    (runtime._console?.warn ?? console.warn)('[runtime] metrics save failed:', err.message);
  }
}

/** Flush once a minute. Returns the timer; `.unref()` so it never holds exit. */
export function startMetricsLoop() {
  const timer = setInterval(saveMetrics, 60_000);
  timer.unref?.();
  return timer;
}

/* ------------------------------------------------------------------ */
/* helpers for the API                                                */
/* ------------------------------------------------------------------ */

export function setSock(sock) {
  runtime.sock = sock;
  runtime.sessionStartedAt = 0;
  runtime.connected = false;
  runtime.qr = null;
  runtime.qrAt = 0;
}

export function setConnected(user) {
  runtime.connected = true;
  runtime.registered = true;
  runtime.me = user ? { id: user.id, name: user.name ?? null } : runtime.me;
  runtime.sessionStartedAt = Date.now();
  runtime.qr = null;
  runtime.qrAt = 0;
  runtime.pairing = { code: null, number: null, at: 0 };
}

export function setDisconnected() {
  runtime.connected = false;
}

export function setQr(qr) {
  runtime.qr = qr;
  runtime.qrAt = Date.now();
}

export function setPairing(code, number) {
  runtime.pairing = { code, number, at: Date.now() };
}

/** Everything the dashboard's overview tab needs, in one object. */
export function snapshot() {
  checkDay();
  const mem = process.memoryUsage();
  return {
    now: Date.now(),
    startedAt: runtime.startedAt,
    sessionStartedAt: runtime.sessionStartedAt || null,
    uptimeMs: Date.now() - runtime.startedAt,
    connected: runtime.connected,
    registered: runtime.registered,
    me: runtime.me,
    qr: runtime.registered ? null : runtime.qr,
    qrAgeMs: runtime.qr ? Date.now() - runtime.qrAt : null,
    pairing: runtime.pairing.code ? runtime.pairing : null,
    metrics: runtime.metrics,
    /** Last 30 days, so the dashboard can draw a history chart. */
    history: runtime.history,
    commandCounts: runtime.commandCounts,
    commands: runtime.commands,
    node: process.version,
    memory: {
      heapUsedMb: +(mem.heapUsed / 1048576).toFixed(1),
      rssMb: +(mem.rss / 1048576).toFixed(1),
    },
    loadAvg: process.loadAvg ? process.loadAvg() : null,
  };
}
