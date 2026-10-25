import { Bot } from 'grammy';

import config from './config.js';
import { createRegistry } from './src/store.js';
import { SessionManager } from './src/whatsapp.js';
import { createHandlers, registerCommands } from './src/telegram.js';

if (!config.telegram.token) {
  console.error('\n❌ TELEGRAM_BOT_TOKEN is missing.');
  console.error('   1. open Telegram and message @BotFather');
  console.error('   2. send /newbot and follow it');
  console.error('   3. copy the token into tg-pair/.env\n');
  process.exit(1);
}

const registry = createRegistry(config.paths.registry);
const bot = new Bot(config.telegram.token);

/** Push a lifecycle event from a WhatsApp session back into the chat. */
async function notify(event) {
  const chatId = event.chatId;
  if (!chatId) return;

  let text;
  switch (event.type) {
    case 'code':
      text = [
        '\u{1F511} Your pairing code:',
        '',
        `   ${event.code}`,
        '',
        'On your phone:',
        '  WhatsApp > Settings > Linked Devices',
        '  > Link with phone number',
        '',
        `Valid for about ${event.ttlSeconds}s. Do not share it.`,
      ].join('\n');
      break;
    case 'paired':
      text = `✅ +${event.number} is linked and the session is running.`;
      break;
    case 'logged_out':
      text = `⚠️ +${event.number}: ${event.message}`;
      break;
    case 'error':
      text = `❌ +${event.number}: ${event.message}`;
      break;
    default:
      return;
  }

  try {
    await bot.api.sendMessage(chatId, text);
  } catch (err) {
    // The user may have blocked the bot, or the chat id is stale.
    console.warn(`[notify] could not reach chat ${chatId}: ${err.message}`);
  }
}

const sessions = new SessionManager({
  sessionsDir: config.paths.sessions,
  registry,
  onEvent: notify,
  maxSessions: config.limits.maxSessions,
});

const handlers = createHandlers({ registry, sessions, config });
registerCommands(bot, handlers, config);

async function main() {
  // Bring back every session that was paired before the last shutdown,
  // so friends' bots survive a restart of this process.
  const { resumed } = await sessions.resumeAll();
  if (resumed) console.log(`[sessions] resumed ${resumed} session(s)`);

  bot.start({
    drop_pending_updates: true,
    onStart: (info) => {
      console.log(`\n⚡ Telegram pairing bot online as @${info.username}`);
      console.log(`   admin ids: ${config.telegram.adminIds.join(', ') || '(none set)'}`);
      console.log(`   sessions dir: ${config.paths.sessions}`);
      console.log(`   live sessions: ${sessions.count()}\n`);
    },
  });

  const shutdown = (signal) => {
    console.log(`\n[shutdown] ${signal} — closing sessions…`);
    try {
      bot.stop();
    } catch {
      /* already stopped */
    }
    sessions.shutdown();
    setTimeout(() => process.exit(0), 250);
  };

  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err) => {
  console.error('❌ failed to start:', err);
  process.exit(1);
});
