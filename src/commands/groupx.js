import config from '../../config.js';
import { jidToNumber } from '../lib/text.js';
import { normalizeJid } from '../lib/filters.js';

/**
 * GROUP EXTRAS
 * ============
 * Group tools that do not fit the admin bucket: polls, saved notes, AFK.
 * Notes are per-chat (`note:<chat>`), so the same bot can hold a different
 * knowledge base in every group it lives in.
 */

export default [
  {
    name: 'poll',
    aliases: ['vote', 'polls'],
    category: 'group',
    description: 'Create a poll: .poll question | option | option',
    usage: '.poll Best time? | 7pm | 9pm',
    groupOnly: true,
    async execute(ctx) {
      const raw = ctx.args.join(' ').trim();
      if (!raw.includes('|')) {
        return ctx.reply(`Usage: ${config.bot.prefix}poll Question | option 1 | option 2`);
      }
      const [question, ...options] = raw.split('|').map((s) => s.trim()).filter(Boolean);
      if (!question || options.length < 2) {
        return ctx.reply('A poll needs a question and at least two options.');
      }
      await ctx.sendMessage(ctx.chat, {
        poll: {
          name: question.slice(0, 200),
          values: options.slice(0, 12).map((o) => o.slice(0, 100)),
          selectableCount: 1,
        },
      });
    },
  },

  {
    name: 'note',
    aliases: ['notes', 'save', 'get'],
    category: 'group',
    description: 'Save and recall notes for this chat',
    usage: '.note save rules <text> | .note rules | .note list | .note del rules',
    async execute(ctx) {
      const key = `note:${ctx.chat}`;
      const notes = (await ctx.store.get(key)) ?? {};
      const [action, ...rest] = ctx.args;

      if (!action || action === 'list' || action === 'ls') {
        const names = Object.keys(notes);
        return ctx.reply(
          names.length
            ? `*Notes here (${names.length}):*\n${names.map((n) => `• ${config.bot.prefix}note ${n}`).join('\n')}`
            : `No notes yet.\nUsage: ${config.bot.prefix}note save <name> <text>`
        );
      }

      if (action === 'del' || action === 'delete' || action === 'remove') {
        const name = rest[0];
        if (!name || !notes[name]) return ctx.reply('No note with that name.');
        delete notes[name];
        await ctx.store.set(key, notes);
        return ctx.reply(`🗑️ Note *${name}* deleted.`);
      }

      if (action === 'save' || action === 'add' || action === 'set') {
        const [name, ...body] = rest;
        if (!name || !body.length) {
          return ctx.reply(`Usage: ${config.bot.prefix}note save <name> <text>`);
        }
        const image = ctx.quoted?.message?.imageMessage;
        notes[name.toLowerCase()] = {
          text: body.join(' '),
          image: Boolean(image),
          by: jidToNumber(ctx.sender),
          at: Date.now(),
        };
        await ctx.store.set(key, notes);
        return ctx.reply(`✅ Saved note *${name}* (${Object.keys(notes).length} total).`);
      }

      // `.note <name>` — recall
      const stored = notes[action.toLowerCase()];
      if (!stored) return ctx.reply(`No note called *${action}*. Try ${config.bot.prefix}note list`);
      await ctx.reply(`📌 *${action}*\n\n${stored.text}`);
    },
  },

  {
    name: 'afk',
    aliases: ['brb', 'away'],
    category: 'group',
    description: 'Tell the bot you are away — it answers for you',
    usage: '.afk [reason]',
    async execute(ctx) {
      const reason = ctx.args.join(' ').trim() || 'no reason given';
      await ctx.store.set(`afk:${normalizeJid(ctx.sender)}`, {
        reason,
        since: Date.now(),
        chat: ctx.chat,
      });
      await ctx.reply(`💤 AFK on — *${reason}*. I will tell anyone who tags you.`);
    },
  },

  {
    name: 'back',
    aliases: ['unafk', 'backonline'],
    category: 'group',
    description: 'Turn AFK off manually',
    usage: '.back',
    async execute(ctx) {
      const key = `afk:${normalizeJid(ctx.sender)}`;
      const entry = await ctx.store.get(key);
      if (!entry) return ctx.reply('You were not AFK.');
      await ctx.store.delete(key);
      await ctx.reply(`👋 Welcome back — you were away ${Math.round((Date.now() - entry.since) / 60000)} min.`);
    },
  },

  {
    name: 'tagme',
    aliases: ['mentionme', 'hereiam'],
    category: 'group',
    description: 'Mention yourself (useful for tests)',
    usage: '.tagme',
    async execute(ctx) {
      await ctx.reply(`@${jidToNumber(ctx.sender)} 👋`, [normalizeJid(ctx.sender)]);
    },
  },
];
