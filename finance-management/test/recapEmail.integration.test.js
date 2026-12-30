const chai = require('chai');
const chaiHttp = require('chai-http');
const { expect } = require('chai');
const server = require('./server');
const logger = require('../helpers/logger');
const EmailReport = require('../models/emailReport.model');
const Preference = require('../models/preference.model');
const Snapshot = require('../models/snapshot.model');
const User = require('../models/user.model');
const { recapRecipients, sendRecapEmails, sendRecapPreview } = require('../services/recapEmail');
const { unsubscribeToken, readUnsubscribeToken } = require('../helpers/unsubscribeToken');
const { yearRecapEmail } = require('../helpers/emailTemplates/yearRecap');

chai.use(chaiHttp);

const DECEMBER = new Date('2026-12-25T12:00:00Z');
const JANUARY = new Date('2027-01-05T12:00:00Z');

describe('Year recap email', () => {
  const person = async (name, months = 11, over = {}) => {
    const user = await User.create({ name, username: name, email: `${name}@example.com`, password: 'x', emailVerified: true, ...over });
    await Snapshot.insertMany(Array.from({ length: months }, (_, i) => ({
      user: user._id, yearMonth: `2026-${String(i + 1).padStart(2, '0')}`, income: 10, expense: 5, txCount: 4,
    })));
    return user;
  };
  const outbox = () => {
    const mails = [];
    return { mails, send: async (to, payload) => { mails.push({ to, payload }); } };
  };

  it('goes only to people who can play a story and have not opted out', async () => {
    await person('ready');
    await person('newcomer', 2);
    await person('unverified', 11, { emailVerified: false });
    const quiet = await person('quiet');
    await Preference.create({ user: quiet._id, announcementEmails: false });
    const { recipients, skipped } = await recapRecipients(DECEMBER);
    expect(recipients.map((r) => r.email)).to.deep.equal(['ready@example.com']);
    expect(recipients[0].story).to.deep.equal({ year: 2026, inProgress: true, months: 11, transactions: 44 });
    expect(skipped).to.deep.equal({ unsubscribed: 1, noStory: 1, alreadySent: 0 });
  });

  it('calls the year finished in January, and does not count months with no entries', async () => {
    const user = await person('ready', 12);
    await Snapshot.updateOne({ user: user._id, yearMonth: '2026-05' }, { $set: { txCount: 0 } });
    const [{ story }] = (await recapRecipients(JANUARY)).recipients;
    expect(story).to.deep.equal({ year: 2026, inProgress: false, months: 11, transactions: 44 });
  });

  it('is sent once per person and year, however often it runs', async () => {
    await person('ready', 12);
    const { mails, send } = outbox();
    expect(await sendRecapEmails({ now: DECEMBER, send, pauseMs: 0 })).to.include({ sent: 1, failed: 0, left: 0 });
    expect(await sendRecapEmails({ now: JANUARY, send, pauseMs: 0 })).to.include({ sent: 0, left: 0 });
    expect(mails).to.have.length(1);
  });

  it('stops after three refusals in a row and leaves the rest for the next run', async () => {
    for (const name of ['anna', 'bert', 'cleo', 'dora']) await person(name, 3);
    let calls = 0;
    const refuse = async () => { calls += 1; throw new Error('daily limit'); };
    expect(await sendRecapEmails({ now: DECEMBER, send: refuse, pauseMs: 0 })).to.include({ sent: 0, failed: 3, left: 4 });
    expect(calls).to.equal(3);
    expect(await EmailReport.countDocuments()).to.equal(0);
    expect(await sendRecapEmails({ now: DECEMBER, send: outbox().send, pauseMs: 0 })).to.include({ sent: 4, left: 0 });
  });

  it('sends a test without touching anyone', async () => {
    await person('ready');
    const { mails, send } = outbox();
    await sendRecapPreview('me@example.com', { now: DECEMBER, send });
    expect(mails.map((m) => m.to)).to.deep.equal(['me@example.com']);
    expect(readUnsubscribeToken(new URL(mails[0].payload.unsubscribeUrl).searchParams.get('token'))).to.equal(null);
    expect(await EmailReport.countDocuments()).to.equal(0);
  });

  it('says so far only while the year runs, and links to the story and the way out', () => {
    const payload = { year: 2026, months: 11, transactions: 1, appUrl: 'https://app.test', unsubscribeUrl: 'https://app.test/unsubscribe?token=t' };
    const running = yearRecapEmail({ ...payload, inProgress: true });
    expect(running.subject).to.equal('Your 2026 so far is ready to play');
    expect(running.html).to.include('1 transaction over 11 months').and.include('https://app.test/recap').and.include('https://app.test/unsubscribe?token=t');
    expect(yearRecapEmail({ ...payload, inProgress: false }).subject).to.equal('Your 2026 is ready to play');
  });

  describe('unsubscribing', () => {
    const post = (token) => chai.request(server).post(`/api/email/unsubscribe?token=${token}`)
      .set('Content-Type', 'application/x-www-form-urlencoded').send('List-Unsubscribe=One-Click');

    it('works in one press from a mail app, and stops the email', async () => {
      const user = await person('ready');
      expect(await post(unsubscribeToken(user._id))).to.have.status(200);
      expect((await recapRecipients(DECEMBER)).recipients).to.deep.equal([]);
    });

    it('refuses a token made for someone else, and does nothing on GET', async () => {
      const [ready, other] = [await person('ready'), await person('other')];
      const forged = `${ready._id}.${unsubscribeToken(other._id).split('.')[1]}`;
      for (const token of [forged, 'preview', '']) expect(await post(token)).to.have.status(400);
      expect(await chai.request(server).get(`/api/email/unsubscribe?token=${unsubscribeToken(ready._id)}`)).to.have.status(404);
      expect(await Preference.countDocuments({ announcementEmails: false })).to.equal(0);
    });
  });
});

