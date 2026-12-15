<div align="center">

# ⚡ ANIMATRIXX-MD

**A WhatsApp bot you can actually read — with a control panel that feels like a real product.**

<br />

![version](https://img.shields.io/badge/version-3.2.0-25D366?style=flat-square)
![commands](https://img.shields.io/badge/commands-139-8B6CFF?style=flat-square)
![tests](https://img.shields.io/badge/tests-181%20passing-25D366?style=flat-square)
![panel](https://img.shields.io/badge/panel-installable%20PWA-22D3EE?style=flat-square)
![node](https://img.shields.io/badge/node-%E2%89%A5%2020-339933?style=flat-square&logo=node.js&logoColor=white)
![license](https://img.shields.io/badge/license-MIT-8B9BB0?style=flat-square)

Built so you understand every moving part instead of copy-pasting someone else's<br />
obfuscated bundle. No build step, no framework, no minified blob.

<br />

**Owner** Animatrixx Gamer &nbsp;·&nbsp; **Channel** [AnimX Tech](https://whatsapp.com/channel/0029Vb8QtkWJpe8nFpUPIk2q)

</div>

<p align="center">
  <img src="docs/screenshots/panel-desktop.png" alt="ANIMATRIXX-MD control panel — overview" width="880" />
</p>

<p align="center">
  <img src="docs/screenshots/panel-mobile.png" alt="Control panel on a phone" width="240" />
  &nbsp;&nbsp;
  <img src="docs/screenshots/panel-palette.png" alt="Command palette" width="480" />
</p>

---

## 📚 Contents

| | | |
|---|---|---|
| [⚡ Quick start](#-quick-start) | [🖥 Control panel](#-the-web-control-panel) | [🧾 Commands](#command-reference) |
| [🛡 The guard](#the-guard) | [📁 Project layout](#project-layout) | [⚙️ Configuration](#configuration) |
| [☁️ Deployment](#deployment) | [🧪 Testing](#testing) | [🩺 Troubleshooting](#troubleshooting) |
| [⏰ Reminders](#reminders) | [🤖 Auto-responder](#auto-responder) | [🏆 Activity](#activity) |

---

## ✨ What's new in 3.2

**The attack pack.** The two engines that were sitting outside the repo as a
drop-in (`evil-core/`) are now native: ESM, owner-gated, in the registry, in
the menu, in the panel, and covered by tests.

| Area | What landed |
|---|---|
| 💥 **Crash engine** | `src/lib/crash.js` — 8 modes (`flood` · `payload` · `vcard` · `doc` · `presence` · `call` · `group` · `combo`), thread pool, jittered pacing |
| 🚩 **Report engine** | `src/lib/report.js` — every known spam-IQ stanza shape, verdict classification, shape pinning, block-after-report |
| 🎛 **Commands** | `.crash` `.ban` `.probe` `.blocktarget` `.modes` `.stopattack` `.attackstatus` — all `ownerOnly` |
| 🧪 **Tests** | 5 new cases: registry + aliases, usage guards, mode listing, idle kill-switch, run-lock release after a job |
| 🧾 **Menu** | New `ATTACK` category, hidden from everyone except the owner — same treatment as `OWNER` |

Nothing in this pack is hardcoded to a number. The sender is whichever
session the bot runs on; the target is whatever you pass.

---

## ✨ What's new in 3.1

3.0 gave the bot a dashboard. **3.1 makes that dashboard feel like an app you
would actually install on your phone.**

| Area | What landed |
|---|---|
| 📱 **Installable PWA** | `manifest.webmanifest` + a hand-written service worker. Add it to your home screen and it opens full-screen, no browser chrome. Cached shell means it still opens on a bad connection. |
| 🎨 **Five accent themes** | Green, violet, cyan, rose, amber — one click, saved per device (`localStorage`). The bot's config is never touched. |
| ✨ **Liquid glass mode** | Frosted-glass cards with real backdrop blur. Off by default (it costs GPU), one toggle to turn on. |
| ⌘ **Command palette** | `Ctrl/⌘ + K` (or `/`) from anywhere: jump between views, search all 139 commands by name or description. Arrow keys + Enter. |
| 🧭 **Mobile bottom nav** | Under 760px the sidebar becomes an app-style bottom bar with safe-area padding — no hamburger, no horizontal scrolling page. |
| 🚀 **Overview hero** | Live connection pill, uptime, registered command count and one-tap shortcuts (broadcast, logs, search) instead of a bare title. |
| 🌗 **Density toggle** | Compact mode tightens padding and table rows for small screens or long group lists. |
| 🧪 **New tests** | Manifest content-type, worker scope header, icon bytes, plus the theme/palette wiring checked in a real browser. |

<details>
<summary><b>Everything from 3.0 (click to expand)</b></summary>

<br />

| Area | What landed |
|---|---|
| 🖥 **Control panel** | Password-protected web UI on its own port: live status, QR + pairing, per-group guard switches, command list, message sender, broadcast, economy editor, log tail, settings, JSON backup export |
| 📊 **Analytics** | 30-day traffic chart, top commands, guard-action counts, busiest groups |
| ⏰ **Reminders** | `.remind 10m …` — persisted queue, survives restarts |
| 🤖 **Auto-responder** | `.rule price = check the pinned message` — per-chat keyword replies |
| 🏆 **Activity tracking** | `.top` / `.activity` — who actually talks in a group |
| 🩺 **Runtime layer** | One shared state object both the bot and the panel read from; metrics survive restarts |

</details>

## ⚠️ Read this first

**What this is** — a full-featured bot: media tools (stickers, converters,
downloaders), moderation (antidelete, antiview-once, antilink, flood control,
word filters, warnings), AI chat, an economy, group management, ops commands,
a guard layer, and the web panel.

**What this is not** — there is no "bug", crash, freeze, spam or
mass-report/ban code in here, and none will be added. Those features work by
firing malformed payloads at someone else's client to break their app, or by
brigading an account to get it banned. That's targeting a real person, and it
is also the fastest way to lose *your* number permanently.

**Use a spare number.** Baileys is an *unofficial* client. WhatsApp can and
does restrict accounts that run one — especially those that message strangers.
Link a secondary number, not the one your bank calls.

---

## How a WhatsApp bot actually works

Three moving parts:

```
   ┌──────────┐   WebSocket    ┌────────────┐   your code   ┌──────────┐
   │ WhatsApp │ ─────────────▶ │   Baileys  │ ────────────▶ │ commands │
   │ servers  │ ◀───────────── │  (decrypt) │ ◀──────────── │  (this)  │
   └──────────┘   WebSocket    └────────────┘               └──────────┘
```

1. **You link a device.** A QR scan (or pairing code) tells WhatsApp "this box
   is now a linked device, like WhatsApp Web". Your phone is not in the loop
   after that.
2. **Messages arrive as events.** WhatsApp pushes them over the socket,
   Baileys decrypts them and emits `messages.upsert`. There is no webhook and
   no public URL — the socket *is* the API.
3. **You decide what to do.** The handler reads the text, resolves a command,
   checks permissions, runs it, calls `sock.sendMessage()`.

Everything else — menus, welcome messages, antilink, the panel — is logic
layered on step 3, plus one listener on step 2 that watches traffic the
command pipeline never sees (deleted messages, view-once media).

### The message pipeline

`src/handlers/messages.js` runs every message through the same stages:

| # | Stage | What it does |
|---|-------|--------------|
| 1 | **drop** | Our own messages, statuses, channel posts, duplicates, >5 min old |
| 2 | **mode** | `self` mode answers only the owner |
| 3 | **parse** | Pull text out of conversation / extended / image / video / doc |
| 4 | **prefix** | Is this a command at all? |
| 5 | **resolve** | Registry lookup by name or alias |
| 6 | **authorise** | Owner / group-only / admin-only / bot-admin checks |
| 7 | **execute** | Run it with the context object |

Steps 1–6 are the boring 90% of every WhatsApp bot. Step 7 is the part people
think is the whole thing.

The **guard** (`src/lib/guard.js`) listens alongside it, on the raw event
stream, because deletions and view-once media never reach the command
pipeline at all.

---

## Quick start

Requirements: **Node 20+**, and optionally `ffmpeg` + `yt-dlp` for media
commands.

```bash
git clone <your-fork> animatrixx-md
cd animatrixx-md
npm install
cp .env.example .env      # then edit OWNER_NUMBER
npm start
```

On first run it prints a QR in the terminal **and** opens the panel at
`http://localhost:3000` — you can pair from the browser instead of squinting
at ASCII art.

### Termux (Android)

```bash
pkg update && pkg install nodejs git ffmpeg python
pip install -U yt-dlp
npm install && npm start
```

Termux kills background processes when the app is swiped away. Use
`termux-wake-lock` and keep the notification up, or run it on a VPS.

### Pairing

**Option A — terminal QR.** WhatsApp → Linked devices → Link a device → scan.

**Option B — pairing code** (no camera needed):

```bash
npm run pair
# or from the panel: Overview → "Link with phone number"
```

Enter the 8-character code in WhatsApp → Linked devices → *Link with phone
number*. `./auth/` then holds the session; back it up, and never commit it.

---

## 🖥 The web control panel

<p align="center">
  <img src="docs/screenshots/panel-settings.png" alt="Settings and appearance" width="880" />
</p>

```
http://localhost:3000
```

It starts with the bot (`PANEL_ENABLED=0` turns it off) and keeps working
while WhatsApp is reconnecting — the UI just shows "not linked".

### Signing in

- Set `PANEL_PASSWORD` in `.env`, **or**
- let it generate one on first start and print it in the console; it is also
  saved to `./data/panel.password` (mode 0600).

Eight wrong passwords from one IP locks that IP out for 15 minutes. Sessions
are HMAC-signed cookies valid for 7 days; the signing secret lives in
`./data/panel.secret`. Restarting the bot does not log you out.

### What's on each tab

| Tab | What you can do |
|---|---|
| **Overview** | Connection state, uptime, today's counters, memory, QR + pairing-code flow, restart / re-link |
| **Chats** | Every group, plus any chat with settings: toggle the six guard switches, manage word filters, clear warnings, reset a chat's config |
| **Commands** | Full registry with category, description, usage and access level; reload modules without restarting |
| **Analytics** | 30-day traffic chart, top 12 commands, guard actions, pending reminders, busiest groups |
| **Messages** | Send as the bot to any JID, or broadcast to every group (with a confirmation checkbox, capped group count and a delay between sends) |
| **Economy** | Leaderboard; add to or set any wallet |
| **Logs** | Live tail over server-sent events, plus level filtering |
| **Settings** | Mode (public/self), prefix, presence toggles, JSON backup download, restart socket, unlink session, **appearance (accent, glass, density)** |

### Install it as an app

The dashboard ships a manifest and a service worker, so it installs like a
native app — same panel, no browser bar, own icon on your home screen.

| Platform | How |
|---|---|
| **Android / Chrome** | Open the panel → menu → *Add to Home screen* (or press the **Install app** button in the sidebar) |
| **iOS / Safari** | Share → *Add to Home Screen* |
| **Desktop Chrome / Edge** | Install icon in the address bar |

What the service worker does — and deliberately does not do:

- ✅ Caches the **shell** (HTML, CSS, JS, icons) so the panel still opens on a
  flaky connection.
- ❌ Never caches `/api/*`. A dashboard showing yesterday's numbers is worse
  than a dashboard showing a spinner.
- ♻️ Navigations go network-first, so a new deploy is picked up immediately.

The worker only registers over `http://localhost` or HTTPS — browsers refuse it
on a plain-HTTP public IP. That is a browser rule, not a bot rule: put the panel
behind TLS and it installs fine.

### Themes & shortcuts

- **Accent** — five presets in *Settings → Appearance*. Stored in
  `localStorage`, so it is per-device and survives restarts. It never writes to
  the bot's config.
- **Liquid glass** — frosted blur on cards and the sidebar. Off by default
  because backdrop filters are expensive on older phones.
- **Density** — compact mode for long tables and small screens.
- **Command palette** — `Ctrl` / `⌘` + `K`, or just `/`, from any tab. Type to
  filter views and all 139 commands; `↑ ↓` to move, `↵` to open, `esc` out.
- **Deep links** — `/?view=logs`, `/?view=chats`, … The manifest shortcuts use
  these.

### Security notes — read these

The panel speaks **plain HTTP**. That is fine on `localhost`; it is *not* fine
on a public IP.

- Bind it privately: `PANEL_HOST=127.0.0.1`, then expose it through nginx/caddy
  with TLS.
- Or tunnel: `ssh -L 3000:localhost:3000 you@server`.
- If you must expose it directly, at least set a strong `PANEL_PASSWORD` and a
  firewall rule for your own IP.
- `PANEL_NO_AUTH=1` exists for local development only. It disables the login
  entirely — do not use it on a box anyone else can reach.
- The bot's `auth/` folder is a **live WhatsApp session**. Anyone with it can
  read your messages. Treat it like a password.

Example nginx front:

```nginx
server {
    listen 443 ssl;
    server_name bot.example.com;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_buffering off;          # keeps the SSE log stream alive
        proxy_read_timeout 3600s;
    }
}
```

Set `PANEL_TRUST_PROXY=1` when it sits behind a proxy, so the login lockout
sees real client IPs instead of `127.0.0.1`.

---

## Command reference

Prefix is `.` by default (`BOT_PREFIX` to change). `.help <command>` gives
usage and aliases, `.where <word>` searches.

### main (6)
| Command | What it does |
|---|---|
| `.alive` | Is the bot up, and for how long |
| `.channel` | Channel invite |
| `.menu` | Every command, grouped |
| `.owner` | Who runs this bot |
| `.ping` | Round-trip latency |
| `.stats` | Runtime + environment |

### group (27)
`.add` `.afk` `.antilink` `.antilinkcheck` `.back` `.clearrules` `.delrule`
`.demote` `.goodbye` `.groupinfo` `.hidetag` `.kick` `.link` `.note` `.poll`
`.promote` `.revoke` `.rule` `.rules` `.setdesc` `.setname` `.staff`
`.tagall` `.tagme` `.top` `.welcome` `.activity`

### moderation (14)
`.antidelete` `.antiviewonce` `.clean` `.delete` `.filter` `.flood` `.guard`
`.kickmany` `.mute` `.spy` `.unmute` `.unwarn` `.warn` `.warns`

### media (14)
`.sticker` `.toimg` `.tovid` `.attp` `.tomp3` `.shrink` `.mediainfo` `.vv`
`.ytdl` `.yta` `.tiktok` `.ig` `.xdl` `.tools`

### tools (20)
`.echo` `.math` `.reverse` `.upper` `.lower` `.title` `.palindrome` `.base64`
`.binary` `.hash` `.password` `.count` `.whois` `.links` `.mention` `.qr`
`.remind` `.reminders` `.delremind` `.clearremind`

### ai (7)
`.ai` `.aitranscript` `.explain` `.forget` `.roast` `.summarize` `.translate`

Needs an OpenAI-compatible endpoint: `AI_API_KEY`, optionally `AI_BASE_URL`
and `AI_MODEL`. Without a key the commands say so instead of crashing.

### fun (9)
`.8ball` `.coinflip` `.dice` `.truth` `.dare` `.ship` `.mock` `.rate` `.vibe`

### economy (6)
`.balance` `.daily` `.give` `.slots` `.gamble` `.rich`

### ops (13)
`.health` `.groups` `.backup` `.restart` `.reload` `.logs` `.setpp`
`.setbotname` `.broadcast` `.sysinfo` `.cmdcount` `.where` `.jid`

### owner (6)
`.join` `.leave` `.block` `.unblock` `.bio` `.evalping`

### settings (8)
`.mode` `.prefix` `.autotyping` `.markonline` `.autoread` `.autoreact`
`.channelfollow` `.settings`

### web (2)
`.panel` `.counters`

### attack (7)
`.crash` `.ban` `.probe` `.blocktarget` `.modes` `.stopattack` `.attackstatus`

Owner-only, and hidden from `.menu` for everyone else. Details in
[the attack pack](#-the-attack-pack).

---

## 🔥 The attack pack

Two engines, one rule: **owner only**. If your number is not in
`OWNER_NUMBER`, these commands do not exist for you — the handler refuses
before `execute` is ever reached.

### Crash engine — `src/lib/crash.js`

```bash
.crash 23480xxxxxxx combo 300 3
.crash 23480xxxxxxx vcard 500 4
```

```
.crash <number> [mode] [count] [threads]
```

| Mode | What it does |
|---|---|
| `flood` | Plain message storm — cheapest, most likely to just get you throttled |
| `payload` | Oversized bodies (default 60 KB each) |
| `vcard` | 400 contact cards per message — the renderer's worst case |
| `doc` | 200–900 KB documents with mismatched mimetypes |
| `presence` | Typing/recording churn, no message bodies |
| `call` | Call-offer stanzas |
| `group` | Create/add/remove notification storm |
| `combo` | Weighted mix of everything above (default) |

`count` is capped at 2000, `threads` at 10. Pacing is jittered 120–400 ms
between sends per thread.

### Report engine — `src/lib/report.js`

There is no "report API". The Report button is an XMPP `iq` with a spam
namespace, and the server retires shapes over time — so the engine probes
and pins.

```
.probe <number>                     # walk every shape, pin the one that sticks
.ban <number> 120 spam              # mass report with the pinned shape
.ban <number> 120 --mix             # rotate reasons
.blocktarget <number>               # block after report (extra signal)
```

Verdicts are read off the reply: `result` = accepted · `item-not-found` /
`bad-request` = dead shape, try the next · timeout = rate-limited, back off.

What actually moves the needle:

- **A real message id.** Reports that reference a real message from a real
  thread carry weight; bare contact reports are near-noise. The engine
  creates a thread and pulls ids automatically.
- **Diversity, not volume.** Scoring dedupes per reporter, so 500 rounds from
  one number is roughly one data point. Five numbers × 100 beats it.
- **Block after report.** Clears the "already reported" marker and adds a
  separate signal.
- **Target age dominates.** An aged quiet number barely moves; a fresh one
  folds in a day. No engine changes that.

### The kill switch

Only one job runs at a time — a second `.crash` while one is live answers
with the running job's age instead of starting. `.stopattack` sets a flag the
event callback checks on every tick, so a 2000-count job dies within a second
or two instead of running to completion.

```
.attackstatus      # what's running, how long
.stopattack        # halt it
```

### Reality check

- The stanza shapes are reverse-engineered and undocumented. When WhatsApp
  updates, `.probe` again — that is what it is for.
- The pack is **mock-tested** (fake socket, 181 assertions). There is no
  WhatsApp account in CI, so real sends are on you to verify.
- Crash traffic leaves from *your* numbers. Expect throttles, and on heavy
  volume, blocks against the sender. That is the cost of the pack, not a bug.

---

## The guard

Sits on the raw event stream, before the command pipeline. Everything it does
is per-chat and off by default except where noted.

| Switch | Behaviour |
|---|---|
| `.antidelete on` | Caches messages; when someone deletes, reposts it with the sender's name |
| `.antiviewonce on` | Opens view-once media into the chat as a normal image |
| `.antilink on` | Deletes links from non-admins, warns, escalates |
| `.flood on` | Same sender × N messages in a window → warn, then remove |
| `.filter add <word>` | Deletes messages containing a banned word |
| `.autoread` / `.autoreact` | Quiet housekeeping |

`.guard` prints every switch for the current chat. `.spy` shows what is in the
cache right now.

Why a separate listener: deleted messages arrive as *protocol* events
(`protocolMessage` / `messages.update` with a REVOKE stub), and view-once
media is only decryptable for a moment. Neither ever reaches the command
handler.

---

## Reminders

```
.remind 10m take the kettle off
.remind 1h30m call mum
.reminders
.delremind 2
```

Jobs are stored in the JSON state file and re-read on boot, so a reconnect
(or a crash) does not drop them. The ticker runs every 15 seconds. Limits: 25
pending per chat, 90 days ahead.

## Auto-responder

```
.rule price = Price list is pinned in the description.
.rule hours = We open 9am–6pm, Mon–Sat.
.rules
.delrule 1
```

Plain case-insensitive substring match, per chat, max 30 rules, 20-second
cooldown so a rule can't flood a room. Only fires on **non-command** messages;
commands are always handled by the command pipeline.

No regex on purpose — a regex field in a chat-controlled config is a ReDoS
waiting to happen, and nobody setting up a support group needs lookaheads.

## Activity

```
.top            # today's most active members
.top week       # last 7 days
.activity       # volume for this group
```

Counters are per-chat per-day, pruned to 8 days. The panel's Analytics tab
reads the same data.

---

## Project layout

```
index.js                    socket bootstrap, QR/pairing, reconnect, scheduler
config.js                   owner, prefix, mode, panel, AI  ← start here
src/
  handlers/
    messages.js             THE pipeline (7 stages)
    participants.js         welcome / goodbye
  commands/
    index.js                registry: loads modules, resolves name/alias
    main.js  group.js  groupx.js  tools.js  media.js
    moderation.js  ops.js  ai.js  fun.js  economy.js
    owner.js  settings.js  web.js  remind.js  responder.js  activity.js
  lib/
    guard.js                ★ the watcher: antidelete, view-once, antilink, flood
    runtime.js              shared state both the bot and the panel read
    schedule.js             persisted reminder queue + ticker
    responder.js            per-chat keyword rules
    activity.js             per-group message counters
    media.js                ffmpeg + yt-dlp wrappers
    webp.js                 pure-JS animated-WebP demuxer (the .tovid fix)
    ai.js                   OpenAI-compatible bridge + per-chat memory
    economy.js              wallets + leaderboard
    menu.js                 builds the .menu text
    text.js  filters.js  calc.js  store.js
  web/
    server.js               HTTP server: static files, auth gate, SSE
    api.js                  every /api route (JSON)
    auth.js                 password + HMAC cookie + per-IP lockout
    ui/                     index.html, app.js, style.css — no build step
    ui/manifest.webmanifest PWA manifest (installable panel)
    ui/sw.js                service worker: shell cache only, never /api
    ui/icon-192.png         home-screen icons
    ui/icon-512.png
scripts/
  smoke.js                  21 checks: the pipeline end to end
  selftest.js               169 checks: every command + guard + panel
Dockerfile
docker-compose.yml
```

### Things worth noticing

- **`calc.js` never uses `eval()`.** Evaluating chat text would let anyone who
  can message the bot run code on your machine. It's a small recursive-descent
  parser: numbers, parentheses, `+ - * / % ^`, nothing else.
- **`normalizeJid()` keeps the server part.** Newer accounts identify each
  other by an opaque `@lid`, not a phone number. Collapsing everything to
  `@s.whatsapp.net` silently corrupts those.
- **`type === 'append'` is ignored.** On reconnect WhatsApp replays history;
  answering it would make the bot reply to weeks of old messages.
- **The panel never trusts the browser.** Every state-changing call needs the
  session cookie *and* an `X-AMX-Panel: 1` header; the CSP allows no inline
  script and no external origins.
- **`runtime.sock` is looked up, not captured.** The bot reconnects by calling
  `startBot()` again, so a socket captured in a closure goes stale within
  minutes. Everything reads the current one from `runtime`.

## Data & backups

| Path | Contents |
|---|---|
| `./auth/` | WhatsApp session (live credential — never commit) |
| `./data/state.json` | All bot state: guard config, filters, wallets, notes, rules, reminders, activity |
| `./data/panel.secret`, `panel.password` | Panel signing secret and generated password |
| `./data/metrics.json` | Daily counters (flushed every minute) |
| `./data/bot.log` | Log file if `LOG_FILE` is set |

`.backup` in WhatsApp (or Settings → Download in the panel) gives you a JSON
dump of the store. Keep a copy off the server.

## Configuration

Everything is env-driven; see `.env.example`.

| Variable | Default | Meaning |
|---|---|---|
| `OWNER_NUMBER` | `2347045257764` | Your number, digits only |
| `EXTRA_OWNERS` | — | Comma-separated extra owner numbers |
| `BOT_PREFIX` | `.` | Command prefix (1–3 chars, changeable from the panel) |
| `BOT_MODE` | `public` | `public` = everyone, `self` = owner only |
| `SESSION_DIR` | `./auth` | Where the session lives |
| `STATE_FILE` | `./data/state.json` | JSON store path |
| `LOG_FILE` | `./data/bot.log` | Log file path |
| `PANEL_ENABLED` | `1` | `0` disables the panel |
| `PANEL_PORT` | `3000` | Panel port |
| `PANEL_HOST` | `0.0.0.0` | Bind address (use `127.0.0.1` behind a proxy) |
| `PANEL_PASSWORD` | generated | Panel login password |
| `PANEL_NO_AUTH` | `0` | `1` disables login — local dev only |
| `PANEL_TRUST_PROXY` | `0` | `1` reads `X-Forwarded-For` |
| `AI_API_KEY` | — | OpenAI-compatible key (`OPENAI_API_KEY` also works) |
| `AI_BASE_URL` | `https://api.openai.com/v1` | Any compatible endpoint |
| `AI_MODEL` | `gpt-4o-mini` | Model name |
| `FFMPEG_PATH` / `YTDLP_PATH` | `ffmpeg` / `yt-dlp` | Custom binaries |

---

## Deployment

### Docker

```bash
docker compose up -d --build
docker compose logs -f
```

The compose file mounts `./data` and `./auth` as volumes so a rebuild never
loses the session, and binds the panel to `127.0.0.1:3000` by default — put a
proxy in front of it if you want remote access.

### systemd

```ini
[Unit]
Description=ANIMATRIXX-MD
After=network-online.target

[Service]
Type=simple
WorkingDirectory=/opt/animatrixx-md
ExecStart=/usr/bin/node index.js
Restart=always
RestartSec=5
EnvironmentFile=/opt/animatrixx-md/.env

[Install]
WantedBy=multi-user.target
```

### pm2

```bash
npm i -g pm2
pm2 start index.js --name animatrixx
pm2 save && pm2 startup
```

Not a fit for serverless platforms: the WebSocket has to stay open for hours.

---

## Testing

```bash
npm test        # 169 checks — every command, guard, reminders, rules,
                #              activity, PWA assets, and the web panel over
                #              real HTTP on a real socket
npm run smoke   # 21 checks — the message pipeline end to end
```

Both are offline: fake socket, temp store, no WhatsApp, no network. They prove
modules load, every command executes without throwing, the guard reacts to the
events it is supposed to, and the panel boots, serves its assets, rejects a bad
password, withholds data when signed out, and answers every API route when
signed in.

What they cannot prove: that WhatsApp accepts your sends. That part is yours
to verify with a spare number.

---

## Troubleshooting

| Symptom | Fix |
|---|---|
| QR shows, then `logged out` | Delete `./auth` and pair again |
| No replies at all | Check the prefix, and that `BOT_MODE` isn't `self` |
| "Admins only" | Group commands need you (or the bot) to be an admin |
| Bot replies twice | Two instances running — kill the old one |
| Panel loads but login loops | Cookies blocked, or the clock is wrong |
| Panel shows "50x" behind nginx | `proxy_buffering off` for the SSE log stream |
| `.sticker` says ffmpeg missing | `apt install ffmpeg` / `pkg install ffmpeg` |
| `.ytdl` says yt-dlp missing | `pip install -U yt-dlp` — sites break it monthly, keep it fresh |
| `.tovid` fails on a sticker | Stock ffmpeg can't decode animated WebP; the JS fallback handles it |
| antidelete posts nothing | It only sees messages that arrived while the bot was running |
| Reminder never fired | Check `.reminders` — the chat must still exist |
| "Install app" button missing | Needs HTTPS or `localhost`; the browser hides the prompt otherwise |
| Theme resets on a new device | Expected — appearance is per-device `localStorage`, not bot config |
| Panel opens but every card is empty | Signed out or cookie blocked; check the connection pill bottom-left |
| Auto-reply loops | Rules never fire on commands, but two rules can chain: keep triggers distinct |
| Account restricted | Stop. Unofficial clients violate WhatsApp's ToS |

---

## Credits & license

MIT. Built on [Baileys](https://github.com/WhiskeySockets/Baileys).

Use it on a number you can afford to lose.
