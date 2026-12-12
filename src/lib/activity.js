/**
 * ACTIVITY COUNTERS
 * =================
 * "Who actually talks in this group?" and "how busy was it this week?".
 *
 * Stored as `act:<chat>` -> { 'YYYY-MM-DD': { '<jid>': count } }, pruned to
 * the last 8 days so a busy group can't grow the JSON file forever.
 *
 * Only group chats are counted — counting DMs would just mirror the message
 * counter in the panel, and store one entry per contact you ever spoke to.
 */

const KEEP_DAYS = 8;

const key = (chat) => `act:${chat}`;

function dayKey(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

function prune(bucket) {
  const days = Object.keys(bucket).sort();
  while (days.length > KEEP_DAYS) delete bucket[days.shift()];
  return bucket;
}

export async function bumpActivity(store, chat, jid) {
  if (!chat || !jid) return;
  const day = dayKey();
  await store.update(key(chat), (current) => {
    const bucket = current && typeof current === 'object' ? current : {};
    bucket[day] = bucket[day] ?? {};
    bucket[day][jid] = (bucket[day][jid] ?? 0) + 1;
    return prune(bucket);
  });
}

/** Today's per-sender counts plus the chat total. */
export async function chatActivity(store, chat, days = 1) {
  const bucket = (await store.get(key(chat), {})) ?? {};
  const wanted = Object.keys(bucket).sort().slice(-Math.max(1, days));
  const perSender = {};
  let total = 0;
  for (const day of wanted) {
    for (const [jid, n] of Object.entries(bucket[day] ?? {})) {
      perSender[jid] = (perSender[jid] ?? 0) + n;
      total += n;
    }
  }
  return { perSender, total, days: wanted, activeSenders: Object.keys(perSender).length };
}

/** `[{ jid, count }]`, biggest first. */
export async function ranking(store, chat, days = 1, limit = 10) {
  const { perSender, total, activeSenders } = await chatActivity(store, chat, days);
  const rows = Object.entries(perSender)
    .map(([jid, count]) => ({ jid, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, limit);
  return { rows, total, activeSenders };
}

/** Totals for every counted chat — used by the panel. */
export async function allActivity(store, days = 1) {
  const keys = await store.keys('act:');
  const out = {};
  for (const k of keys) {
    const chat = k.slice('act:'.length);
    out[chat] = await chatActivity(store, chat, days);
  }
  return out;
}
