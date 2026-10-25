/**
 * Offline smoke test.
 *
 * Runs without a phone or a WhatsApp connection: it loads every command,
 * builds the menu, exercises the pure helpers, and then pushes synthetic
 * messages through the real pipeline (`createMessageHandler`) with a mock
 * socket so we can assert on what the bot would have replied.
 *
 *   npm run smoke
 */

import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

import config from '../config.js';
import { loadCommands, allCommands, commandCount, commandsByCategory } from '../src/commands/index.js';
import { buildMenu } from '../src/lib/menu.js';
import { calc } from '../src/lib/calc.js';
import { extractText, formatUptime, toUserJid } from '../src/lib/text.js';
import { findLinks, isGroupJid, isDirectJid, normalizeJid } from '../src/lib/filters.js';
import { createStore } from '../src/lib/store.js';
import {
  createMessageHandler,
  createParticipantHandler,
} from '../src/handlers/messages.js';

let passed = 0;
const ok = (label) => { passed++; console.log(`  ✔ ${label}`); };

console.log('\n[1] command registry');
const registry = loadCommands();
assert.ok(registry.size > 0, 'registry is empty');
ok(`loaded ${commandCount()} commands (${registry.size} names incl. aliases)`);

for (const cmd of allCommands()) {
  assert.equal(typeof cmd.name, 'string', 'command missing name');
  assert.equal(typeof cmd.execute, 'function', `${cmd.name} has no execute()`);
  assert.ok(cmd.category, `${cmd.name} has no category`);
  assert.ok(cmd.description, `${cmd.name} has no description`);
}
ok('every command has name/category/description/execute');

// aliases must not shadow a different command's canonical name
const byCat = commandsByCategory();
assert.ok(byCat.main?.length, 'no main commands');
ok(`categories: ${Object.keys(byCat).join(', ')}`);

console.log('\n[2] menu');
const menu = buildMenu({ uptimeMs: 125000, jid: config.owner.jid });
assert.ok(menu.includes(config.bot.name), 'menu missing bot name');
assert.ok(menu.includes(`${config.bot.prefix}menu`), 'menu missing .menu entry');
assert.ok(menu.includes('『 OWNER 』'), 'owner section missing for owner');
const userMenu = buildMenu({ uptimeMs: 125000, jid: 'stranger@s.whatsapp.net' });
assert.ok(!userMenu.includes('『 OWNER 』'), 'owner section leaked to a non-owner');
assert.ok(userMenu.includes('『 MAIN 』'), 'main section missing');
ok(`owner menu ${menu.length} chars, public menu ${userMenu.length} chars (owner section hidden)`);

console.log('\n[3] calc (no eval)');
assert.equal(calc('2 + 3 * (4 - 1)'), 11);
assert.equal(calc('2^10'), 1024);
assert.equal(calc('100 / 4 - 5'), 20);
assert.equal(calc('-3 + 10'), 7);
assert.throws(() => calc('process.exit()'), /unexpected/);
assert.throws(() => calc('2 +'), /missing closing|unexpected/);
assert.throws(() => calc('__proto__'), /unexpected/);
ok('arithmetic correct and arbitrary code rejected');

console.log('\n[4] text extraction');
assert.equal(extractText({ conversation: 'hi' }), 'hi');
assert.equal(extractText({ extendedTextMessage: { text: '.ping' } }), '.ping');
assert.equal(extractText({ imageMessage: { caption: 'cap' } }), 'cap');
assert.equal(extractText({ buttonsResponseMessage: { selectedDisplayText: 'ok' } }), 'ok');
assert.equal(extractText(undefined), '');
assert.equal(formatUptime(3723000), '1h 2m 3s');
assert.equal(toUserJid('+234 704 525 7764'), '2347045257764@s.whatsapp.net');
ok('all message shapes flattened');

console.log('\n[5] filters');
assert.deepEqual(findLinks('see https://a.com/x and http://b.org'), ['https://a.com/x', 'http://b.org']);
assert.ok(isGroupJid('123@g.us') && !isGroupJid('1@s.whatsapp.net'));
assert.ok(isDirectJid('1@s.whatsapp.net') && isDirectJid('99@lid') && !isDirectJid('1@newsletter'));
assert.equal(normalizeJid('2347045257764:12@s.whatsapp.net'), '2347045257764@s.whatsapp.net');
assert.equal(normalizeJid('99@lid'), '99@lid');
ok('links, group detection and LID-safe jid normalisation');

console.log('\n[6] full pipeline (mock socket)');
const sent = [];
const sock = {
  user: { id: '2347045257764:1@s.whatsapp.net' },
  async sendMessage(jid, content) { sent.push({ jid, content }); return { key: { id: 'x' } }; },
  async sendPresenceUpdate() {},
  async groupMetadata() {
    return {
      id: '123@g.us',
      subject: 'Test Group',
      participants: [
        { id: '2347045257764@s.whatsapp.net', admin: 'superadmin' },
        { id: '2349999999999@s.whatsapp.net', admin: null },
      ],
    };
  },
  async groupParticipantsUpdate() { return []; },
};

const tmp = path.join(process.cwd(), 'data', 'smoke-state.json');
await fs.rm(tmp, { force: true });
const store = createStore(tmp);
const handler = createMessageHandler({ sock, store, startedAt: Date.now() });
const participantHandler = createParticipantHandler({ sock, store });

