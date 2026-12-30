import Link from 'next/link';
import { Doc, Fact } from '@/components/public/Doc';
import { pageMetadata } from '@/lib/site';

export const metadata = pageMetadata({
  title: 'Terms of Service',
  description: 'The terms for using Finan, a free app for tracking your own money. It is not a bank or a financial, investment, tax or legal adviser.',
  path: '/terms',
});

const SECTIONS = [
  { id: 'agree', title: 'Agreeing to these terms', body: (
    <>
      <p>These terms are between you and the developer who runs Finan, <Fact name="operator" />. You agree to them when you create an account. If you do not agree, please do not create one.</p>
      <p>You must be 18 or older to use Finan.</p>
    </>
  ) },
  { id: 'service', title: 'What Finan is, and is not', body: (
    <>
      <p>Finan is a free tool for tracking and managing your own money. You record or import your transactions, and Finan helps you see where the money goes and plan ahead.</p>
      <p><strong>Finan is not a professional financial, investment, tax or legal adviser.</strong> Its totals, forecasts, scores, calculators and AI answers are general information based on what you entered. Speak to a qualified person before an important decision.</p>
      <p>Finan is also not a bank. It does not hold or move money, and it does not connect to your bank account.</p>
    </>
  ) },
  { id: 'account', title: 'Your account', body: (
    <ul className="dots">
      <li>Use a real email address. It is how you get back in if you forget your password.</li>
      <li>Keep your password private and do not share your account.</li>
      <li>If you think someone else got in, change your password and write to us.</li>
    </ul>
  ) },
  { id: 'accuracy', title: 'What you enter', body: (
    <p>Finan can only be as accurate as your records. You are responsible for what you enter or import, and for checking it. The same goes for categories and answers from Finan AI, which can misunderstand you.</p>
  ) },
  { id: 'use', title: 'Fair use', body: (
    <>
      <p>Please do not:</p>
      <ul className="dots">
        <li>use Finan for anything illegal</li>
        <li>try to open accounts or data that are not yours</li>
        <li>overload or disrupt the service</li>
        <li>collect data from Finan automatically, except your own data through an app you connected</li>
      </ul>
      <p className="mt-4">If you want to report a security problem, follow the <Link href="/security#report">steps on the Security page</Link>.</p>
    </>
  ) },
  { id: 'ownership', title: 'Who owns what', body: (
    <>
      <p>Your records are yours. You allow us to store and process them only to run Finan for you, as the <Link href="/privacy">Privacy Policy</Link> describes.</p>
      <p>The Finan name, design and software belong to the developer or to the people who licensed parts of them to us. You may use Finan, but these terms do not give you ownership of it.</p>
    </>
  ) },
  { id: 'availability', title: 'Availability', body: (
    <p>One person runs Finan. It can be slow, unavailable or changed, and we do not promise that it will always work without errors. We make backups to recover from a failure of the whole service, but we may not be able to bring back one deleted record. Export your transactions from time to time.</p>
  ) },
  { id: 'ending', title: 'Ending your account', body: (
    <>
      <p>You can delete your account at any time in Security &amp; account. The <Link href="/privacy#delete">Privacy Policy</Link> says what is deleted at once and what stays in backups for a while.</p>
      <p>We may suspend or close an account that breaks the fair use rules or puts other people at risk. When we can, we will tell you why first and let you export your records.</p>
    </>
  ) },
  { id: 'liability', title: 'Responsibility for losses', body: (
    <>
      <p>We provide Finan free of charge and as it is. As far as the law allows, we are not responsible for losses caused by decisions you made using Finan, by incorrect or missing records, by downtime, or for losses we could not reasonably have expected.</p>
      <p>Nothing here removes rights that the law gives you and that cannot be removed by an agreement.</p>
    </>
  ) },
  { id: 'changes', title: 'Changes to these terms', body: (
    <p>When these terms change, we update the date at the top. We will tell you by email or in the app before an important change applies. If you do not agree with it, you can export your records and delete your account.</p>
  ) },
  { id: 'law', title: 'Law', body: (
    <p>These terms follow the law of <Fact name="law" />. If you live elsewhere, you keep the consumer rights that your own country gives you. Please write to us first so we can try to solve the problem.</p>
  ) },
  { id: 'contact', title: 'Contact', body: <p>Questions about these terms: <Fact name="email" />.</p> },
];

export default function TermsPage() {
  return (
    <Doc legal title="Terms of Service" updated="30 December 2026" sections={SECTIONS}
      intro="The rules for using Finan, in plain words. Finan helps you track and manage your money. It does not give professional advice." />
  );
}
