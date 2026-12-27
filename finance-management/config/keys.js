require("dotenv").config();

// Crash at startup rather than run with a missing security secret.
// GOOGLE_CLIENT_ID is required: google-auth-library skips the audience check entirely when the
// audience is undefined, so an unset value accepts a token minted for any other OAuth client.
const REQUIRED_IN_PRODUCTION = ['SECRET_TOKEN', 'DB_URI', 'GOOGLE_CLIENT_ID'];
if (process.env.NODE_ENV === 'production') {
  for (const key of REQUIRED_IN_PRODUCTION) {
    if (!process.env[key]) {
      console.error(`FATAL: missing required environment variable ${key}`);
      process.exit(1);
    }
  }
  if (process.env.SECRET_TOKEN.length < 32) {
    console.warn('WARNING: SECRET_TOKEN is shorter than 32 characters. Create a longer one with: openssl rand -hex 32');
  }
}

module.exports = {
  NODE_ENV: process.env.NODE_ENV || "development",
  HOST: process.env.HOST || "0.0.0.0",
  PORT: process.env.PORT || 3000,
  DB_URI: process.env.DB_URI,
  SECRET_TOKEN: process.env.SECRET_TOKEN,
  GOOGLE_CLIENT_ID: process.env.GOOGLE_CLIENT_ID,
  GOOGLE_CLIENT_SECRET: process.env.GOOGLE_CLIENT_SECRET,
  GOOGLE_CALLBACK_URL: process.env.GOOGLE_CALLBACK_URL || 'http://localhost:3001/api/auth/google/callback',
  FE_URL: process.env.FE_URL || 'http://localhost:3000',
  PUBLIC_URL: process.env.PUBLIC_URL || process.env.FE_URL || 'http://localhost:3000',
  RESEND_API_KEY: process.env.RESEND_API_KEY,
  FROM_EMAIL:     process.env.FROM_EMAIL || 'noreply@lori.my.id',
  REPORT_FROM_EMAIL: process.env.REPORT_FROM_EMAIL || process.env.FROM_EMAIL || 'noreply@lori.my.id',

};
