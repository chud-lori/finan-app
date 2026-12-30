import Reveal from '@/components/Reveal';
import { Developer, NextLinks, PageHead } from '@/components/public/Doc';
import { pageMetadata } from '@/lib/site';

export const metadata = pageMetadata({
  title: 'Contact',
  description: 'How to reach the developer of Finan about a problem, your data or a security report.',
  path: '/contact',
});

export default function ContactPage() {
  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-20">
      <PageHead title="Contact" intro="Finan is run by one person, Lori. For help, ideas, questions about your data or a security problem, use the email address on the developer page." />
      <p className="rise doc-text mt-8 text-xl font-semibold break-words" style={{ animationDelay: '120ms' }}><Developer>Open the developer page</Developer></p>

      <Reveal variant="soft" className="mt-14 max-w-2xl">
        <h2 className="mb-4 text-xl font-bold text-gray-900">What to include</h2>
        <div className="doc-text">
          <ul className="dots">
            <li><strong>A problem:</strong> what you did, what you expected, what happened, and your browser and device.</li>
            <li><strong>Your personal data:</strong> what you would like to see, correct or delete. Write from the email address of your account.</li>
            <li><strong>Security:</strong> how to repeat the problem. Please tell us before you tell anyone else.</li>
          </ul>
          <p className="mt-4">Never send your password. Hide amounts and names in screenshots if you do not want to share them.</p>
        </div>
      </Reveal>

      <Reveal variant="soft" className="mt-16">
        <NextLinks items={[
          { href: '/help', title: 'Help and FAQ', text: 'The answer may already be here.' },
          { href: '/privacy', title: 'Privacy Policy', text: 'What Finan stores and who handles it.' },
          { href: '/security#report', title: 'Security reports', text: 'How to test and report safely.' },
        ]} />
      </Reveal>
    </div>
  );
}
