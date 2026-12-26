// Reads the settings from .env and stops the app early if one is wrong.

export function readConfig(env = process.env) {
  const sessionSecret = env.SESSION_SECRET ?? '';
  if (sessionSecret.length < 32 || sessionSecret.startsWith('change-me')) {
    throw new Error('SESSION_SECRET in .env must be a random text with 32 characters or more.');
  }
  if (!env.PGPASSWORD || env.PGPASSWORD.startsWith('change-me')) {
    throw new Error('POSTGRES_PASSWORD in .env must be changed to your own password.');
  }
  if (!['true', 'false'].includes(env.COOKIE_SECURE)) {
    throw new Error('COOKIE_SECURE in .env must be true or false.');
  }
  if (!/^\d$/.test(env.TRUST_PROXY ?? '')) {
    throw new Error('TRUST_PROXY in .env must be a number, such as 0 or 1.');
  }

  // Everybody can read this password in README.md.
  if (env.COOKIE_SECURE === 'true' && env.SAMPLE_PASSWORD === 'demo-pass-2026') {
    throw new Error('SAMPLE_PASSWORD in .env is public. Choose another one, or leave it empty for a real cafe.');
  }

  return {
    port: 3000, // Inside Docker. APP_PORT in .env sets the port on your computer.
    sessionSecret,
    cookieSecure: env.COOKIE_SECURE === 'true',
    trustProxy: Number(env.TRUST_PROXY),
    telegram: readTelegram(env),
  };
}

// Gives back null when the cafe does not use Telegram, or has no chat yet.
function readTelegram({ TELEGRAM_BOT_TOKEN: token, TELEGRAM_CHAT_ID: chatId, TELEGRAM_LANGUAGE: language }) {
  if (token && !/^\d+:[\w-]{30,}$/.test(token)) {
    throw new Error('TELEGRAM_BOT_TOKEN in .env is not complete. Copy the whole token from BotFather.');
  }
  if (chatId && !/^-?\d+$/.test(chatId)) throw new Error('TELEGRAM_CHAT_ID in .env must be a number.');
  if (language && !['en', 'km'].includes(language)) throw new Error('TELEGRAM_LANGUAGE in .env must be en or km.');
  return token && chatId ? { token, chatId, language: language || 'en' } : null;
}
