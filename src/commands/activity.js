import config from '../../config.js';
import { jidToNumber } from '../lib/text.js';
import { ranking, chatActivity } from '../lib/activity.js';

/**
 * GROUP ACTIVITY
 * ==============
 * Who is actually talking. Handy before a purge, when picking admins, or just
 * to prove the group is dead.
 */

const PERIODS = {
  day: { days: 1, label: 'today' },
  week: { days: 7, label: 'last 7 days' },
};

function period(arg) {
  const key = String(arg ?? '').toLowerCase();
  if (key === 'week' || key === 'w' || key === '7d') return PERIODS.week;
  return PERIODS.day;
}

export default [
  {
    name: 'top',
    aliases: ['active', 'leaderboard2'],
    category: 'group',
    description: 'Most active members in this group',
    usage: '.top [week]',
    groupOnly: true,
    async execute(ctx) {
      const p = period(ctx.args[0]);
      const { rows, total, activeSenders } = await ranking(ctx.store, ctx.chat, p.days, 10);

      if (!rows.length) {
        return ctx.reply(
          `📊 No activity recorded yet for ${p.label}.\n` +
          `Counters start from now — this group is empty until people talk.`
        );
      }

      const lines = rows.map(
        (r, i) => `${i + 1}. @${jidToNumber(r.jid)} — *${r.count}*`
      );

      await ctx.reply(
        `*📊 Top members — ${p.label}*\n\n${lines.join('\n')}\n\n` +
        `_${total} messages, ${activeSenders} people talking_`,
        rows.map((r) => r.jid)
      );
    },
  },

  {
    name: 'activity',
    aliases: ['traffic'],
    category: 'group',
    description: 'Message volume for this group',
    usage: '.activity',
    groupOnly: true,
    async execute(ctx) {
      const today = await chatActivity(ctx.store, ctx.chat, 1);
      const week = await chatActivity(ctx.store, ctx.chat, 7);
      const prefix = config.bot.prefix;

      await ctx.reply(
        `*📈 Activity*\n\n` +
        `Today: *${today.total}* messages from *${today.activeSenders}* people\n` +
        `Last 7 days: *${week.total}* messages from *${week.activeSenders}* people\n\n` +
        `_${prefix}top · ${prefix}top week for the standings_`
      );
    },
  },
];
