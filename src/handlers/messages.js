import config from '../../config.js';
import { findCommand } from '../commands/index.js';
import { extractText, jidToNumber } from '../lib/text.js';
import { isGroupJid, isDirectJid, normalizeJid } from '../lib/filters.js';
import { bump } from '../lib/runtime.js';

/**
 * THE MESSAGE PIPELINE
 * ====================
 * This is the heart of the bot. Every incoming message passes through here
 * in the same order:
 *
 *   1. drop     — junk we never care about (our own messages, statuses, ...)
 *   2. mode     — 'self' mode means only the owner gets a response
 *   3. parse    — pull the raw text out of whatever shape the message is
 *   4. prefix   — is this a command at all?
 *   5. resolve  — look the command up in the registry
 *   6. authorise— owner / group / admin checks
 *   7. execute  — run it with a context object
 *
 * Steps 1-6 are the "boring" 90% of every WhatsApp bot. Step 7 is the part
 * people think is the whole bot.
 */
export function createMessageHandler({ sock, store, startedAt }) {
  const lastReplyAt = new Map();
  const seen = new Set();

  /** Fetch group metadata, cached for this message only. */
  async function getGroupMeta(jid) {
    try {
      return await sock.groupMetadata(jid);
    } catch {
      return null;
    }
  }

  /** Who is the "target" of an admin command: the @mentioned person, or the
   *  author of the message being replied to. */
  function resolveTargetJid(m) {
    const ctxInfo =
      m?.message?.extendedTextMessage?.contextInfo ??
      m?.message?.imageMessage?.contextInfo ??
      {};
    const [mentioned] = ctxInfo.mentionedJid ?? [];
    if (mentioned) return mentioned;
    if (ctxInfo.quotedMessage?.participant) return ctxInfo.quotedMessage.participant;
    if (ctxInfo.participant) return ctxInfo.participant;
    return null;
  }

  function buildContext({ m, body, command, args, groupMeta, isOwner }) {
    const chat = m.key.remoteJid;
    const sender = normalizeJid(m.key.participant ?? chat);
    const ctxInfo = m.message?.extendedTextMessage?.contextInfo ?? {};
    const quotedJid = ctxInfo.quotedMessage?.participant ?? null;

    return {
      sock,
      store,
      config,
      startedAt,
      m,
      chat,
      sender,
      isOwner,
      isGroup: isGroupJid(chat),
      groupMeta,
      body,
      /** Everything after the command word: `.kick @a @b` -> '@a @b' */
      text: args.join(' '),
      args,
      command,
      quoted: quotedJid
        ? {
            key: {
              remoteJid: chat,
              id: ctxInfo.stanzaId,
              participant: quotedJid,
              fromMe: false,
            },
            message: ctxInfo.quotedMessage,
          }
        : null,
      quotedText: ctxInfo.quotedMessage ? extractText(ctxInfo.quotedMessage) : '',
      targetJid: () => resolveTargetJid(m),

      /** Send a reply that quotes the triggering message. */
      async reply(text, mentions = []) {
        if (config.presence.autoTyping) {
          sock.sendPresenceUpdate('composing', chat).catch(() => {});
        }
        return sock.sendMessage(chat, { text, mentions }, { quoted: m });
      },

      sendMessage: sock.sendMessage,
    };
  }

  return async function onMessages(upsert) {
    // `type` is 'notify' for freshly-arrived messages. 'append' covers
    // history loaded on connect, which we don't want to answer.
    if (upsert?.type && upsert.type !== 'notify') return;

    for (const m of upsert.messages ?? []) {
      try {
        // ---- 1. drop -------------------------------------------------
        if (!m?.message || m.key?.fromMe) continue;

        const chat = m.key.remoteJid;
        if (!chat) continue;
        // Status broadcasts, channel posts and Community announcements are not
        // conversations — never answer those.
        if (chat === 'status@broadcast' || chat.endsWith('@newsletter')) continue;
        if (!isGroupJid(chat) && !isDirectJid(chat)) continue;

        // Deduplicate: WhatsApp can redeliver the same message id.
        const id = m.key.id;
        if (id) {
          if (seen.has(id)) continue;
          seen.add(id);
          if (seen.size > 500) {
            for (const k of seen.values().slice(0, 200)) seen.delete(k);
          }
        }

        const isGroup = isGroupJid(chat);
        // In a group the author is `participant`; falling back to the chat JID
        // there would give you the *group* as the sender, so don't.
        const sender = normalizeJid(m.key.participant ?? (isGroup ? '' : chat));
        // Owner check tolerates the `@lid` identity newer accounts use.
        const isOwner =
          sender === config.owner.jid ||
          String(m.key.participant ?? '').startsWith(config.owner.number);

        // ---- 2. mode -------------------------------------------------
        if (config.bot.mode === 'self' && !isOwner) continue;

        // ---- 3. parse ------------------------------------------------
        const body = extractText(m.message);
        if (!body) continue;

        // Ignore messages that are too old — otherwise a restart re-answers
        // the whole backlog of the chat.
        if (m.messageTimestamp) {
          const age = Date.now() / 1000 - Number(m.messageTimestamp);
          if (age > config.limits.maxAgeMinutes * 60) continue;
        }

        // Live dashboard counter — counted after the age check so a restart
        // doesn't backfill a whole day of history into today's number.
        bump('msgsIn');

        // ---- 4. prefix -----------------------------------------------
        const prefix = config.bot.prefix;
        if (!body.startsWith(prefix)) continue;
        const [word, ...args] = body.slice(prefix.length).trim().split(/\s+/);
        if (!word) continue;

        // ---- 5. resolve ----------------------------------------------
        const command = findCommand(word);
        if (!command) continue; // unknown commands are silently ignored

        // ---- cooldown (after we know it's a real command) -------------
        const now = Date.now();
        const last = lastReplyAt.get(chat) ?? 0;
        if (now - last < config.limits.cooldownMs) continue;
        lastReplyAt.set(chat, now);

        const groupMeta = isGroup ? await getGroupMeta(chat) : null;

        const ctx = buildContext({ m, body, command, args, groupMeta, isOwner });

        // ---- 6. authorise --------------------------------------------
        if (command.ownerOnly && !isOwner) {
          await ctx.reply('🔒 That command is owner-only.');
          continue;
        }
        if (command.groupOnly && !isGroup) {
          await ctx.reply('👥 That command only works inside a group.');
          continue;
        }

        if (isGroup && (command.adminOnly || command.botAdmin)) {
          const me = normalizeJid(sock.user?.id ?? '');
          const mine = groupMeta?.participants?.find((p) => p.id === me);
          const theirs = groupMeta?.participants?.find((p) => p.id === sender);

          if (command.botAdmin && mine?.admin !== 'admin' && mine?.admin !== 'superadmin') {
            await ctx.reply('⚠️ I need to be an admin for that.');
            continue;
          }
          if (command.adminOnly) {
            const rank = theirs?.admin;
            if (!isOwner && rank !== 'admin' && rank !== 'superadmin') {
              await ctx.reply('⚠️ Admins only.');
              continue;
            }
          }
        }

        // ---- 7. execute ----------------------------------------------
        bump('commands', command.name);
        await command.execute(ctx);
      } catch (err) {
        console.error('[handler] error:', err?.message ?? err);
        try {
          const chat = m?.key?.remoteJid;
          if (chat && chat.endsWith('@s.whatsapp.net') || chat?.endsWith('@g.us')) {
            await sock.sendMessage(chat, { text: `❌ Error: ${err?.message ?? 'unknown'}` });
          }
        } catch {
          /* the reply itself failed; nothing else to do */
        }
      }
    }
  };
}

