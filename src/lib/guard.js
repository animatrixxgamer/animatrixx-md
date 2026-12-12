import config from '../../config.js';
import { extractText, jidToNumber, toUserJid } from './text.js';
import { findLinks, isGroupJid, normalizeJid } from './filters.js';
import { bump } from './runtime.js';
import { bumpActivity } from './activity.js';
import { matchRule } from './responder.js';

/**
 * THE GUARD
 * =========
 * Everything the bot has to notice *without* being asked. The command
 * pipeline in `handlers/messages.js` only fires when someone types a prefix;
 * the guard sits on the raw event stream and watches the traffic itself:
 *
 *   • antidelete   — remembers messages so it can repost them when deleted
 *   • antiviewonce — grabs view-once media before it evaporates
 *   • antilink     — deletes / warns / kicks when a member drops a link
 *   • flood        — warns then removes people spamming the same group
 *   • filters      — deletes messages containing forbidden words
 *   • autoread / autoreact — quiet housekeeping
 *
 * It is deliberately a separate listener rather than part of the command
 * handler: deleted messages and view-once media arrive as *protocol* events
 * that never reach the command pipeline at all.
 */

/** Live instance, so commands can read the cache without re-wiring events. */
let GUARD = null;
export function getGuard() {
  return GUARD;
}

/** True for the configured owner(s), tolerating the newer `@lid` identity. */
export function isOwnerJid(jid = '') {
  const bare = String(jid).split('@')[0].split(':')[0];
  if (bare === config.owner.number) return true;
  return config.owner.extra.includes(bare);
}

/** Merge a chat's stored config over the defaults. */
export function chatConfig(store, chat) {
  return (async () => {
    const saved = (await store.get(`guard:${chat}`)) ?? {};
    return { ...config.guard.defaults, ...saved };
  })();
}

/** Patch one flag for a chat and persist it. */
export async function setChatConfig(store, chat, patch) {
  const current = await chatConfig(store, chat);
  const next = { ...current, ...patch };
  await store.set(`guard:${chat}`, next);
  return next;
}

/** Bump a member's warning count. Returns the new total. */
export async function addWarn(store, chat, jid, reason = '') {
  const key = `warns:${chat}`;
  const all = (await store.get(key)) ?? {};
  const id = normalizeJid(jid);
  const entry = all[id] ?? { count: 0, reasons: [] };
  entry.count += 1;
  if (reason) entry.reasons.push(String(reason).slice(0, 120));
  all[id] = entry;
  await store.set(key, all);
  return entry.count;
}

/** Clear a member's warnings. */
export async function clearWarns(store, chat, jid) {
  const key = `warns:${chat}`;
  const all = (await store.get(key)) ?? {};
  delete all[normalizeJid(jid)];
  await store.set(key, all);
}

/** Everyone with a warning in this chat. */
export async function listWarns(store, chat) {
  return (await store.get(`warns:${chat}`)) ?? {};
}

/**
 * Wire the guard onto a live socket.
 *
 * Returns a small API (`cache`, `recent`, `viewOnce`, …) that the command
 * layer uses for `.vv`, `.antidelete last` and AI context.
 */
