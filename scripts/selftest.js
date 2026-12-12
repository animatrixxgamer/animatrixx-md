/**
 * SELF-TEST
 * =========
 * Runs the whole command registry against a fake socket. No WhatsApp
 * connection, no network, no real accounts — it just proves every module
 * loads, every command can be executed, and the guard reacts to the events
 * it is supposed to react to.
 *
 *     node scripts/selftest.js
 */

import assert from 'node:assert';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

process.env.SESSION_DIR = './auth-test';
process.env.STATE_FILE = path.join(os.tmpdir(), `amx-test-${Date.now()}.json`);

const { createStore } = await import('../src/lib/store.js');
const { loadCommands, allCommands, findCommand } = await import('../src/commands/index.js');
const { attachGuard, getGuard } = await import('../src/lib/guard.js');
const config = (await import('../config.js')).default;

// --------------------------------------------------------------------
// fake socket
// --------------------------------------------------------------------
function fakeSock() {
  const handlers = new Map();
  const sent = [];
  const sock = {
    sent,
    user: { id: '9990001111@s.whatsapp.net', name: 'Test Bot' },
    ev: {
      on(name, fn) {
        if (!handlers.has(name)) handlers.set(name, []);
        handlers.get(name).push(fn);
      },
    },
    async sendMessage(chat, content, opts) {
      sent.push({ chat, content, opts });
      return { key: { id: `msg-${sent.length}`, remoteJid: chat } };
    },
    async readMessages() {},
    async groupMetadata() {
      return {
        id: '123@g.us',
        subject: 'Test Group',
        participants: [
          { id: '9990001111@s.whatsapp.net', admin: 'admin' },
          { id: '2348000000001@s.whatsapp.net', admin: null },
        ],
      };
    },
    async groupSettingUpdate() {},
    async groupParticipantsUpdate() {},
    async groupLeave() {},
    async groupInviteCode() {
      return 'TESTINVITE123';
    },
    async groupRevokeInvite() {
      return 'NEWINVITE456';
    },
    async updateProfilePicture() {},
    async updateProfileName() {},
    async sendPresenceUpdate() {},
    async groupFetchAllParticipating() {
      return {};
    },
    emit(name, payload) {
      return Promise.all((handlers.get(name) ?? []).map((fn) => fn(payload)));
    },
  };
  return sock;
}

function makeCtx(sock, store, overrides = {}) {
  const chat = overrides.chat ?? '123@g.us';
  const sender = overrides.sender ?? config.owner.jid;
  const replies = [];
  const ctx = {
    sock,
    store,
    config,
    startedAt: Date.now(),
    m: { key: { remoteJid: chat, id: 'abc', participant: sender }, message: {} },
    chat,
    sender,
    isOwner: true,
    isGroup: chat.endsWith('@g.us'),
    groupMeta: {
      participants: [
        { id: '9990001111@s.whatsapp.net', admin: 'admin' },
        { id: '2348000000001@s.whatsapp.net', admin: null },
      ],
    },
    body: '',
    text: overrides.text ?? '',
    args: overrides.args ?? [],
    command: null,
    quoted: overrides.quoted ?? null,
    quotedText: overrides.quotedText ?? '',
    targetJid: () => overrides.targetJid ?? null,
    async reply(text, mentions = []) {
      replies.push(text);
      await sock.sendMessage(chat, { text, mentions });
      return { key: { id: `r-${replies.length}` } };
    },
    sendMessage: sock.sendMessage,
    replies,
    ...overrides,
  };
  return ctx;
}

// --------------------------------------------------------------------
// run
// --------------------------------------------------------------------
let pass = 0;
let fail = 0;

async function test(name, fn) {
  try {
    await fn();
    pass += 1;
    console.log(`  ✅ ${name}`);
  } catch (err) {
    fail += 1;
    console.log(`  ❌ ${name} — ${err.message}`);
  }
}

console.log('\n═══ ANIMATRIXX-MD self-test ═══\n');

const store = createStore(process.env.STATE_FILE);
loadCommands();

console.log(`registry: ${allCommands().length} commands\n`);

