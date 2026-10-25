/**
 * Text helpers.
 *
 * A WhatsApp message can carry its text in half a dozen different fields
 * depending on what kind of message it is. `extractText` flattens them all
 * into one string so the command router only ever has to look one place.
 */

const FIELDS = [
  ['conversation', null],
  ['extendedTextMessage', 'text'],
  ['imageMessage', 'caption'],
  ['videoMessage', 'caption'],
  ['documentMessage', 'caption'],
  ['buttonsResponseMessage', 'selectedDisplayText'],
  ['listResponseMessage', 'title'],
  ['templateButtonReplyMessage', 'selectedDisplayText'],
  ['interactiveResponseMessage', 'body'],
];

/** @param {object|undefined} message the `message` property of a WAMessage */
export function extractText(message) {
  if (!message) return '';
  for (const [key, sub] of FIELDS) {
    const node = message[key];
    if (!node) continue;
    const value = sub ? node[sub] : node;
    if (typeof value === 'string' && value.length) return value;
  }
  // Edited / view-once wrappers hide the real body one level deeper.
  if (message.editedMessage) return extractText(message.editedMessage);
  if (message.viewOnceMessage) return extractText(message.viewOnceMessage.viewOnceMessage);
  if (message.ephemeralMessage) return extractText(message.ephemeralMessage.message);
  return '';
}

/** 1234567 -> "1h 2m 3s" */
export function formatUptime(ms) {
  const s = Math.floor(ms / 1000);
  const d = Math.floor(s / 86400);
  const h = Math.floor((s % 86400) / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const parts = [];
  if (d) parts.push(`${d}d`);
  if (h) parts.push(`${h}h`);
  if (m) parts.push(`${m}m`);
  parts.push(`${sec}s`);
  return parts.join(' ');
}

/** '2347045257764@s.whatsapp.net' -> '2347045257764' */
export function jidToNumber(jid = '') {
  return String(jid).split('@')[0].split(':')[0];
}

/** Normalise any JID / phone-ish string to `<digits>@s.whatsapp.net`. */
export function toUserJid(input) {
  const raw = String(input || '').trim();
  if (raw.includes('@')) return raw;
  return `${raw.replace(/\D/g, '')}@s.whatsapp.net`;
}

/** Capitalise the first letter, lowercase the rest. */
export function titleCase(str) {
  return String(str).replace(/\b\w/g, (c) => c.toUpperCase());
}
