# ⚡ ANIMATRIXX-MD

An educational WhatsApp bot, built so you can **actually understand how these
things work** rather than just copy-pasting one.

> Owner: **Animatrixx Gamer** (`+234 704 525 7764`) · Channel: [AnimX Tech](https://whatsapp.com/channel/0029Vb8QtkWJpe8nFpUPIk2q)

---

## ⚠️ Read this first

**What this is:** a normal bot — it receives messages, runs commands, and
replies. Group tools, text tools, settings, a menu.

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

## Setup

```bash
npm install
npm run smoke      # 21 offline checks, no phone needed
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

## Commands (50)

| Category | Commands |
|---|---|
| **MAIN** | `menu` `ping` `alive` `owner` `channel` `stats` |
| **TOOLS** | `echo` `math` `reverse` `upper` `lower` `title` `palindrome` `base64` `binary` `hash` `password` `count` `whois` `links` `mention` `qr` |
| **GROUP** | `tagall` `hidetag` `kick` `add` `promote` `demote` `staff` `groupinfo` `link` `revoke` `setname` `setdesc` `antilink` `welcome` `goodbye` `antilinkcheck` |
| **OWNER** | `join` `leave` `block` `unblock` `bio` `evalping` |
| **SETTINGS** | `mode` `prefix` `autotyping` `markonline` `channelfollow` `settings` |

`.help <command>` explains any single one.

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
    main.js  group.js  tools.js  owner.js  settings.js
  lib/
    menu.js                 builds the .menu text
    text.js                 extractText(), jid helpers, uptime
    filters.js              link detection, jid normalisation
    calc.js                 safe arithmetic (no eval!)
    store.js                tiny JSON file store for per-group settings
scripts/smoke.js            21 offline checks incl. the full pipeline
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

## License

MIT. For learning. Don't weaponise it.