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

// ---- 6. reminders ---------------------------------------------------
console.log('\n• reminders');
const schedule = await import('../src/lib/schedule.js');

await test('duration parser understands units', () => {
  assert.equal(schedule.parseDuration('10m'), 600_000);
  assert.equal(schedule.parseDuration('1h30m'), 5_400_000);
  assert.equal(schedule.parseDuration('2 days'), 172_800_000);
  assert.equal(schedule.parseDuration('soon'), null);
});

await test('.remind queues a reminder', async () => {
  const sock = fakeSock();
  const ctx = makeCtx(sock, store, { args: ['10m', 'drink', 'water'], text: '10m drink water' });
  await findCommand('remind').execute(ctx);
  const jobs = await schedule.listJobs(store, '123@g.us');
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].text, 'drink water');
  assert.ok(ctx.replies[0].includes('Reminder set'));
});

await test('.reminders lists pending jobs', async () => {
  const sock = fakeSock();
  const ctx = makeCtx(sock, store);
  await findCommand('reminders').execute(ctx);
  assert.ok(ctx.replies[0].includes('drink water'));
});

await test('scheduler delivers a due reminder', async () => {
  await store.set('jobs', [
    { id: 'due1', chat: '123@g.us', at: Date.now() - 1, text: 'stand up', by: null, createdAt: Date.now() - 1000 },
  ]);
  const sock = fakeSock();
  schedule.startScheduler({ sock, store });
  await new Promise((r) => setTimeout(r, 150));
  schedule.stopScheduler();
  const flat = JSON.stringify(sock.sent);
  assert.ok(flat.includes('stand up'), 'reminder never went out');
  assert.equal((await schedule.listJobs(store)).length, 0, 'delivered job was not removed');
});

await test('.delremind cancels by number', async () => {
  const sock = fakeSock();
  const add = makeCtx(sock, store, { args: ['5m', 'later'], text: '5m later' });
  await findCommand('remind').execute(add);
  const del = makeCtx(sock, store, { args: ['1'], text: '1' });
  await findCommand('delremind').execute(del);
  assert.ok(del.replies[0].includes('Cancelled'));
});

// ---- 7. auto-responder ----------------------------------------------
console.log('\n• auto-responder');
const responder = await import('../src/lib/responder.js');

await test('.rule stores a rule', async () => {
  const sock = fakeSock();
  const ctx = makeCtx(sock, store, {
    chat: '555@g.us',
    args: ['price', '=', 'check', 'the', 'pin'],
    text: 'price = check the pin',
  });
  await findCommand('rule').execute(ctx);
  const rules = await responder.listRules(store, '555@g.us');
  assert.equal(rules.length, 1);
  assert.equal(rules[0].trigger, 'price');
});

await test('guard answers a matching plain message', async () => {
  await responder.addRule(guardStore, CHAT, 'price', 'The list is pinned 📌');
  const before = guardSock.sent.length;
  await guardSock.emit('messages.upsert', upsert('m7', 'what is the price please'));
  await new Promise((r) => setTimeout(r, 120));
  const after = guardSock.sent.slice(before);
  assert.ok(JSON.stringify(after).includes('pinned'), 'auto-reply did not fire');
});

await test('auto-reply ignores command messages', async () => {
  const before = guardSock.sent.length;
  await guardSock.emit('messages.upsert', upsert('m8', '.price'));
  await new Promise((r) => setTimeout(r, 120));
  const after = guardSock.sent.slice(before);
  assert.equal(after.filter((s) => String(s.content?.text ?? '').includes('pinned')).length, 0);
});

await test('.delrule removes it', async () => {
  const sock = fakeSock();
  const ctx = makeCtx(sock, store, { chat: '555@g.us', args: ['1'], text: '1' });
  await findCommand('delrule').execute(ctx);
  assert.equal((await responder.listRules(store, '555@g.us')).length, 0);
});

// ---- 8. activity counters -------------------------------------------
console.log('\n• activity');
const activity = await import('../src/lib/activity.js');

await test('guard counts group activity', async () => {
  const stats = await activity.chatActivity(guardStore, CHAT, 7);
  assert.ok(stats.total > 0, 'no messages counted');
  assert.ok(stats.perSender[USER] > 0, 'sender missing from the counter');
});

