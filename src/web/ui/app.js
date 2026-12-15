/* ==================================================================
   ANIMATRIXX-MD · control panel front-end
   Vanilla JS, no framework, no build step.
   ================================================================== */
(() => {
  'use strict';

  const $ = (sel) => document.querySelector(sel);
  const $$ = (sel) => [...document.querySelectorAll(sel)];

  const state = {
    me: null,
    status: null,
    chats: [],
    commands: [],
    activeChat: null,
    logs: [],
    view: 'overview',
    es: null,
    qrStamp: 0,
  };

  /* ---------------------------------------------------------------- */
  /* plumbing                                                          */
  /* ---------------------------------------------------------------- */

  async function api(path, { method = 'GET', body } = {}) {
    const res = await fetch(path, {
      method,
      credentials: 'same-origin',
      headers: {
        'X-AMX-Panel': '1',
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    let data = {};
    try {
      data = await res.json();
    } catch {
      /* empty body */
    }
    if (!res.ok) throw new Error(data.error || `request failed (${res.status})`);
    return data;
  }

  let toastTimer;
  function toast(msg, kind = '') {
    const el = $('#toast');
    el.textContent = msg;
    el.className = `toast ${kind}`;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 3200);
  }

  /** Run an action, report the result, never leave a button stuck. */
  async function guard(btn, fn, okMsg) {
    const old = btn?.textContent;
    if (btn) { btn.disabled = true; btn.textContent = '…'; }
    try {
      const out = await fn();
      if (okMsg) toast(typeof okMsg === 'function' ? okMsg(out) : okMsg, 'ok');
      return out;
    } catch (err) {
      toast(err.message, 'err');
      return null;
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = old; }
    }
  }

  const nf = new Intl.NumberFormat();

  /* ---------------------------------------------------------------- */
  /* appearance — accent, glass, density (device-local only)           */
  /* ---------------------------------------------------------------- */

  const THEME_KEY = 'amx:theme';
  const ACCENTS = ['green', 'violet', 'cyan', 'rose', 'amber'];

  const theme = (() => {
    let saved = {};
    try {
      saved = JSON.parse(localStorage.getItem(THEME_KEY) || '{}');
    } catch {
      saved = {};
    }
    return {
      accent: ACCENTS.includes(saved.accent) ? saved.accent : 'green',
      glass: saved.glass === true,
      compact: saved.compact === true,
    };
  })();

  function applyTheme() {
    const body = document.body;
    body.dataset.accent = theme.accent;
    body.dataset.glass = theme.glass ? '1' : '0';
    body.dataset.compact = theme.compact ? '1' : '0';

    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', theme.glass ? '#0b0f14' : '#0b0f14');

    $$('#swatches .swatch').forEach((b) => b.classList.toggle('on', b.dataset.accent === theme.accent));
    const glass = $('#optGlass');
    const compact = $('#optCompact');
    if (glass) glass.checked = theme.glass;
    if (compact) compact.checked = theme.compact;

    try {
      localStorage.setItem(THEME_KEY, JSON.stringify(theme));
    } catch {
      /* private mode — fine, it just won't persist */
    }
  }

  function initAppearance() {
    applyTheme();

    $('#swatches')?.addEventListener('click', (e) => {
      const btn = e.target.closest('.swatch');
      if (!btn) return;
      theme.accent = btn.dataset.accent;
      applyTheme();
      toast(`${btn.dataset.accent} accent`, 'ok');
    });

    $('#optGlass')?.addEventListener('change', (e) => {
      theme.glass = e.target.checked;
      applyTheme();
    });

    $('#optCompact')?.addEventListener('change', (e) => {
      theme.compact = e.target.checked;
      applyTheme();
    });

    $('#themeReset')?.addEventListener('click', () => {
      theme.accent = 'green';
      theme.glass = false;
      theme.compact = false;
      applyTheme();
      toast('Appearance reset', 'ok');
    });
  }

  /* ---------------------------------------------------------------- */
  /* install prompt (PWA)                                              */
  /* ---------------------------------------------------------------- */

  let installEvent = null;

  function wireInstall() {
    const buttons = [$('#installBtn'), $('#installBtn2')].filter(Boolean);
    const show = (on) => buttons.forEach((b) => { b.hidden = !on; });

    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      installEvent = e;
      show(true);
    });

    window.addEventListener('appinstalled', () => {
      installEvent = null;
      show(false);
      toast('Installed — open it from your home screen', 'ok');
    });

    buttons.forEach((b) =>
      b.addEventListener('click', async () => {
        if (!installEvent) {
          toast('Use your browser menu → “Add to home screen”');
          return;
        }
        installEvent.prompt();
        const { outcome } = await installEvent.userChoice;
        if (outcome === 'accepted') toast('Installing…', 'ok');
        installEvent = null;
        show(false);
      })
    );

    if (window.matchMedia('(display-mode: standalone)').matches) show(false);
  }

  function fmtUptime(ms) {
    if (!ms || ms < 0) return '—';
    const s = Math.floor(ms / 1000);
    const d = Math.floor(s / 86400);
    const h = Math.floor((s % 86400) / 3600);
    const m = Math.floor((s % 3600) / 60);
    if (d) return `${d}d ${h}h`;
    if (h) return `${h}h ${m}m`;
    if (m) return `${m}m ${s % 60}s`;
    return `${s}s`;
  }

  function fmtTime(ts) {
    const d = new Date(ts);
    const p = (n) => String(n).padStart(2, '0');
    return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
  }

  function prettyJid(jid = '') {
    const num = String(jid).split('@')[0].split(':')[0];
    return num ? `+${num}` : jid;
  }

  function el(tag, cls, text) {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text !== undefined) node.textContent = text;
    return node;
  }

  /* ---------------------------------------------------------------- */
  /* auth                                                              */
  /* ---------------------------------------------------------------- */

  function showLogin() {
    $('#login').classList.remove('hidden');
    $('#app').classList.add('hidden');
    $('#password').focus();
  }

  function showApp() {
    $('#login').classList.add('hidden');
    $('#app').classList.remove('hidden');
    connectStream();
    loadView(state.view);
  }

  $('#loginForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button');
    $('#loginError').textContent = '';
    const out = await guard(btn, () => api('/api/login', {
      method: 'POST',
      body: { password: $('#password').value },
    }));
    if (out) {
      $('#password').value = '';
      state.me = await api('/api/me');
      showApp();
    } else {
      $('#loginError').textContent = 'Incorrect password.';
    }
  });

  $('#logoutBtn').addEventListener('click', async () => {
    await api('/api/logout', { method: 'POST', body: {} }).catch(() => {});
    state.es?.close();
    state.es = null;
    showLogin();
  });

  /* ---------------------------------------------------------------- */
  /* live stream                                                       */
  /* ---------------------------------------------------------------- */

  function connectStream() {
    if (state.es) return;
    const es = new EventSource('/api/events');
    state.es = es;

    es.addEventListener('status', (e) => {
      try {
        applyStatus(JSON.parse(e.data));
      } catch {
        /* malformed frame */
      }
    });

    es.addEventListener('logs', (e) => {
      try {
        const rows = JSON.parse(e.data);
        rows.forEach(appendLog);
      } catch {
        /* malformed frame */
      }
    });
  }

  function applyStatus(s) {
    state.status = s;

    const dot = $('#dot');
    const text = $('#connText');
    dot.className = `dot ${s.connected ? 'on' : 'off'}`;
    text.textContent = s.connected ? 'connected' : s.registered ? 'reconnecting…' : 'not linked';

    $('#sConn').textContent = s.connected ? 'Online' : 'Offline';
    $('#sSession').textContent = s.connected ? `since ${fmtTime(s.sessionStartedAt)}` : '—';
    $('#sUptime').textContent = fmtUptime(s.uptimeMs);
    $('#sIn').textContent = nf.format(s.metrics?.msgsIn ?? 0);
    $('#sOut').textContent = nf.format(s.metrics?.msgsOut ?? 0);
    $('#sCmds').textContent = nf.format(s.metrics?.commands ?? 0);
    $('#sCmdTotal').textContent = `${s.commands?.total ?? 0} registered`;
    $('#sMem').textContent = `${s.memory?.heapUsedMb ?? '—'} MB`;
    $('#sNode').textContent = s.node ?? '';

    // Hero (overview)
    const heroConn = $('#heroConn');
    if (heroConn) {
      const label = s.connected ? 'live' : s.registered ? 'reconnecting' : 'not linked';
      heroConn.textContent = label;
      heroConn.className = `pill ${s.connected ? 'ok' : s.registered ? 'warn' : ''}`;
      $('#heroUptime').textContent = `${fmtUptime(s.uptimeMs)} uptime`;
      $('#heroComm').textContent = `${nf.format(s.commands?.total ?? 0)} commands`;
    }

    if (s.me?.id) {
      $('#ownNumber').textContent = `${prettyJid(s.me.id)}${s.me.name ? ` · ${s.me.name}` : ''}`;
    } else {
      $('#ownNumber').textContent = 'No account linked yet';
    }

    // Pairing card
    const card = $('#linkCard');
    card.hidden = !!s.registered;
    if (!s.registered) {
      if (s.qr && s.qrAgeMs !== null && s.qrAgeMs < 60_000) {
        if (Date.now() - state.qrStamp > 12_000) loadQr();
        $('#linkState').textContent = 'scan or pair';
        $('#linkState').className = 'pill warn';
      } else {
        $('#qrImg').hidden = true;
        $('#qrPlaceholder').hidden = false;
        $('#linkState').textContent = 'waiting';
        $('#linkState').className = 'pill';
      }
      if (s.pairing?.code) renderPairCode(s.pairing.code);
    }

    renderChart(s);
  }

  async function loadQr() {
    state.qrStamp = Date.now();
    try {
      const out = await api('/api/qr');
      $('#qrImg').src = out.dataUrl;
      $('#qrImg').hidden = false;
      $('#qrPlaceholder').hidden = true;
    } catch {
      $('#qrImg').hidden = true;
      $('#qrPlaceholder').hidden = false;
    }
  }

  function renderPairCode(code) {
    const out = $('#pairOut');
    out.hidden = false;
    out.textContent = code;
  }

  $('#pairForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button');
    const number = $('#pairNumber').value;
    const out = await guard(btn, () => api('/api/pair', { method: 'POST', body: { number } }));
    if (out) {
      renderPairCode(out.code);
      toast('Enter that code in WhatsApp → Linked devices', 'ok');
    }
  });

  /* ---------------------------------------------------------------- */
  /* chart                                                             */
  /* ---------------------------------------------------------------- */

  function renderChart(s) {
    const host = $('#chart');
    if (!host) return;

    const days = [];
    const history = s.history ?? {};
    const today = new Date();
    for (let i = 13; i >= 0; i -= 1) {
      const d = new Date(today);
      d.setDate(d.getDate() - i);
      const p = (n) => String(n).padStart(2, '0');
      const key = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
      const row = i === 0 ? s.metrics : history[key];
      days.push({ key, label: `${d.getDate()}`, row: row ?? {} });
    }

    const peak = Math.max(1, ...days.flatMap((d) => [
      d.row.msgsIn ?? 0, d.row.msgsOut ?? 0, d.row.commands ?? 0,
    ]));

    host.replaceChildren();
    for (const d of days) {
      const col = el('div', 'col');
      const stack = el('div');
      stack.style.display = 'flex';
      stack.style.flexDirection = 'column';
      stack.style.justifyContent = 'flex-end';
      stack.style.height = '100%';
      stack.style.gap = '2px';

      for (const [cls, val] of [
        ['cmd', d.row.commands ?? 0],
        ['out', d.row.msgsOut ?? 0],
        ['in', d.row.msgsIn ?? 0],
      ]) {
        const bar = el('div', `bar ${cls}`);
        bar.style.height = `${Math.max(2, (val / peak) * 100)}%`;
        bar.title = `${d.key} · ${val}`;
        if (!val) bar.style.opacity = '.18';
        stack.append(bar);
      }
      col.append(stack, el('div', 'day', d.label));
      host.append(col);
    }
  }

  /* ---------------------------------------------------------------- */
  /* views                                                             */
  /* ---------------------------------------------------------------- */

  const LOADERS = {
    overview: () => {},
    chats: loadChats,
    commands: loadCommands,
    messages: () => {},
    analytics: loadAnalytics,
    economy: loadEconomy,
    logs: () => renderLogs(),
    settings: loadSettings,
  };

  function loadView(name) {
    state.view = name;
    $$('.nav-item').forEach((b) => b.classList.toggle('active', b.dataset.view === name));
    $$('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${name}`));
    LOADERS[name]?.();
  }

  $('#nav').addEventListener('click', (e) => {
    const btn = e.target.closest('.nav-item');
    if (btn) loadView(btn.dataset.view);
  });

  $('#refreshBtn').addEventListener('click', async () => {
    const out = await api('/api/status').catch(() => null);
    if (out) applyStatus(out);
    toast('Refreshed');
  });

  /* ---------------------------------------------------------------- */
  /* chats                                                             */
  /* ---------------------------------------------------------------- */

  async function loadChats() {
    const out = await guard(null, () => api('/api/chats'));
    if (!out) return;
    state.chats = out.chats ?? [];
    renderChats();
  }

  function renderChats() {
    const host = $('#chatList');
    const q = $('#chatSearch').value.trim().toLowerCase();
    const rows = state.chats.filter((c) =>
      !q || c.name.toLowerCase().includes(q) || c.jid.includes(q));

    host.replaceChildren();
    if (!rows.length) {
      host.append(el('p', 'muted pad', 'No chats yet.'));
      return;
    }
    for (const chat of rows) {
      const item = el('div', `chat-item${state.activeChat === chat.jid ? ' active' : ''}`);
      item.append(el('strong', '', chat.name));
      item.append(el('small', '', chat.group ? `group · ${chat.size} members` : 'direct chat'));
      if (chat.configured) item.append(el('span', 'tag', 'configured'));
      item.addEventListener('click', () => openChat(chat.jid));
      host.append(item);
    }
  }

  $('#chatSearch').addEventListener('input', renderChats);

  async function openChat(jid) {
    state.activeChat = jid;
    renderChats();
    const host = $('#chatDetail');
    host.replaceChildren(el('p', 'muted pad', 'Loading…'));

    const chat = await guard(null, () => api(`/api/chats/${encodeURIComponent(jid)}`));
    if (!chat) return;

    host.replaceChildren();

    const head = el('div', 'card-head');
    head.append(el('h3', '', chat.name));
    head.append(el('span', 'pill', chat.isGroup ? `${chat.members} members` : 'direct'));
    host.append(head);
    host.append(el('p', 'muted small', chat.jid));

    /* guard toggles */
    host.append(el('h4', '', 'Guard')).style.marginTop = '18px';

    const DESCRIPTIONS = {
      antilink: 'Delete messages containing links',
      antidelete: 'Repost messages that get deleted',
      antiviewonce: 'Capture view-once media',
      flood: 'Mute senders who spam messages',
      autoread: 'Mark messages as read automatically',
    };

    for (const flag of chat.flags ?? []) {
      const row = el('div', 'toggle-row');
      const left = el('div');
      left.append(el('div', 't-name', flag));
      left.append(el('div', 't-desc', DESCRIPTIONS[flag] ?? ''));

      const sw = el('label', 'switch');
      const input = document.createElement('input');
      input.type = 'checkbox';
      input.checked = !!chat.guard?.[flag];
      input.addEventListener('change', async () => {
        try {
          await api(`/api/chats/${encodeURIComponent(jid)}/guard`, {
            method: 'POST',
            body: { [flag]: input.checked },
          });
          toast(`${flag} ${input.checked ? 'enabled' : 'disabled'}`, 'ok');
        } catch (err) {
          input.checked = !input.checked;
          toast(err.message, 'err');
        }
      });
      sw.append(input, el('span', 'track'));
      row.append(left, sw);
      host.append(row);
    }

    /* word filters */
    host.append(el('h4', '', 'Word filters')).style.marginTop = '22px';

    const filterWrap = el('div');
    const chips = el('div');
    chips.style.cssText = 'display:flex;flex-wrap:wrap;gap:6px;margin:8px 0 12px';

    const drawFilters = (words) => {
      chips.replaceChildren();
      if (!words?.length) chips.append(el('span', 'muted small', 'None yet.'));
      for (const word of words ?? []) {
        const chip = el('span', 'tagcat', `${word} ×`);
        chip.style.cursor = 'pointer';
        chip.title = 'click to remove';
        chip.addEventListener('click', async () => {
          const out = await guard(null, () => api(`/api/chats/${encodeURIComponent(jid)}/filters`, {
            method: 'POST',
            body: { action: 'remove', word },
          }));
          if (out) drawFilters(out.words);
        });
        chips.append(chip);
      }
    };
    drawFilters(chat.filters);

    const addForm = el('form', 'inline');
    const addInput = document.createElement('input');
    addInput.placeholder = 'add a word…';
    const addBtn = el('button', 'btn ghost', 'Add');
    addBtn.type = 'submit';
    addForm.append(addInput, addBtn);
    addForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!addInput.value.trim()) return;
      const out = await guard(addBtn, () => api(`/api/chats/${encodeURIComponent(jid)}/filters`, {
        method: 'POST',
        body: { action: 'add', word: addInput.value },
      }));
      if (out) {
        addInput.value = '';
        drawFilters(out.words);
      }
    });

    filterWrap.append(chips, addForm);
    host.append(filterWrap);

    /* warns */
    host.append(el('h4', '', 'Warnings')).style.marginTop = '22px';
    const entries = Object.entries(chat.warns ?? {});
    if (!entries.length) {
      host.append(el('p', 'muted small', 'Nobody has warnings here.'));
    } else {
      const table = el('table', 'table');
      const thead = el('thead');
      const hr = el('tr');
      ['Member', 'Count', 'Reason', ''].forEach((h) => hr.append(el('th', '', h)));
      thead.append(hr);
      table.append(thead);
      const tbody = el('tbody');
      for (const [member, info] of entries) {
        const tr = el('tr');
        tr.append(el('td', '', prettyJid(member)));
        tr.append(el('td', '', String(info.count)));
        tr.append(el('td', 'small', (info.reasons ?? []).slice(-1)[0] ?? '—'));
        const td = el('td');
        const btn = el('button', 'btn ghost', 'Clear');
        btn.addEventListener('click', async () => {
          await guard(btn, () => api(`/api/chats/${encodeURIComponent(jid)}/warns/clear`, {
            method: 'POST',
            body: { member },
          }));
          openChat(jid);
        });
        td.append(btn);
        tr.append(td);
        tbody.append(tr);
      }
      table.append(tbody);
      host.append(table);
    }

    /* destructive */
    const reset = el('button', 'btn danger', 'Reset this chat');
    reset.style.marginTop = '20px';
    reset.addEventListener('click', async () => {
      if (!confirm(`Remove all settings, filters and warnings for ${chat.name}?`)) return;
      const out = await guard(reset, () => api(`/api/chats/${encodeURIComponent(jid)}`, { method: 'DELETE' }));
      if (out) {
        toast('Chat settings cleared', 'ok');
        loadChats();
        openChat(jid);
      }
    });
    host.append(reset);
  }

  /* ---------------------------------------------------------------- */
  /* commands                                                          */
  /* ---------------------------------------------------------------- */

  async function loadCommands() {
    const out = await guard(null, () => api('/api/commands'));
    if (!out) return;
    state.commands = out.commands ?? [];

    const sel = $('#cmdCat');
    const current = sel.value;
    sel.replaceChildren(el('option', '', 'All categories'));
    sel.firstChild.value = '';
    for (const cat of out.categories ?? []) {
      const opt = el('option', '', cat);
      opt.value = cat;
      sel.append(opt);
    }
    sel.value = current;

    $('#cmdCount').textContent = out.total;
    renderCommands();
  }

  function renderCommands() {
    const q = $('#cmdSearch').value.trim().toLowerCase();
    const cat = $('#cmdCat').value;
    const rows = state.commands.filter((c) => {
      if (cat && c.category !== cat) return false;
      if (!q) return true;
      return c.name.includes(q)
        || c.description.toLowerCase().includes(q)
        || c.aliases.some((a) => a.includes(q));
    });

    const body = $('#cmdBody');
    body.replaceChildren();
    for (const cmd of rows) {
      const tr = el('tr');
      tr.append(el('td', 'cmd-name', `.${cmd.name}`));
      tr.append(el('td', '', cmd.category));
      tr.append(el('td', 'small', cmd.description));
      const access = cmd.ownerOnly ? 'owner' : cmd.adminOnly ? 'admin' : cmd.groupOnly ? 'group' : 'everyone';
      const td = el('td');
      td.append(el('span', `tagcat${access === 'owner' ? '' : ''}`, access));
      tr.append(td);
      body.append(tr);
    }
    if (!rows.length) {
      const tr = el('tr');
      const td = el('td', 'muted', 'Nothing matches that search.');
      td.colSpan = 4;
      tr.append(td);
      body.append(tr);
    }
  }

  $('#cmdSearch').addEventListener('input', renderCommands);
  $('#cmdCat').addEventListener('change', renderCommands);

  /* ---------------------------------------------------------------- */
  /* messages                                                          */
  /* ---------------------------------------------------------------- */

  $('#sendForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button');
    const out = await guard(btn, () => api('/api/send', {
      method: 'POST',
      body: { to: $('#sendTo').value, text: $('#sendText').value },
    }));
    if (out) {
      toast(`Sent to ${out.jid}`, 'ok');
      $('#sendText').value = '';
    }
  });

  $('#bcForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!confirm('Send this message to every group?')) return;
    const btn = e.target.querySelector('button');
    const out = await guard(btn, () => api('/api/broadcast', {
      method: 'POST',
      body: {
        text: $('#bcText').value,
        limit: Number($('#bcLimit').value),
        delay: Number($('#bcDelay').value),
      },
    }), (r) => `Broadcast: ${r.sent} sent, ${r.failed} failed`);
    if (out) {
      $('#bcOut').textContent = `${out.sent} sent · ${out.failed} failed`;
      if (out.failed) $('#bcOut').textContent += ` · ${out.errors[0]?.error ?? ''}`;
    }
  });

  /* ---------------------------------------------------------------- */
  /* economy                                                           */
  /* ---------------------------------------------------------------- */

  async function loadEconomy() {
    const out = await guard(null, () => api('/api/economy'));
    if (!out) return;
    const body = $('#ecoBody');
    body.replaceChildren();
    (out.leaderboard ?? []).forEach((row, i) => {
      const tr = el('tr');
      tr.append(el('td', 'muted', String(i + 1)));
      tr.append(el('td', '', prettyJid(row.jid)));
      tr.append(el('td', 'right', nf.format(row.bal)));
      tr.append(el('td', 'right small', `${row.wins} / ${row.losses}`));
      body.append(tr);
    });
    if (!out.leaderboard?.length) {
      const tr = el('tr');
      const td = el('td', 'muted', 'No wallets yet.');
      td.colSpan = 4;
      tr.append(td);
      body.append(tr);
    }
  }

  $('#ecoRefresh').addEventListener('click', loadEconomy);

  $('#ecoForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button');
    const jid = $('#ecoJid').value;
    const amount = Number($('#ecoAmount').value);
    const mode = $('#ecoMode').value;
    const out = await guard(btn, () => api(`/api/economy/${encodeURIComponent(jid)}`, {
      method: 'POST',
      body: mode === 'set' ? { set: amount } : { add: amount },
    }));
    if (out) {
      toast(`Balance: ${nf.format(out.wallet.bal)}`, 'ok');
      loadEconomy();
    }
  });

  /* ---------------------------------------------------------------- */
  /* logs                                                              */
  /* ---------------------------------------------------------------- */

  function appendLog(line) {
    state.logs.push(line);
    if (state.logs.length > 600) state.logs.splice(0, state.logs.length - 600);
    if (state.view === 'logs') renderLogs();
  }

  function renderLogs() {
    const level = $('#logLevel').value;
    const box = $('#logBox');
    const rows = state.logs.filter((l) => !level || l.level === level);

    box.replaceChildren();
    for (const line of rows) {
      const span = el('span', `ln ${line.level}`);
      span.append(el('span', 't', fmtTime(line.t)));
      span.append(document.createTextNode(line.msg));
      box.append(span);
    }
    if (!rows.length) box.append(el('span', 'muted', 'No log lines yet.'));
    if ($('#logAuto').checked) box.scrollTop = box.scrollHeight;
  }

  $('#logLevel').addEventListener('change', renderLogs);

  $('#logClear').addEventListener('click', () => {
    state.logs = [];
    renderLogs();
  });

  $('#logDownload').addEventListener('click', () => {
    const text = state.logs.map((l) => `${fmtTime(l.t)} [${l.level}] ${l.msg}`).join('\n');
    const url = URL.createObjectURL(new Blob([text], { type: 'text/plain' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `animatrixx-log-${Date.now()}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  });

  /* ---------------------------------------------------------------- */
  /* settings                                                          */
  /* ---------------------------------------------------------------- */

  /* ---------------------------------------------------------------- */
  /* analytics                                                         */
  /* ---------------------------------------------------------------- */

  function cell(text, cls) {
    const td = document.createElement('td');
    if (cls) td.className = cls;
    td.textContent = text;
    return td;
  }

  function renderChart(days) {
    const host = $('#chart');
    host.innerHTML = '';
    const max = Math.max(1, ...days.map((d) => Math.max(d.msgsIn ?? 0, d.msgsOut ?? 0)));

    for (const d of days) {
      const col = document.createElement('div');
      col.className = 'chart-col';
      col.title = `${d.date}\n${d.msgsIn ?? 0} in · ${d.msgsOut ?? 0} out · ${d.commands ?? 0} commands`;

      const pair = document.createElement('div');
      pair.className = 'chart-pair';
      for (const [kind, value] of [['in', d.msgsIn ?? 0], ['out', d.msgsOut ?? 0]]) {
        const bar = document.createElement('i');
        bar.className = `bar ${kind}`;
        bar.style.height = `${Math.max(value ? 3 : 0, Math.round((value / max) * 100))}%`;
        pair.append(bar);
      }
      col.append(pair);
      host.append(col);
    }

    $('#aRange').textContent = days.length
      ? `${days[0].date} → ${days[days.length - 1].date}`
      : 'no data yet';
  }

  async function loadAnalytics() {
    const out = await guard(null, () => api('/api/analytics'));
    if (!out) return;

    const t = out.totals ?? {};
    $('#aIn').textContent = nf.format(t.msgsIn ?? 0);
    $('#aOut').textContent = nf.format(t.msgsOut ?? 0);
    $('#aCmd').textContent = nf.format(t.commands ?? 0);
    $('#aGuard').textContent = nf.format(t.guardActions ?? 0);
    $('#aErr').textContent = nf.format(t.errors ?? 0);
    $('#aRem').textContent = nf.format(out.reminders ?? 0);

    renderChart(out.days ?? []);

    const cmdBody = $('#topCmdBody');
    cmdBody.innerHTML = '';
    if (!(out.commands ?? []).length) {
      const tr = document.createElement('tr');
      const td = cell('No commands run yet.', 'muted');
      td.colSpan = 2;
      tr.append(td);
      cmdBody.append(tr);
    }
    for (const c of out.commands ?? []) {
      const tr = document.createElement('tr');
      tr.append(cell(`.${c.name}`), cell(nf.format(c.count), 'right'));
      cmdBody.append(tr);
    }

    const busyBody = $('#busyBody');
    busyBody.innerHTML = '';
    if (!(out.busiest ?? []).length) {
      const tr = document.createElement('tr');
      const td = cell('No group traffic recorded yet.', 'muted');
      td.colSpan = 3;
      tr.append(td);
      busyBody.append(tr);
    }
    for (const g of out.busiest ?? []) {
      const tr = document.createElement('tr');
      tr.append(cell(prettyJid(g.jid)), cell(nf.format(g.total), 'right'), cell(String(g.people), 'right'));
      busyBody.append(tr);
    }
  }

  $('#anaRefresh').addEventListener('click', async () => {
    await loadAnalytics();
    toast('Refreshed');
  });

  async function loadSettings() {
    const out = await guard(null, () => api('/api/settings'));
    if (!out) return;
    $('#setMode').value = out.mode;
    $('#setPrefix').value = out.prefix;
    $('#setAutoRead').checked = !!out.autoRead;
    $('#setAutoReact').checked = !!out.autoReact;
    $('#setMarkOnline').checked = !!out.markOnline;
    $('#setVersion').textContent = out.version;
    $('#setOwner').textContent = out.owner;
    $('#setAi').textContent = out.aiConfigured ? out.aiModel : 'not configured';
  }

  $('#settingsForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = e.target.querySelector('button');
    const out = await guard(btn, () => api('/api/settings', {
      method: 'POST',
      body: {
        mode: $('#setMode').value,
        prefix: $('#setPrefix').value,
        autoRead: $('#setAutoRead').checked,
        autoReact: $('#setAutoReact').checked,
        markOnline: $('#setMarkOnline').checked,
      },
    }), 'Settings saved');
    if (out) loadSettings();
  });

  $('#restartBtn').addEventListener('click', async (e) => {
    const out = await guard(e.target, () => api('/api/session/restart', { method: 'POST', body: {} }));
    if (out) toast('Reconnecting…', 'ok');
  });

  $('#unlinkBtn').addEventListener('click', async (e) => {
    if (!confirm('Delete the stored WhatsApp credentials? You will have to pair again.')) return;
    const typed = prompt('Type LOGOUT to confirm');
    if (typed !== 'LOGOUT') return toast('Cancelled');
    const out = await guard(e.target, () => api('/api/session/logout', {
      method: 'POST',
      body: { confirm: 'LOGOUT' },
    }));
    if (out) toast('Session unlinked', 'ok');
  });

  $('#backupBtn').addEventListener('click', async (e) => {
    const out = await guard(e.target, () => api('/api/backup'));
    if (!out) return;
    const url = URL.createObjectURL(new Blob([JSON.stringify(out, null, 2)], { type: 'application/json' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = `animatrixx-backup-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast('Backup downloaded', 'ok');
  });

  /* ---------------------------------------------------------------- */
  /* command palette                                                   */
  /* ---------------------------------------------------------------- */

  const VIEW_META = [
    ['overview', 'Overview', 'connection, link, activity'],
    ['chats', 'Chats', 'guard settings per group'],
    ['commands', 'Commands', 'registry and search'],
    ['analytics', 'Analytics', '30-day traffic'],
    ['messages', 'Messages', 'send and broadcast'],
    ['economy', 'Economy', 'balances and transfers'],
    ['logs', 'Logs', 'live tail'],
    ['settings', 'Settings', 'behaviour, session, appearance'],
  ];

  const palette = {
    open: false,
    index: 0,
    items: [],
    commands: null,
  };

  async function paletteCommands() {
    if (palette.commands) return palette.commands;
    try {
      const out = await api('/api/commands');
      palette.commands = out.commands ?? [];
    } catch {
      palette.commands = [];
    }
    return palette.commands;
  }

  function paletteRender() {
    const q = $('#paletteInput').value.trim().toLowerCase();
    const host = $('#paletteList');

    const views = VIEW_META.filter(([id, label]) =>
      !q || label.toLowerCase().includes(q) || id.includes(q)
    ).map(([id, label, desc]) => ({
      kind: 'view',
      label,
      desc,
      run: () => loadView(id),
    }));

    const cmds = (palette.commands ?? [])
      .filter((c) => !q || c.name.toLowerCase().includes(q) || (c.description ?? '').toLowerCase().includes(q))
      .slice(0, 40)
      .map((c) => ({
        kind: 'cmd',
        label: `${c.usage ?? c.name}`,
        desc: c.description || c.category,
        run: () => {
          loadView('commands');
          const search = $('#cmdSearch');
          if (search) {
            search.value = c.name;
            renderCommands();
            search.focus();
          }
        },
      }));

    palette.items = [...views, ...cmds].slice(0, 60);
    if (palette.index >= palette.items.length) palette.index = 0;

    host.replaceChildren();
    if (!palette.items.length) {
      host.append(el('div', 'palette-empty', 'Nothing matches that.'));
      return;
    }

    palette.items.forEach((item, i) => {
      const row = el('div', `palette-item${i === palette.index ? ' sel' : ''}`);
      row.append(el('span', 'pkind', item.kind === 'view' ? 'view' : 'cmd'));
      row.append(el('span', '', item.label));
      if (item.desc) row.append(el('span', 'pdesc', item.desc));
      row.addEventListener('mouseenter', () => {
        palette.index = i;
        $$('#paletteList .palette-item').forEach((n, j) => n.classList.toggle('sel', j === i));
      });
      row.addEventListener('click', () => paletteRun(i));
      host.append(row);
    });
  }

  function paletteRun(i) {
    const item = palette.items[i];
    if (!item) return;
    paletteClose();
    item.run();
  }

  async function paletteOpen() {
    palette.open = true;
    palette.index = 0;
    $('#palette').classList.remove('hidden');
    $('#paletteInput').value = '';
    paletteRender();
    $('#paletteInput').focus();
    await paletteCommands();
    if (palette.open) paletteRender();
  }

  function paletteClose() {
    palette.open = false;
    $('#palette').classList.add('hidden');
  }

  function wirePalette() {
    $('#paletteBtn')?.addEventListener('click', paletteOpen);

    $('#paletteInput')?.addEventListener('input', () => {
      palette.index = 0;
      paletteRender();
    });

    $('#palette')?.addEventListener('click', (e) => {
      if (e.target.id === 'palette') paletteClose();
    });

    document.addEventListener('keydown', (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName ?? '');
      const combo = (e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k';

      if (combo) {
        e.preventDefault();
        palette.open ? paletteClose() : paletteOpen();
        return;
      }

      if (!palette.open) {
        if (e.key === '/' && !typing) {
          e.preventDefault();
          paletteOpen();
        }
        return;
      }

      if (e.key === 'Escape') {
        e.preventDefault();
        paletteClose();
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        palette.index = Math.min(palette.index + 1, palette.items.length - 1);
        paletteRender();
        $$('#paletteList .palette-item')[palette.index]?.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        palette.index = Math.max(palette.index - 1, 0);
        paletteRender();
        $$('#paletteList .palette-item')[palette.index]?.scrollIntoView({ block: 'nearest' });
      } else if (e.key === 'Enter') {
        e.preventDefault();
        paletteRun(palette.index);
      }
    });
  }

  /* ---------------------------------------------------------------- */
  /* boot                                                              */
  /* ---------------------------------------------------------------- */

  async function boot() {
    initAppearance();
    wirePalette();
    wireInstall();

    // Quick-action chips inside the hero.
    $$('[data-jump]').forEach((btn) =>
      btn.addEventListener('click', () => loadView(btn.dataset.jump))
    );

    // ?view=logs deep links (also used by the manifest shortcuts)
    const wanted = new URLSearchParams(location.search).get('view');
    if (wanted && VIEW_META.some(([id]) => id === wanted)) state.view = wanted;

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        /* private mode or no HTTPS — the panel works fine without it */
      });
    }

    try {
      const me = await api('/api/me');
      state.me = me;
      $('#brandVersion').textContent = `v${me.version ?? ''}`;
      if (me.authed) showApp();
      else showLogin();
    } catch {
      showLogin();
      $('#loginError').textContent = 'Cannot reach the bot process.';
    }
  }

  boot();
})();