// ---- 1. every command must be runnable -----------------------------
console.log('• command execution');
const SKIP_EXEC = new Set(['restart']); // would kill the test process
for (const cmd of allCommands()) {
  if (SKIP_EXEC.has(cmd.name)) continue;
  await test(`.${cmd.name}`, async () => {
    const sock = fakeSock();
    const ctx = makeCtx(sock, store, {
      args: [],
      text: '',
      quotedText: '',
    });
    ctx.command = cmd;
    await cmd.execute(ctx);
    // A command may legitimately send nothing (e.g. .delete with no quote
    // replies with an error), but it must not throw.
  });
}

// ---- 2. registry sanity --------------------------------------------
console.log('\n• registry');
await test('no duplicate canonical names', () => {
  const seen = new Set();
  for (const cmd of allCommands()) {
    assert.ok(!seen.has(cmd.name), `duplicate: ${cmd.name}`);
    seen.add(cmd.name);
  }
});

await test('every command has a description and category', () => {
  for (const cmd of allCommands()) {
    assert.ok(cmd.description, `${cmd.name} has no description`);
    assert.ok(cmd.category, `${cmd.name} has no category`);
  }
});

await test('aliases resolve to the right command', () => {
  assert.equal(findCommand('s')?.name, 'sticker');
  assert.equal(findCommand('bal')?.name, 'balance');
  assert.equal(findCommand('tt')?.name, 'tiktok');
});

// ---- 3. guard: cache + antidelete ----------------------------------
console.log('\n• guard');

const guardSock = fakeSock();
const guardStore = createStore(path.join(os.tmpdir(), `amx-guard-${Date.now()}.json`));
attachGuard({ sock: guardSock, store: guardStore });
const guard = getGuard();

const CHAT = '123@g.us';
const USER = '2348000000001@s.whatsapp.net';

function upsert(id, text, extra = {}) {
  return {
    type: 'notify',
    messages: [
      {
        key: { remoteJid: CHAT, id, participant: USER, fromMe: false },
        pushName: 'Tester',
        messageTimestamp: Math.floor(Date.now() / 1000),
        message: { conversation: text },
        ...extra,
      },
    ],
  };
}

await test('guard caches inbound messages', async () => {
  await guardSock.emit('messages.upsert', upsert('m1', 'hello world'));
  const recent = guard.recent(CHAT, 5);
  assert.equal(recent.length, 1);
  assert.equal(recent[0].text, 'hello world');
});

await test('antidelete reposts a revoked message', async () => {
  await guardStore.set(`guard:${CHAT}`, { antidelete: true });
  const before = guardSock.sent.length;

  await guardSock.emit('messages.upsert', {
    type: 'notify',
    messages: [
      {
        key: { remoteJid: CHAT, id: 'del-1', fromMe: false },
        message: {
          protocolMessage: {
            type: 0,
            key: { remoteJid: CHAT, id: 'm1' },
          },
        },
      },
    ],
  });
  await new Promise((r) => setTimeout(r, 700));

  const after = guardSock.sent.slice(before);
  assert.ok(after.length > 0, 'nothing was reposted');
  const flat = JSON.stringify(after);
  assert.ok(flat.includes('hello world'), 'repost lost the message body');
  assert.ok(flat.includes('Deleted message'), 'repost missing header');
});

await test('antilink deletes a link message', async () => {
  await guardStore.set(`guard:${CHAT}`, { antilink: true });
  const before = guardSock.sent.length;
  await guardSock.emit('messages.upsert', upsert('m2', 'join https://evil.example/x'));
  const after = guardSock.sent.slice(before);
  assert.ok(
    after.some((s) => s.content?.delete),
    'no delete stanza was sent'
  );
});

await test('clean text passes antilink untouched', async () => {
  const before = guardSock.sent.length;
  await guardSock.emit('messages.upsert', upsert('m3', 'good morning everyone'));
  const after = guardSock.sent.slice(before).filter((s) => s.content?.delete);
  assert.equal(after.length, 0);
});

