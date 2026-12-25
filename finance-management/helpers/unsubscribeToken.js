// @ts-check
const crypto = require('crypto');
const { SECRET_TOKEN } = require('../config/keys');

/** @param {string} userId */
const sign = (userId) => crypto.createHmac('sha256', /** @type {string} */ (SECRET_TOKEN))
    .update(`unsubscribe|${userId}`)
    .digest('hex');

// Never expires: an unsubscribe link has to keep working for as long as the email exists.
/** @param {unknown} userId */
const unsubscribeToken = (userId) => `${userId}.${sign(String(userId))}`;

/** @param {unknown} token @returns {string|null} The user id, or null when the token was not signed here. */
const readUnsubscribeToken = (token) => {
    const match = typeof token === 'string' ? /^([0-9a-f]{24})\.([0-9a-f]{64})$/.exec(token) : null;
    if (!match) return null;
    return crypto.timingSafeEqual(Buffer.from(match[2]), Buffer.from(sign(match[1]))) ? match[1] : null;
};

module.exports = { unsubscribeToken, readUnsubscribeToken };
