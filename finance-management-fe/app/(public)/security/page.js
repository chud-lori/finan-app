import Link from 'next/link';
import { Doc, Fact, Rows } from '@/components/public/Doc';
import { pageMetadata } from '@/lib/site';

export const metadata = pageMetadata({
  title: 'Security',
  description: 'How Finan protects your account and records, what it does not offer, and how to report a security problem.',
  path: '/security',
});

const SECTIONS = [
  { id: 'protect', title: 'What we do', body: (
    <Rows items={[
      ['Passwords', 'Stored only as a bcrypt hash. We cannot look up your password. You can replace it through a link sent to your email, which works once and expires after 1 hour.'],
      ['Signing in', 'A sign-in lasts up to 7 days and is kept in a cookie that scripts on the page cannot read. After several wrong passwords you have to wait before you can try again.'],
      ['Your records', 'Every request for your records is tied to the account that is signed in. Automated tests check that one account cannot open another account\'s records.'],
      ['Connection', 'Finan uses HTTPS, which protects data while it travels between your browser and our site.'],
      ['Backups', 'The database is backed up every day, and new backups are encrypted before they are stored.'],
      ['Connected apps', 'An app you connect can read your records but cannot change them. It never receives your password, and you can disconnect it at any time.'],
      ['Error reports', 'When something fails, we receive a technical report through Sentry. Passwords, sign-in tokens and cookies are removed first.'],
      ['Hosting', 'The app and database run on a server in Jakarta, Indonesia. The database is not open to the internet.'],
    ]} />
  ) },
  { id: 'you', title: 'What you can do', body: (
    <ul className="dots">
      <li>Use a password that you do not use anywhere else.</li>
      <li>Protect your email account. Anyone who can read your email can reset your Finan password.</li>
      <li>Check your signed-in devices in Security &amp; account, and sign out any you do not know.</li>
      <li>Do not write card numbers, PINs or passwords in descriptions. Finan never asks for your bank password.</li>
    </ul>
  ) },
  { id: 'limits', title: 'What Finan does not offer', body: (
    <ul className="dots">
      <li>There is no two-step sign-in in Finan itself. If you create your account with Google, you can turn it on there. It does not protect an account that also has a Finan password.</li>
      <li>Records are not end-to-end encrypted. The app has to read them to do the maths, so the developer could technically see them in the database.</li>
      <li>Finan holds no security certificate. No online service is free of risk.</li>
    </ul>
  ) },
  { id: 'report', title: 'Report a security problem', body: (
    <>
      <p>Write to <Fact name="email" /> before you tell anyone else. Say what you found, how to repeat it and what it could affect.</p>
      <p>Please use only your own account and invented data, do not open or change other people&apos;s records, and do not overload the site. One person reads these reports. We aim to reply within <Fact name="replyTime" />.</p>
      <p>The <Link href="/privacy">Privacy Policy</Link> says what we store and who handles it.</p>
    </>
  ) },
];

export default function SecurityPage() {
  return (
    <Doc title="Security" updated="30 December 2026" sections={SECTIONS}
      intro="How Finan protects your account and your records, and what it cannot promise." />
  );
}
