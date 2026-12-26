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

  return {
    port: 3000, // Inside Docker. APP_PORT in .env sets the port on your computer.
    sessionSecret,
    cookieSecure: env.COOKIE_SECURE === 'true',
    trustProxy: Number(env.TRUST_PROXY),
  };
}
