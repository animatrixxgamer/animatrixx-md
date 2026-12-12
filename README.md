# ⚡ ANIMATRIXX-MD

An educational WhatsApp bot, built so you can **actually understand how these
things work** rather than just copy-pasting one.

> Owner: **Animatrixx Gamer** (`+234 704 525 7764`) · Channel: [AnimX Tech](https://whatsapp.com/channel/0029Vb8QtkWJpe8nFpUPIk2q)

---

## ⚠️ Read this first

**What this is:** a full-featured bot — 120 commands across 11 categories:
media (stickers + downloaders), moderation (antidelete, antilink, flood
control, warnings), AI, economy, group tools, ops and the usual settings.

**What this is not:** it contains no "bug", crash, freeze, spam or
ban-evasion features, and I won't add any. Those tools work by sending
malformed payloads at someone else's client to break their app or their
account — that's malware, "testing it on myself" or not, and it's the fastest
way to get *your* number permanently banned. Everything below is the same
plumbing those bots use; only the commands are different.

**Use a spare number.** Baileys is an *unofficial* client. WhatsApp can and
does block accounts running them, especially if they message lots of strangers.
Link a secondary number, not your main one.

---

## How a WhatsApp bot actually works

This is the part nobody explains. There are three moving parts:

```
   ┌──────────┐   WebSocket    ┌────────────┐   your code   ┌──────────┐
   │ WhatsApp │ ─────────────▶ │   Baileys  │ ────────────▶ │ commands │
   │ servers  │ ◀───────────── │  (decrypt) │ ◀──────────── │  (this)  │
   └──────────┘   WebSocket    └────────────┘               └──────────┘
```

1. **You link a device.** Scanning a QR (or entering a pairing code) tells
   WhatsApp "this computer is now a linked device like WhatsApp Web". Your
   phone is *not* involved after that — the bot talks to WhatsApp's servers
   directly over a WebSocket.
2. **Messages arrive as events.** WhatsApp pushes them over that socket.
   Baileys decrypts them and emits `messages.upsert` with an array of
   messages. This is the *only* way in. There is no webhook, no HTTP server,
   no public URL.
3. **You decide what to do.** Your handler reads the text, decides if it's a
   command, checks permissions, runs it, and calls `sock.sendMessage()`.

Everything else — menus, welcome messages, antilink — is just logic layered on
top of step 3.

### The message pipeline

The whole bot lives in [`src/handlers/messages.js`](src/handlers/messages.js).
Every message goes through the same seven stages, in order:

| # | Stage | What it does |
|---|-------|--------------|
| 1 | **drop** | Skip our own messages, status broadcasts, channel posts, duplicates, and messages older than `maxAgeMinutes` |
| 2 | **mode** | In `self` mode only the owner's messages are even parsed |
| 3 | **parse** | `extractText()` flattens `conversation` / `extendedTextMessage.text` / `imageMessage.caption` / … into one string |
| 4 | **prefix** | Does it start with `.`? If not, it isn't a command |
| 5 | **resolve** | Look the word up in the registry (`Map`, O(1), aliases included) |
| 6 | **authorise** | owner-only → group-only → admin-only → bot-is-admin |
| 7 | **execute** | Call `command.execute(ctx)` |

Stages 1–6 are the unglamorous 90% of every bot. Stage 7 is the part people
think is the whole thing.

### Commands are just objects

Add a file under `src/commands/`, default-export an array, and it's live —
[`src/commands/index.js`](src/commands/index.js) picks it up automatically:

```js
export default [
  {
    name: 'roll',
    aliases: ['dice'],
    category: 'tools',
    description: 'Roll a die',
    usage: '.roll 20',
    async execute(ctx) {
      const sides = parseInt(ctx.args[0], 10) || 6;
      await ctx.reply(`🎲 ${1 + Math.floor(Math.random() * sides)} / ${sides}`);
    },
  },
];
```

The `ctx` object gives you `sock`, `store`, `chat`, `sender`, `args`,
`isOwner`, `isGroup`, `groupMeta`, `quoted` and `reply()`.

Flags: `ownerOnly`, `groupOnly`, `adminOnly`, `botAdmin` — stage 6 enforces
them for you, before your `execute` ever runs.

---

## Requirements

| Thing | Needed for | Install |
|---|---|---|
| **Node 18+** | everything | already there |
| **ffmpeg** | stickers, audio/video conversion | `pkg install ffmpeg` (Termux) · `sudo apt install ffmpeg` (Debian) |
| **yt-dlp** | `.ytdl .yta .tiktok .ig .xdl` | `pip install -U yt-dlp` |

Nothing else. No native modules, no build step — which is why this installs on
a phone.

Everything degrades gracefully: without ffmpeg the sticker commands say so,
without yt-dlp the downloaders say so, and the other 100+ commands keep
working. Check any time with `.tools`.

## Setup

```bash
npm install
npm run smoke      # the original 21 offline checks
npm test           # the full self-test: 137 checks, every command + the guard
npm start          # shows a QR code
```

Then on your phone: **WhatsApp → Settings → Linked Devices → Link a Device**.

### Pairing with a code instead of a QR

If you're running this on a server and can't scan anything, skip the QR:

```bash
node index.js --pair 2347045257764
# or
PAIR_NUMBER=2347045257764 npm start
```

It prints an 8-character code. On your phone: **Settings → Linked Devices →
Link with phone number**, type the code. That's the same mechanism WhatsApp
ships natively — no website needed.

### Keeping the session

Credentials are written to `./auth`. **That folder IS your linked device** —
never commit it (it's in `.gitignore`), never share it, never paste its
contents anywhere. Delete it to force a fresh pairing.

---

## Commands (120)

| Category | Commands |
|---|---|
| **MAIN** | `menu` `ping` `alive` `owner` `channel` `stats` |
| **GROUP** | `tagall` `hidetag` `kick` `add` `promote` `demote` `staff` `groupinfo` `link` `revoke` `setname` `setdesc` `welcome` `goodbye` `poll` `note` `afk` `back` `tagme` |
| **MODERATION** | `antilink` `antidelete` `antiviewonce` `flood` `filter` `warn` `warns` `unwarn` `delete` `mute` `unmute` `kickmany` `clean` `spy` `guard` |
| **MEDIA** | `sticker` `toimg` `tovid` `attp` `tomp3` `shrink` `mediainfo` `ytdl` `yta` `tiktok` `ig` `xdl` `vv` `tools` |
| **TOOLS** | `echo` `math` `reverse` `upper` `lower` `title` `palindrome` `base64` `binary` `hash` `password` `count` `whois` `links` `mention` `qr` |
| **AI** | `ai` `forget` `summarize` `translate` `aistatus` `roast` `explain` |
| **FUN** | `8ball` `coinflip` `dice` `truth` `dare` `ship` `mock` `rate` `vibe` |
| **ECONOMY** | `balance` `daily` `give` `slots` `gamble` `rich` |
| **OPS** | `health` `groups` `backup` `restart` `reload` `logs` `setpp` `setbotname` `broadcast` `sysinfo` `cmdcount` `where` `jid` |
| **OWNER** | `join` `leave` `block` `unblock` `bio` `evalping` |
| **SETTINGS** | `mode` `prefix` `autotyping` `markonline` `autoread` `autoreact` `channelfollow` `settings` |

`.help <command>` explains any single one. `.where <alias>` finds a command.

---

## The guard

Half the value in this build is not commands at all — it's the watcher that
sits on the raw event stream (`src/lib/guard.js`). It sees every message
before the command pipeline does, which is the only way to catch things that
never arrive as normal text:

| Feature | What it does | Turn on with |
|---|---|---|
| **antidelete** | Reposts a message after someone deletes it, with who sent it | `.antidelete on` |
| **antiviewonce** | Opens view-once photos straight into the chat | `.antiviewonce on` |
| **antilink** | Deletes links, warns, or kicks (needs bot admin) | `.antilink on` |
| **flood** | Catches spammers, warns, removes at the limit | `.flood on` |
| **word filter** | Deletes messages containing your words | `.filter add <word>` |
| **AFK** | Auto-answers when someone tags you | `.afk <reason>` |
| **autoread / autoreact** | Read receipts, random emoji reactions | `.autoread on` |

`.guard` shows every switch at once. Settings are per-chat and stored in
`data/state.json`.

> **Honest limit:** antidelete only works for messages that arrived *while the
> bot was running* — WhatsApp does not hand out history, so nothing before
> startup can be recovered.

---

## Media notes

- `.sticker` handles images, videos and existing stickers (`.sticker` on a
  sticker just re-cuts it), 512×512, 6s max.
- `.tovid` converts animated stickers back to MP4. Stock ffmpeg builds can't
  decode *animated* WebP (`image data not found`), so `src/lib/webp.js`
  demuxes the ANMF frames in pure JS and feeds ffmpeg a PNG sequence. It works
  on ffmpeg 5, 6 and 7 alike.
- Downloaders run through yt-dlp, capped at 10 minutes / 64 MB, and refuse
  anything that would be too big for WhatsApp instead of failing halfway.
- `.vv` replays a view-once photo the guard captured.

---

## AI setup

Any OpenAI-compatible endpoint works — no SDK, just `fetch`:

```bash
AI_API_KEY=sk-...            # required for .ai .summarize .translate .roast .explain
AI_MODEL=gpt-4o-mini         # or llama-3.1-70b, gpt-4.1-mini, whatever you pay for
AI_BASE_URL=https://api.openai.com/v1   # OpenRouter/Groq/local llama.cpp all work
AI_PERSONA="You are ..."     # the bot's personality
```

Without a key, `.ai` says what is missing instead of failing. Memory is per
chat, last 10 turns, `.forget` clears it.

---

## Channel auto-follow

On every successful connection the bot resolves your channel from its invite
code and follows it:

```js
const meta = await sock.newsletterMetadata('invite', config.channel.invite);
await sock.newsletterFollow(meta.id);
```

WhatsApp Channels are called **newsletters** in the protocol, and a channel
URL gives you an *invite code*, not the channel's JID — hence the metadata
lookup first. Toggle it with `.channelfollow off`.

### About "forwarded from the channel"

You asked for messages that show WhatsApp's **"Forwarded from AnimX Tech"**
label while the message doesn't exist in the channel. That label is generated
by WhatsApp's servers only for a genuine forward — there is no field you can
set to fake it, and forging it would be lying to every recipient about where a
message came from.

The honest version that gets you the real label: post the message to your
channel for real (make the bot's account an admin), then forward it — the
label appears and the "View channel" button leads somewhere real. That's what
actually makes people follow.

---

## Where to run it

| Option | Good for | Notes |
|---|---|---|
| **Your phone** (Termux) | Learning | Free, but dies when you close the app |
| **Your PC** | Learning | `npm start` in a terminal |
| **A cheap VPS** | Always-on | 24/7, needs `pm2` or systemd to restart it |
| **Free cloud VM** | Always-on, free | Good enough for one bot |

Not a good fit for serverless / Cloudflare-style platforms: the WebSocket must
stay open for hours.

---

## Project layout

```
index.js                    socket bootstrap, QR/pairing, reconnect, channel follow
config.js                   owner, prefix, mode, channel  ← start here
src/
  handlers/messages.js      THE pipeline (7 stages) + welcome/goodbye
  commands/
    index.js                registry: loads modules, resolves name/alias
    main.js     group.js    groupx.js   tools.js
    media.js    moderation.js  ops.js   ai.js
    fun.js      economy.js  owner.js    settings.js
  lib/
    guard.js                ★ the watcher: antidelete, view-once, antilink, flood, AFK
    media.js                ffmpeg + yt-dlp wrappers, all buffers in / out
    webp.js                 pure-JS animated-WebP demuxer (the .tovid fix)
    ai.js                   OpenAI-compatible chat bridge + per-chat memory
    economy.js              coin wallets + leaderboard
    menu.js                 builds the .menu text
    text.js                 extractText(), jid helpers, uptime
    filters.js              link detection, jid normalisation
    calc.js                 safe arithmetic (no eval!)
    store.js                tiny JSON file store (now with keys/entries)
scripts/smoke.js            21 offline checks incl. the full pipeline
scripts/selftest.js         137 checks: every command + guard behaviour
```

### Things worth noticing

- **`calc.js` never uses `eval()`.** Running `eval()` on text from a chat
  would let anyone who can message you execute code on your machine.
  It's a 60-line recursive-descent parser instead.
- **`normalizeJid()` keeps the server part.** Newer WhatsApp accounts
  identify each other by an opaque `@lid`, not a phone number. Collapsing
  everything to `@s.whatsapp.net` silently corrupts those.
- **`type === 'append'` is ignored.** On reconnect WhatsApp replays history;
  answering it would make the bot spam every old message on every restart.
- **The 5-minute age check** does the same job from the other direction.

## Troubleshooting

| Symptom | Fix |
|---|---|
| QR shows, then `logged out` | Delete `./auth` and pair again |
| No replies at all | Check the prefix — `.menu` in a DM |
| `Admins only` | `.mode public` is fine; group commands need admin |
| Bot replies twice | Two instances running — kill the old one |
| Account restricted | Stop. Unofficial clients are against WhatsApp's ToS |
| `.sticker` says ffmpeg missing | `sudo apt install ffmpeg` / `pkg install ffmpeg` |
| `.ytdl` says yt-dlp missing | `pip install -U yt-dlp` (keep it updated — sites break it monthly) |
| `.tovid` fails on a sticker | ffmpeg build lacks animated-WebP; the JS fallback handles it — update the repo |
| antidelete posts nothing | It only sees messages that arrived while the bot was up |
| `.backup` returns nothing | `zip` is missing: `apt install zip` |

## License

MIT. For learning. Don't weaponise it.