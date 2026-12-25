const moment = require('moment-timezone');
const EmailReport = require('../models/emailReport.model');
const Preference = require('../models/preference.model');
const Snapshot = require('../models/snapshot.model');
const User = require('../models/user.model');
const { sendYearRecapEmail } = require('../helpers/mailer');
const { unsubscribeToken } = require('../helpers/unsubscribeToken');
const validTz = require('../helpers/validTz');
const logger = require('../helpers/logger');
const { MIN_MONTHS, defaultRecapYear } = require('./ml/yearRecap');
const { FE_URL } = require('../config/keys');

const PAUSE_MS = 600;
const MAX_FAILURES_IN_A_ROW = 3;

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

// Shares the EmailReport key with the monthly reports, whose keys are always YYYY-MM.
const sentKey = (year) => `recap-${year}`;

// The same year and months the app would play for this person today, or null when it would play nothing.
const readYear = async (userId, timezone, now) => {
  const lastYm = moment(now).tz(validTz(timezone)).subtract(1, 'month').format('YYYY-MM');
  const year = defaultRecapYear(lastYm);
  const snapshots = await Snapshot.find({
    user: userId,
    yearMonth: { $gte: `${year}-01`, $lte: lastYm < `${year}-12` ? lastYm : `${year}-12` },
    txCount: { $gt: 0 },
  }).select('txCount').lean();
  if (snapshots.length < MIN_MONTHS) return null;
  return {
    year,
    inProgress: lastYm < `${year}-12`,
    months: snapshots.length,
    transactions: snapshots.reduce((sum, s) => sum + s.txCount, 0),
  };
};

const recapRecipients = async (now = new Date()) => {
  const users = await User.find({ emailVerified: { $ne: false }, email: { $nin: [null, ''] } }).select('email').lean();
  const preferences = await Preference.find({ user: { $in: users.map(u => u._id) } })
    .select('user timezone announcementEmails').lean();
  const preferenceOf = new Map(preferences.map(p => [String(p.user), p]));

  const recipients = [];
  const skipped = { unsubscribed: 0, noStory: 0, alreadySent: 0 };
  for (const user of users) {
    const preference = preferenceOf.get(String(user._id));
    if (preference?.announcementEmails === false) { skipped.unsubscribed += 1; continue; }
    const story = await readYear(user._id, preference?.timezone || 'Asia/Jakarta', now);
    if (!story) { skipped.noStory += 1; continue; }
    if (await EmailReport.exists({ user: user._id, yearMonth: sentKey(story.year) })) { skipped.alreadySent += 1; continue; }
    recipients.push({ userId: user._id, email: user.email, story });
  }
  return { recipients, skipped };
};

const payloadFor = (story, token) => ({
  ...story,
  appUrl: FE_URL,
  unsubscribeUrl: `${FE_URL}/unsubscribe?token=${token}`,
  oneClickUrl: `${FE_URL}/api/email/unsubscribe?token=${token}`,
});

const sendRecapEmails = async ({ now = new Date(), send = sendYearRecapEmail, pauseMs = PAUSE_MS } = {}) => {
  const { recipients, skipped } = await recapRecipients(now);
  let sent = 0;
  let failed = 0;
  let inARow = 0;
  for (const { userId, email, story } of recipients) {
    try {
      await send(email, payloadFor(story, unsubscribeToken(userId)));
      inARow = 0;
      sent += 1;
    } catch (error) {
      failed += 1;
      inARow += 1;
      logger.error(`Year recap email failed for ${userId}: ${error.message}`);
      // A used-up daily limit fails every send, and whoever is left is picked up by the next run.
      if (inARow >= MAX_FAILURES_IN_A_ROW) break;
      continue;
    }
    await EmailReport.create({ user: userId, yearMonth: sentKey(story.year) });
    await pause(pauseMs);
  }
  return { sent, failed, left: recipients.length - sent, skipped };
};

// Invented figures and a dead unsubscribe link, so a test email can neither expose nor unsubscribe anyone.
const sendRecapPreview = async (to, { now = new Date(), send = sendYearRecapEmail } = {}) => {
  const lastYm = moment(now).subtract(1, 'month').format('YYYY-MM');
  const year = defaultRecapYear(lastYm);
  const inProgress = lastYm < `${year}-12`;
  await send(to, payloadFor({ year, inProgress, months: inProgress ? Number(lastYm.slice(5)) : 12, transactions: 356 }, 'preview'));
};

module.exports = { recapRecipients, sendRecapEmails, sendRecapPreview };