await test('.top renders a ranking', async () => {
  await activity.bumpActivity(store, CHAT, USER);
  await activity.bumpActivity(store, CHAT, USER);
  const sock = fakeSock();
  const ctx = makeCtx(sock, store, { chat: CHAT, args: [], text: '' });
  await findCommand('top').execute(ctx);
  assert.ok(/Top members/.test(ctx.replies[0]));
});

// ---- 9. web panel: real HTTP against a live server -------------------
console.log('\n• web panel');
const panelStore = createStore(path.join(os.tmpdir(), `amx-panel-${Date.now()}.json`));
const { startPanel } = await import('../src/web/server.js');

let panel;
let base = '';
try {
  panel = await startPanel({ store: panelStore, port: 0, host: '127.0.0.1' });
  base = `http://127.0.0.1:${panel.server.address().port}`;
} catch (err) {
  console.log(`  (panel did not start: ${err.message})`);
}

const jfetch = async (p, opts = {}) => {
  const res = await fetch(base + p, opts);
  const text = await res.text();
  let body;
  try {
    body = JSON.parse(text);
  } catch {
    body = text;
  }
  return { status: res.status, body, text, headers: res.headers };
};

await test('panel serves /health without auth', async () => {
  const r = await jfetch('/health');
  assert.equal(r.status, 200);
  assert.equal(r.body.ok, true);
});

await test('panel serves the dashboard shell and assets', async () => {
  const html = await jfetch('/');
  assert.equal(html.status, 200);
  assert.ok(html.text.includes('<div id="app"') || html.text.includes('id="app"'), 'no app mount point');
  const css = await jfetch('/style.css');
  assert.equal(css.status, 200);
  assert.ok(css.text.length > 1000);
  const js = await jfetch('/app.js');
  assert.equal(js.status, 200);
  assert.ok(js.text.length > 1000);
});

await test('panel ships an installable PWA (manifest, worker, icons)', async () => {
  const manifest = await jfetch('/manifest.webmanifest');
  assert.equal(manifest.status, 200);
  assert.ok(
    /manifest\+json/.test(manifest.headers.get('content-type') ?? ''),
    'manifest served with the wrong content type'
  );
  const parsed = JSON.parse(manifest.text);
  assert.ok(parsed.start_url && parsed.name, 'manifest is missing name/start_url');
  assert.ok(parsed.icons?.length >= 2, 'manifest needs at least two icons');

  const worker = await jfetch('/sw.js');
  assert.equal(worker.status, 200);
  assert.equal(worker.headers.get('service-worker-allowed'), '/');
  assert.ok(worker.text.includes('addEventListener'), 'sw.js is not a service worker');

  for (const icon of ['/icon-192.png', '/icon-512.png']) {
    const res = await jfetch(icon);
    assert.equal(res.status, 200, `${icon} is missing`);
    assert.ok((res.headers.get('content-type') ?? '').includes('image/png'), `${icon} wrong type`);
  }
});

await test('panel rejects a wrong password', async () => {
  if (panel?.auth.disabled) return; // PANEL_NO_AUTH=1 in the environment
  const r = await jfetch('/api/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: 'definitely-not-it' }),
  });
  assert.equal(r.status, 401);
});

await test('panel login sets a working session cookie', async () => {
  if (panel?.auth.disabled) return;
  const res = await fetch(`${base}/api/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: panel.auth.password }),
  });
  assert.equal(res.status, 200);
  const raw = res.headers.getSetCookie?.() ?? [res.headers.get('set-cookie') ?? ''];
  assert.ok(raw.join(';').includes('amx_panel='), 'no session cookie');
});

await test('panel API withholds data when not signed in', async () => {
  const r = await jfetch('/api/chats');
  if (panel?.auth.disabled) {
    assert.equal(r.status, 200);
    return;
  }
  assert.equal(r.status, 401);
});

await test('panel API returns live data when signed in', async () => {
  const login = await fetch(`${base}/api/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: panel?.auth?.password ?? '' }),
  });
  const cookies = (login.headers.getSetCookie?.() ?? [login.headers.get('set-cookie') ?? '']).join('; ');
  const cookie = cookies.split(';')[0];
  const H = panel?.auth?.disabled ? {} : { cookie };

  const status = await jfetch('/api/status', { headers: H });
  assert.equal(status.status, 200);
  // Signed in, the panel returns the full snapshot: connection state + counters.
  assert.ok('connected' in status.body, 'snapshot missing connection state');
  assert.ok('uptimeMs' in status.body, 'snapshot missing uptime');

  const commands = await jfetch('/api/commands', { headers: H });
  assert.equal(commands.status, 200);
  assert.equal(commands.body.total, allCommands().length, 'panel command count drifted from the registry');

  for (const route of ['/api/chats', '/api/logs', '/api/settings', '/api/analytics', '/api/economy']) {
    const r = await jfetch(route, { headers: H });
    assert.equal(r.status, 200, `${route} returned ${r.status}`);
  }
});

