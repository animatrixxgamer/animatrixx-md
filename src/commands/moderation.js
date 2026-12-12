import config from '../../config.js';
import { getGuard, isOwnerJid, listWarns } from '../lib/guard.js';
import { jidToNumber, toUserJid } from '../lib/text.js';
import { normalizeJid } from '../lib/filters.js';

/**
 * MODERATION PACK
 * ===============
 * Two halves:
 *
 *   • switches  — they flip a flag the guard enforces on every message
 *   • actions   — warn / delete / mute, done once, right now
 *
 * The guard does the actual policing; these commands are the dials.
 */

const ON = ['on', 'enable', 'yes', '1'];
const OFF = ['off', 'disable', 'no', '0'];

/** Guard commands need the watcher; say so instead of crashing. */
async function requireGuard(ctx) {
  const guard = getGuard();
  if (!guard) {
    await ctx.reply('⚠️ The guard is not running yet. Restart the bot and try again.');
    return null;
  }
  return guard;
}

function toggle(value) {
  const v = String(value || '').toLowerCase();
  if (ON.includes(v)) return true;
  if (OFF.includes(v)) return false;
  return null;
}

/** A small reusable on/off command body. */
function switchCommand({ name, key, aliases, description, usage }) {
  return {
    name,
    aliases,
    category: 'moderation',
    description,
    usage,
    groupOnly: true,
    adminOnly: true,
    async execute(ctx) {
      const guard = await requireGuard(ctx);
      if (!guard) return;
      const next = toggle(ctx.args[0]);
      const current = await guard.chatConfig(ctx.chat);

      if (next === null) {
        return ctx.reply(
          `${description} is *${current[key] ? 'ON' : 'OFF'}* here.\nUsage: ${config.bot.prefix}${name} on|off`
        );
      }
      await guard.setChatConfig(ctx.chat, { [key]: next });
      await ctx.reply(`✅ ${name} is now *${next ? 'ON' : 'OFF'}* for this chat.`);
    },
  };
}