/**
 * Group membership changes → welcome / goodbye messages.
 *
 * This is a completely separate event from `messages.upsert`; WhatsApp tells
 * you about joins/leaves on `group-participants.update`.
 */
export function createParticipantHandler({ sock, store }) {
  return async function onParticipants(update) {
    try {
      const { id: chat, participants, action } = update;
      if (!chat?.endsWith('@g.us')) return;
      const key = action === 'add' ? 'welcome' : action === 'remove' ? 'goodbye' : null;
      if (!key) return;

      const template = await store.get(`${key}:${chat}`);
      if (!template) return;

      for (const p of participants) {
        const text = template
          .replaceAll('#user', `@${jidToNumber(p)}`)
          .replaceAll('#group', chat);
        await sock.sendMessage(chat, { text, mentions: [p] });
      }
    } catch (err) {
      console.error('[participants] error:', err?.message ?? err);
    }
  };
}

/** Human-friendly startup banner. */
export function printBanner({ registered, pairingCode, isLatest, version }) {
  const line = '─'.repeat(46);
  console.log(`\n${line}`);
  console.log(`  ⚡ ${config.bot.name} v${config.bot.version}`);
  console.log(`  👑 Owner   ${config.owner.number}`);
  console.log(`  📌 Prefix  ${config.bot.prefix}   📶 Mode  ${config.bot.mode}`);
  console.log(`  📺 Channel ${config.channel.autoFollow ? 'auto-follow ON' : 'auto-follow OFF'}`);
  const v = Array.isArray(version) ? version.join('.') : version;
  console.log(`  🔌 WA lib  ${v}${isLatest ? ' (latest)' : ' (update available)'}`);
  console.log(line);
  if (pairingCode) {
    console.log(`  🔑 PAIRING CODE:  ${pairingCode}`);
    console.log('     Phone → Settings → Linked Devices → Link with phone number');
    console.log('     Type the code above (spaces are added automatically).');
  } else if (!registered) {
    console.log('  📷 Scan this QR with your phone:');
    console.log('     Phone → Settings → Linked Devices → Link a Device');
  }
  console.log(line);
  console.log(`  ⏱ started at ${new Date().toLocaleTimeString()}`);
  console.log(line + '\n');
}