await test('word filter deletes the message', async () => {
  await guardStore.set(`guard:${CHAT}`, {});
  await guardStore.set(`filter:${CHAT}`, ['idiot']);
  const before = guardSock.sent.length;
  await guardSock.emit('messages.upsert', upsert('m4', 'you are an IDIOT'));
  const after = guardSock.sent.slice(before);
  assert.ok(after.some((s) => s.content?.delete), 'filtered word was not deleted');
});

await test('warnings accumulate', async () => {
  const count = await guard.addWarn(CHAT, USER, 'test');
  assert.ok(count >= 1);
  const list = await guard.listWarns(CHAT);
  assert.ok(Object.keys(list).length >= 1);
  await guard.clearWarns(CHAT, USER);
  const after = await guard.listWarns(CHAT);
  assert.equal(Object.keys(after).length, 0);
});

// ---- 4. economy ----------------------------------------------------
console.log('\n• economy');
const { wallet, add, take, leaderboard } = await import('../src/lib/economy.js');

await test('wallet starts at the configured balance', async () => {
  const w = await wallet(store, '2348111111111@s.whatsapp.net');
  assert.equal(w.bal, config.economy.startBalance);
});

await test('cannot overspend', async () => {
  const jid = '2348222222222@s.whatsapp.net';
  await wallet(store, jid);
  assert.equal(await take(store, jid, 10 ** 9), false);
  assert.equal(await take(store, jid, 100), true);
});

await test('leaderboard sorts by balance', async () => {
  const jid = '2348333333333@s.whatsapp.net';
  await wallet(store, jid);
  await add(store, jid, 99_999);
  const top = await leaderboard(store, 5);
  assert.equal(top[0].jid, jid);
});

// ---- 5. real command behaviour -------------------------------------
console.log('\n• behaviour');
await test('.ping replies with pong', async () => {
  const sock = fakeSock();
  const ctx = makeCtx(sock, store);
  await findCommand('ping').execute(ctx);
  assert.ok(/pong/i.test(ctx.replies[0]));
});

await test('.menu lists the new categories', async () => {
  const sock = fakeSock();
  const ctx = makeCtx(sock, store);
  await findCommand('menu').execute(ctx);
  const text = ctx.replies[0];
  for (const cat of ['MEDIA', 'MODERATION', 'ECONOMY', 'FUN']) {
    assert.ok(text.includes(cat), `menu missing ${cat}`);
  }
});

await test('.slots charges the wallet', async () => {
  const sock = fakeSock();
  const jid = '2348444444444@s.whatsapp.net';
  const before = (await wallet(store, jid)).bal;
  const ctx = makeCtx(sock, store, { sender: jid, args: ['100'], text: '100' });
  await findCommand('slots').execute(ctx);
  const after = (await wallet(store, jid)).bal;
  assert.notEqual(after, before, 'no money moved');
});

await test('.note save + recall round trip', async () => {
  const sock = fakeSock();
  const ctx = makeCtx(sock, store, { args: ['save', 'rules', 'be', 'nice'], text: 'save rules be nice' });
  await findCommand('note').execute(ctx);

  const ctx2 = makeCtx(sock, store, { args: ['rules'], text: 'rules' });
  await findCommand('note').execute(ctx2);
  assert.ok(ctx2.replies[0].includes('be nice'));
});

await test('.afk stores a reason', async () => {
  const sock = fakeSock();
  const jid = '2348555555555@s.whatsapp.net';
  const ctx = makeCtx(sock, store, { sender: jid, args: ['sleeping'], text: 'sleeping' });
  await findCommand('afk').execute(ctx);
  const saved = await store.get(`afk:${jid}`);
  assert.equal(saved.reason, 'sleeping');
});

await test('.health reports numbers', async () => {
  const sock = fakeSock();
  const ctx = makeCtx(sock, store);
  await findCommand('health').execute(ctx);
  assert.ok(/Heap/.test(ctx.replies[0]));
});

// --------------------------------------------------------------------
console.log(`\n═══ ${pass} passed, ${fail} failed ═══\n`);
await fs.rm(process.env.STATE_FILE, { force: true }).catch(() => {});
process.exit(fail ? 1 : 0);
