// @ts-check
const moment = require('moment-timezone');

// An unknown zone name would make every moment.tz call silently invalid.
/** @param {string} [tz] @returns {string} */
const validTz = (tz) => (tz && moment.tz.zone(tz)) ? tz : 'UTC';

module.exports = validTz;
