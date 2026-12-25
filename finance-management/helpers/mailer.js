const { Resend } = require('resend');
const { RESEND_API_KEY, FROM_EMAIL, REPORT_FROM_EMAIL } = require('../config/keys');
const logger = require('./logger');
const { monthlyReportEmail, nothingRecordedEmail } = require('./emailTemplates/monthlyReport');
const { yearRecapEmail } = require('./emailTemplates/yearRecap');

let _resend = null;
const getClient = () => {
  if (!RESEND_API_KEY) throw new Error('RESEND_API_KEY is not configured');
  if (!_resend) _resend = new Resend(RESEND_API_KEY);
  return _resend;
};
const FROM = `Finan App <${FROM_EMAIL}>`;
// Reports send from their own address so a spam mark cannot sink password resets.
const REPORT_FROM = `Finan App <${REPORT_FROM_EMAIL}>`;

// Resend reports a refused email in its result instead of throwing.
const deliver = async (message) => {
  const { error } = await getClient().emails.send(message);
  if (error) throw new Error(error.message);
};

const verifyMailer = () => {
  if (!RESEND_API_KEY) {
    logger.warn('RESEND_API_KEY not configured — password reset and verification emails will not be sent.');
    return;
  }
  logger.info(`Mailer ready — sending from ${FROM_EMAIL} via Resend`);
};

const sendPasswordResetEmail = async (to, resetUrl) => {
  const html = `
    <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px 24px;background:#f9fafb;border-radius:12px">
      <h2 style="margin:0 0 8px;color:#0f172a;font-size:20px">Reset your password</h2>
      <p style="color:#475569;font-size:14px;line-height:1.6;margin:0 0 24px">
        Someone requested a password reset for your Finan App account. If this was you, click the button below.
        The link expires in <strong>1 hour</strong>.
      </p>
      <a href="${resetUrl}"
         style="display:inline-block;background:#0d9488;color:#fff;font-weight:600;font-size:14px;
                text-decoration:none;padding:12px 28px;border-radius:8px">
        Reset password
      </a>
      <p style="color:#94a3b8;font-size:12px;margin:24px 0 0;line-height:1.5">
        If you didn't request this, you can safely ignore this email — your password won't change.
        <br>This link will expire in 1 hour.
      </p>
    </div>
  `;

  try {
    await deliver({ from: FROM, to, subject: 'Reset your Finan App password', html });
    logger.info(`Password reset email sent to ${to}`);
  } catch (err) {
    logger.error(`Failed to send password reset email to ${to}: ${err.message}`);
    throw err;
  }
};

const sendVerificationEmail = async (to, verifyUrl) => {
  const html = `
    <div style="font-family:sans-serif;max-width:480px;margin:auto;padding:32px 24px;background:#f9fafb;border-radius:12px">
      <h2 style="margin:0 0 8px;color:#0f172a;font-size:20px">Verify your email</h2>
      <p style="color:#475569;font-size:14px;line-height:1.6;margin:0 0 24px">
        Thanks for signing up for Finan App! Click the button below to confirm your email address.
        The link expires in <strong>24 hours</strong>.
      </p>
      <a href="${verifyUrl}"
         style="display:inline-block;background:#0d9488;color:#fff;font-weight:600;font-size:14px;
                text-decoration:none;padding:12px 28px;border-radius:8px">
        Verify email
      </a>
      <p style="color:#94a3b8;font-size:12px;margin:24px 0 0;line-height:1.5">
        If you didn't create an account, you can safely ignore this email.
        <br>This link will expire in 24 hours.
      </p>
    </div>
  `;

  try {
    await deliver({ from: FROM, to, subject: 'Verify your Finan App email', html });
    logger.info(`Verification email sent to ${to}`);
  } catch (err) {
    logger.error(`Failed to send verification email to ${to}: ${err.message}`);
    throw err;
  }
};


const sendMonthlyReportEmail = async (to, payload) => {
  const { subject, html } = monthlyReportEmail(payload);
  await deliverReport(to, subject, html, 'monthly report');
};

const sendNothingRecordedEmail = async (to, payload) => {
  const { subject, html } = nothingRecordedEmail(payload);
  await deliverReport(to, subject, html, 'blank-month nudge');
};

// The headers put an unsubscribe button in the mail app itself, which works in one press.
const sendYearRecapEmail = async (to, payload) => {
  const { subject, html } = yearRecapEmail(payload);
  await deliverReport(to, subject, html, 'year recap', {
    'List-Unsubscribe': `<${payload.oneClickUrl}>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  });
};

const deliverReport = async (to, subject, html, kind, headers) => {
  try {
    await deliver({ from: REPORT_FROM, to, subject, html, headers });
    logger.info(`Sent ${kind} to ${to}`);
  } catch (err) {
    logger.error(`Failed to send ${kind} to ${to}: ${err.message}`);
    throw err;
  }
};

module.exports = { sendPasswordResetEmail, sendVerificationEmail, sendMonthlyReportEmail, sendNothingRecordedEmail, sendYearRecapEmail, verifyMailer };
