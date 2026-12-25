const mongoose = require('mongoose');
const connectDB = require('../config/db');
const { recapRecipients, sendRecapEmails, sendRecapPreview } = require('../services/recapEmail');

const USAGE = `Usage:
  bun scripts/sendYearRecapEmail.js                  count who would get it, send nothing
  bun scripts/sendYearRecapEmail.js --to=<address>   send one test email with invented figures
  bun scripts/sendYearRecapEmail.js --send           send to everyone who has a story to play`;

const run = async () => {
  const args = process.argv.slice(2);
  const [arg = ''] = args;
  if (args.length > 1 || !(arg === '' || arg === '--send' || /^--to=\S+@\S+$/.test(arg))) {
    console.error(USAGE);
    process.exit(1);
  }

  if (arg.startsWith('--to=')) {
    await sendRecapPreview(arg.slice('--to='.length));
    console.log('Test email sent.');
    process.exit(0);
  }

  await connectDB();
  let failed = 0;
  let skipped;
  if (arg === '--send') {
    const result = await sendRecapEmails();
    ({ failed, skipped } = result);
    console.log(`Sent: ${result.sent}\nFailed: ${failed}\nStill to send: ${result.left}`);
  } else {
    const result = await recapRecipients();
    ({ skipped } = result);
    console.log(`Would be sent: ${result.recipients.length}\nNothing was sent. Add --send to send.`);
  }
  console.log(`Skipped: ${skipped.noStory} without a story to play, ${skipped.unsubscribed} unsubscribed, ${skipped.alreadySent} already sent`);
  await mongoose.connection.close();
  process.exit(failed > 0 ? 1 : 0);
};

run().catch(error => {
  console.error(error.message);
  process.exit(1);
});
