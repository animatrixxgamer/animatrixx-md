import { findLinks } from '../lib/filters.js';
import { jidToNumber } from '../lib/text.js';
import config from '../../config.js';

/**
 * Group administration commands.
 *
 * Every one of these needs metadata about the group (who is an admin, who is
 * a member), so the handler caches `groupMetadata` on `ctx` and only hits the
 * network once per message.
 */
export default [
  {
    name: 'tagall',
    aliases: ['everyone', 'all', 'mentionall'],
    category: 'group',
    description: 'Mention every member',
    usage: '.tagall <optional message>',
    groupOnly: true,
    adminOnly: true,
    async execute(ctx) {
      const participants = ctx.groupMeta.participants.map((p) => p.id);
      const note = ctx.args.join(' ') || 'Attention everyone!';
      const text = [
        `*╭┈───〔 TAG ALL 〕┈───⊷*`,
        `> ${note}`,
        '',
        ...participants.map((id) => `@${jidToNumber(id)}`),
      ].join('\n');
      await ctx.sendMessage(ctx.chat, { text, mentions: participants }, { quoted: ctx.m });
    },
  },

  {
    name: 'hidetag',
    aliases: ['htag'],
    category: 'group',
    description: 'Notify everyone without showing @names',
    usage: '.hidetag <message>',
    groupOnly: true,
    adminOnly: true,
    async execute(ctx) {
      const participants = ctx.groupMeta.participants.map((p) => p.id);
      const text = ctx.args.join(' ') || '📢';
      await ctx.sendMessage(ctx.chat, { text, mentions: participants }, { quoted: ctx.m });
    },
  },

  {
    name: 'kick',
    aliases: ['remove', 'del'],
    category: 'group',
    description: 'Remove a member (reply or tag them)',
    usage: '.kick @user',
    groupOnly: true,
    adminOnly: true,
    botAdmin: true,
    async execute(ctx) {
      const target = ctx.targetJid();
      if (!target) return ctx.reply('Reply to the person or tag them first.');
      await ctx.sock.groupParticipantsUpdate(ctx.chat, [target], 'remove');
      await ctx.reply(`@${jidToNumber(target)} was removed.`, [target]);
    },
  },

  {
    name: 'add',
    aliases: ['invite'],
    category: 'group',
    description: 'Add a number to this group',
    usage: '.add 2347000000000',
    groupOnly: true,
    adminOnly: true,
    botAdmin: true,
    async execute(ctx) {
      const raw = ctx.args[0];
      if (!raw) return ctx.reply(`Usage: ${config.bot.prefix}add <number>`);
      const jid = raw.includes('@') ? raw : `${raw.replace(/\D/g, '')}@s.whatsapp.net`;
      try {
        await ctx.sock.groupParticipantsUpdate(ctx.chat, [jid], 'add');
        await ctx.reply(`Added @${jidToNumber(jid)}.`, [jid]);
      } catch (err) {
        await ctx.reply(`❌ Could not add them: ${err.message}`);
      }
    },
  },

  {
    name: 'promote',
    aliases: ['makeadmin'],
    category: 'group',
    description: 'Make a member an admin',
    usage: '.promote @user',
    groupOnly: true,
    adminOnly: true,
    botAdmin: true,
    async execute(ctx) {
      const target = ctx.targetJid();
      if (!target) return ctx.reply('Reply to the person or tag them first.');
      await ctx.sock.groupParticipantsUpdate(ctx.chat, [target], 'promote');
      await ctx.reply(`@${jidToNumber(target)} is now an admin.`, [target]);
    },
  },

  {
    name: 'demote',
    aliases: ['unadmin'],
    category: 'group',
    description: 'Remove admin rights',
    usage: '.demote @user',
    groupOnly: true,
    adminOnly: true,
    botAdmin: true,
    async execute(ctx) {
      const target = ctx.targetJid();
      if (!target) return ctx.reply('Reply to the person or tag them first.');
      await ctx.sock.groupParticipantsUpdate(ctx.chat, [target], 'demote');
      await ctx.reply(`@${jidToNumber(target)} is no longer an admin.`, [target]);
    },
  },

  {
    name: 'staff',
    aliases: ['admins', 'tagadmins'],
    category: 'group',
    description: 'List the group admins',
    usage: '.staff',
    groupOnly: true,
    async execute(ctx) {
      const admins = ctx.groupMeta.participants.filter((p) => p.admin);
      const lines = admins.map((p, i) => {
        const role = p.admin === 'superadmin' ? '👑 creator' : '⭐ admin';
        return `*${i + 1}. *@${jidToNumber(p.id)} — ${role}`;
      });
      await ctx.sendMessage(ctx.chat, {
        text: `*╭┈───〔 STAFF 〕┈───⊷*\n${lines.join('\n')}\n*╰───────────────────⊷*`,
        mentions: admins.map((p) => p.id),
      }, { quoted: ctx.m });
    },
  },

  {
    name: 'groupinfo',
    aliases: ['ginfo', 'gc'],
    category: 'group',
    description: 'Details about this group',
    usage: '.groupinfo',
    groupOnly: true,
    async execute(ctx) {
      const meta = ctx.groupMeta;
      const admins = meta.participants.filter((p) => p.admin).length;
      const creation = meta.creation ? new Date(meta.creation * 1000).toDateString() : '—';
      await ctx.reply(
        `*╭┈───〔 GROUP INFO 〕┈───⊷*\n` +
        `*├✦ Name:* ${meta.subject}\n` +
        `*├✦ Members:* ${meta.participants.length}\n` +
        `*├✦ Admins:* ${admins}\n` +
        `*├✦ Created:* ${creation}\n` +
        `*├✦ Locked:* ${meta.restrict ? 'yes' : 'no'}\n` +
        `*├✦ JID:* ${ctx.chat}\n` +
        `*╰───────────────────⊷*`
      );
    },
  },

  {
    name: 'link',
    aliases: ['gclink', 'invitelink'],
    category: 'group',
    description: 'Show the group invite link',
    usage: '.link',
    groupOnly: true,
    adminOnly: true,
    async execute(ctx) {
      const code = await ctx.sock.groupInviteCode(ctx.chat);
      await ctx.reply(`🔗 https://chat.whatsapp.com/${code}`);
    },
  },

  {
    name: 'revoke',
    aliases: ['resetlink'],
    category: 'group',
    description: 'Reset the group invite link',
    usage: '.revoke',
    groupOnly: true,
    adminOnly: true,
    botAdmin: true,
    async execute(ctx) {
      const code = await ctx.sock.groupRevokeInvite(ctx.chat);
      await ctx.reply(`🔗 New link:\nhttps://chat.whatsapp.com/${code}`);
    },
  },

  {
    name: 'setname',
    aliases: ['rename'],
    category: 'group',
    description: 'Rename the group',
    usage: '.setname New name',
    groupOnly: true,
    adminOnly: true,
    botAdmin: true,
    async execute(ctx) {
      const name = ctx.args.join(' ').trim();
      if (!name) return ctx.reply(`Usage: ${config.bot.prefix}setname <new name>`);
      await ctx.sock.groupUpdateSubject(ctx.chat, name);
      await ctx.reply(`✅ Group renamed to *${name}*`);
    },
  },

  {
    name: 'setdesc',
    aliases: ['description'],
    category: 'group',
    description: 'Change the group description',
    usage: '.setdesc New description',
    groupOnly: true,
    adminOnly: true,
    botAdmin: true,
    async execute(ctx) {
      const desc = ctx.args.join(' ').trim();
      if (!desc) return ctx.reply(`Usage: ${config.bot.prefix}setdesc <text>`);
      await ctx.sock.groupUpdateDescription(ctx.chat, desc);
      await ctx.reply('✅ Group description updated.');
    },
  },

  {
    name: 'antilink',
    aliases: ['antilinks'],
    category: 'group',
    description: 'Toggle kicking members who post links',
    usage: '.antilink on|off',
    groupOnly: true,
    adminOnly: true,
    async execute(ctx) {
      const arg = (ctx.args[0] || '').toLowerCase();
      const { getGuard } = await import('../lib/guard.js');
      const guard = getGuard();
      if (!['on', 'off', 'enable', 'disable'].includes(arg)) {
        const cfg = guard ? await guard.chatConfig(ctx.chat) : { antilink: false };
        return ctx.reply(`Antilink is *${cfg.antilink ? 'ON' : 'OFF'}*.\nUsage: ${config.bot.prefix}antilink on|off`);
      }
      const enabled = arg === 'on' || arg === 'enable';
      // Two stores for one switch: the legacy key stays in sync so older
      // setups keep working, and the guard key is what actually enforces it.
      await ctx.store.set(`antilink:${ctx.chat}`, enabled);
      if (guard) await guard.setChatConfig(ctx.chat, { antilink: enabled });
      await ctx.reply(`Antilink turned *${enabled ? 'ON' : 'OFF'}* for this group.`);
    },
  },

  {
    name: 'welcome',
    aliases: ['setwelcome'],
    category: 'group',
    description: 'Set the message sent when someone joins',
    usage: '.welcome <message>  |  .welcome off',
    groupOnly: true,
    adminOnly: true,
    async execute(ctx) {
      const arg = ctx.args.join(' ').trim();
      if (arg === 'off') {
        await ctx.store.delete(`welcome:${ctx.chat}`);
        return ctx.reply('👋 Welcome messages disabled.');
      }
      if (!arg) return ctx.reply(`Usage: ${config.bot.prefix}welcome <message, use #user>`);
      await ctx.store.set(`welcome:${ctx.chat}`, arg);
      await ctx.reply(`✅ Welcome set:\n${arg}`);
    },
  },

  {
    name: 'goodbye',
    aliases: ['setgoodbye'],
    category: 'group',
    description: 'Set the message sent when someone leaves',
    usage: '.goodbye <message>  |  .goodbye off',
    groupOnly: true,
    adminOnly: true,
    async execute(ctx) {
      const arg = ctx.args.join(' ').trim();
      if (arg === 'off') {
        await ctx.store.delete(`goodbye:${ctx.chat}`);
        return ctx.reply('👋 Goodbye messages disabled.');
      }
      if (!arg) return ctx.reply(`Usage: ${config.bot.prefix}goodbye <message, use #user>`);
      await ctx.store.set(`goodbye:${ctx.chat}`, arg);
      await ctx.reply(`✅ Goodbye set:\n${arg}`);
    },
  },

  {
    name: 'antilinkcheck',
    aliases: ['scan'],
    category: 'group',
    description: 'Demo of the link detector on your own text',
    usage: '.scan check https://example.com',
    async execute(ctx) {
      const links = findLinks(ctx.args.join(' '));
      await ctx.reply(links.length ? `Detected ${links.length} link(s):\n${links.join('\n')}` : 'No links detected.');
    },
  },
];