const moment = require('moment-timezone');

// An unknown zone name would make every moment.tz call silently invalid.
const validTz = (tz) => (tz && moment.tz.zone(tz)) ? tz : 'UTC';

module.exports = validTz;
