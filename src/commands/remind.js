import config from '../../config.js';
import { addJob, listJobs, removeJob, clearJobs, parseDuration, formatDuration, formatClock } from '../lib/schedule.js';

/**
 * REMINDERS
 * =========
 * `.remind 10m take the kettle off` — one-shot, persisted, fires in the chat
 * where it was set. The ticker lives in src/lib/schedule.js and is started
 * from index.js once the socket is up.
 */

export default [
  {
    name: 'remind',
    aliases: ['remindme', 'reminder'],
    category: 'tools',
    description: 'Get pinged in this chat after a delay',
    usage: '.remind 10m take the kettle off',
    async execute(ctx) {
      const [when, ...rest] = ctx.args;
      const ms = when ? parseDuration(when) : null;
      const prefix = config.bot.prefix;

      if (!ms) {
        return ctx.reply(
          `*⏰ Reminder*\n\n` +
          `Usage: \`${prefix}remind 10m drink water\`\n` +
          `Units: \`30s\` \`10m\` \`2h\` \`1d\` — or combine them: \`1h30m\`\n\n` +
          `No text? I'll just say "reminder".`
        );
      }

      const text = rest.join(' ').trim() || 'Reminder';
      try {
        const job = await addJob(ctx.store, {
          chat: ctx.chat,
          at: Date.now() + ms,
          text,
          by: ctx.sender,
        });
        await ctx.reply(
          `✅ *Reminder set*\n📝 ${job.text}\n⏳ in ${formatDuration(ms)} (around ${formatClock(job.at)})\n\`#${job.id}\``
        );
      } catch (err) {
        await ctx.reply(`❌ ${err.message}`);
      }
    },
  },

  {
    name: 'reminders',
    aliases: ['myreminders'],
    category: 'tools',
    description: 'List pending reminders in this chat',
    usage: '.reminders',
    async execute(ctx) {
      const jobs = await listJobs(ctx.store, ctx.chat);
      const prefix = config.bot.prefix;
      if (!jobs.length) {
        return ctx.reply(`Nothing pending here.\n\`${prefix}remind 10m something\``);
      }
      const now = Date.now();
      const lines = jobs.map(
        (j, i) => `${i + 1}. in *${formatDuration(j.at - now)}* — ${j.text}\n   \`#${j.id}\``
      );
      await ctx.reply(`*⏰ Pending (${jobs.length})*\n\n${lines.join('\n')}`);
    },
  },

  {
    name: 'delremind',
    aliases: ['forget', 'cancelremind'],
    category: 'tools',
    description: 'Cancel a reminder by number or id',
    usage: '.delremind 1',
    async execute(ctx) {
      const ref = ctx.args[0];
      if (!ref) return ctx.reply(`Usage: ${config.bot.prefix}delremind <number|id>`);
      const gone = await removeJob(ctx.store, ctx.chat, ref);
      if (!gone) return ctx.reply(`❌ No pending reminder matches "${ref}".`);
      await ctx.reply(`🗑️ Cancelled: ${gone.text}`);
    },
  },

  {
    name: 'clearremind',
    aliases: ['clearreminders'],
    category: 'tools',
    description: 'Cancel every reminder in this chat',
    usage: '.clearremind',
    async execute(ctx) {
      const n = await clearJobs(ctx.store, ctx.chat);
      await ctx.reply(n ? `🗑️ Cancelled ${n} reminder(s).` : 'Nothing to cancel.');
    },
  },
];
