/**
 * ANIMATRIXX-MD — configuration
 * ------------------------------------------------------------------
 * Everything you'd normally want to tweak lives here. Values can be
 * overridden with environment variables so nothing sensitive has to
 * be committed to git.
 */

const env = process.env;

/** Owner's WhatsApp number: country code + digits, NO plus sign. */
const OWNER_NUMBER = env.OWNER_NUMBER || '2347045257764';

/** Your WhatsApp Channel invite code (the part after /channel/ in the URL). */
const CHANNEL_INVITE = env.CHANNEL_INVITE || '0029Vb8QtkWJpe8nFpUPIk2q';

export default {
  bot: {
    name: 'ANIMATRIXX-MD',
    ownerName: 'Animatrixx Gamer',
    version: '1.0.0',
    /** The character that must start a command, e.g. .ping */
    prefix: env.BOT_PREFIX || '.',
    /**
     * 'public' → anyone can use non-owner commands
     * 'self'   → only the owner's messages are processed at all
     */
    mode: env.BOT_MODE || 'public',
    emoji: '⚡',
  },

  owner: {
    number: OWNER_NUMBER,
    jid: `${OWNER_NUMBER}@s.whatsapp.net`,
  },

  channel: {
    name: 'AnimX Tech',
    invite: CHANNEL_INVITE,
    url: `https://whatsapp.com/channel/${CHANNEL_INVITE}`,
    /** Follow the channel automatically every time the bot connects. */
    autoFollow: env.CHANNEL_AUTOFOLLOW !== '0',
  },

  session: {
    /** Where the linked-device credentials are written. NEVER commit this. */
    dir: env.SESSION_DIR || './auth',
    /** Per-group bot settings (antilink, welcome, ...) live here. */
    state: env.STATE_FILE || './data/state.json',
  },

  presence: {
    markOnline: env.MARK_ONLINE !== '0',
    autoTyping: true,
    autoRecording: false,
  },

  limits: {
    /** Ignore a message that is this many minutes old (stops reply storms). */
    maxAgeMinutes: 5,
    /** Minimum gap between two replies to the same chat, in ms. */
    cooldownMs: 700,
  },
};
