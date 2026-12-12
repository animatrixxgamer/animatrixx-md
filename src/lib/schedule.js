import { logLine } from './runtime.js';

/**
 * REMINDERS / SCHEDULED JOBS
 * ==========================
 * A tiny persisted job queue. Baileys keeps the socket alive for days, but a
 * process restart would otherwise drop every pending reminder — so jobs live
 * in the JSON store (`jobs` key) and are re-read on boot.
 *
 * Deliberately one-shot only: "remind me in 20 minutes" is the 90% case and
 * a cron-style parser is where these projects usually grow bugs. The ticker
 * runs every 15 s, which is precise enough for a chat reminder.
 */

const KEY = 'jobs';
const TICK_MS = 15_000;
const MAX_PER_CHAT = 25;
const MAX_AHEAD_MS = 90 * 24 * 60 * 60 * 1000; // 90 days
const KEEP_DONE_MS = 60 * 60 * 1000; // forget finished jobs after an hour

let TIMER = null;

/* ------------------------------------------------------------------ */
/* parsing                                                            */
/* ------------------------------------------------------------------ */

const UNIT_MS = {
  s: 1000,
  m: 60 * 1000,
  h: 60 * 60 * 1000,
  d: 24 * 60 * 60 * 1000,
};

/**
 * Parse "10m", "2h30m", "90s", "1d" (or the long forms "10min") into ms.
 * Returns null when the text is not a duration.
 */
export function parseDuration(input = '') {
  const src = String(input).toLowerCase().replace(/\s+/g, '');
  const re = /(\d+)\s*(seconds?|secs?|s|minutes?|mins?|m|hours?|hrs?|h|days?|d)/g;
  let total = 0;
  let matched = 0;
  let m;
  while ((m = re.exec(src))) {
    const n = Number(m[1]);
    const unit = m[2][0];
    if (!(unit in UNIT_MS)) continue;
    total += n * UNIT_MS[unit];
    matched += m[0].length;
  }
  if (!matched || matched !== src.length || total <= 0) return null;
  return total;
}

/** 12_345 -> "3h 25m" */
export function formatDuration(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const parts = [];
  if (d) parts.push(`${d}d`);
  if (h) parts.push(`${h}h`);
  if (m) parts.push(`${m}m`);
  if (!d && !h && (sec || !parts.length)) parts.push(`${sec}s`);
  return parts.join(' ');
}

/** Local clock time for the confirmation line. */
export function formatClock(ts) {
  const d = new Date(ts);
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getHours())}:${p(d.getMinutes())}`;
}

/* ------------------------------------------------------------------ */
/* queue                                                              */
/* ------------------------------------------------------------------ */

async function loadAll(store) {
  const jobs = (await store.get(KEY, [])) ?? [];
  return Array.isArray(jobs) ? jobs : [];
}

export async function listJobs(store, chat = null) {
  const jobs = await loadAll(store);
  const now = Date.now();
  return jobs
    .filter((j) => j.at > now && (!chat || j.chat === chat))
    .sort((a, b) => a.at - b.at);
}

export async function addJob(store, { chat, at, text, by }) {
  const jobs = await loadAll(store);
  const now = Date.now();
  if (at <= now) throw new Error('that time is already in the past');
  if (at - now > MAX_AHEAD_MS) throw new Error('too far ahead — 90 days max');
  if (jobs.filter((j) => j.chat === chat && j.at > now).length >= MAX_PER_CHAT) {
    throw new Error(`this chat already has ${MAX_PER_CHAT} pending reminders`);
  }
  const job = {
    id: `${now.toString(36)}${Math.random().toString(36).slice(2, 6)}`,
    chat,
    at,
    text: String(text).slice(0, 500),
    by: by ?? null,
    createdAt: now,
  };
  await store.set(KEY, [...jobs, job]);
  return job;
}

/** Remove by id, or by 1-based position in this chat's pending list. */
export async function removeJob(store, chat, ref) {
  const now = Date.now();
  const pending = await listJobs(store, chat);
  const byId = pending.find((j) => j.id === ref);
  const target = byId ?? pending[Number(ref) - 1];
  if (!target) return null;
  const jobs = await loadAll(store);
  await store.set(KEY, jobs.filter((j) => j.id !== target.id));
  return target;
}

export async function clearJobs(store, chat) {
  const jobs = await loadAll(store);
  const keep = jobs.filter((j) => j.chat !== chat);
  await store.set(KEY, keep);
  return jobs.length - keep.length;
}

/* ------------------------------------------------------------------ */
/* ticker                                                             */
/* ------------------------------------------------------------------ */

async function runDue({ sock, store }) {
  const jobs = await loadAll(store);
  if (!jobs.length) return;
  const now = Date.now();
  const due = jobs.filter((j) => j.at <= now);
  const finished = jobs.filter((j) => j.at <= now - KEEP_DONE_MS);
  if (!due.length) {
    if (finished.length) await store.set(KEY, jobs.filter((j) => j.at > now - KEEP_DONE_MS));
    return;
  }

  for (const job of due) {
    try {
      await sock.sendMessage(job.chat, { text: `⏰ *Reminder*\n${job.text}` });
    } catch (err) {
      logLine('warn', `[remind] delivery failed: ${err.message}`);
    }
  }
  const ids = new Set(due.map((j) => j.id));
  await store.set(KEY, jobs.filter((j) => !ids.has(j.id)));
  logLine('info', `[remind] delivered ${due.length} reminder(s)`);
}

/** Start the loop once per process. Safe to call again after a reconnect. */
export function startScheduler({ sock, store }) {
  if (TIMER) return;
  const tick = () => runDue({ sock, store }).catch((err) => logLine('warn', `[remind] ${err.message}`));

  TIMER = setInterval(tick, TICK_MS);
  if (TIMER.unref) TIMER.unref();
  tick();
}

export function stopScheduler() {
  if (TIMER) clearInterval(TIMER);
  TIMER = null;
}