const msg = (body, opts = {}) => ({
  type: 'notify',
  messages: [{
    key: {
      id: opts.id ?? `id-${Math.random().toString(36).slice(2)}`,
      remoteJid: opts.chat ?? '2347045257764@s.whatsapp.net',
      fromMe: false,
      participant: opts.participant,
    },
    messageTimestamp: Math.floor(Date.now() / 1000),
    message: { conversation: body },
  }],
});

const wait = (ms) => new Promise((r) => setTimeout(r, ms));
/** Run a message after the per-chat cooldown has expired. */
const run = async (body, opts) => {
  await wait(config.limits.cooldownMs + 60);
  await handler(msg(body, opts));
};

// 6a. non-commands and un-prefixed text are ignored
await handler(msg('hello there'));
await handler(msg('menu please'));
assert.equal(sent.length, 0, 'replied to something that was not a command');
ok('plain text ignored (no reply sent)');

// 6b. .ping from the owner produces a reply
await handler(msg('.ping', { id: 'p1' }));
assert.equal(sent.length, 1, '.ping produced no reply');
assert.match(sent[0].content.text, /Pong/);
ok('.ping → one reply');

// 6c. same message id is deduplicated
await handler(msg('.ping', { id: 'p1' }));
assert.equal(sent.length, 1, 'duplicate message id was answered twice');
ok('duplicate message id deduplicated');

// 6d. cooldown: a real command sent immediately after is suppressed
await handler(msg('.alive', { id: 'p2' }));
assert.equal(sent.length, 1, 'cooldown not applied');
ok('per-chat cooldown applied');

// 6e. unknown command is silently ignored (and does not consume cooldown)
await wait(config.limits.cooldownMs + 60);
await handler(msg('.definitelynotacommand', { id: 'p3' }));
assert.equal(sent.length, 1, 'replied to an unknown command');
ok('unknown command ignored');

// 6f. .menu works end to end
await run('.menu', { id: 'p4' });
assert.equal(sent.length, 2, '.menu produced no reply');
assert.match(sent[1].content.text, /ANIMATRIXX-MD/);
ok('.menu → full menu reply');

// 6g. owner-only command rejected from a non-owner
sent.length = 0;
await run('.mode self', { id: 'p5', participant: '2349999999999@s.whatsapp.net' });
assert.equal(sent.length, 1);
assert.match(sent[0].content.text, /owner-only/);
ok('owner-only command rejected for a stranger');

// 6h. admin-only command in a group rejected for a non-admin
sent.length = 0;
await run('.tagall hi', {
  id: 'p6',
  chat: '123@g.us',
  participant: '2349999999999@s.whatsapp.net',
});
assert.equal(sent.length, 1);
assert.match(sent[0].content.text, /Admins only/);
ok('admin-only command rejected for a non-admin');

// 6i. same command allowed for the owner (who is superadmin here)
sent.length = 0;
await run('.tagall hi', {
  id: 'p7',
  chat: '123@g.us',
  participant: '2347045257764@s.whatsapp.net',
});
assert.equal(sent.length, 1);
assert.ok(sent[0].content.mentions?.length === 2, 'tagall did not mention everyone');
ok(`.tagall → mentions ${sent[0].content.mentions.length} participants`);

// 6j. self mode blocks everyone else entirely
config.bot.mode = 'self';
sent.length = 0;
await handler(msg('.ping', { id: 'p8', participant: '2349999999999@s.whatsapp.net' }));
assert.equal(sent.length, 0, 'self mode leaked');
await run('.ping', {
  id: 'p9',
  participant: '2347045257764@s.whatsapp.net',
});
assert.equal(sent.length, 1, 'self mode blocked the owner');
config.bot.mode = 'public';
ok('self mode blocks strangers, still serves the owner');

// 6k. welcome/goodbye messages
sent.length = 0;
await store.set('welcome:123@g.us', 'Welcome #user to #group!');
await participantHandler({
  id: '123@g.us',
  participants: ['2348888888888@s.whatsapp.net'],
  action: 'add',
});
assert.equal(sent.length, 1);
assert.match(sent[0].content.text, /Welcome @2348888888888/);
ok('welcome template rendered with #user substituted');

// 6l. history replay (`append`) is never answered
sent.length = 0;
await handler({ type: 'append', messages: [{ key: { id: 'old', remoteJid: '2347045257764@s.whatsapp.net', fromMe: false }, message: { conversation: '.ping' } }] });
assert.equal(sent.length, 0, 'answered history replay');
ok('history replay (append) ignored');

// 6m. status broadcasts and channel posts are ignored
sent.length = 0;
await handler(msg('.ping', { id: 'p10', chat: 'status@broadcast' }));
await handler(msg('.ping', { id: 'p11', chat: 'abc@newsletter' }));
assert.equal(sent.length, 0, 'answered a status/channel post');
ok('status broadcast and channel posts ignored');

// 6n. very old messages are dropped (no reply storm after a restart)
sent.length = 0;
await handler({
  type: 'notify',
  messages: [{
    key: { id: 'old1', remoteJid: '2347045257764@s.whatsapp.net', fromMe: false },
    messageTimestamp: Math.floor(Date.now() / 1000) - 3600,
    message: { conversation: '.ping' },
  }],
});
assert.equal(sent.length, 0, 'answered a 1-hour-old message');
ok('stale messages (> maxAgeMinutes) dropped');

await fs.rm(tmp, { force: true });

console.log(`\n✅ ${passed} checks passed\n`);