import config from '../../config.js';

/**
 * Runtime settings. These mutate the shared `config` object, so the change
 * takes effect immediately for every subsequent message — no restart needed.
 *
 * (They reset to the values in config.js when you restart the process. Add
 * persistence via `ctx.store` if you want them to stick.)
 */
export default [
  {
    name: 'mode',
    aliases: ['setmode'],
    category: 'settings',
    description: 'Switch public / self mode',
    usage: '.mode public|self',
    ownerOnly: true,
    async execute(ctx) {
      const arg = (ctx.args[0] || '').toLowerCase();
      if (!['public', 'self'].includes(arg)) {
        return ctx.reply(`Current mode: *${config.bot.mode}*\nUsage: ${config.bot.prefix}mode public|self`);
      }
      config.bot.mode = arg;
      await ctx.reply(`✅ Mode set to *${arg}*.`);
    },
  },

  {
    name: 'prefix',
    aliases: ['setprefix'],
    category: 'settings',
    description: 'Change the command prefix',
    usage: '.prefix !',
    ownerOnly: true,
    async execute(ctx) {
      const next = ctx.args[0];
      if (!next || next.length > 3) {
        return ctx.reply(`Current prefix: *${config.bot.prefix}*\nUsage: ${config.bot.prefix}prefix <new prefix>`);
      }
      config.bot.prefix = next;
      await ctx.reply(`✅ Prefix is now *${next}*`);
    },
  },

  {
    name: 'autotyping',
    aliases: ['typing'],
    category: 'settings',
    description: 'Toggle the typing indicator while working',
    usage: '.autotyping on|off',
    ownerOnly: true,
    async execute(ctx) {
      const arg = (ctx.args[0] || '').toLowerCase();
      if (!['on', 'off'].includes(arg)) {
        return ctx.reply(`autotyping is *${config.presence.autoTyping ? 'ON' : 'OFF'}*`);
      }
      config.presence.autoTyping = arg === 'on';
      await ctx.reply(`✅ autotyping ${arg === 'on' ? 'enabled' : 'disabled'}`);
    },
  },

  {
    name: 'markonline',
    aliases: ['online'],
    category: 'settings',
    description: 'Show the bot as online / invisible',
    usage: '.markonline on|off',
    ownerOnly: true,
    async execute(ctx) {
      const arg = (ctx.args[0] || '').toLowerCase();
      if (!['on', 'off'].includes(arg)) {
        return ctx.reply(`markOnlineOnConnect is *${config.presence.markOnline ? 'ON' : 'OFF'}*`);
      }
      config.presence.markOnline = arg === 'on';
      await ctx.sock.sendPresenceUpdate(arg === 'on' ? 'available' : 'unavailable');
      await ctx.reply(`✅ Presence ${arg === 'on' ? 'online' : 'invisible'}`);
    },
  },

  {
    name: 'channelfollow',
    aliases: ['autofollow'],
    category: 'settings',
    description: 'Toggle auto-follow of the channel on connect',
    usage: '.channelfollow on|off',
    ownerOnly: true,
    async execute(ctx) {
      const arg = (ctx.args[0] || '').toLowerCase();
      if (!['on', 'off'].includes(arg)) {
        return ctx.reply(`Channel auto-follow is *${config.channel.autoFollow ? 'ON' : 'OFF'}*`);
      }
      config.channel.autoFollow = arg === 'on';
      await ctx.reply(`✅ Channel auto-follow ${config.channel.autoFollow ? 'enabled' : 'disabled'}`);
    },
  },

  {
    name: 'settings',
    aliases: ['botsettings', 'config'],
    category: 'settings',
    description: 'Show the current settings',
    usage: '.settings',
    ownerOnly: true,
    async execute(ctx) {
      await ctx.reply(
        `*╭┈───〔 SETTINGS 〕┈───⊷*\n` +
        `*├✦ Mode:* ${config.bot.mode}\n` +
        `*├✦ Prefix:* ${config.bot.prefix}\n` +
        `*├✦ Auto-typing:* ${config.presence.autoTyping ? 'on' : 'off'}\n` +
        `*├✦ Mark online:* ${config.presence.markOnline ? 'on' : 'off'}\n` +
        `*├✦ Channel auto-follow:* ${config.channel.autoFollow ? 'on' : 'off'}\n` +
        `*├✦ Owner:* ${config.owner.number}\n` +
        `*╰───────────────────⊷*`
      );
    },
  },
];