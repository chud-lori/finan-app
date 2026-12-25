// @ts-check
const moment = require('moment-timezone');

// An unknown zone name would make every moment.tz call silently invalid.
// A repeated query param arrives as an array, which moment throws on.
/** @param {unknown} [tz] @returns {string} */
const validTz = (tz) => (typeof tz === 'string' && moment.tz.zone(tz)) ? tz : 'UTC';

module.exports = validTz;
