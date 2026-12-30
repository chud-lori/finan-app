import Link from 'next/link';
import { Developer, Doc, Rows } from '@/components/public/Doc';
import { pageMetadata } from '@/lib/site';

export const metadata = pageMetadata({
  title: 'Privacy Policy',
  description: 'What Finan stores about you and your money, which companies handle it, how long it is kept, and how to export or delete it.',
  path: '/privacy',
});

const SECTIONS = [
  { id: 'short', title: 'The short version', body: (
    <ul className="dots">
      <li>We do not sell your data and we show no ads.</li>
      <li>Finan does not connect to your bank. It knows only what you type or import.</li>
      <li>Some companies handle your data so that Finan can work. They are listed below.</li>
      <li>Finan AI is off until you turn it on.</li>
      <li>You can export your transactions and delete your account yourself. Copies stay in backups for a while after that.</li>
    </ul>
  ) },
  { id: 'who', title: 'Who runs Finan', body: (
    <p>Finan is run by one independent developer, <Developer />, and not by a company. &ldquo;We&rdquo; on this page means that person. For any privacy question, <Link href="/contact">contact us</Link>.</p>
  ) },
  { id: 'store', title: 'What we store', body: (
    <Rows items={[
      ['Your account', 'Name, username, email address and a hash of your password. We never store the password itself. If you sign in with Google, we store your Google account ID, and take your name and email from Google when the account is new.'],
      ['Your money records', 'Everything you enter or import: transactions with their descriptions, categories, balance, budgets, goals, projects, assets and debts.'],
      ['Figures we work out', 'Monthly totals, forecasts, alerts and a financial health score. Our server calculates them from your records, for you to read.'],
      ['Your sign-ins', 'IP address, browser, device type and last use of each session. You can see and end them in Security & account.'],
      ['Connected apps', 'Which apps you connected, when you agreed and when they last read your data.'],
      ['Your settings', 'Currency, time zone, email choices, whether Finan AI is on, and insights you hid.'],
      ['Server logs', 'IP address, time, browser and the address requested, which can include words you searched for. The app log can also hold your account ID and email address.'],
    ]} />
  ) },
  { id: 'use', title: 'How we use it', body: (
    <>
      <p>We use your data to run your account, show your records and insights, send the emails you need, keep Finan safe, fix faults and recover from a failure. We do not use it for advertising and we do not sell or rent it.</p>
      <p>Confirmation and password emails are part of the service. The monthly report is off until you turn it on. News about the app, such as your year in review, is on by default. Every news email has an unsubscribe link, and you can turn both off in Profile.</p>
      <p>Where the law asks for a reason to use your data, ours are: to provide the service you signed up for, your consent for optional features such as Finan AI, and our interest in keeping the service safe and working.</p>
    </>
  ) },
  { id: 'ai', title: 'How Finan AI works with your data', body: (
    <>
      <p>Finan AI is off until you turn it on in Security &amp; account. When it is on, some text leaves our server and goes to Cloudflare, which runs the AI:</p>
      <ul className="dots">
        <li><strong>When you ask a question:</strong> the question, your category names and today&apos;s date. Email addresses and long numbers are hidden first.</li>
        <li><strong>When you type an entry in one line</strong> and Finan does not know the words: the description and your category names. Digits, email addresses and common number and currency words are taken out first.</li>
      </ul>
      <p>Your saved transactions, balance, name and email are not sent. Anything else you type into a question or description is sent as you wrote it, so leave out what you do not want to share.</p>
      <p>The AI only works out what you are asking or picks a category. Our own server finds the transactions and does the maths. We do not save your questions. Cloudflare says that it does not use this text to train AI. You can read <a href="https://developers.cloudflare.com/workers-ai/platform/data-usage/" target="_blank" rel="noopener noreferrer">its statement</a>.</p>
      <p>Forecasts, alerts and the other insights do not use Finan AI.</p>
    </>
  ) },
  { id: 'connected', title: 'Apps you connect', body: (
    <>
      <p>You can let another app, such as an AI assistant, read your Finan data. It can then read your transactions, monthly totals, goals, assets and debts, but it cannot change them. The names you gave to goals, assets and debts are always included. Transaction descriptions are left out unless the app asks for them.</p>
      <p>What it reads goes to the company behind that app, and that company&apos;s privacy policy applies. Signing out of Finan does not disconnect an app. You can do that in Security &amp; account, but we cannot delete what the app has already read.</p>
    </>
  ) },
  { id: 'companies', title: 'Companies that handle your data', body: (
    <>
      <Rows items={[
        ['Tencent Cloud', 'Hosts the server and the database, in Jakarta, Indonesia.'],
        ['Cloudflare', 'Passes all traffic between you and Finan, stores copies of our backups, and runs Finan AI if you turn it on. It also adds a small script to our pages that counts visits and measures how fast pages load.'],
        ['Resend', 'Delivers our emails. It receives your email address and the content of each email, including your monthly figures if you turn on the monthly report.'],
        ['Sentry', 'Receives a technical report when something fails, and timings for a sample of requests. A report can include your account ID and browser type. We remove passwords, sign-in tokens and cookies first.'],
        ['Google', 'Confirms who you are if you sign in with Google. Its button loads on our sign-in page, so Google can see that your browser opened that page.'],
      ]} />
      <p className="mt-4">Some of these companies handle data outside your country, where other rules can apply. We may also have to hand over data when the law requires it.</p>
    </>
  ) },
  { id: 'keep', title: 'How long we keep it', body: (
    <Rows items={[
      ['Account and records', 'Until you delete them. We do not remove inactive accounts.'],
      ['Sign-in sessions', 'Up to 7 days, or until you sign out.'],
      ['Connected apps', 'Access lasts until you disconnect the app, change your password or sign out of all devices. It also ends after 30 days without use.'],
      ['Web server log', 'About 14 days.'],
      ['App log', 'Until it reaches a size limit or an update replaces it. It has no fixed number of days.'],
      ['Backups', 'About 14 days on our server, and usually up to 90 days for the copies at Cloudflare. An older copy can stay longer.'],
      ['Emails and error reports', 'Resend and Sentry keep them for a limited time that they set.'],
    ]} />
  ) },
  { id: 'delete', title: 'Deleting your account', body: (
    <>
      <p>You can delete your account in Security &amp; account. This removes your profile, transactions, categories, balance, budgets, goals, projects, assets, debts, sessions and connected apps from the live database right away. You cannot undo it, so export your transactions first.</p>
      <p>Your data stays in backups, logs, emails and error reports for the times above. If we have to restore a backup after a failure, an account deleted since then could come back. Please <Link href="/contact">contact us</Link> if you see that.</p>
    </>
  ) },
  { id: 'rights', title: 'Your choices and rights', body: (
    <>
      <p>In the app you can correct your records, export your transactions as a CSV file, turn off optional features, disconnect apps and delete your account.</p>
      <p>The export holds transactions only. Please <Link href="/contact">contact us</Link> for a copy of the rest, to correct your email address, to object to how we use your data, or if you cannot open your account. We may ask for something that shows the account is yours.</p>
      <p>If you are not happy with our answer, you can also contact the data protection authority where you live.</p>
    </>
  ) },
  { id: 'cookies', title: 'Cookies and browser storage', body: (
    <>
      <p>We set one cookie. It keeps you signed in for up to 7 days, and scripts on the page cannot read it. We use no advertising or tracking cookies. Google may use its own cookies when its sign-in button loads.</p>
      <p>Your browser also remembers your theme, currency, number format, display name, last export date and the messages you closed. This stays on your device.</p>
    </>
  ) },
  { id: 'safety', title: 'Safety', body: (
    <p>The <Link href="/security">Security page</Link> explains how we protect your data. No online service can promise that nothing will ever go wrong. If your personal data is exposed, we will tell you what happened as the law requires.</p>
  ) },
  { id: 'age', title: 'Age', body: (
    <p>Finan is for people aged 18 or older. We do not check your age. If you think someone younger has an account, <Link href="/contact">contact us</Link> and we will delete it.</p>
  ) },
  { id: 'changes', title: 'Changes to this policy', body: (
    <p>When this policy changes, we update the date at the top. If a change affects how we use your data, we will tell you by email or in the app before it applies.</p>
  ) },
];

export default function PrivacyPage() {
  return (
    <Doc title="Privacy Policy" updated="30 December 2026" sections={SECTIONS}
      intro="Finan holds details about your money. This page says what we store, who else handles it, how long it stays, and how to get it out or have it deleted." />
  );
}
