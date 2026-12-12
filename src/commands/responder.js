import config from '../../config.js';
import { addRule, listRules, removeRule, clearRules } from '../lib/responder.js';

/**
 * AUTO-RESPONDER
 * ==============
 * Per-chat keyword replies. Set them once and the group stops asking the same
 * three questions. Only fires on plain messages (never on commands), and only
 * in the chat where the rule was added.
 *
 *   .rule price = Our price list is pinned in the group description.
 */

export default [
  {
    name: 'rule',
    aliases: ['addrule'],
    category: 'group',
    description: 'Auto-reply when a message contains a phrase',
    usage: '.rule price = send a DM for the price list',
    groupOnly: true,
    adminOnly: true,
    async execute(ctx) {
      const prefix = config.bot.prefix;
      const raw = ctx.text ?? '';
      const idx = raw.indexOf('=');

      if (idx === -1) {
        return ctx.reply(
          `*🤖 Auto-reply rules*\n\n` +
          `Usage: \`${prefix}rule <phrase> = <reply>\`\n` +
          `Example: \`${prefix}rule price = Check the pinned message for prices.\`\n\n` +
          `Matches any message *containing* the phrase, case-insensitive.\n` +
          `Rules only apply in this chat: \`${prefix}rules\``
        );
      }

      const trigger = raw.slice(0, idx).trim();
      const reply = raw.slice(idx + 1).trim();
      try {
        const rules = await addRule(ctx.store, ctx.chat, trigger, reply);
        await ctx.reply(`✅ Rule ${rules.length} added — I'll answer when someone says *${trigger}*.`);
      } catch (err) {
        await ctx.reply(`❌ ${err.message}`);
      }
    },
  },

  {
    name: 'rules',
    aliases: ['listrules'],
    category: 'group',
    description: 'Show the auto-reply rules for this chat',
    usage: '.rules',
    groupOnly: true,
    async execute(ctx) {
      const rules = await listRules(ctx.store, ctx.chat);
      const prefix = config.bot.prefix;
      if (!rules.length) {
        return ctx.reply(
          `No auto-reply rules here yet.\n` +
          `Add one: \`${prefix}rule price = see pinned message\``
        );
      }
      const lines = rules.map((r, i) => `*${i + 1}.* "${r.trigger}" → ${r.reply.slice(0, 90)}`);
      await ctx.reply(`*🤖 Auto-replies (${rules.length})*\n\n${lines.join('\n')}\n\n\`${prefix}delrule <number>\``);
    },
  },

  {
    name: 'delrule',
    aliases: ['removerule'],
    category: 'group',
    description: 'Delete an auto-reply rule by number',
    usage: '.delrule 2',
    groupOnly: true,
    adminOnly: true,
    async execute(ctx) {
      const ref = ctx.args[0];
      if (!ref) return ctx.reply(`Usage: ${config.bot.prefix}delrule <number>`);
      const gone = await removeRule(ctx.store, ctx.chat, ref);
      if (!gone) return ctx.reply(`❌ No rule number ${ref}.`);
      await ctx.reply(`🗑️ Deleted rule "${gone.trigger}".`);
    },
  },

  {
    name: 'clearrules',
    aliases: ['resetrules'],
    category: 'group',
    description: 'Remove every auto-reply rule in this chat',
    usage: '.clearrules',
    groupOnly: true,
    adminOnly: true,
    async execute(ctx) {
      const n = await clearRules(ctx.store, ctx.chat);
      await ctx.reply(n ? `🗑️ Cleared ${n} rule(s).` : 'Nothing to clear.');
    },
  },
];