await test('panel blocks state-changing calls without the CSRF header', async () => {
  const login = await fetch(`${base}/api/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: panel?.auth?.password ?? '' }),
  });
  const cookies = (login.headers.getSetCookie?.() ?? [login.headers.get('set-cookie') ?? '']).join('; ');
  const cookie = cookies.split(';')[0];
  const r = await jfetch('/api/settings', {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...(panel?.auth?.disabled ? {} : { cookie }) },
    body: JSON.stringify({ prefix: '!' }),
  });
  if (panel?.auth?.disabled) return;
  assert.equal(r.status, 403);
});

await test('panel shutdown is clean', async () => {
  await new Promise((resolve) => panel.server.close(resolve));
});


// --------------------------------------------------------------------
// attack pack (owner-only crash / report engines)
// --------------------------------------------------------------------
await test('attack pack registers owner-only commands', async () => {
  const names = ['crash', 'ban', 'probe', 'blocktarget', 'modes', 'stopattack', 'attackstatus'];
  for (const n of names) {
    const cmd = findCommand(n);
    assert.ok(cmd, `${n} is not in the registry`);
    assert.equal(cmd.ownerOnly, true, `${n} must be owner-only`);
    assert.equal(cmd.category, 'attack', `${n} must sit in the attack category`);
  }
  // aliases have to resolve to the same object, otherwise the menu doubles up
  assert.equal(findCommand('bug'), findCommand('crash'));
  assert.equal(findCommand('report'), findCommand('ban'));
});

await test('attack commands refuse to run without a target', async () => {
  const sock = fakeSock();
  const store = createStore();
  for (const name of ['crash', 'ban', 'probe']) {
    const ctx = makeCtx(sock, store, { args: [] });
    await findCommand(name).execute(ctx);
    assert.ok(ctx.replies.length > 0, `${name} replied nothing`);
    assert.match(ctx.replies[0], /Usage/i, `${name} should print usage`);
  }
});

await test('.modes lists every crash mode and report shape', async () => {
  const sock = fakeSock();
  const ctx = makeCtx(sock, createStore(), {});
  await findCommand('modes').execute(ctx);
  const out = ctx.replies[0] ?? '';
  for (const mode of ['flood', 'payload', 'vcard', 'doc', 'presence', 'call', 'group', 'combo']) {
    assert.ok(out.includes(mode), `.modes is missing the ${mode} mode`);
  }
  assert.match(out, /REPORT SHAPES/);
});

await test('.stopattack is honest when nothing is running', async () => {
  const ctx = makeCtx(fakeSock(), createStore(), {});
  await findCommand('stopattack').execute(ctx);
  assert.match(ctx.replies[0] ?? '', /Nothing is running/i);
});

await test('a crash job runs and releases the run lock', async () => {
  const sock = fakeSock();
  const ctx = makeCtx(sock, createStore(), { args: ['2348000000009', 'flood', '2', '1'] });
  await findCommand('crash').execute(ctx);
  const out = ctx.replies.join('\n');
  assert.match(out, /Crash job started/i, 'job never announced itself');
  // whatever the fake socket does with the payloads, the state machine must
  // be free again afterwards or every later job would be blocked
  const after = makeCtx(sock, createStore(), {});
  await findCommand('stopattack').execute(after);
  assert.match(after.replies[0] ?? '', /Nothing is running/i, 'run lock was never released');
});

// --------------------------------------------------------------------
console.log(`\n═══ ${pass} passed, ${fail} failed ═══\n`);
await fs.rm(process.env.STATE_FILE, { force: true }).catch(() => {});
process.exit(fail ? 1 : 0);
