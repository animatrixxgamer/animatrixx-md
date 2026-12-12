import config from '../../config.js';
import {
  add,
  dailyReady,
  leaderboard,
  pretty,
  save,
  take,
  wallet,
} from '../lib/economy.js';
import { jidToNumber } from '../lib/text.js';
import { normalizeJid } from '../lib/filters.js';

/**
 * ECONOMY PACK
 * ============
 * Coins live in the JSON store, one wallet per JID. Everything is capped and
 * validated server-side — a bet can never go negative, and a wallet can never
 * be spent below zero.
 */

const CURRENCY = config.economy.currency;

function bal(w) {
  return `${pretty(w.bal)} ${CURRENCY}`;
}

export default [
  {
    name: 'balance',
    aliases: ['bal', 'wallet', 'coins'],
    category: 'economy',
    description: 'Your coin balance',
    usage: '.balance',
    async execute(ctx) {
      const w = await wallet(ctx.store, ctx.sender);
      await ctx.reply(
        `*╭┈───〔 WALLET 〕┈───⊷*\n` +
          `*├✦ Owner:* @${jidToNumber(ctx.sender)}\n` +
          `*├✦ Balance:* ${bal(w)}\n` +
          `*├✦ Wins:* ${w.wins} · Losses:* ${w.losses}\n` +
          `*╰───────────────────⊷*`,
        [normalizeJid(ctx.sender)]
      );
    },
  },

  {
    name: 'daily',
    aliases: ['claim', 'bonus'],
    category: 'economy',
    description: 'Claim your daily coins',
    usage: '.daily',
    async execute(ctx) {
      const w = await wallet(ctx.store, ctx.sender);
      if (!dailyReady(w)) {
        const left = config.economy.dailyCooldownMs - (Date.now() - Number(w.lastDaily ?? 0));
        const h = Math.floor(left / 3_600_000);
        const m = Math.floor((left % 3_600_000) / 60_000);
        return ctx.reply(`⏳ Already claimed. Come back in *${h}h ${m}m*.`);
      }
      w.bal += config.economy.dailyAmount;
      w.lastDaily = Date.now();
      await save(ctx.store, ctx.sender, w);
      await ctx.reply(`🎁 +${config.economy.dailyAmount} ${CURRENCY}\nBalance: *${bal(w)}*`);
    },
  },

  {
    name: 'give',
    aliases: ['send', 'transfer', 'pay'],
    category: 'economy',
    description: 'Send coins to someone',
    usage: '.give @user 100',
    async execute(ctx) {
      const target = ctx.targetJid();
      const amount = Number(ctx.args.find((a) => /^\d+$/.test(a)));
      if (!target) return ctx.reply('Reply to the person or tag them.');
      if (!amount || amount < 1) return ctx.reply(`Usage: ${config.bot.prefix}give @user 100`);
      if (normalizeJid(target) === normalizeJid(ctx.sender)) return ctx.reply('You cannot pay yourself. 🙂');

      const ok = await take(ctx.store, ctx.sender, amount);
      if (!ok) return ctx.reply('❌ Not enough coins.');

      await add(ctx.store, target, amount);
      await ctx.reply(
        `✅ Sent *${amount} ${CURRENCY}* to @${jidToNumber(target)}`,
        [normalizeJid(target)]
      );
    },
  },

  {
    name: 'slots',
    aliases: ['spin', 'jackpot'],
    category: 'economy',
    description: 'Spin the slot machine',
    usage: '.slots 100',
    async execute(ctx) {
      const bet = Math.max(1, Math.min(10_000, Number(ctx.args[0]) || 50));
      const ok = await take(ctx.store, ctx.sender, bet);
      if (!ok) return ctx.reply(`❌ You need *${bet} ${CURRENCY}* to play.`);

      const symbols = ['🍒', '🍋', '🔔', '💎', '7️⃣'];
      const spin = Array.from({ length: 3 }, () => symbols[Math.floor(Math.random() * symbols.length)]);
      const [a, b, c] = spin;

      let multiplier = 0;
      let note = 'No luck.';
      if (a === b && b === c) {
        multiplier = a === '7️⃣' ? 10 : a === '💎' ? 7 : 4;
        note = a === '7️⃣' ? 'JACKPOT! 🎉' : 'Three of a kind! 🔥';
      } else if (a === b || b === c || a === c) {
        multiplier = 1.5;
        note = 'Two of a kind — small win.';
      }

      const w = await wallet(ctx.store, ctx.sender);
      const payout = Math.round(bet * multiplier);
      if (payout > 0) {
        w.bal += payout;
        w.wins += 1;
        if (multiplier > 1) w.wins += 1;
      } else {
        w.losses += 1;
      }
      await save(ctx.store, ctx.sender, w);

      await ctx.reply(
        `*╭┈───〔 SLOTS 〕┈───⊷*\n` +
          `*├✦* ${spin.join(' │ ')}\n` +
          `*├✦ Bet:* ${bet} · Payout:* ${payout}\n` +
          `*├✦ ${note}*\n` +
          `*├✦ Balance:* ${bal(w)}\n` +
          `*╰───────────────────⊷*`
      );
    },
  },

  {
    name: 'gamble',
    aliases: ['bet', 'flipbet'],
    category: 'economy',
    description: 'Double or nothing on a coin flip',
    usage: '.gamble 100',
    async execute(ctx) {
      const bet = Math.max(1, Math.min(10_000, Number(ctx.args[0]) || 50));
      const ok = await take(ctx.store, ctx.sender, bet);
      if (!ok) return ctx.reply(`❌ You need *${bet} ${CURRENCY}*.`);

      const w = await wallet(ctx.store, ctx.sender);
      const win = Math.random() < 0.48; // house edge, tiny
      if (win) {
        w.bal += bet * 2;
        w.wins += 1;
      } else {
        w.losses += 1;
      }
      await save(ctx.store, ctx.sender, w);

      await ctx.reply(
        win
          ? `🪙 HEADS — you won *${bet * 2} ${CURRENCY}*!\nBalance: *${bal(w)}*`
          : `🪙 TAILS — you lost *${bet} ${CURRENCY}*.\nBalance: *${bal(w)}*`
      );
    },
  },

  {
    name: 'rich',
    aliases: ['leaderboard', 'top', 'richest'],
    category: 'economy',
    description: 'Who has the most coins',
    usage: '.rich',
    async execute(ctx) {
      const rows = await leaderboard(ctx.store, 10);
      if (!rows.length) return ctx.reply('No wallets yet — someone use `.daily`.');
      const medal = ['🥇', '🥈', '🥉'];
      await ctx.reply(
        `*╭┈───〔 RICH LIST 〕┈───⊷*\n` +
          rows
            .map((r, i) => `*${medal[i] ?? `${i + 1}.`}* ${jidToNumber(r.jid)} — ${pretty(r.bal)} ${CURRENCY}`)
            .join('\n') +
          `\n*╰───────────────────⊷*`
      );
    },
  },
];
