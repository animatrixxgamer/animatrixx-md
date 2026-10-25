import QRCode from 'qrcode';
import { buildMenu } from '../lib/menu.js';
import { commandCount, allCommands, findCommand } from './index.js';
import { formatUptime } from '../lib/text.js';
import config from '../../config.js';

const startedAt = Date.now();

export default [
  {
    name: 'menu',
    aliases: ['help', 'h', '?'],
    category: 'main',
    description: 'Show every command',
    usage: '.menu',
    async execute(ctx) {
      // `.help ping` gives detail on a single command instead of the wall.
      const target = ctx.args[0] && findCommand(ctx.args[0]);
      if (target) {
        return ctx.reply(
          `*${config.bot.prefix}${target.name}*\n` +
          `Aliases: ${target.aliases?.length ? target.aliases.map((a) => config.bot.prefix + a).join(', ') : '—'}\n` +
          `Usage: ${target.usage ?? config.bot.prefix + target.name}\n` +
          `About: ${target.description ?? '—'}` +
          (target.ownerOnly ? '\n*Restricted to the owner.*' : '')
        );
      }
      const text = buildMenu({ uptimeMs: Date.now() - startedAt, jid: ctx.sender });
      return ctx.reply(text);
    },
  },

  {
    name: 'ping',
    aliases: ['p', 'speed'],
    category: 'main',
    description: 'Measure how fast the bot replies',
    usage: '.ping',
    async execute(ctx) {
      const sent = Date.now();
      await ctx.reply(`*Pong!* ⏱ ${Date.now() - sent}ms — round trip measured from here.`);
    },
  },

  {
    name: 'alive',
    aliases: ['runtime', 'uptime'],
    category: 'main',
    description: 'Is the bot running, and for how long',
    usage: '.alive',
    async execute(ctx) {
      await ctx.reply(
        `*${config.bot.name}* is alive ${config.bot.emoji}\n` +
        `⏱ Uptime: *${formatUptime(process.uptime() * 1000)}*\n` +
        `🔖 Version: *${config.bot.version}*\n` +
        `📶 Node: *${process.version}*\n` +
        `📋 Commands: *${commandCount()}*`
      );
    },
  },

  {
    name: 'owner',
    aliases: ['developer', 'creator'],
    category: 'main',
    description: 'Who runs this bot',
    usage: '.owner',
    async execute(ctx) {
      await ctx.reply(
        `*╭┈───〔 OWNER 〕┈───⊷*\n` +
        `*├✦ Name:* ${config.bot.ownerName}\n` +
        `*├✦ Number:* +${config.owner.number}\n` +
        `*├✦ Channel:* ${config.channel.url}\n` +
        `*╰───────────────────⊷*`
      );
    },
  },

  {
    name: 'channel',
    aliases: ['ch', 'support', 'joinch'],
    category: 'main',
    description: `Join the ${config.channel.name} channel`,
    usage: '.channel',
    async execute(ctx) {
      await ctx.reply(
        `*${config.channel.name}* — official channel\n` +
        `${config.channel.url}\n\n` +
        `_The bot also follows this channel automatically on every connect._`
      );
    },
  },

  {
    name: 'stats',
    aliases: ['info', 'botinfo'],
    category: 'main',
    description: 'Runtime + environment details',
    usage: '.stats',
    async execute(ctx) {
      const mem = process.memoryUsage();
      await ctx.reply(
        `*╭┈───〔 STATS 〕┈───⊷*\n` +
        `*├✦ Commands:* ${allCommands().length}\n` +
        `*├✦ Uptime:* ${formatUptime(process.uptime() * 1000)}\n` +
        `*├✦ Heap:* ${(mem.heapUsed / 1024 / 1024).toFixed(1)} MB\n` +
        `*├✦ Platform:* ${process.platform} ${process.arch}\n` +
        `*├✦ Mode:* ${config.bot.mode}\n` +
        `*╰───────────────────⊷*`
      );
    },
  },

  {
    name: 'qr',
    aliases: ['qrcode'],
    category: 'tools',
    description: 'Turn text into a QR code image',
    usage: '.qr https://example.com',
    async execute(ctx) {
      const input = ctx.args.join(' ').trim();
      if (!input) return ctx.reply(`Usage: ${config.bot.prefix}qr <text or url>`);
      const buffer = await QRCode.toBuffer(input, { width: 512, margin: 2 });
      await ctx.sendMessage(ctx.chat, { image: buffer, caption: `*QR for:*\n${input}` }, { quoted: ctx.m });
    },
  },
];