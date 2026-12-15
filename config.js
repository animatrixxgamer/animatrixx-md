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

/** Comma-separated extra owners: "234...,234..." */
const EXTRA_OWNERS = (env.EXTRA_OWNERS || '')
  .split(',')
  .map((n) => n.replace(/\D/g, ''))
  .filter(Boolean);

export default {
  bot: {
    name: 'ANIMATRIXX-MD',
    ownerName: 'Animatrixx Gamer',
    version: '3.1.0',
    /** The character that must start a command, e.g. .ping */
    prefix: env.BOT_PREFIX || '.',
    /**
     * 'public' → anyone can use non-owner commands
     * 'self'   → only the owner's messages are processed at all
     * 'group'  → only group chats
     */
    mode: env.BOT_MODE || 'public',
    emoji: '⚡',
    /** Random emoji pool for the autoreact feature. */
    reactPool: ['🔥', '💀', '⚡', '👀', '😂', '🫡', '🥶', '🎯'],
  },

  owner: {
    number: OWNER_NUMBER,
    jid: `${OWNER_NUMBER}@s.whatsapp.net`,
    extra: EXTRA_OWNERS,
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
    /** Runtime log tail for `.logs`. */
    logFile: env.LOG_FILE || './data/bot.log',
  },

  presence: {
    markOnline: env.MARK_ONLINE !== '0',
    autoTyping: true,
    autoRecording: false,
    /** React to every incoming message with a random emoji (guard feature). */
    autoReact: env.AUTO_REACT === '1',
    /** Mark messages as read automatically. */
    autoRead: env.AUTO_READ !== '0',
  },

  limits: {
    /** Ignore a message that is this many minutes old (stops reply storms). */
    maxAgeMinutes: 5,
    /** Minimum gap between two replies to the same chat, in ms. */
    cooldownMs: 700,
    /** Hard cap for a single outbound document, in MB. */
    maxDownloadMb: 64,
    /** How many messages the guard keeps per chat for antidelete / AI context. */
    cachePerChat: 30,
  },

  /**
   * GUARD — the always-on watchers. Each one can be toggled per chat with
   * `.antilink on`, `.antidelete on`, `.flood on`, `.filter add word`.
   */
  guard: {
    /** Default state for a chat that has never configured anything. */
    defaults: {
      antilink: false,
      antidelete: false,
      antiviewonce: false,
      flood: false,
      autoread: true,
    },
    /** antilink action: 'delete' | 'warn' | 'kick' */
    antilinkAction: env.ANTILINK_ACTION || 'delete',
    /** Messages allowed inside `floodWindowMs` before the sender is muted. */
    floodLimit: 6,
    floodWindowMs: 10_000,
    /** Warnings before an automatic kick (group only, bot must be admin). */
    warnLimit: 3,
  },

  ai: {
    /**
     * Any OpenAI-compatible endpoint works: OpenAI, OpenRouter, Groq,
     * Together, a local llama.cpp server… Set AI_BASE_URL to the part
     * BEFORE /chat/completions.
     */
    baseUrl: env.AI_BASE_URL || 'https://api.openai.com/v1',
    apiKey: env.AI_API_KEY || env.OPENAI_API_KEY || '',
    model: env.AI_MODEL || 'gpt-4o-mini',
    /** System prompt used by `.ai`. Change it to give your bot a personality. */
    persona:
      env.AI_PERSONA ||
      'You are ANIMATRIXX, a sharp WhatsApp assistant. Keep replies short ' +
        '(under 120 words), use plain text, no markdown headers, match the ' +
        "user's language.",
    /** Turns kept per chat for context. */
    memoryTurns: 10,
    maxTokens: 500,
  },

  media: {
    /** Path or command name for ffmpeg. Set FFMPEG_PATH if it is not on PATH. */
    ffmpeg: env.FFMPEG_PATH || 'ffmpeg',
    /** yt-dlp is used for YouTube / TikTok / Instagram / X downloads. */
    ytDlp: env.YTDLP_PATH || 'yt-dlp',
    /** Max video duration yt-dlp will fetch, in seconds. */
    maxDuration: 600,
    stickerSize: 512,
    /** Seconds of a video that goes into an animated sticker. */
    stickerSeconds: 6,
  },

  /**
   * PANEL — the browser dashboard. Set PANEL_ENABLED=0 to run the bot headless.
   * Password comes from PANEL_PASSWORD; if unset one is generated on first run
   * and written to data/.panel/panel.password.
   */
  panel: {
    enabled: env.PANEL_ENABLED !== '0',
    port: Number(env.PANEL_PORT || 3000),
    host: env.PANEL_HOST || '0.0.0.0',
  },

  economy: {
    currency: 'coins',
    dailyAmount: 250,
    dailyCooldownMs: 22 * 60 * 60 * 1000,
    startBalance: 500,
  },
};
