# 🔑 ANIMATRIXX Pairing Bot

A Telegram bot that hands out **WhatsApp pairing codes** in DM, so your
friends can link their number to a bot without ever touching your terminal.

```
friend:  /pair 2347045257764
bot:     Starting a pairing session for +2347045257764…
bot:     🔑 Your pairing code:
                    D5JK563C
         On your phone: WhatsApp > Settings > Linked Devices
                         > Link with phone number
```

No QR to scan, no screenshot, no sharing your screen. Works from a phone.

---

## How pairing codes work

WhatsApp ships two ways to link a device: scan a QR, or type a **code**.
This bot uses the second one.

1. We open a Baileys socket pointed at a folder that has **no credentials yet**.
2. WhatsApp emits a `qr` event once that socket is ready to pair.
3. Instead of rendering the QR, we call `sock.requestPairingCode(number)`.
4. WhatsApp replies with an 8-character code. We send it to their chat.
5. They type it on their phone. The socket becomes registered, and we tell
   them it's done.
6. The socket stays up, so their session survives.

The number is **digits only, country code first** — `2347045257764`, never
`+234 704…`. `normalizeNumber()` does that coercion and rejects anything
outside 7–15 digits.

### Why this is safe

We never see a password — WhatsApp accounts don't have one. The code is a
one-time proof that whoever typed it was holding the phone. Nothing is
exfiltrated, nothing is spoofed, and the friend links *their own* number to
*their own* session in a folder that belongs to them.

---

## Setup

```bash
cd tg-pair
npm install
cp .env.example .env
npm run smoke      # 19 offline checks, no token needed
```

Then get a token:

1. Open Telegram, message **@BotFather**
2. `/newbot`, pick a name and a username
3. Paste the token into `tg-pair/.env` as `TELEGRAM_BOT_TOKEN=`

Optionally set `TELEGRAM_ADMIN_IDS=123456789` (get it from **@userinfobot**)
to unlock `/users`. **Run it:**

```bash
npm start
```

---

## Commands

| Command | Who | What |
|---|---|---|
| `/start` `/help` | anyone | Explain the flow |
| `/pair <number>` | anyone | Issue a pairing code |
| `/link <number>` | anyone | Alias of `/pair` |
| `/list` | anyone | Numbers linked from *this* chat |
| `/status` | anyone | Live socket count and states |
| `/logout <number>` | owner of that number | Unlink and delete credentials |
| `/users` | admin | Everyone who has paired |

Pasting a bare number does the same as `/pair`, so nobody has to remember
the syntax. The free-text listener is registered **last**, which is what makes
commands short-circuit ahead of it.

---

## Layout

```
index.js            entry: token check, event routing, shutdown
config.js           env-driven config
src/store.js        JSON registry + normalizeNumber()
src/whatsapp.js     SessionManager — one Baileys socket per number
src/telegram.js     handlers (pure, testable) + registration glue
scripts/smoke.js    19 offline checks
sessions/<number>/  credentials — gitignored, back these up
data/registry.json  who paired what   — gitignored
```

### Things worth noticing

- **`SessionManager` is where all the state lives.** It owns a `Map` of
  sockets, reconnects with backoff, and refuses to reconnect when the
  disconnect was deliberate (`record.closing`).
- **A fatal close is not the same as a dropped connection.** `401` /
  `loggedOut` means the session was revoked — we delete it and tell the
  user. Anything else gets exponential backoff up to 8 attempts.
- **`state.creds.registered` is the source of truth** for whether pairing
  finished, not the presence of a `creds.json` file.
- **Handlers are injected dependencies.** `createHandlers({registry, sessions, config})`
  takes interfaces, so the smoke test drives every command with mocks and
  asserts on the reply text — no network anywhere.
- **Ownership is checked against the Telegram chat id**, not a shared secret,
  so `/logout` can't be used to unlink someone else's number.

## Limits

- `MAX_SESSIONS` (default 25) caps live sockets — each one holds RAM and a
  WebSocket.
- `MAX_PENDING` caps concurrent code requests.
- Codes expire in `CODE_TTL_SECONDS` (default 120).

## Running 24/7

This process must stay up for friends to keep their sessions. Options, best
first: a free Oracle Cloud VM, your PC under `systemd`/`pm2`, or a free
hosting tier **that does not sleep** — Render and Koyeb free tiers both spin
down and have no persistent disk, which would wipe every `sessions/` folder.

## License

MIT. Link your own numbers only.
