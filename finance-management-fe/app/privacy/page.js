import Link from 'next/link';
import Image from 'next/image';
import AuthNavLink from '@/components/AuthNavLink';

export const metadata = {
  title: 'Privacy Policy | Finan App',
  description: 'How Finan App collects, uses, and protects your personal financial data.',
};

const Section = ({ title, children }) => (
  <section className="mb-8">
    <h2 className="text-lg font-semibold text-gray-900 mb-3">{title}</h2>
    <div className="text-sm text-gray-600 leading-relaxed space-y-2">{children}</div>
  </section>
);

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-gray-50">
      <header className="bg-white border-b border-gray-200 px-6 py-4">
        <div className="max-w-2xl mx-auto flex items-center justify-between">
          <Link href="/" className="flex items-center">
            <Image src="/logo.png" alt="Finan App" width={120} height={64} className="h-7 w-auto" />
          </Link>
          <AuthNavLink className="text-sm text-gray-500 hover:text-teal-600 transition-colors" />
        </div>
      </header>

      <main className="max-w-2xl mx-auto px-6 py-12">
        <div className="mb-8">
          <h1 className="text-3xl font-bold text-gray-900 mb-2">Privacy Policy</h1>
          <p className="text-sm text-gray-400">Last updated: 29 December 2026</p>
        </div>

        <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 mb-8 text-sm text-amber-800">
          Finan App is a personal finance tracker. We take your financial data seriously and will never sell it to third parties.
        </div>

        <Section title="1. What we collect">
          <p>When you create an account we store your <strong>name</strong>, <strong>username</strong>, <strong>email address</strong>, and <strong>hashed password</strong> (bcrypt). If you sign in with Google we store your Google account ID and email.</p>
          <p className="mt-2">We may email you news about the app, such as your year in review. Every one of those emails has an unsubscribe link, and you can also turn them off in your Profile preferences.</p>
          <p>When you add transactions we store the <strong>description</strong>, <strong>amount</strong>, <strong>category</strong>, <strong>date/time</strong>, and <strong>type</strong> (income or expense) that you provide. If you use them, we also store your budgets, goals, projects, assets and debts.</p>
          <p>When you sign in we store your <strong>IP address</strong>, <strong>browser</strong> and <strong>device type</strong>, so you can see and end your sessions in Settings. A session ends after 7 days at most. Our web server also keeps a log of requests, with IP addresses, for about 14 days.</p>
          <p>We store your <strong>timezone</strong> (browser-detected) so amounts are correctly attributed to the right day in your local time.</p>
        </Section>

        <Section title="2. How we use your data">
          <p>Your data is used solely to provide the Finan App service: displaying your dashboard, calculating analytics, generating insights, and fulfilling CSV exports you request.</p>
          <p>We do not use your financial data for advertising, profiling, or any purpose other than running the app.</p>
        </Section>

        <Section title="3. Data sharing">
          <p>We do not sell or rent your personal data. Finan App runs on a server in Jakarta, Indonesia, and your data is stored in a database on that server. These companies handle some of it so the app can work:</p>
          <ul className="list-disc pl-5 space-y-1">
            <li><strong>Tencent Cloud</strong> hosts the server.</li>
            <li><strong>Cloudflare</strong> passes traffic between you and the server, and stores copies of our backups. If you turn on Finan AI in Settings, Cloudflare also runs it: when you ask a question about your money, it receives the question, your category names and today&apos;s date. It does not receive your entries, their descriptions and amounts, your name or your email, unless you type them into the question. Email addresses and long numbers in a question are hidden first. When you add an entry by typing one line and the app does not know the words, it receives the description from that line and your category names, so it can pick a category. Digits, email addresses, and common number and currency words in English and Indonesian are taken out of the description first. The rest is sent as you typed it. Cloudflare says it does not keep any of this text or use it to train AI. Finan AI is off until you turn it on. The forecasts, alerts and trends in Insights are calculated on our own server and do not use it.</li>
            <li><strong>Resend</strong> delivers our emails. It receives your email address and the content of each email. If you turn on the monthly report, that includes your monthly figures.</li>
            <li><strong>Sentry</strong> receives technical reports when something fails, and timings for a sample of normal requests. We remove passwords, sign-in tokens and cookies before a report is sent.</li>
            <li><strong>Google</strong> confirms who you are, if you sign in with Google. The sign-in page loads Google&apos;s button, so Google can see that your browser opened that page even if you sign in another way. After that, Finan App manages your session itself.</li>
          </ul>
          <p>If you connect another app, such as an AI assistant, that app and its provider receive the financial data it asks for. You choose whether to connect one, and you can revoke it in Settings.</p>
          <p>Some of these companies may process data outside your country.</p>
        </Section>

        <Section title="4. Data retention">
          <p>Your data is retained as long as your account exists. You can delete your account at any time in Settings. Your data is removed from the app right away, and this cannot be undone.</p>
          <p>We back up the database every day. Deleted data stays in the backups on our server for about 14 days, and in the copies at Cloudflare for up to 90 days. After that it is gone.</p>
        </Section>

        <Section title="5. Security">
          <p>Passwords are hashed with bcrypt (never stored in plaintext). API access requires a signed session token delivered in a secure, HttpOnly cookie. Sessions can be invalidated remotely via the &ldquo;Sign out all&rdquo; button in Settings. Apps you connect get their own token, and each one can be revoked from Authorised connectors in Settings.</p>
          <p>While we take reasonable security precautions, no system is 100% secure. Do not store information here that you would not want exposed in a worst-case breach.</p>
        </Section>

        <Section title="6. Cookies and local storage">
          <p>Finan App stores your session in an <strong>HttpOnly cookie</strong> set by our backend, so client-side scripts cannot read the session token. We use local storage only for your theme, currency, number format, first day of the week and display name, the date of your last export, your last financial health level, and notes that a message was closed or a one-time task is done. No tracking cookies are set.</p>
        </Section>

        <Section title="7. Your rights">
          <p>You have the right to access, export, and delete your data at any time. You can export your transactions as a CSV file from your Profile and delete your account in Settings. For anything else, including a copy of your other data, contact us.</p>
        </Section>

        <Section title="8. Contact">
          <p>For privacy questions, contact the developer at the email listed on <a href="https://profile.lori.my.id/" target="_blank" rel="noopener noreferrer" className="text-teal-600 hover:underline">profile.lori.my.id</a>.</p>
        </Section>

        <div className="mt-10 pt-6 border-t border-gray-200 flex gap-4 text-xs text-gray-400">
          <Link href="/terms" className="hover:text-teal-600 transition-colors">Terms of Service</Link>
          <Link href="/" className="hover:text-teal-600 transition-colors">← Back to Finan App</Link>
        </div>
      </main>
    </div>
  );
}
