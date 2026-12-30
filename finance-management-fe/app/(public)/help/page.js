import Link from 'next/link';
import Reveal from '@/components/Reveal';
import { PageHead } from '@/components/public/Doc';
import { pageMetadata } from '@/lib/site';

export const metadata = pageMetadata({
  title: 'Help and FAQ',
  description: 'How to start with Finan, add or import transactions, use budgets and Finan AI, export your data and delete your account.',
  path: '/help',
});

const GROUPS = [
  { title: 'Getting started', items: [
    { question: 'What is Finan?', answer: (
      <p>Finan is a free web app for keeping track of your own money. You record what comes in and what goes out, and Finan shows where it went, what changed and what is left to spend. It does not connect to your bank and cannot move money. <Link href="/about">Read more about Finan</Link>.</p>
    ) },
    { question: 'How do I get started?', answer: (
      <>
        <ol>
          <li><Link href="/register">Create an account</Link>, then confirm it with the link in the email. You can also continue with Google.</li>
          <li>Select <strong>Add</strong> and choose your currency. A new account starts in Indonesian rupiah (IDR).</li>
          <li>On the dashboard, select <strong>Set your starting balance</strong> and enter the money you have now.</li>
          <li>Add your first transaction, or import a file.</li>
        </ol>
        <p className="mt-4">No email? Check your spam folder. To get a new one, enter your email address (not your username) and password on the sign-in page and select <strong>Sign in</strong>. Then select <strong>Resend verification email</strong> in the message that appears. Finan sends at most one new email every 10 minutes.</p>
      </>
    ) },
  ] },
  { title: 'Transactions', items: [
    { question: 'How do I add or import transactions?', answer: (
      <>
        <p>Select <strong>Add</strong> and fill in the form. You can also type one line, such as &ldquo;lunch 12 yesterday&rdquo;, and select <strong>Fill in</strong>. Check the form, then save it.</p>
        <p>To import, open <strong>Profile</strong> and find <strong>Import CSV</strong>. If the file comes from your bank, Finan asks which column holds the date, description and amount, and shows a preview before it saves anything. It cannot read PDF or Excel files, so save those as CSV first.</p>
      </>
    ) },
    { question: 'Can I edit or delete transactions?', answer: (
      <>
        <p>Yes. On the dashboard, select <strong>Edit</strong> on an entry to change its description, category, amount, date or project. Your balance is corrected for you.</p>
        <p>To delete an entry, select the bin icon, or swipe the entry to the left on a phone. You cannot undo this. To turn an expense into income, delete the entry and add it again.</p>
      </>
    ) },
  ] },
  { title: 'Budgets, insights and AI', items: [
    { question: 'How do budgets and financial insights work?', answer: (
      <>
        <p>You set one budget for the month on the dashboard. The bar shows how much you have used, and money you move to savings does not count as spending. A budget never blocks an entry.</p>
        <p>Insights are calculated from your own entries. Finan compares each category with its own past, forecasts the end of the month and points out unusual spending. Some of them need a few weeks or months of entries before they appear.</p>
      </>
    ) },
    { question: 'How does Finan AI work?', answer: (
      <>
        <p>Finan AI answers questions such as &ldquo;how much did I spend on food last month?&rdquo; and can pick a category when you type an entry in one line. The AI works out what you mean. Finan then finds the entries and does the maths, and shows you how it read your question. It can misunderstand you, so check that part.</p>
        <p>It is off until you turn it on in <strong>Security &amp; account</strong>, and it has a daily limit.</p>
      </>
    ) },
    { question: 'Is my financial information shared with AI providers?', answer: (
      <>
        <p>Not unless you turn on Finan AI or connect an AI assistant yourself.</p>
        <p>With Finan AI on, your question or the description you typed goes to Cloudflare with your category names. Your saved transactions and balance do not. If you connect an AI assistant, it can read your transactions, goals and net worth, and that data goes to its provider. The <Link href="/privacy#ai">Privacy Policy</Link> has the details.</p>
      </>
    ) },
  ] },
  { title: 'Your data and account', items: [
    { question: 'How do I export my data?', answer: (
      <p>Open <strong>Profile</strong>, find <strong>Export Data</strong>, choose a period and select <strong>Download CSV</strong>. The file holds your transactions. It does not hold goals, budgets, projects or net worth. Please <Link href="/contact">contact us</Link> if you need a copy of those.</p>
    ) },
    { question: 'How do I delete my account?', answer: (
      <>
        <p>Export your transactions first if you want to keep them. Then open <strong>Security &amp; account</strong>, find <strong>Danger Zone</strong> and select <strong>Delete</strong>. You confirm with your password, or with your username if you sign in with Google only.</p>
        <p>You cannot undo this. Your data leaves the app right away and stays in backups for a while. The <Link href="/privacy#keep">Privacy Policy</Link> says how long.</p>
      </>
    ) },
    { question: 'How can I contact support?', answer: (
      <p>The <Link href="/contact">Contact page</Link> says how to reach the developer and what to include.</p>
    ) },
  ] },
];

export default function HelpPage() {
  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-20">
      <PageHead title="Help and FAQ" intro="Short answers to the questions people ask first." />
      <div className="mt-12 sm:mt-16 space-y-12">
        {GROUPS.map(({ title, items }) => (
          <Reveal key={title} variant="soft">
            <section className="grid gap-3 lg:grid-cols-[14rem_minmax(0,42rem)] lg:gap-16">
              <h2 className="text-lg font-bold text-gray-900 lg:pt-4">{title}</h2>
              <div className="border-t border-gray-200">
                {items.map(({ question, answer }) => (
                  <details key={question} className="fold border-b border-gray-200">
                    <summary className="flex items-center justify-between gap-6 py-4 text-base font-semibold text-gray-900 hover:text-teal-600 transition-colors">{question}</summary>
                    <div><div className="doc-text pb-6">{answer}</div></div>
                  </details>
                ))}
              </div>
            </section>
          </Reveal>
        ))}
      </div>
    </div>
  );
}
