import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import config from '../../config.js';
import { allCommands, findCommand } from './index.js';
import { formatUptime, jidToNumber } from '../lib/text.js';
import { getGuard } from '../lib/guard.js';

const exec = promisify(execFile);

/**
 * OPS PACK
 * ========
 * The commands you actually use at 2am: is it alive, what is it eating, can I
 * get the session out before the VPS dies, restart it, reload the commands.
 */

/** All groups the bot is currently in, with member counts. */
async function listGroups(sock) {
  try {
    const map = await sock.groupFetchAllParticipating();
    return Object.values(map).map((g) => ({
      id: g.id,
      subject: g.subject,
      size: g.participants?.length ?? 0,
    }));
  } catch {
    return [];
  }
}

export default [
  {
    name: 'health',
    aliases: ['status', 'diag', 'healthcheck'],
    category: 'ops',
    description: 'Memory, uptime, cache and connection state',
    usage: '.health',
    async execute(ctx) {
      const mem = process.memoryUsage();
      const guard = getGuard();
      const cached = guard ? [...guard.cache.values()].reduce((n, m) => n + m.size, 0) : 0;
      const viewOnce = guard ? [...guard.viewOnce.values()].reduce((n, m) => n + m.size, 0) : 0;
      const toMb = (b) => `${(b / 1024 / 1024).toFixed(1)} MB`;

      await ctx.reply(
        `*╭┈───〔 HEALTH 〕┈───⊷*\n` +
          `*├✦ Uptime:* ${formatUptime(process.uptime() * 1000)}\n` +
          `*├✦ Heap:* ${toMb(mem.heapUsed)} / ${toMb(mem.heapTotal)}\n` +
          `*├✦ RSS:* ${toMb(mem.rss)}\n` +
          `*├✦ Commands:* ${allCommands().length}\n` +
          `*├✦ Cached msgs:* ${cached}\n` +
          `*├✦ View-once held:* ${viewOnce}\n` +
          `*├✦ Node:* ${process.version}\n` +
          `*├✦ Load avg:* ${(process.loadavg?.() ?? [0, 0, 0]).map((n) => n.toFixed(2)).join(' / ')}\n` +
          `*╰───────────────────⊷*`
      );
    },
  },

  {
    name: 'groups',
    aliases: ['chats', 'mygroups', 'grouplist'],
    category: 'ops',
    description: 'Every group the bot is in',
    usage: '.groups',
    ownerOnly: true,
    async execute(ctx) {
      await ctx.reply('📋 Fetching groups…');
      const groups = await listGroups(ctx.sock);
      if (!groups.length) return ctx.reply('The bot is not in any group.');
      const rows = groups
        .sort((a, b) => b.size - a.size)
        .slice(0, 40)
        .map((g, i) => `*${i + 1}.* ${g.subject} — ${g.size} members`);
      await ctx.reply(`*╭┈───〔 ${groups.length} GROUPS 〕┈───⊷*\n${rows.join('\n')}\n*╰───────────────────⊷*`);
    },
  },

  {
    name: 'backup',
    aliases: ['savecreds', 'sessionbackup'],
    category: 'ops',
    description: 'Send yourself a zip of the session + settings',
    usage: '.backup',
    ownerOnly: true,
    async execute(ctx) {
      await ctx.reply('📦 Packing the session…');
      const dir = config.session.dir;
      const state = config.session.state;

      const targets = [];
      for (const p of [dir, state]) {
        const exists = await fs.stat(p).then(() => true).catch(() => false);
        if (exists) targets.push(p);
      }
      if (!targets.length) return ctx.reply('Nothing to back up — no session on disk yet.');

      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const out = path.join('/tmp', `amx-backup-${stamp}.zip`);

      try {
        // -r recursive, -q quiet, first arg is the output file
        await exec('zip', ['-r', '-q', out, ...targets.map((t) => path.basename(t))], {
          cwd: path.dirname(path.resolve(targets[0])),
          timeout: 60_000,
        });
      } catch (err) {
        return ctx.reply(`❌ zip failed: ${String(err?.stderr ?? err.message).slice(0, 200)}`);
      }

      const buffer = await fs.readFile(out);
      await fs.rm(out, { force: true });
      await ctx.sendMessage(
        ctx.chat,
        {
          document: buffer,
          fileName: `animatrixx-backup-${stamp}.zip`,
          mimetype: 'application/zip',
          caption:
            '🔐 *Session backup*\n' +
            '_Anyone with this file can control the WhatsApp account. Keep it private._',
        },
        { quoted: ctx.m }
      );
    },
  },

  {
    name: 'restart',
    aliases: ['reboot', 'relaunch'],
    category: 'ops',
    description: 'Restart the process',
    usage: '.restart',
    ownerOnly: true,
    async execute(ctx) {
      await ctx.reply('♻️ Restarting…');
      setTimeout(() => process.exit(0), 800);
    },
  },

  {
    name: 'reload',
    aliases: ['refresh', 'reloadcmds'],
    category: 'ops',
    description: 'Reload command modules without restarting',
    usage: '.reload',
    ownerOnly: true,
    async execute(ctx) {
      const { loadCommands } = await import('./index.js');
      loadCommands();
      await ctx.reply(`✅ Reloaded — *${allCommands().length}* commands live.`);
    },
  },

  {
    name: 'logs',
    aliases: ['log', 'taillog'],
    category: 'ops',
    description: 'Last lines of the bot log (if a log file is configured)',
    usage: '.logs [lines]',
    ownerOnly: true,
    async execute(ctx) {
      const n = Math.min(80, Math.max(5, Number(ctx.args[0]) || 30));
      const file = config.session.logFile;
      try {
        const raw = await fs.readFile(file, 'utf8');
        const tail = raw.trim().split('\n').slice(-n).join('\n');
        await ctx.reply(`*Last ${n} lines:*\n\`\`\`\n${tail.slice(-3000)}\n\`\`\``);
      } catch {
        await ctx.reply(
          `No log file at \`${file}\`.\n` +
            'Start the bot with `node index.js 2>&1 | tee -a data/bot.log` to get one.'
        );
      }
    },
  },

  {
    name: 'setpp',
    aliases: ['setprofilepic', 'botpic'],
    category: 'ops',
    description: 'Set the bot profile picture from the quoted image',
    usage: '.setpp (reply to an image)',
    ownerOnly: true,
    async execute(ctx) {
      const { downloadMedia, mediaNode } = await import('../lib/media.js');
      const src = ctx.quoted?.message && mediaNode(ctx.quoted.message) ? ctx.quoted : mediaNode(ctx.m.message) ? ctx.m : null;
      if (!src) return ctx.reply('Reply to an image.');
      const buffer = await downloadMedia(src, ctx.sock);
      await ctx.sock.updateProfilePicture(ctx.sock.user.id, buffer);
      await ctx.reply('✅ Profile picture updated.');
    },
  },

  {
    name: 'setbotname',
    aliases: ['renamebot', 'botname'],
    category: 'ops',
    description: 'Change the bot account’s display name',
    usage: '.setbotname ANIMATRIXX',
    ownerOnly: true,
    async execute(ctx) {
      const name = ctx.args.join(' ').trim();
      if (!name) return ctx.reply(`Usage: ${config.bot.prefix}setbotname <name>`);
      await ctx.sock.updateProfileName(name);
      await ctx.reply(`✅ Account name set to *${name}*`);
    },
  },

  {
    name: 'broadcast',
    aliases: ['announce', 'bc'],
    category: 'ops',
    description: 'Send one message to every group',
    usage: '.broadcast <text>',
    ownerOnly: true,
    async execute(ctx) {
      const text = ctx.args.join(' ').trim();
      if (!text) return ctx.reply(`Usage: ${config.bot.prefix}broadcast <text>`);

      const groups = await listGroups(ctx.sock);
      if (!groups.length) return ctx.reply('No groups to broadcast to.');

      await ctx.reply(`📢 Sending to *${groups.length}* groups…`);
      let ok = 0;
      for (const g of groups) {
        try {
          await ctx.sock.sendMessage(g.id, { text });
          ok += 1;
          await new Promise((r) => setTimeout(r, 1200)); // stay under the rate limit
        } catch {
          /* skipped: left the group / banned */
        }
      }
      await ctx.reply(`✅ Delivered to *${ok}/${groups.length}* groups.`);
    },
  },

  {
    name: 'sysinfo',
    aliases: ['server', 'vps'],
    category: 'ops',
    description: 'Host details: CPU, RAM, disk',
    usage: '.sysinfo',
    ownerOnly: true,
    async execute(ctx) {
      const os = await import('node:os');
      const total = os.totalmem();
      const free = os.freemem();
      const gib = (b) => (b / 1024 ** 3).toFixed(1);
      let disk = '—';
      try {
        const { stdout } = await exec('df', ['-h', '/'], { encoding: 'utf8' });
        disk = stdout.trim().split('\n').pop() ?? '—';
      } catch {
        /* not a unix box */
      }
      await ctx.reply(
        `*╭┈───〔 HOST 〕┈───⊷*\n` +
          `*├✦ OS:* ${os.type()} ${os.release()}\n` +
          `*├✦ CPU:* ${os.cpus().length}× ${os.cpus()[0]?.model ?? '?'}\n` +
          `*├✦ RAM:* ${gib(total - free)} / ${gib(total)} GB used\n` +
          `*├✦ Load:* ${os.loadavg().map((n) => n.toFixed(2)).join(' / ')}\n` +
          `*├✦ Disk:* ${disk}\n` +
          `*╰───────────────────⊷*`
      );
    },
  },

  {
    name: 'cmdcount',
    aliases: ['total'],
    category: 'ops',
    description: 'How many commands are registered, by category',
    usage: '.cmdcount',
    async execute(ctx) {
      const byCat = {};
      for (const cmd of allCommands()) {
        const cat = cmd.category ?? 'main';
        byCat[cat] = (byCat[cat] ?? 0) + 1;
      }
      const rows = Object.entries(byCat)
        .sort((a, b) => b[1] - a[1])
        .map(([cat, n]) => `*├✦ ${cat}:* ${n}`);
      await ctx.reply(`*╭┈───〔 COMMANDS ${allCommands().length} 〕┈───⊷*\n${rows.join('\n')}\n*╰───────────────────⊷*`);
    },
  },

  {
    name: 'where',
    aliases: ['findcmd', 'which'],
    category: 'ops',
    description: 'Look up a command by name or alias',
    usage: '.where kick',
    async execute(ctx) {
      const word = ctx.args[0];
      if (!word) return ctx.reply(`Usage: ${config.bot.prefix}where <command>`);
      const cmd = findCommand(word);
      if (!cmd) return ctx.reply(`No command named *${word}*.`);
      await ctx.reply(
        `*${config.bot.prefix}${cmd.name}*\n` +
          `Category: ${cmd.category ?? 'main'}\n` +
          `Aliases: ${(cmd.aliases ?? []).map((a) => config.bot.prefix + a).join(', ') || '—'}\n` +
          `Owner: ${cmd.ownerOnly ? 'yes' : 'no'} · Admin: ${cmd.adminOnly ? 'yes' : 'no'}\n` +
          `Usage: ${cmd.usage ?? config.bot.prefix + cmd.name}`
      );
    },
  },

  {
    name: 'jid',
    aliases: ['chatid', 'getjid'],
    category: 'ops',
    description: 'Show the raw JID of this chat',
    usage: '.jid',
    async execute(ctx) {
      await ctx.reply(
        `*Chat:* \`${ctx.chat}\`\n*You:* \`${jidToNumber(ctx.sender)}\`\n*Group id:* ${ctx.isGroup ? 'yes' : 'no'}`
      );
    },
  },
];
