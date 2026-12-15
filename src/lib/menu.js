import { commandsByCategory, commandCount } from '../commands/index.js';
import { formatUptime } from './text.js';
import config from '../../config.js';

const CATEGORY_TITLES = {
  main: 'MAIN',
  group: 'GROUP',
  moderation: 'MODERATION',
  media: 'MEDIA',
  tools: 'TOOLS',
  ai: 'AI',
  fun: 'FUN',
  economy: 'ECONOMY',
  ops: 'OPS',
  owner: 'OWNER',
  settings: 'SETTINGS',
  attack: 'ATTACK',
};

/** Categories only the owner should see in `.menu`. */
const OWNER_ONLY = new Set(['OWNER', 'ATTACK']);

/**
 * Build the big `.menu` message.
 *
 * Deliberately uses WhatsApp's own inline formatting (`*bold*`) so it looks
 * native in the chat — no images, no HTML.
 */
export function buildMenu({ uptimeMs = 0, jid = '' } = {}) {
  const prefix = config.bot.prefix;
  const byCat = commandsByCategory();
  const total = commandCount();
  const isOwner = jid === config.owner.jid;

  const header = [
    `*╭┈───〔 ${config.bot.name} 〕┈───⊷*`,
    `*├✦ Owner:* ${config.bot.ownerName}`,
    `*├✦ Commands:* ${total}`,
    `*├✦ Runtime:* ${formatUptime(uptimeMs)}`,
    `*├✦ Prefix:* ${prefix}`,
    `*├✦ Mode:* ${config.bot.mode}`,
    `*├✦ Version:* ${config.bot.version}`,
    `*╰───────────────────⊷*`,
    '',
  ].join('\n');

  const sections = Object.entries(byCat).map(([cat, list]) => {
    const title = CATEGORY_TITLES[cat] ?? cat.toUpperCase();
    const lines = list.map((cmd) => {
      const suffix = cmd.ownerOnly ? ' `owner`' : '';
      return `*┋ ⬡ ${prefix}${cmd.name}* — ${cmd.description ?? ''}${suffix}`;
    });
    return [`『 ${title} 』`, '╭───────────────────⊷', ...lines, '╰───────────────────⊷'].join('\n');
  });

  const tail = [
    '',
    `*${prefix}help <command>* — details for one command`,
    `*${prefix}channel* — join ${config.channel.name}`,
    '',
    `> *© ${config.bot.name} — for learning, not for harm*`,
  ].join('\n');

  // Owner-only sections are hidden from everyone else, same as the bots
  // your friends run.
  const visible = isOwner
    ? sections
    : sections.filter(
        (s) =>
          !s.startsWith('『 OWNER 』') &&
          !s.startsWith('『 OPS 』') &&
          !s.startsWith('『 ATTACK 』')
      );

  return [header, ...visible, tail].join('\n');
}
