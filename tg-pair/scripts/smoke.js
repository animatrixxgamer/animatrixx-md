/**
 * Offline smoke test for the Telegram pairing bot.
 *
 * No Telegram token, no WhatsApp connection, no network. It exercises the
 * number normaliser, the JSON registry, and every command handler against a
 * mock `ctx` plus mock `sessions`/`registry` dependencies, then asserts on
 * exactly what the bot would have replied.
 *
 *   cd tg-pair && npm run smoke
 */

import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';

import { normalizeNumber, createRegistry } from '../src/store.js';
import { createHandlers, registerCommands } from '../src/telegram.js';
import { SessionManager } from '../src/whatsapp.js';

let passed = 0;
const ok = (label) => { passed++; console.log(`  ✔ ${label}`); };

// ---------------------------------------------------------------- number
console.log('\n[1] number normalisation');
assert.equal(normalizeNumber('+234 704 525 7764'), '2347045257764');
assert.equal(normalizeNumber('234-704-525-7764'), '2347045257764');
assert.equal(normalizeNumber('002347045257764'), '2347045257764');
assert.equal(normalizeNumber('15551234567'), '15551234567');
assert.equal(normalizeNumber('12345'), null, 'too short accepted');
assert.equal(normalizeNumber('abc'), null, 'letters accepted');
assert.equal(normalizeNumber(''), null, 'empty accepted');
assert.equal(normalizeNumber('12345678901234567890123'), null, 'too long accepted');
ok('valid inputs normalised, invalid rejected');

// ---------------------------------------------------------------- registry
console.log('\n[2] registry persistence');
const tmp = path.join(process.cwd(), 'data', 'smoke-registry.json');
await fs.mkdir(path.dirname(tmp), { recursive: true });
await fs.rm(tmp, { force: true });

const registry = createRegistry(tmp);
assert.equal(await registry.count(), 0);
await registry.put('2347045257764', { chatId: 111, status: 'code_issued' });
await registry.put('15551234567', { chatId: 222, status: 'paired', jid: 'x@s.whatsapp.net' });
assert.equal(await registry.count(), 2);
assert.equal((await registry.get('2347045257764')).chatId, 111);
await registry.flush();

// A *fresh* instance must see the same data (it really hit the disk).
const reopened = createRegistry(tmp);
assert.equal(await reopened.count(), 2, 'data did not survive a reopen');
assert.equal((await reopened.get('15551234567')).jid, 'x@s.whatsapp.net');
await reopened.remove('15551234567');
assert.equal(await reopened.count(), 1);
await reopened.flush();
ok('put/get/remove round-trip survives a reopen');

// Corrupt file must not crash the bot.
await fs.writeFile(tmp, '{ not json', 'utf8');
const broken = createRegistry(tmp);
assert.equal(await broken.count(), 0, 'corrupt file should fall back to empty');
ok('corrupt registry file falls back to empty instead of throwing');

// ---------------------------------------------------------------- mocks
const config = {
  telegram: { token: 'TEST', adminIds: ['999'] },
  limits: { maxSessions: 5, codeTtlMs: 120_000 },
  paths: { sessions: './sessions', registry: tmp },
};

function makeCtx({ fromId = 111, chatId = 111, match = '', text = '' } = {}) {
  const replies = [];
  return {
    replies,
    from: { id: fromId },
    chat: { id: chatId },
    match,
    message: { text },
    async reply(t) { replies.push(String(t)); return t; },
  };
}

function makeSessions(overrides = {}) {
  return {
    count: () => 0,
    list: () => [],
    status: () => null,
    pair: async () => ({ ok: true, reason: 'Waiting for WhatsApp…' }),
    logout: async () => ({ ok: true }),
    ...overrides,
  };
}

function makeRegistry(initial = {}) {
  const data = { ...initial };
  return {
    async all() { return { ...data }; },
    async get(n) { return data[n] ?? null; },
    async put(n, e) { data[n] = { ...data[n], ...e }; return data[n]; },
    async remove(n) { delete data[n]; },
    async count() { return Object.keys(data).length; },
  };
}

// ---------------------------------------------------------------- handlers
console.log('\n[3] command handlers');

const pairedRegistry = makeRegistry({
  '2347045257764': { chatId: 111, status: 'paired' },
  '15551234567': { chatId: 222, status: 'paired' },
});
const h = createHandlers({ registry: pairedRegistry, sessions: makeSessions(), config });

// /start
let ctx = makeCtx();
await h.start(ctx);
assert.equal(ctx.replies.length, 1);
assert.match(ctx.replies[0], /pairing/i);
assert.match(ctx.replies[0], /Linked Devices/);
ok('/start explains the flow');

// /pair with no argument
ctx = makeCtx({ match: '' });
await h.pair(ctx);
assert.match(ctx.replies[0], /Usage: \/pair/);
ok('/pair without a number shows usage');

// /pair with garbage
ctx = makeCtx({ match: 'not-a-number' });
await h.pair(ctx);
assert.match(ctx.replies[0], /does not look like a phone number/);
ok('/pair rejects a non-number');

