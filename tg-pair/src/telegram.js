import { normalizeNumber } from './store.js';

/**
 * Telegram command handlers.
 *
 * Every handler takes `(ctx, ...)` and is exported separately from the
 * registration glue so `scripts/smoke.js` can drive them with a mock `ctx`
 * and assert on what they reply — no network, no real bot token.
 */

const RULE = '────────────────';
const INSTRUCTIONS = [
  'I hand out WhatsApp pairing codes, right here in this chat.',
  '',
  'How it works:',
  '  1. /pair <your WhatsApp number>',
  '     use country code, no + and no spaces',
  '  2. I reply with an 8-character code',
  '  3. On your phone open',
  '     WhatsApp > Settings > Linked Devices',
  '     > Link with phone number',
  '  4. Type the code. Done.',
  '',
  'I never see your WhatsApp password — WhatsApp does not have one.',
  'The code is a one-time proof that you hold the phone.',
].join('\n');

function escapeHtml(text) {
  return String(text)
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

export function createHandlers({ registry, sessions, config }) {
  const isAdmin = (ctx) => config.telegram.adminIds.includes(String(ctx.from?.id ?? ''));

  return {
    async start(ctx) {
      await ctx.reply(
        `ANIMATRIXX pairing bot ${'\u{1F511}'}\n${RULE}\n${INSTRUCTIONS}`
      );
    },

    async help(ctx) {
      await this.start(ctx);
    },

    /** `/pair 2347045257764` */
    async pair(ctx) {
      const raw = String(ctx.match ?? '').trim();
      if (!raw) {
        await ctx.reply(
          'Usage: /pair 2347045257764\n\nCountry code first, digits only — no +, no spaces.'
        );
        return;
      }

      const number = normalizeNumber(raw);
      if (!number) {
        await ctx.reply(
          'That does not look like a phone number.\n' +
          'Send 7-15 digits with the country code, e.g. 2347045257764'
        );
        return;
      }

      if (sessions.count() >= config.limits.maxSessions) {
        await ctx.reply('Too many live sessions right now. Try again in a few minutes.');
        return;
      }

      await ctx.reply(`Starting a pairing session for +${number}…`);

      const result = await sessions.pair(number, ctx.chat?.id ?? ctx.from?.id);
      if (!result.ok) {
        await ctx.reply(`❌ ${result.reason}`);
        return;
      }
      if (result.alreadyPaired) {
        await ctx.reply(`✅ ${result.reason}\n\nUse /logout ${number} if you want to unlink it.`);
        return;
      }
      // The actual code arrives asynchronously through the `code` event;
      // don't send a placeholder that would be wrong half the time.
      await ctx.reply(
        `Waiting for WhatsApp to issue your code…\n` +
        `If nothing arrives within ~20 seconds, send /pair ${number} again.`
      );
    },

    async list(ctx) {
      const all = await registry.all();
      const mine = Object.entries(all).filter(([, e]) => String(e.chatId) === String(ctx.chat?.id));
      if (!mine.length) {
        await ctx.reply('You have not linked any numbers yet.\n\n/pair <number>');
        return;
      }
      const lines = mine.map(([number, e], i) => {
        const mark = e.status === 'paired' ? '✅' : `⏳ ${e.status}`;
        return `${i + 1}. +${number}  ${mark}`;
      });
      await ctx.reply(`Your linked numbers:\n${RULE}\n${lines.join('\n')}`);
    },

    async status(ctx) {
      const all = await registry.all();
      const live = sessions.list();
      const pending = live
        .map((n) => `${n}: ${sessions.status(n)?.status ?? 'unknown'}`)
        .join('\n');

      await ctx.reply(
        `Session status\n${RULE}\n` +
        `Linked in registry: ${Object.keys(all).length}\n` +
        `Live in memory: ${live.length}\n` +
        (pending ? `\n${pending}` : '')
      );
    },

    /** `/logout 2347045257764` */
    async logout(ctx) {
      const number = normalizeNumber(ctx.match ?? '');
      if (!number) {
        await ctx.reply('Usage: /logout <number>');
        return;
      }
      const entry = await registry.get(number);
      if (entry && String(entry.chatId) !== String(ctx.chat?.id) && !isAdmin(ctx)) {
        await ctx.reply('That number is linked to someone else.');
        return;
      }
      const result = await sessions.logout(number);
      await ctx.reply(
        result.ok
          ? `🗑 Unlinked +${number} and deleted its credentials.`
          : `❌ ${result.reason}`
      );
    },

    /** Admin only: everyone who paired. */
    async users(ctx) {
      if (!isAdmin(ctx)) {
        await ctx.reply('Admins only.');
        return;
      }
      const all = await registry.all();
      const rows = Object.entries(all);
      if (!rows.length) {
        await ctx.reply('No one has paired yet.');
        return;
      }
      const lines = rows.map(([number, e], i) =>
        `${i + 1}. +${number}  ${e.status ?? '?'}  chat ${e.chatId ?? '—'}`
      );
      await ctx.reply(
        `${rows.length} session(s)\n${RULE}\n${lines.join('\n')}\n\n` +
        `Live sockets: ${sessions.count()}`
      );
    },

    /**
     * Free-text fallback: if someone just pastes a number after /start,
     * treat it as /pair. Runs only when no command matched.
     */
    async text(ctx) {
      const text = String(ctx.message?.text ?? '').trim();
      if (!normalizeNumber(text)) return; // not a number -> stay silent
      ctx.match = text;
      await this.pair(ctx);
    },
  };
}

/** Wire handlers onto a grammY bot instance. */
export function registerCommands(bot, handlers, config) {
  bot.command('start', handlers.start.bind(handlers));
  bot.command('help', handlers.help.bind(handlers));
  bot.command('pair', handlers.pair.bind(handlers));
  bot.command('link', handlers.pair.bind(handlers));
  bot.command('list', handlers.list.bind(handlers));
  bot.command('status', handlers.status.bind(handlers));
  bot.command('logout', handlers.logout.bind(handlers));
  bot.command('users', handlers.users.bind(handlers));

  // Registered last, so a command that matched never reaches this branch.
  bot.on('message:text', handlers.text.bind(handlers));

  bot.catch((err) => {
    console.error('[telegram] handler error:', err?.error?.message ?? err?.message ?? err);
  });

  void config;
}

export { INSTRUCTIONS, escapeHtml };
