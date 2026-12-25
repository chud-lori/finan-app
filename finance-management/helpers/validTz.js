// @ts-check
const moment = require('moment-timezone');

// An unknown zone name would make every moment.tz call silently invalid.
// A repeated query param arrives as an array, which moment throws on.
// Moment takes any letter case but MongoDB does not, so the name comes from moment's own table.
/** @param {unknown} [tz] @returns {string} */
const validTz = (tz) => (typeof tz === 'string' && moment.tz.zone(tz)?.name) || 'UTC';

module.exports = validTz;