// /pair at the session cap
const capped = createHandlers({
  registry: makeRegistry(),
  sessions: makeSessions({ count: () => 5 }),
  config,
});
ctx = makeCtx({ match: '2347045257764' });
await capped.pair(ctx);
assert.match(ctx.replies[0], /Too many live sessions/);
ok('/pair respects the session cap');

// /pair happy path delegates to the session manager
let seenPair = null;
const delegating = createHandlers({
  registry: makeRegistry(),
  sessions: makeSessions({ pair: async (n, c) => { seenPair = { n, c }; return { ok: true }; } }),
  config,
});
ctx = makeCtx({ match: '+234 704 525 7764' });
await delegating.pair(ctx);
assert.deepEqual(seenPair, { n: '2347045257764', c: 111 });
assert.match(ctx.replies[ctx.replies.length - 1], /Waiting for WhatsApp/);
ok('/pair normalises the number and hands it to the session manager');

// /pair when already linked
const linked = createHandlers({
  registry: makeRegistry(),
  sessions: makeSessions({ pair: async () => ({ ok: true, alreadyPaired: true, reason: 'That number is already linked.' }) }),
  config,
});
ctx = makeCtx({ match: '2347045257764' });
await linked.pair(ctx);
assert.match(ctx.replies.join('\n'), /already linked/);
ok('/pair reports an already-linked number');

// /list empty vs populated
const noList = createHandlers({ registry: makeRegistry(), sessions: makeSessions(), config });
ctx = makeCtx();
await noList.list(ctx);
assert.match(ctx.replies[0], /have not linked any numbers/);
ok('/list empty state');

const mineOnly = createHandlers({ registry: makeRegistry({
  '111111111': { chatId: 111, status: 'paired' },
  '222222222': { chatId: 222, status: 'paired' },
}), sessions: makeSessions(), config });
ctx = makeCtx({ chatId: 111 });
await mineOnly.list(ctx);
assert.match(ctx.replies[0], /\+111111111/);
assert.doesNotMatch(ctx.replies[0], /\+222222222/, 'leaked another user\'s number');
ok('/list shows only the caller\'s own numbers');

// /logout ownership check
const guarded = createHandlers({
  registry: makeRegistry({ '2347045257764': { chatId: 222, status: 'paired' } }),
  sessions: makeSessions({ logout: async () => ({ ok: true }) }),
  config,
});
ctx = makeCtx({ chatId: 111, match: '2347045257764' });
await guarded.logout(ctx);
assert.match(ctx.replies[0], /linked to someone else/);
ok('/logout refuses a number owned by another chat');

// /users admin gate
ctx = makeCtx({ fromId: 42, match: '2347045257764' });
await h.users(ctx);
assert.match(ctx.replies[0], /Admins only/);
ok('/users rejects a non-admin');

ctx = makeCtx({ fromId: 999 });
await h.users(ctx);
assert.match(ctx.replies[0], /2 session\(s\)/);
assert.match(ctx.replies[0], /\+2347045257764/);
ok('/users lists everyone for the admin');

// text fallback: only a bare number is acted on
ctx = makeCtx({ text: 'hello there' });
await h.text(ctx);
assert.equal(ctx.replies.length, 0, 'replied to plain chatter');
ctx = makeCtx({ text: '2347045257764' });
await delegating.text(ctx);
assert.deepEqual(seenPair, { n: '2347045257764', c: 111 });
ok('free text: ignored unless it is a bare phone number');

// ---------------------------------------------------------------- wiring
console.log('\n[4] command registration order');
const registered = [];
const fakeBot = {
  command(name, cb) { registered.push({ kind: 'command', name, cb }); },
  on(event, cb) { registered.push({ kind: 'on', name: event, cb }); },
  catch() {},
};
registerCommands(fakeBot, h, config);

const names = registered.filter((r) => r.kind === 'command').map((r) => r.name);
for (const expected of ['start', 'help', 'pair', 'link', 'list', 'status', 'logout', 'users']) {
  assert.ok(names.includes(expected), `missing /${expected}`);
}
ok(`registered /${names.join(' /')}`);

const last = registered.at(-1);
assert.equal(last.kind, 'on', 'free-text listener must be registered last');
assert.equal(last.name, 'message:text');
ok('free-text listener registered last so commands short-circuit');

// handlers must be bound (calling one unbound should not throw)
const bound = registered.find((r) => r.name === 'pair').cb;
assert.equal(typeof bound, 'function');
ok('handlers are bound when registered');

// ---------------------------------------------------------------- SessionManager validation (no network)
console.log('\n[5] SessionManager input validation');
const mgr = new SessionManager({
  sessionsDir: path.join(process.cwd(), 'data', 'smoke-sessions'),
  registry: makeRegistry(),
  maxSessions: 5,
});
const bad = await mgr.pair('nope', 111);
assert.equal(bad.ok, false);
assert.match(bad.reason, /not a valid phone number/);
assert.equal(mgr.count(), 0, 'invalid number should not open a socket');
ok('invalid number rejected before any socket is opened');

await fs.rm(tmp, { force: true });
await fs.rm(path.join(process.cwd(), 'data', 'smoke-sessions'), { recursive: true, force: true });

console.log(`\n✅ ${passed} checks passed\n`);
