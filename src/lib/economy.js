import config from '../../config.js';
import { normalizeJid } from './filters.js';

/**
 * ECONOMY
 * =======
 * A tiny coin system, pure store — no database. Every wallet is
 * `eco:<jid>` so a leaderboard is just a prefix scan.
 */

export async function wallet(store, jid) {
  const key = `eco:${normalizeJid(jid)}`;
  const saved = await store.get(key);
  if (saved) return saved;
  const fresh = { bal: config.economy.startBalance, lastDaily: 0, wins: 0, losses: 0 };
  await store.set(key, fresh);
  return fresh;
}

export async function save(store, jid, data) {
  await store.set(`eco:${normalizeJid(jid)}`, data);
  return data;
}

export async function add(store, jid, amount) {
  const w = await wallet(store, jid);
  w.bal = Math.max(0, Math.round(w.bal + amount));
  return save(store, jid, w);
}

/** Returns false when the wallet cannot cover the bet. */
export async function take(store, jid, amount) {
  const w = await wallet(store, jid);
  const bet = Math.round(Math.abs(amount));
  if (w.bal < bet) return false;
  w.bal -= bet;
  await save(store, jid, w);
  return true;
}

/** Top N wallets, richest first. */
export async function leaderboard(store, limit = 10) {
  const rows = await store.entries('eco:');
  return Object.entries(rows)
    .map(([key, value]) => ({
      jid: key.slice(4),
      bal: Number(value?.bal ?? 0),
      wins: Number(value?.wins ?? 0),
      losses: Number(value?.losses ?? 0),
    }))
    .sort((a, b) => b.bal - a.bal)
    .slice(0, limit);
}

/** Can this wallet claim the daily bonus right now? */
export function dailyReady(w) {
  return Date.now() - Number(w.lastDaily ?? 0) >= config.economy.dailyCooldownMs;
}

/** "1.2k" style short numbers for menus. */
export function pretty(n) {
  const v = Number(n) || 0;
  if (Math.abs(v) >= 1_000_000) return `${(v / 1_000_000).toFixed(1)}M`;
  if (Math.abs(v) >= 1_000) return `${(v / 1_000).toFixed(1)}k`;
  return String(v);
}
