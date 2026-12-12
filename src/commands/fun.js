import config from '../../config.js';
import { jidToNumber } from '../lib/text.js';
import { normalizeJid } from '../lib/filters.js';

/**
 * FUN PACK
 * ========
 * The commands that keep a group alive. No state, no storage, no network —
 * pure entertainment, which is also why they are the safest thing to hand to
 * a public group.
 */

const EIGHT_BALL = [
  'It is certain. ✅',
  'Without a doubt. 🔥',
  'Yes — definitely.',
  'You can count on it.',
  'Most likely.',
  'Signs point to yes.',
  'Reply hazy, try again. 🌫️',
  'Ask again later.',
  'Cannot predict now.',
  "Don't count on it. ❌",
  'My reply is no.',
  'Very doubtful. 💀',
  'Absolutely not.',
];

const TRUTHS = [
  'What is the last lie you told someone in this group?',
  'Who here would you trust with your phone unlocked?',
  'What is the most embarrassing thing in your gallery right now?',
  'Have you ever pretended to be busy to avoid someone here?',
  'What is one thing you have never told your parents?',
  'Who was your first crush, and do they know?',
  'What is the pettiest reason you have blocked someone?',
  'What is the biggest rumour you have spread?',
];

const DARES = [
  'Send the last photo in your gallery. No edits.',
  'Type your next 3 messages with your eyes closed.',
  'Voice note: sing the chorus of the last song you played.',
  'Tag the person you text the most and say why.',
  'Change your status to "I lost a dare" for 10 minutes.',
  'Send a selfie right now, no filter.',
  'Reply to the last person in your chats with "I was just thinking about you".',
  'Speak only in emojis for the next 5 messages.',
];

const pick = (list) => list[Math.floor(Math.random() * list.length)];

export default [
  {
    name: '8ball',
    aliases: ['eightball', 'ask8'],
    category: 'fun',
    description: 'Ask the magic 8-ball',
    usage: '.8ball will I be rich?',
    async execute(ctx) {
      if (!ctx.args.length) return ctx.reply(`Usage: ${config.bot.prefix}8ball <question>`);
      await ctx.reply(`🎱 *${ctx.args.join(' ')}*\n\n${pick(EIGHT_BALL)}`);
    },
  },

  {
    name: 'coinflip',
    aliases: ['coin', 'headsortails'],
    category: 'fun',
    description: 'Heads or tails',
    usage: '.coinflip',
    async execute(ctx) {
      const result = Math.random() < 0.5 ? 'HEADS 🪙' : 'TAILS 🪙';
      await ctx.reply(`Flipping… *${result}*`);
    },
  },

  {
    name: 'dice',
    aliases: ['roll', 'd6'],
    category: 'fun',
    description: 'Roll dice (.dice 2d20)',
    usage: '.dice [NdM]',
    async execute(ctx) {
      const spec = (ctx.args[0] || '1d6').toLowerCase();
      const match = /^(\d{1,2})d(\d{1,3})$/.exec(spec);
      const count = Math.min(10, Number(match?.[1] ?? 1));
      const sides = Math.min(100, Number(match?.[2] ?? 6));
      const rolls = Array.from({ length: count }, () => 1 + Math.floor(Math.random() * sides));
      const total = rolls.reduce((a, b) => a + b, 0);
      await ctx.reply(
        `🎲 *${count}d${sides}*\n${rolls.map((r) => `\`${r}\``).join(' + ')}` +
          (count > 1 ? ` = *${total}*` : '')
      );
    },
  },

  {
    name: 'truth',
    aliases: ['truthquestion'],
    category: 'fun',
    description: 'Truth question for the group',
    usage: '.truth',
    async execute(ctx) {
      await ctx.reply(`💬 *TRUTH*\n${pick(TRUTHS)}`);
    },
  },

  {
    name: 'dare',
    aliases: ['darechallenge'],
    category: 'fun',
    description: 'Dare for the group',
    usage: '.dare',
    async execute(ctx) {
      await ctx.reply(`😈 *DARE*\n${pick(DARES)}`);
    },
  },

  {
    name: 'ship',
    aliases: ['love', 'match'],
    category: 'fun',
    description: 'Compatibility between two people',
    usage: '.ship @a @b',
    async execute(ctx) {
      const mentions = (ctx.m.message?.extendedTextMessage?.contextInfo?.mentionedJid ?? []).map(normalizeJid);
      const a = mentions[0] ?? normalizeJid(ctx.sender);
      const b = mentions[1] ?? null;
      if (!b) return ctx.reply('Tag two people: `.ship @a @b`');

      // Deterministic per pair, so the same two people always get the same score.
      const seed = [...`${a}${b}`].reduce((n, c) => n + c.charCodeAt(0), 0);
      const score = seed % 101;
      const bar = '█'.repeat(Math.round(score / 10)).padEnd(10, '░');
      const verdict =
        score > 85 ? 'Soulmates. 💍' : score > 60 ? 'Something is there. 👀' : score > 35 ? 'Friends, probably.' : 'Run. 🏃';

      await ctx.sendMessage(
        ctx.chat,
        {
          text:
            `💘 *${jidToNumber(a)}* × *${jidToNumber(b)}*\n` +
            `${bar} *${score}%*\n${verdict}`,
          mentions: [a, b],
        },
        { quoted: ctx.m }
      );
    },
  },

  {
    name: 'mock',
    aliases: ['spongebob', 'spongemock'],
    category: 'fun',
    description: 'mOcK a MeSsAgE',
    usage: '.mock (reply to a message)',
    async execute(ctx) {
      const source = ctx.quotedText || ctx.args.join(' ');
      if (!source) return ctx.reply(`Usage: ${config.bot.prefix}mock <text>`);
      const out = [...source]
        .map((c, i) => (i % 2 ? c.toUpperCase() : c.toLowerCase()))
        .join('');
      await ctx.reply(out);
    },
  },

  {
    name: 'rate',
    aliases: ['score', 'howmuch'],
    category: 'fun',
    description: 'Rate something out of 10',
    usage: '.rate @user  /  .rate pizza',
    async execute(ctx) {
      const target = ctx.targetJid() ?? null;
      const subject = target ? `@${jidToNumber(target)}` : ctx.args.join(' ') || 'you';
      const score = (Math.floor(Math.random() * 91) + 10) / 10;
      const text = `📊 *${subject}* — *${score}/10*`;
      await ctx.sendMessage(
        ctx.chat,
        { text, ...(target ? { mentions: [normalizeJid(target)] } : {}) },
        { quoted: ctx.m }
      );
    },
  },

  {
    name: 'vibe',
    aliases: ['mood', 'aura'],
    category: 'fun',
    description: 'Read the room',
    usage: '.vibe',
    async execute(ctx) {
      const vibes = [
        'Chaotic. Somebody is about to say something they regret. 🌀',
        'Suspiciously quiet. Everyone is typing. 👀',
        'Wholesome. Enjoy it while it lasts. 🌸',
        'Tense. Two people are not replying to each other. ⚡',
        'Financial chaos. Someone is asking for money. 💸',
        'Vibes are immaculate. Do not ruin it. ✨',
        'Someone is about to get roasted. 🔥',
      ];
      await ctx.reply(`🔮 *Room vibe:* ${pick(vibes)}`);
    },
  },
];
