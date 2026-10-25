import { jidToNumber } from '../lib/text.js';
import config from '../../config.js';

/**
 * Owner-only commands. The message handler enforces `ownerOnly` before
 * `execute` is ever reached, so these functions can assume the caller is you.
 */
export default [
  {
    name: 'join',
    aliases: ['linkjoin'],
    category: 'owner',
    description: 'Join a group from its invite link',
    usage: '.join https://chat.whatsapp.com/XXXX',
    ownerOnly: true,
    async execute(ctx) {
      const url = ctx.args[0];
      if (!url) return ctx.reply(`Usage: ${config.bot.prefix}join <invite link>`);
      const code = url.split('/').pop();
      try {
        const jid = await ctx.sock.groupAcceptInvite(code);
        await ctx.reply(`✅ Joined group: ${jid}`);
      } catch (err) {
        await ctx.reply(`❌ Could not join: ${err.message}`);
      }
    },
  },

  {
    name: 'leave',
    aliases: ['left'],
    category: 'owner',
    description: 'Make the bot leave the current group',
    usage: '.leave',
    ownerOnly: true,
    groupOnly: true,
    async execute(ctx) {
      await ctx.reply('👋 Leaving this group…');
      await ctx.sock.groupLeave(ctx.chat);
    },
  },

  {
    name: 'block',
    aliases: ['ban'],
    category: 'owner',
    description: 'Block a number on WhatsApp',
    usage: '.block <number or reply>',
    ownerOnly: true,
    async execute(ctx) {
      const jid = ctx.targetJid() ?? (ctx.args[0] ? `${ctx.args[0].replace(/\D/g, '')}@s.whatsapp.net` : null);
      if (!jid) return ctx.reply(`Usage: ${config.bot.prefix}block <number>`);
      await ctx.sock.updateBlockStatus(jid, 'block');
      await ctx.reply(`🚫 Blocked ${jidToNumber(jid)}`);
    },
  },

  {
    name: 'unblock',
    aliases: ['unban'],
    category: 'owner',
    description: 'Unblock a number',
    usage: '.unblock <number or reply>',
    ownerOnly: true,
    async execute(ctx) {
      const jid = ctx.targetJid() ?? (ctx.args[0] ? `${ctx.args[0].replace(/\D/g, '')}@s.whatsapp.net` : null);
      if (!jid) return ctx.reply(`Usage: ${config.bot.prefix}unblock <number>`);
      await ctx.sock.updateBlockStatus(jid, 'unblock');
      await ctx.reply(`✅ Unblocked ${jidToNumber(jid)}`);
    },
  },

  {
    name: 'bio',
    aliases: ['setbio', 'setbotbio'],
    category: 'owner',
    description: 'Set the bot account bio',
    usage: '.bio <text>',
    ownerOnly: true,
    async execute(ctx) {
      const text = ctx.args.join(' ').trim();
      if (!text) return ctx.reply(`Usage: ${config.bot.prefix}bio <text>`);
      await ctx.sock.updateProfileStatus(text);
      await ctx.reply(`✅ Bio updated to: ${text}`);
    },
  },

  {
    name: 'evalping',
    aliases: ['execinfo'],
    category: 'owner',
    description: 'Show socket internals (safe, read-only)',
    usage: '.evalping',
    ownerOnly: true,
    async execute(ctx) {
      const user = ctx.sock.user ?? {};
      await ctx.reply(
        `*╭┈───〔 SOCKET 〕┈───⊷*\n` +
        `*├✦ User:* ${user.id ?? '—'}\n` +
        `*├✦ Name:* ${user.name ?? '—'}\n` +
        `*├✦ Prefix:* ${config.bot.prefix}\n` +
        `*├✦ Mode:* ${config.bot.mode}\n` +
        `*╰───────────────────⊷*`
      );
    },
  },
];