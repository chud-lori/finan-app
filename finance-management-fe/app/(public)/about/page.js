import LandingInsightMotion from '@/components/LandingInsightMotion';
import Reveal from '@/components/Reveal';
import { NextLinks, PageHead } from '@/components/public/Doc';
import { pageMetadata } from '@/lib/site';

export const metadata = pageMetadata({
  title: 'About',
  description: 'Finan is a free, independent app that helps you understand your money and not only record it.',
  path: '/about',
});

const DOES = [
  ['Track', 'Add entries by hand, in one line or from a CSV file, in 10 currencies.'],
  ['Understand', 'See where the money goes, what changed and which bills repeat.'],
  ['Ask', 'Turn on Finan AI and ask about your own entries in your own words.'],
  ['Plan', 'Set budgets and goals, follow your net worth and check if a purchase fits.'],
];

export default function AboutPage() {
  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 py-12 sm:py-20">
      <PageHead title="Understand your money, not only record it"
        intro="Finan is a free web app for keeping track of your own money. You record what comes in and what goes out, and it helps you see what those numbers mean." />

      <div className="mt-16 sm:mt-24 grid gap-10 lg:grid-cols-2 lg:items-center lg:gap-16">
        <Reveal variant="soft">
          <h2 className="mb-4 text-2xl font-bold tracking-tight text-gray-900">Why it exists</h2>
          <div className="doc-text">
            <p>A list of transactions tells you what you spent. It does not tell you if that is normal for you, which bill is due next, or how much you can still spend this week.</p>
            <p>Finan answers those questions from your own history. When it points something out, it shows the amount behind it. When there is not enough data to say something useful, it says nothing.</p>
          </div>
        </Reveal>
        <Reveal variant="soft" delay="80ms"><LandingInsightMotion /></Reveal>
      </div>

      <Reveal variant="soft" className="mt-16 sm:mt-24">
        <h2 className="mb-6 text-2xl font-bold tracking-tight text-gray-900">What you can do with it</h2>
        <dl className="grid gap-x-16 sm:grid-cols-2">
          {DOES.map(([name, text]) => (
            <div key={name} className="border-t border-gray-200 py-5">
              <dt className="font-semibold text-gray-900">{name}</dt>
              <dd className="mt-1 leading-7 text-gray-700">{text}</dd>
            </div>
          ))}
        </dl>
      </Reveal>

      <Reveal variant="soft" className="mt-12 sm:mt-20 max-w-2xl">
        <h2 className="mb-4 text-2xl font-bold tracking-tight text-gray-900">Who makes it</h2>
        <div className="doc-text">
          <p>Finan is made and run by one independent developer, <a href="https://profile.lori.my.id/" target="_blank" rel="noopener noreferrer">Lori</a>. It is free, shows no ads and does not sell your data.</p>
          <p>It does not connect to your bank, hold your money or give professional financial advice.</p>
        </div>
      </Reveal>

      <Reveal variant="soft" className="mt-16 sm:mt-24">
        <NextLinks items={[
          { href: '/help', title: 'Help and FAQ', text: 'How to start, import, export and more.' },
          { href: '/security', title: 'Security', text: 'How your account and records are protected.' },
          { href: '/contact', title: 'Contact', text: 'Ask a question or report a problem.' },
        ]} />
      </Reveal>
    </div>
  );
}