export default [
  // ------------------------------------------------------------------
  // GUARD SWITCHES
  // ------------------------------------------------------------------
  switchCommand({
    name: 'antidelete',
    key: 'antidelete',
    aliases: ['antidel', 'keepdeleted'],
    description: 'Repost messages that get deleted',
    usage: '.antidelete on|off',
  }),

  switchCommand({
    name: 'antiviewonce',
    key: 'antiviewonce',
    aliases: ['antivo', 'keepviewonce'],
    description: 'Auto-open view-once media into the chat',
    usage: '.antiviewonce on|off',
  }),

  switchCommand({
    name: 'flood',
    key: 'flood',
    aliases: ['antiflood', 'antispam'],
    description: 'Warn/remove members who spam',
    usage: '.flood on|off',
  }),

  {
    name: 'autoread',
    aliases: ['readreceipts', 'bluetick'],
    category: 'settings',
    description: 'Mark incoming messages as read',
    usage: '.autoread on|off',
    ownerOnly: true,
    async execute(ctx) {
      const next = toggle(ctx.args[0]);
      if (next === null) {
        return ctx.reply(`autoread is *${config.presence.autoRead ? 'ON' : 'OFF'}*`);
      }
      config.presence.autoRead = next;
      const guard = getGuard();
      if (guard) await guard.setChatConfig(ctx.chat, { autoread: next });
      await ctx.reply(`✅ autoread ${next ? 'ON' : 'OFF'}`);
    },
  },

  {
    name: 'autoreact',
    aliases: ['reactall', 'autoreaction'],
    category: 'settings',
    description: 'React to every message with a random emoji',
    usage: '.autoreact on|off',
    ownerOnly: true,
    async execute(ctx) {
      const next = toggle(ctx.args[0]);
      if (next === null) {
        return ctx.reply(`autoreact is *${config.presence.autoReact ? 'ON' : 'OFF'}*`);
      }
      config.presence.autoReact = next;
      await ctx.reply(`✅ autoreact ${next ? 'ON' : 'OFF'}`);
    },
  },

  {
    name: 'guard',
    aliases: ['protection', 'watch'],
    category: 'moderation',
    description: 'Show every guard switch for this chat',
    usage: '.guard',
    groupOnly: true,
    async execute(ctx) {
      const guard = await requireGuard(ctx);
      if (!guard) return;
      const cfg = await guard.chatConfig(ctx.chat);
      const words = (await ctx.store.get(`filter:${ctx.chat}`)) ?? [];
      const warns = await listWarns(ctx.store, ctx.chat);
      const rows = [
        `*╭┈───〔 GUARD 〕┈───⊷*`,
        `*├✦ antidelete:* ${cfg.antidelete ? '🟢 ON' : '⚪ OFF'}`,
        `*├✦ antiviewonce:* ${cfg.antiviewonce ? '🟢 ON' : '⚪ OFF'}`,
        `*├✦ antilink:* ${cfg.antilink ? '🟢 ON' : '⚪ OFF'}`,
        `*├✦ flood:* ${cfg.flood ? '🟢 ON' : '⚪ OFF'}`,
        `*├✦ autoread:* ${cfg.autoread ? '🟢 ON' : '⚪ OFF'}`,
        `*├✦ filtered words:* ${words.length}`,
        `*├✦ warned members:* ${Object.keys(warns).length}`,
        `*╰───────────────────⊷*`,
        '',
        `_${config.bot.prefix}antidelete / .antiviewonce / .antilink / .flood / .filter_`,
      ];
      await ctx.reply(rows.join('\n'));
    },
  },

  // ------------------------------------------------------------------
  // WORD FILTERS
  // ------------------------------------------------------------------
  {
    name: 'filter',
    aliases: ['badword', 'badwords', 'wordfilter'],
    category: 'moderation',
    description: 'Delete messages containing forbidden words',
    usage: '.filter add <word> | del <word> | list | off',
    groupOnly: true,
    adminOnly: true,
    async execute(ctx) {
      const [action, ...rest] = ctx.args;
      const key = `filter:${ctx.chat}`;
      const words = (await ctx.store.get(key)) ?? [];

      if (!action || action === 'list') {
        return ctx.reply(
          words.length
            ? `*Filtered words (${words.length}):*\n${words.map((w) => `• ${w}`).join('\n')}`
            : `No filtered words yet.\nUsage: ${config.bot.prefix}filter add <word>`
        );
      }

      if (action === 'off' || action === 'clear') {
        await ctx.store.delete(key);
        return ctx.reply('🧹 All filtered words removed.');
      }

      if (action === 'add' || action === 'del' || action === 'remove') {
        const word = rest.join(' ').trim().toLowerCase();
        if (!word) return ctx.reply(`Usage: ${config.bot.prefix}filter ${action} <word>`);

        if (action === 'add') {
          if (words.includes(word)) return ctx.reply(`*${word}* is already filtered.`);
          words.push(word);
          await ctx.store.set(key, words);
          return ctx.reply(`✅ Filtering *${word}* (${words.length} total).`);
        }

        const next = words.filter((w) => w !== word);
        await ctx.store.set(key, next);
        return ctx.reply(next.length === words.length ? `*${word}* was not in the list.` : `✅ *${word}* removed.`);
      }

      await ctx.reply(`Usage: ${config.bot.prefix}filter add|del|list|off`);
    },
  },

  // ------------------------------------------------------------------
  // WARNINGS
  // ------------------------------------------------------------------
  {
    name: 'warn',
    aliases: ['warning', 'strike'],
    category: 'moderation',
    description: 'Warn a member (auto-removal at the limit)',
    usage: '.warn @user [reason]',
    groupOnly: true,
    adminOnly: true,
    async execute(ctx) {
      const guard = await requireGuard(ctx);
      if (!guard) return;
      const target = ctx.targetJid() ?? (ctx.args[0] ? toUserJid(ctx.args[0]) : null);
      if (!target) return ctx.reply('Reply to the person or tag them.');

      const reason = ctx.args.slice(ctx.args[0] && !ctx.quoted ? 1 : 0).join(' ').trim();
      const count = await guard.addWarn(ctx.chat, target, reason);
      const left = Math.max(0, config.guard.warnLimit - count);

      await ctx.sendMessage(
        ctx.chat,
        {
          text:
            `⚠️ *Warning ${count}/${config.guard.warnLimit}* — @${jidToNumber(target)}` +
            (reason ? `\n📝 ${reason}` : '') +
            (left ? `\n\n${left} more and you are out.` : '\n\nThat is the limit.'),
          mentions: [normalizeJid(target)],
        },
        { quoted: ctx.m }
      );

      if (count >= config.guard.warnLimit) {
        const canKick = await guard.isBotAdmin(ctx.chat);
        if (canKick) {
          try {
            await ctx.sock.groupParticipantsUpdate(ctx.chat, [normalizeJid(target)], 'remove');
            await guard.clearWarns(ctx.chat, target);
            await ctx.reply(`👢 @${jidToNumber(target)} removed — warning limit reached.`);
          } catch (err) {
            await ctx.reply(`❌ Could not remove them: ${err.message}`);
          }
        }
      }
    },
  },

  {
    name: 'warns',
    aliases: ['warnings', 'strikes'],
    category: 'moderation',
    description: 'Who is on warnings in this group',
    usage: '.warns',
    groupOnly: true,
    async execute(ctx) {
      const all = await listWarns(ctx.store, ctx.chat);
      const rows = Object.entries(all).filter(([, v]) => v.count > 0);
      if (!rows.length) return ctx.reply('Nobody has warnings here. ✨');
      await ctx.reply(
        `*╭┈───〔 WARNINGS 〕┈───⊷*\n` +
          rows
            .map(([jid, v]) => `*├✦* @${jidToNumber(jid)} — ${v.count}/${config.guard.warnLimit}`)
            .join('\n') +
          `\n*╰───────────────────⊷*`
      );
    },
  },

  {
    name: 'unwarn',
    aliases: ['resetwarn', 'clearwarn', 'pardon'],
    category: 'moderation',
    description: 'Clear a member’s warnings',
    usage: '.unwarn @user',
    groupOnly: true,
    adminOnly: true,
    async execute(ctx) {
      const guard = await requireGuard(ctx);
      if (!guard) return;
      const target = ctx.targetJid() ?? (ctx.args[0] ? toUserJid(ctx.args[0]) : null);
      if (!target) return ctx.reply('Reply to the person or tag them.');
      await guard.clearWarns(ctx.chat, target);
      await ctx.reply(`✅ Warnings cleared for @${jidToNumber(target)}`, [normalizeJid(target)]);
    },
  },

  // ------------------------------------------------------------------
  // ACTIONS
  // ------------------------------------------------------------------
  {
    name: 'delete',
    aliases: ['delquoted', 'removemsg', 'unsend'],
    category: 'moderation',
    description: 'Delete the message you replied to',
    usage: '.delete (reply to a message)',
    groupOnly: true,
    adminOnly: true,
    botAdmin: true,
    async execute(ctx) {
      const quotedKey = ctx.quoted?.key;
      if (!quotedKey?.id) return ctx.reply('Reply to the message you want gone.');
      try {
        await ctx.sock.sendMessage(ctx.chat, {
          delete: { remoteJid: ctx.chat, fromMe: false, id: quotedKey.id, participant: quotedKey.participant },
        });
        // Deleting produces a protocol event — do not echo, just confirm quietly.
      } catch (err) {
        await ctx.reply(`❌ Could not delete: ${err.message}`);
      }
    },
  },

  {
    name: 'mute',
    aliases: ['lock', 'closegroup'],
    category: 'moderation',
    description: 'Only admins can talk (announcement mode)',
    usage: '.mute',
    groupOnly: true,
    adminOnly: true,
    botAdmin: true,
    async execute(ctx) {
      await ctx.sock.groupSettingUpdate(ctx.chat, 'announcement');
      await ctx.reply('🔒 Group locked — admins only.');
    },
  },

  {
    name: 'unmute',
    aliases: ['unlock', 'opengroup'],
    category: 'moderation',
    description: 'Everyone can talk again',
    usage: '.unmute',
    groupOnly: true,
    adminOnly: true,
    botAdmin: true,
    async execute(ctx) {
      await ctx.sock.groupSettingUpdate(ctx.chat, 'not_announcement');
      await ctx.reply('🔓 Group unlocked — everyone can talk.');
    },
  },

  {
    name: 'kickmany',
    aliases: ['purge', 'masskick'],
    category: 'moderation',
    description: 'Remove every tagged member',
    usage: '.kickmany @a @b @c',
    groupOnly: true,
    adminOnly: true,
    botAdmin: true,
    async execute(ctx) {
      const meta = ctx.groupMeta;
      const mentions = (ctx.m.message?.extendedTextMessage?.contextInfo?.mentionedJid ?? []).map(normalizeJid);
      const targets = mentions.filter((j) => j !== normalizeJid(ctx.sender));
      if (!targets.length) return ctx.reply('Tag the people you want removed.');

      const results = [];
      for (const jid of targets) {
        try {
          await ctx.sock.groupParticipantsUpdate(ctx.chat, [jid], 'remove');
          results.push(`✅ ${jidToNumber(jid)}`);
        } catch (err) {
          results.push(`❌ ${jidToNumber(jid)} — ${err.message}`);
        }
      }
      await ctx.reply(`*Removed ${targets.length}:*\n${results.join('\n')}`);
    },
  },

  {
    name: 'clean',
    aliases: ['purgechat', 'clear'],
    category: 'moderation',
    description: 'Delete the last N bot-visible messages (bot must be admin)',
    usage: '.clean 10',
    groupOnly: true,
    adminOnly: true,
    botAdmin: true,
    async execute(ctx) {
      const n = Math.min(50, Math.max(1, Number(ctx.args[0]) || 10));
      const guard = await requireGuard(ctx);
      if (!guard) return;
      const items = guard.recent(ctx.chat, n);
      let deleted = 0;
      for (const item of items) {
        try {
          await ctx.sock.sendMessage(ctx.chat, {
            delete: { remoteJid: ctx.chat, fromMe: false, id: item.id, participant: item.sender },
          });
          deleted += 1;
        } catch {
          /* older than 2 days, or not ours to delete */
        }
      }
      const report = await ctx.reply(`🧹 Removed *${deleted}/${items.length}* messages.`);
      setTimeout(() => ctx.sock.sendMessage(ctx.chat, { delete: report.key }).catch(() => {}), 5000);
    },
  },

  {
    name: 'spy',
    aliases: ['recent', 'lastseen'],
    category: 'moderation',
    description: 'What the guard has cached for this chat',
    usage: '.spy [count]',
    groupOnly: true,
    adminOnly: true,
    async execute(ctx) {
      const guard = await requireGuard(ctx);
      if (!guard) return;
      const n = Math.min(20, Math.max(3, Number(ctx.args[0]) || 8));
      const items = guard.recent(ctx.chat, n);
      if (!items.length) return ctx.reply('Cache is empty — nothing has come through since start.');
      await ctx.reply(
        `*╭┈───〔 CACHED ${items.length} 〕┈───⊷*\n` +
          items
            .map((i) => `*├✦* ${jidToNumber(i.sender)}: ${(i.text || '(media)').slice(0, 60)}`)
            .join('\n') +
          `\n*╰───────────────────⊷*`
      );
    },
  },
];
