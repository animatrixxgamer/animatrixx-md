import config from '../../config.js';
import {
  aiReady,
  aiStatus,
  chat,
  clearHistory,
  getHistory,
  pushHistory,
  summarize,
} from '../lib/ai.js';
import { getGuard } from '../lib/guard.js';
import { jidToNumber } from '../lib/text.js';

/**
 * AI PACK
 * =======
 * Works with any OpenAI-compatible endpoint. If no key is configured the
 * commands still exist — they just explain what is missing instead of
 * throwing, so `.menu` never lies about what the bot can do.
 */

const LANGS = {
  en: 'English',
  english: 'English',
  fr: 'French',
  french: 'French',
  es: 'Spanish',
  spanish: 'Spanish',
  pt: 'Portuguese',
  de: 'German',
  german: 'German',
  it: 'Italian',
  ar: 'Arabic',
  ha: 'Hausa',
  yo: 'Yoruba',
  ig: 'Igbo',
  sw: 'Swahili',
  zh: 'Chinese',
  cn: 'Chinese',
  ru: 'Russian',
  ja: 'Japanese',
  ko: 'Korean',
  tr: 'Turkish',
  hi: 'Hindi',
};

function resolveLang(input) {
  const key = String(input || '').toLowerCase();
  return LANGS[key] ?? (input ? String(input) : 'English');
}

export default [
  {
    name: 'ai',
    aliases: ['ask', 'gpt', 'chatbot', 'bot'],
    category: 'ai',
    description: 'Talk to the AI (remembers the last few turns)',
    usage: '.ai your question',
    async execute(ctx) {
      if (!aiReady()) return ctx.reply(aiStatus());

      const prompt = ctx.args.join(' ').trim();
      const question =
        prompt ||
        (ctx.quotedText ? ctx.quotedText.trim() : '') ||
        '';
      if (!question) return ctx.reply(`Usage: ${config.bot.prefix}ai <question>`);

      await ctx.sock.sendPresenceUpdate('composing', ctx.chat).catch(() => {});

      const history = await getHistory(ctx.store, ctx.chat);
      const reply = await chat([...history, { role: 'user', content: question }]);

      await pushHistory(ctx.store, ctx.chat, 'user', question);
      await pushHistory(ctx.store, ctx.chat, 'assistant', reply);

      await ctx.reply(reply);
    },
  },

  {
    name: 'forget',
    aliases: ['clearchat', 'resetai', 'newchat'],
    category: 'ai',
    description: 'Wipe the AI memory for this chat',
    usage: '.forget',
    async execute(ctx) {
      await clearHistory(ctx.store, ctx.chat);
      await ctx.reply('🧠 Memory cleared for this chat.');
    },
  },

  {
    name: 'summarize',
    aliases: ['summary', 'tldr', 'recap'],
    category: 'ai',
    description: 'Summarise the recent conversation',
    usage: '.summarize [how many messages]',
    async execute(ctx) {
      if (!aiReady()) return ctx.reply(aiStatus());

      const guard = getGuard();
      if (!guard) return ctx.reply('Guard is not attached.');

      const n = Math.min(60, Math.max(5, Number(ctx.args[0]) || 25));
      const items = guard.recent(ctx.chat, n).filter((i) => i.text);
      if (items.length < 3) return ctx.reply('Not enough text in the cache yet to summarise.');

      await ctx.reply(`🧠 Summarising the last ${items.length} messages…`);

      const lines = items.map((i) => `${i.pushName || jidToNumber(i.sender)}: ${i.text}`);
      const summary = await summarize(lines);
      await ctx.reply(`*╭┈───〔 SUMMARY 〕┈───⊷*\n${summary}\n*╰───────────────────⊷*`);
    },
  },

  {
    name: 'translate',
    aliases: ['tr', 'trans'],
    category: 'ai',
    description: 'Translate text (or the message you replied to)',
    usage: '.translate fr hello there',
    async execute(ctx) {
      if (!aiReady()) return ctx.reply(aiStatus());

      const first = ctx.args[0] ?? '';
      // `.tr fr <text>` vs `.tr <text>` (translate the quote to English)
      const looksLikeLang = Boolean(LANGS[String(first).toLowerCase()]) || String(first).length <= 2;
      const lang = looksLikeLang ? resolveLang(first) : 'English';
      const rest = (looksLikeLang ? ctx.args.slice(1).join(' ') : ctx.args.join(' ')).trim();
      const source = rest || ctx.quotedText;
      if (!source) return ctx.reply(`Usage: ${config.bot.prefix}tr <language> <text>`);

      const out = await chat(
        [{ role: 'user', content: `Translate to ${lang}. Return only the translation.\n\n${source}` }],
        { system: 'You are a translator. Output only the translated text.', temperature: 0.2 }
      );
      await ctx.reply(`🌐 *${lang}*\n${out}`);
    },
  },

  {
    name: 'aitranscript',
    aliases: ['ait', 'aistatus'],
    category: 'ai',
    description: 'Is the AI configured, and with which model',
    usage: '.aistatus',
    async execute(ctx) {
      if (!aiReady()) return ctx.reply(aiStatus());
      const history = await getHistory(ctx.store, ctx.chat);
      await ctx.reply(
        `*╭┈───〔 AI 〕┈───⊷*\n` +
          `*├✦ Model:* ${config.ai.model}\n` +
          `*├✦ Endpoint:* ${config.ai.baseUrl}\n` +
          `*├✦ Memory:* ${history.length} message(s) here\n` +
          `*╰───────────────────⊷*`
      );
    },
  },

  {
    name: 'roast',
    aliases: ['burn'],
    category: 'ai',
    description: 'Roast the person you replied to',
    usage: '.roast (reply to someone)',
    async execute(ctx) {
      if (!aiReady()) return ctx.reply(aiStatus());
      const target = ctx.quotedText || ctx.args.join(' ') || 'the person in this group';
      const out = await chat(
        [
          {
            role: 'user',
            content: `Write a short, funny roast about this message. Playful, not cruel, 3 sentences max:\n\n${target}`,
          },
        ],
        { system: 'You are a comedy roast writer. Be witty, never hateful.', temperature: 1 }
      );
      await ctx.reply(`🔥 ${out}`);
    },
  },

  {
    name: 'explain',
    aliases: ['eli5', 'explainlike'],
    category: 'ai',
    description: 'Explain something simply',
    usage: '.explain quantum tunnelling',
    async execute(ctx) {
      if (!aiReady()) return ctx.reply(aiStatus());
      const topic = ctx.args.join(' ').trim() || ctx.quotedText;
      if (!topic) return ctx.reply(`Usage: ${config.bot.prefix}explain <topic>`);
      const out = await chat(
        [{ role: 'user', content: `Explain this simply, in under 120 words:\n\n${topic}` }],
        { system: 'You explain things clearly to a smart teenager.', temperature: 0.5 }
      );
      await ctx.reply(`💡 ${out}`);
    },
  },
];
