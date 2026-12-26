// Helps to connect Telegram.
// Use: docker compose exec app npm run telegram-setup
//
// Without TELEGRAM_CHAT_ID it shows the chats that the bot knows.
// With TELEGRAM_CHAT_ID it sends a test message to that chat.
import { callTelegram } from '../src/services/telegram.js';

const token = process.env.TELEGRAM_BOT_TOKEN;
const chatId = process.env.TELEGRAM_CHAT_ID;

try {
  if (!token) throw new Error('Set TELEGRAM_BOT_TOKEN in .env first, then run: docker compose up -d');
  if (chatId) {
    await callTelegram(token, 'sendMessage', {
      chat_id: chatId, text: 'Test message from the cafe system. New orders will come here.',
    });
    console.log('Sent. Look for the test message in Telegram.');
  } else {
    await showChats();
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}

async function showChats() {
  const bot = await callTelegram(token, 'getMe');
  const updates = await callTelegram(token, 'getUpdates');
  const chats = new Map();
  for (const update of updates) {
    const chat = (update.message ?? update.my_chat_member)?.chat;
    if (chat) chats.set(chat.id, chat.title ?? chat.first_name);
  }
  if (chats.size === 0) {
    console.log(`No chat found yet. Add @${bot.username} to the cafe's group, or send it a message. Then run this again.`);
    return;
  }
  for (const [id, name] of chats) console.log(`\n${name}:\nTELEGRAM_CHAT_ID=${id}`);
  console.log('\nCopy the TELEGRAM_CHAT_ID line of the right chat into .env, then run: docker compose up -d');
}
