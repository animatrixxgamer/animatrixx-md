import os from 'node:os';
import config from '../../config.js';
import { runtime } from '../lib/runtime.js';
import { formatUptime } from '../lib/text.js';
import { commandCount } from './index.js';

/**
 * WEB
 * ===
 * Commands that surface the control panel from inside WhatsApp — useful when
 * you are on your phone and just want the link or today's numbers.
 */

export default [
  {
    name: 'panel',
    aliases: ['dashboard', 'web'],
    category: 'web',
    description: 'Link + status of the web control panel',
    usage: '.panel',
    ownerOnly: true,
    async execute(ctx) {
      if (!config.panel.enabled) {
        return ctx.reply('🌐 The web panel is disabled (PANEL_ENABLED=0).');
      }

      const lines = [
        '*╭┈───〔 WEB PANEL 〕┈───⊷*',
        `*├✦ Status:* ${runtime.connected ? 'connected' : 'offline'}`,
        `*├✦ Port:* ${config.panel.port}`,
        `*├✦ Uptime:* ${formatUptime(Date.now() - runtime.startedAt)}`,
        `*├✦ Commands:* ${commandCount()}`,
        `*├✦ Log lines:* ${runtime.logs.length}`,
        '',
        `Open *http://<this-server-ip>:${config.panel.port}* in a browser.`,
        'The password is `PANEL_PASSWORD`, or the one printed in the console on first start.',
        '*╰───────────────────⊷*',
      ];
      return ctx.reply(lines.join('\n'));
    },
  },

  {
    name: 'counters',
    aliases: ['today', 'usage'],
    category: 'web',
    description: "Today's message and command counters",
    usage: '.counters',
    async execute(ctx) {
      const m = runtime.metrics;
      const top = Object.entries(runtime.commandCounts ?? {})
        .sort((a, b) => b[1] - a[1])
        .slice(0, 5)
        .map(([name, n]) => `*├✦ .${name}:* ${n}`);

      const lines = [
        `*╭┈───〔 STATS · ${m.date} 〕┈───⊷*`,
        `*├✦ Messages in:* ${m.msgsIn}`,
        `*├✦ Messages out:* ${m.msgsOut}`,
        `*├✦ Commands run:* ${m.commands}`,
        `*├✦ Guard actions:* ${m.guardActions}`,
        `*├✦ Errors:* ${m.errors}`,
        `*├✦ Heap:* ${(process.memoryUsage().heapUsed / 1048576).toFixed(1)} MB`,
        `*├✦ Load:* ${os.loadavg().map((n) => n.toFixed(2)).join(' / ')}`,
      ];
      if (top.length) lines.push('', '*Top commands*', ...top);
      lines.push('*╰───────────────────⊷*');
      return ctx.reply(lines.join('\n'));
    },
  },
];