export function attachGuard({ sock, store }) {
  /** chat -> Map(id -> entry) */
  const cache = new Map();
  /** chat -> Map(id -> { buffer, mimetype, at }) — view-once only */
  const viewOnce = new Map();
  /** `${chat}:${jid}` -> timestamps[] for flood detection */
  const floods = new Map();
  /** Ids we already handled, so double events don't double-post. */
  const handled = new Set();
  /** chat -> last auto-reply timestamp, so rules can't spam a room. */
  const ruleCooldown = new Map();

  const MAX = config.limits.cachePerChat;

  function remember(chat, entry) {
    if (!cache.has(chat)) cache.set(chat, new Map());
    const bucket = cache.get(chat);
    bucket.set(entry.id, entry);
    while (bucket.size > MAX) bucket.delete(bucket.keys().next().value);
  }

  function lookup(chat, id) {
    return cache.get(chat)?.get(id) ?? null;
  }

  /** Most recent entries in a chat, newest last. */
  function recent(chat, n = 20) {
    const bucket = cache.get(chat);
    if (!bucket) return [];
    return [...bucket.values()].slice(-n);
  }

  async function sendQuoted(chat, text) {
    return sock.sendMessage(chat, { text }).catch(() => {});
  }

  async function deleteMessage(chat, key) {
    try {
      await sock.sendMessage(chat, { delete: key });
      bump('guardActions');
      return true;
    } catch {
      return false;
    }
  }

  async function isBotAdmin(chat) {
    try {
      const meta = await sock.groupMetadata(chat);
      const me = normalizeJid(sock.user?.id ?? '');
      const mine = meta.participants.find((p) => normalizeJid(p.id) === me);
      return mine?.admin === 'admin' || mine?.admin === 'superadmin';
    } catch {
      return false;
    }
  }

  /** Repost whatever was deleted. */
  async function repostDelete(chat, targetId, cfg) {
    const entry = lookup(chat, targetId);
    if (!entry) return;

    const who = entry.pushName || jidToNumber(entry.sender);
    const header = `🗑️ *Deleted message*\n👤 ${who} (+${jidToNumber(entry.sender)})`;

    if (entry.viewOnceBuffer) {
      await sock
        .sendMessage(chat, { image: entry.viewOnceBuffer, caption: `${header}\n(view-once)` })
        .catch(() => {});
      return;
    }

    if (entry.message) {
      try {
        await sock.sendMessage(chat, {
          forward: { key: { remoteJid: chat, fromMe: false, id: targetId }, message: entry.message },
          ...(entry.text ? { text: `${header}\n\n${entry.text}` } : {}),
        });
        return;
      } catch {
        /* fall through to plain text */
      }
    }
    if (entry.text) await sendQuoted(chat, `${header}\n\n${entry.text}`);
  }

  /** antilink / filter / flood verdict for one inbound message. */
  async function police(m, chat, sender, text, cfg) {
    if (!isGroupJid(chat)) return;

    // ---- word filters -------------------------------------------------
    const words = (await store.get(`filter:${chat}`)) ?? [];
    if (words.length) {
      const lower = text.toLowerCase();
      const hit = words.find((w) => lower.includes(String(w).toLowerCase()));
      if (hit) {
        const admin = isOwnerJid(sender);
        if (!admin) {
          await deleteMessage(chat, m.key);
          const n = await addWarn(store, chat, sender, `filtered word: ${hit}`);
          await sendQuoted(
            chat,
            `🚫 *${jidToNumber(sender)}* used a filtered word (*${hit}*).\n` +
              `⚠️ Warning ${n}/${config.guard.warnLimit}`
          );
          await escalate(chat, sender, n);
          return true;
        }
      }
    }

    // ---- antilink -----------------------------------------------------
    if (cfg.antilink) {
      const links = findLinks(text);
      if (links.length && !isOwnerJid(sender)) {
        await deleteMessage(chat, m.key);
        const n = await addWarn(store, chat, sender, 'posted a link');
        if (config.guard.antilinkAction === 'kick') {
          await escalate(chat, sender, config.guard.warnLimit);
        } else if (config.guard.antilinkAction === 'warn') {
          await sendQuoted(
            chat,
            `🔗 Links are not allowed here, *${jidToNumber(sender)}*.\n` +
              `⚠️ Warning ${n}/${config.guard.warnLimit}`
          );
          await escalate(chat, sender, n);
        }
        return true;
      }
    }

    // ---- flood --------------------------------------------------------
    if (cfg.flood && !isOwnerJid(sender)) {
      const key = `${chat}:${sender}`;
      const now = Date.now();
      const stamps = (floods.get(key) ?? []).filter((t) => now - t < config.guard.floodWindowMs);
      stamps.push(now);
      floods.set(key, stamps);
      if (stamps.length > config.guard.floodLimit) {
        floods.set(key, []);
        await deleteMessage(chat, m.key);
        const n = await addWarn(store, chat, sender, 'flooding');
        await sendQuoted(
          chat,
          `🌊 Slow down *${jidToNumber(sender)}* — that is flooding.\n` +
            `⚠️ Warning ${n}/${config.guard.warnLimit}`
        );
        await escalate(chat, sender, n);
        return true;
      }
    }

    return false;
  }

  /** Kick once the warning ceiling is reached (needs the bot to be admin). */
  async function escalate(chat, sender, count) {
    if (count < config.guard.warnLimit) return;
    if (!(await isBotAdmin(chat))) return;
    try {
      await sock.groupParticipantsUpdate(chat, [normalizeJid(sender)], 'remove');
      await clearWarns(store, chat, sender);
      await sendQuoted(chat, `👢 *${jidToNumber(sender)}* removed — ${config.guard.warnLimit} warnings.`);
    } catch {
      /* not enough rights, or already gone */
    }
  }

  // ------------------------------------------------------------------
  // raw upsert — runs for EVERY message, before the command pipeline
  // ------------------------------------------------------------------
  async function onUpsert(upsert) {
    if (upsert?.type && upsert.type !== 'notify') return;

    for (const m of upsert.messages ?? []) {
      try {
        const chat = m.key?.remoteJid;
        if (!chat) continue;

        // ---- revoke, delivered inside upsert on some versions ----------
        const protocol = m.message?.protocolMessage;
        if (protocol?.type === 0 && protocol?.key?.id) {
          const targetId = protocol.key.id;
          const targetChat = protocol.key.remoteJid ?? chat;
          const cfg = await chatConfig(store, targetChat);
          if (cfg.antidelete && !handled.has(`del:${targetId}`)) {
            handled.add(`del:${targetId}`);
            setTimeout(() => repostDelete(targetChat, targetId, cfg).catch(() => {}), 400);
          }
          continue;
        }

        if (chat === 'status@broadcast' || chat.endsWith('@newsletter')) continue;
        if (!isGroupJid(chat) && !/@(s\.whatsapp\.net|lid)$/.test(chat)) continue;

        const cfg = await chatConfig(store, chat);
        const sender = normalizeJid(m.key.participant ?? chat);
        const text = extractText(m.message);

        // ---- remember for antidelete -----------------------------------
        const entry = {
          id: m.key.id,
          chat,
          sender,
          pushName: m.pushName ?? '',
          text,
          message: m.message,
          ts: Number(m.messageTimestamp ?? Date.now() / 1000) * 1000,
        };

        // ---- view-once capture ----------------------------------------
        const vo = findViewOnce(m.message);
        if (vo) {
          try {
            const { downloadMediaMessage } = await import('@whiskeysockets/baileys');
            const buffer = await downloadMediaMessage(vo.wrapped, 'buffer', {}, {});
            entry.viewOnceBuffer = buffer;
            if (!viewOnce.has(chat)) viewOnce.set(chat, new Map());
            viewOnce.get(chat).set(m.key.id, { buffer, mimetype: vo.mimetype, at: Date.now() });
            if (cfg.antiviewonce) {
              await sock
                .sendMessage(chat, {
                  image: buffer,
                  caption: `👁️ *View-once opened*\n👤 ${m.pushName || jidToNumber(sender)}`,
                })
                .catch(() => {});
            }
          } catch {
            /* media expired or too large — ignore */
          }
        }

        remember(chat, entry);

        // ---- activity counter -----------------------------------------
        // Cheap bookkeeping: one number per sender per day, per group.
        if (!m.key.fromMe && isGroupJid(chat) && sender) {
          await bumpActivity(store, chat, sender).catch(() => {});
        }

        // ---- AFK -------------------------------------------------------
        if (!m.key.fromMe) {
          const afkKey = `afk:${normalizeJid(sender)}`;
          const mine = await store.get(afkKey);
          if (mine) {
            await store.delete(afkKey);
            const mins = Math.max(1, Math.round((Date.now() - Number(mine.since ?? Date.now())) / 60000));
            await sock
              .sendMessage(chat, {
                text: `👋 Welcome back @${jidToNumber(sender)} — you were away ${mins} min.`,
                mentions: [normalizeJid(sender)],
              })
              .catch(() => {});
          } else {
            const mentioned = m.message?.extendedTextMessage?.contextInfo?.mentionedJid ?? [];
            for (const jid of mentioned) {
              const entryAfk = await store.get(`afk:${normalizeJid(jid)}`);
              if (!entryAfk) continue;
              await sock
                .sendMessage(chat, {
                  text: `💤 @${jidToNumber(jid)} is AFK — ${entryAfk.reason}`,
                  mentions: [normalizeJid(jid)],
                })
                .catch(() => {});
            }
          }
        }

        // ---- autoread / autoreact -------------------------------------
        if (cfg.autoread && config.presence.autoRead) {
          try {
            await sock.readMessages([m.key]);
          } catch {
            /* read receipts are cosmetic */
          }
        }
        if (config.presence.autoReact && !m.key.fromMe) {
          const emoji = config.bot.reactPool[Math.floor(Math.random() * config.bot.reactPool.length)];
          sock.sendMessage(chat, { react: { text: emoji, key: m.key } }).catch(() => {});
        }

        // ---- auto-responder -------------------------------------------
        // Plain messages only: if someone types a command, the command
        // pipeline owns the reply.
        if (!m.key.fromMe && text && !text.startsWith(config.bot.prefix)) {
          const rule = await matchRule(store, chat, text).catch(() => null);
          if (rule) {
            const last = ruleCooldown.get(chat) ?? 0;
            if (Date.now() - last > 20_000) {
              ruleCooldown.set(chat, Date.now());
              await sock.sendMessage(chat, { text: rule.reply }).catch(() => {});
            }
          }
        }

        // ---- policing --------------------------------------------------
        if (m.key.fromMe) continue;
        if (!text) continue;
        await police(m, chat, sender, text, cfg);
      } catch (err) {
        console.error('[guard] upsert error:', err?.message ?? err);
      }
    }
  }

  // ------------------------------------------------------------------
  // messages.update — the modern revoke path
  // ------------------------------------------------------------------
  async function onUpdate(updates) {
    for (const update of updates ?? []) {
      try {
        const stub = update.update?.messageStubType;
        const chat = update.key?.remoteJid;
        if (!chat) continue;
        const targetId =
          update.update?.key?.id ??
          (Array.isArray(update.update?.messageStubParameters)
            ? update.update.messageStubParameters[0]
            : null);
        // 1 = REVOKE in Baileys' MessageStubType enum
        if (stub !== 1 && update.update?.message !== null) continue;
        if (!targetId) continue;
        if (handled.has(`del:${targetId}`)) continue;

        const cfg = await chatConfig(store, chat);
        if (!cfg.antidelete) continue;
        handled.add(`del:${targetId}`);
        setTimeout(() => repostDelete(chat, targetId, cfg).catch(() => {}), 400);
      } catch (err) {
        console.error('[guard] update error:', err?.message ?? err);
      }
    }
  }

  sock.ev.on('messages.upsert', onUpsert);
  sock.ev.on('messages.update', onUpdate);

  GUARD = {
    cache,
    recent,
    lookup,
    viewOnce,
    repostDelete,
    deleteMessage,
    isBotAdmin,
    chatConfig: (chat) => chatConfig(store, chat),
    setChatConfig: (chat, patch) => setChatConfig(store, chat, patch),
    addWarn: (chat, jid, reason) => addWarn(store, chat, jid, reason),
    clearWarns: (chat, jid) => clearWarns(store, chat, jid),
    listWarns: (chat) => listWarns(store, chat),
    /** Push an outbound message into the cache (used by tests). */
    remember,
  };
  return GUARD;
}

/** Find a view-once wrapper and the JID-safe message to download. */
function findViewOnce(message) {
  if (!message) return null;
  for (const key of ['viewOnceMessage', 'viewOnceMessageV2', 'viewOnceMessageV2Extension']) {
    const wrapper = message[key];
    if (!wrapper?.message) continue;
    const inner = wrapper.message;
    const node = inner.imageMessage || inner.videoMessage || inner.audioMessage;
    if (!node) continue;
    return {
      wrapped: { ...{ message: wrapper }, key: undefined },
      mimetype: node.mimetype ?? 'image/jpeg',
      type: inner.imageMessage ? 'image' : inner.videoMessage ? 'video' : 'audio',
    };
  }
  if (message.ephemeralMessage) return findViewOnce(message.ephemeralMessage.message);
  return null;
}

/** Convenience: turn a phone number or JID into a JID. */
export { toUserJid };