describe('Mailer', () => {
  const REPORT = { monthLabel: 'May 2026', headlineLabel: 'You kept', headline: '1', caption: 'x', appUrl: 'https://app.test' };

  const withProvider = async (response, run) => {
    const keys = require('../config/keys');
    const realFetch = globalThis.fetch;
    const path = require.resolve('../helpers/mailer');
    const cached = require.cache[path];
    const realKey = keys.RESEND_API_KEY;
    keys.RESEND_API_KEY = 're_test';
    delete require.cache[path];
    globalThis.fetch = async () => response();
    try {
      await run(require('../helpers/mailer'));
    } finally {
      globalThis.fetch = realFetch;
      keys.RESEND_API_KEY = realKey;
      require.cache[path] = cached;
    }
  };
  const accepted = () => new Response(JSON.stringify({ id: '1' }), { status: 200 });
  const refused = () => new Response(JSON.stringify({ name: 'daily_quota_exceeded', message: 'daily limit', statusCode: 429 }), { status: 429 });

  it('treats an email the provider refused as a failure', () => withProvider(refused, async (mailer) => {
    let message = null;
    await mailer.sendMonthlyReportEmail('a@example.com', REPORT).catch((error) => { message = error.message; });
    expect(message).to.equal('daily limit');
  }));

  for (const [outcome, response] of [['sent', accepted], ['refused', refused]]) {
    it(`logs that an email was ${outcome} without the address`, () => withProvider(response, async (mailer) => {
      const lines = [];
      const real = { info: logger.info, error: logger.error };
      logger.info = logger.error = (line) => { lines.push(line); };
      try {
        await mailer.sendPasswordResetEmail('a@example.com', 'https://app.test/reset').catch(() => {});
        await mailer.sendVerificationEmail('a@example.com', 'https://app.test/verify').catch(() => {});
        await mailer.sendMonthlyReportEmail('a@example.com', REPORT).catch(() => {});
      } finally {
        Object.assign(logger, real);
      }
      expect(lines).to.have.length(3);
      expect(lines.join()).to.not.include('example.com');
    }));
  }
});
