/**
 * PANEL AUTH
 * ==========
 * Deliberately dependency-free: a password, an HMAC-signed cookie, and a
 * per-IP lockout. No sessions file, no database — the cookie carries its own
 * expiry and is verified with a secret that lives on disk (`data/panel.secret`,
 * mode 0600). Restarting the bot does not log everyone out.
 *
 * What this is NOT: a replacement for TLS. If the panel is reachable from the
 * internet, put it behind a reverse proxy with HTTPS (see README → Deployment).
 */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

const COOKIE = 'amx_panel';
const TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_FAILS = 8;
const FAIL_WINDOW_MS = 15 * 60 * 1000;

export function createAuth({ dataDir = './data', password = process.env.PANEL_PASSWORD } = {}) {
  fs.mkdirSync(dataDir, { recursive: true });

  /* ---------------------------- secret ---------------------------- */
  const secretFile = path.join(dataDir, 'panel.secret');
  let secret;
  try {
    secret = fs.readFileSync(secretFile, 'utf8').trim();
  } catch {
    secret = crypto.randomBytes(32).toString('hex');
    fs.writeFileSync(secretFile, secret, { mode: 0o600 });
  }

  /* --------------------------- password --------------------------- */
  // Prefer the env var. Otherwise generate one once and keep it, so the
  // password doesn't change every restart (which would be maddening).
  const passFile = path.join(dataDir, 'panel.password');
  let pass = password;
  let generated = false;

  if (!pass) {
    try {
      pass = fs.readFileSync(passFile, 'utf8').trim();
    } catch {
      pass = crypto.randomBytes(6).toString('base64url');
      fs.writeFileSync(passFile, pass, { mode: 0o600 });
      generated = true;
    }
  }

  const hash = crypto.createHash('sha256').update(String(pass)).digest();
  const disabled = process.env.PANEL_NO_AUTH === '1';

  /* ---------------------------- tokens ---------------------------- */
  function sign(payload) {
    return crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  }

  function issue() {
    const exp = String(Date.now() + TTL_MS);
    return `${exp}.${sign(exp)}`;
  }

  function verify(token = '') {
    if (disabled) return true;
    const [exp, mac] = String(token).split('.');
    if (!exp || !mac) return false;
    if (Number(exp) < Date.now()) return false;
    const expected = sign(exp);
    const a = Buffer.from(mac);
    const b = Buffer.from(expected);
    return a.length === b.length && crypto.timingSafeEqual(a, b);
  }

  function check(password = '') {
    const given = crypto.createHash('sha256').update(String(password)).digest();
    return crypto.timingSafeEqual(given, hash);
  }

  /* -------------------------- rate limit -------------------------- */
  const fails = new Map(); // ip -> { count, first }

  function locked(ip) {
    const row = fails.get(ip);
    if (!row) return false;
    if (Date.now() - row.first > FAIL_WINDOW_MS) {
      fails.delete(ip);
      return false;
    }
    return row.count >= MAX_FAILS;
  }

  function recordFail(ip) {
    const row = fails.get(ip);
    if (!row || Date.now() - row.first > FAIL_WINDOW_MS) {
      fails.set(ip, { count: 1, first: Date.now() });
      return 1;
    }
    row.count += 1;
    return row.count;
  }

  function resetFails(ip) {
    fails.delete(ip);
  }

  /* --------------------------- cookies ---------------------------- */
  function readCookie(req) {
    const raw = req.headers.cookie ?? '';
    for (const part of raw.split(';')) {
      const i = part.indexOf('=');
      if (i === -1) continue;
      if (part.slice(0, i).trim() === COOKIE) return decodeURIComponent(part.slice(i + 1).trim());
    }
    return null;
  }

  function cookieHeader(token, { clear = false } = {}) {
    if (clear) return `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`;
    return `${COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${
      TTL_MS / 1000
    }`;
  }

  return {
    disabled,
    generated,
    password: pass,
    issue,
    verify,
    check,
    locked,
    recordFail,
    resetFails,
    readCookie,
    cookieHeader,
    /** True when the request carries a valid session cookie. */
    authed(req) {
      return disabled || verify(readCookie(req) ?? '');
    },
  };
}
