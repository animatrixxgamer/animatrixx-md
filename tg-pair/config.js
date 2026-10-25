import 'dotenv/config';

const env = process.env;

const num = (value, fallback) => {
  const parsed = parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : fallback;
};

const list = (value) =>
  String(value ?? '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

export default {
  telegram: {
    token: env.TELEGRAM_BOT_TOKEN ?? '',
    adminIds: list(env.TELEGRAM_ADMIN_IDS),
  },

  paths: {
    sessions: env.SESSIONS_DIR ?? './sessions',
    registry: env.REGISTRY_FILE ?? './data/registry.json',
  },

  limits: {
    /** How many sockets may be waiting for a code at once. */
    maxPending: num(env.MAX_PENDING, 5),
    /** Pairing codes expire; don't hand out stale ones. */
    codeTtlMs: num(env.CODE_TTL_SECONDS, 120) * 1000,
    /** Stop offering new pairings beyond this many live sockets. */
    maxSessions: num(env.MAX_SESSIONS, 25),
  },
};
