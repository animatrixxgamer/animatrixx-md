import { calc } from '../lib/calc.js';
import { findLinks } from '../lib/filters.js';
import { jidToNumber, titleCase } from '../lib/text.js';
import { toUserJid } from '../lib/text.js';
import config from '../../config.js';

/**
 * Text / utility commands.
 *
 * Everything here is pure — no network, no side effects beyond replying —
 * which makes this a good file to read first when learning the shape of a
 * command handler.
 */
export default [
  {
    name: 'echo',
    aliases: ['say'],
    category: 'tools',
    description: 'Repeat your text back',
    usage: '.echo hello',
    async execute(ctx) {
      if (!ctx.args.length) return ctx.reply(`Usage: ${config.bot.prefix}echo <text>`);
      await ctx.reply(ctx.args.join(' '));
    },
  },

  {
    name: 'math',
    aliases: ['calc', 'calculate'],
    category: 'tools',
    description: 'Safely evaluate arithmetic',
    usage: '.math 2 + 3 * (4 - 1)',
    async execute(ctx) {
      const expr = ctx.args.join(' ');
      if (!expr) return ctx.reply(`Usage: ${config.bot.prefix}math 2 + 3 * 4`);
      try {
        await ctx.reply(`*${expr}* = *${calc(expr)}*`);
      } catch (err) {
        await ctx.reply(`❌ Could not evaluate: ${err.message}`);
      }
    },
  },

  {
    name: 'reverse',
    aliases: ['flip'],
    category: 'tools',
    description: 'Reverse a string',
    usage: '.reverse animatrixx',
    async execute(ctx) {
      const input = ctx.args.join(' ');
      if (!input) return ctx.reply(`Usage: ${config.bot.prefix}reverse <text>`);
      await ctx.reply([...input].reverse().join(''));
    },
  },

  {
    name: 'upper',
    aliases: ['caps'],
    category: 'tools',
    description: 'UPPERCASE a string',
    usage: '.upper hello',
    async execute(ctx) {
      const input = ctx.args.join(' ');
      if (!input) return ctx.reply(`Usage: ${config.bot.prefix}upper <text>`);
      await ctx.reply(input.toUpperCase());
    },
  },

  {
    name: 'lower',
    aliases: ['lc'],
    category: 'tools',
    description: 'lowercase a string',
    usage: '.lower HELLO',
    async execute(ctx) {
      const input = ctx.args.join(' ');
      if (!input) return ctx.reply(`Usage: ${config.bot.prefix}lower <text>`);
      await ctx.reply(input.toLowerCase());
    },
  },

  {
    name: 'title',
    aliases: ['titlecase'],
    category: 'tools',
    description: 'Title Case A String',
    usage: '.title hello world',
    async execute(ctx) {
      const input = ctx.args.join(' ');
      if (!input) return ctx.reply(`Usage: ${config.bot.prefix}title <text>`);
      await ctx.reply(titleCase(input));
    },
  },

  {
    name: 'palindrome',
    aliases: ['palin'],
    category: 'tools',
    description: 'Check if text reads the same backwards',
    usage: '.palindrome racecar',
    async execute(ctx) {
      const input = ctx.args.join('').replace(/\s+/g, '').toLowerCase();
      if (!input) return ctx.reply(`Usage: ${config.bot.prefix}palindrome <text>`);
      const reversed = [...input].reverse().join('');
      await ctx.reply(`*${input}* is ${input === reversed ? 'a palindrome ✅' : 'not a palindrome ❌'}`);
    },
  },

  {
    name: 'base64',
    aliases: ['b64'],
    category: 'tools',
    description: 'Encode or decode base64',
    usage: '.base64 encode hello  |  .base64 decode aGVsbG8=',
    async execute(ctx) {
      const [mode, ...rest] = ctx.args;
      const input = rest.join(' ');
      if (!mode || !input) {
        return ctx.reply(`Usage: ${config.bot.prefix}base64 <encode|decode> <text>`);
      }
      try {
        const out = mode === 'decode'
          ? Buffer.from(input, 'base64').toString('utf8')
          : Buffer.from(input, 'utf8').toString('base64');
        await ctx.reply('```' + out + '```');
      } catch {
        await ctx.reply('❌ That is not valid base64.');
      }
    },
  },

  {
    name: 'binary',
    aliases: ['bin'],
    category: 'tools',
    description: 'Encode or decode binary',
    usage: '.binary encode hello  |  .binary decode 01101000',
    async execute(ctx) {
      const [mode, ...rest] = ctx.args;
      const input = rest.join(' ');
      if (!mode || !input) {
        return ctx.reply(`Usage: ${config.bot.prefix}binary <encode|decode> <text>`);
      }
      if (mode === 'encode') {
        const out = [...Buffer.from(input, 'utf8')]
          .map((b) => b.toString(2).padStart(8, '0'))
          .join(' ');
        return ctx.reply('```' + out + '```');
      }
      const bits = input.trim().split(/\s+/);
      if (bits.some((b) => !/^[01]{1,8}$/.test(b))) {
        return ctx.reply('❌ Expected space-separated groups of 0/1.');
      }
      const buf = Buffer.from(bits.map((b) => parseInt(b, 2)));
      await ctx.reply('```' + buf.toString('utf8') + '```');
    },
  },

  {
    name: 'hash',
    aliases: ['md5', 'sha'],
    category: 'tools',
    description: 'Hash text with sha256 / sha1 / md5',
    usage: '.hash sha256 hello',
    async execute(ctx) {
      const crypto = await import('node:crypto');
      const [algo = 'sha256', ...rest] = ctx.args;
      const input = rest.join(' ');
      if (!input) return ctx.reply(`Usage: ${config.bot.prefix}hash <sha256|sha1|md5> <text>`);
      if (!['sha256', 'sha1', 'md5', 'sha512'].includes(algo)) {
        return ctx.reply('❌ Supported: sha256, sha1, sha512, md5');
      }
      await ctx.reply(`*${algo}*\n\`\`\`${crypto.createHash(algo).update(input).digest('hex')}\`\`\``);
    },
  },

  {
    name: 'password',
    aliases: ['genpass', 'passwd'],
    category: 'tools',
    description: 'Generate a random password',
    usage: '.password 16',
    async execute(ctx) {
      const crypto = await import('node:crypto');
      const length = Math.min(Math.max(parseInt(ctx.args[0], 10) || 16, 6), 64);
      const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#$%&*';
      const bytes = crypto.randomBytes(length);
      const out = [...bytes].map((b) => alphabet[b % alphabet.length]).join('');
      await ctx.reply(`🔐 *Generated password*\n\`\`\`${out}\`\`\`\nLength: ${length}`);
    },
  },

  {
    name: 'count',
    aliases: ['charcount', 'len'],
    category: 'tools',
    description: 'Count characters, words and lines',
    usage: '.count hello world',
    async execute(ctx) {
      const input = ctx.text || '';
      if (!input) return ctx.reply(`Usage: ${config.bot.prefix}count <text>`);
      const words = input.trim().split(/\s+/).length;
      await ctx.reply(
        `*╭┈───〔 COUNT 〕┈───⊷*\n` +
        `*├✦ Characters:* ${input.length}\n` +
        `*├✦ No spaces:* ${input.replace(/\s/g, '').length}\n` +
        `*├✦ Words:* ${words}\n` +
        `*╰───────────────────⊷*`
      );
    },
  },

  {
    name: 'whois',
    aliases: ['id', 'jid'],
    category: 'tools',
    description: 'Show the chat / sender JID',
    usage: '.whois (reply to a message for theirs)',
    async execute(ctx) {
      const target = ctx.quoted?.key?.remoteJid ?? ctx.chat;
      const sender = ctx.quoted?.key?.participant ?? ctx.quoted?.key?.remoteJid ?? ctx.sender;
      await ctx.reply(
        `*╭┈───〔 JID 〕┈───⊷*\n` +
        `*├✦ Chat:* ${target}\n` +
        `*├✦ Sender:* ${sender}\n` +
        `*├✦ Number:* ${jidToNumber(sender)}\n` +
        `*├✦ Group:* ${ctx.isGroup ? 'yes' : 'no'}\n` +
        `*╰───────────────────⊷*`
      );
    },
  },

  {
    name: 'links',
    aliases: ['checklinks'],
    category: 'tools',
    description: 'Find URLs inside a message',
    usage: '.links (send or reply to a message)',
    async execute(ctx) {
      const source = ctx.quotedText || ctx.text;
      const links = findLinks(source);
      if (!links.length) return ctx.reply('No links found in that message.');
      await ctx.reply(`*Found ${links.length} link(s):*\n${links.map((l) => `• ${l}`).join('\n')}`);
    },
  },

  {
    name: 'mention',
    aliases: ['tag'],
    category: 'tools',
    description: 'Tag a number: .mention 234...',
    usage: '.mention 2347000000000',
    async execute(ctx) {
      const raw = ctx.args[0];
      if (!raw) return ctx.reply(`Usage: ${config.bot.prefix}mention <number>`);
      const jid = toUserJid(raw);
      await ctx.sendMessage(ctx.chat, {
        text: `@${jidToNumber(jid)}`,
        mentions: [jid],
      }, { quoted: ctx.m });
    },
  },
];