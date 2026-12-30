import localFont from 'next/font/local';
import Link from 'next/link';
import ForceLightMode from '@/components/ForceLightMode';
import LandingNav from '@/components/LandingNav';
import PublicFooter from '@/components/PublicFooter';
import Reveal from '@/components/Reveal';
import Shot from '@/components/landing/Shot';
import StartLink from '@/components/landing/StartLink';
import styles from '@/components/landing/landing.module.css';
import { SITE_URL } from '@/lib/site';

const display = localFont({ src: '../public/fonts/recap/bricolage-display.woff2', weight: '250 600', variable: '--font-display' });

const SITE_NAME = 'Finan App';
const TITLE = 'Finan App: Free Personal Finance Tracker & Planner';
const DESCRIPTION =
  'Free personal finance tracker with budgets, smart insights, planning tools and questions answered from your own entries. Multi-currency support. No ads, free forever.';

export const metadata = {
  title: TITLE,
  description: DESCRIPTION,
  keywords: [
    'personal finance', 'finance tracker', 'expense tracker', 'budget planner',
    'income expense tracker', 'FIRE calculator', 'debt payoff calculator',
    'tax estimator', 'savings goal tracker', 'net worth tracker',
    'financial dashboard', 'free finance app', 'multi-currency finance',
  ],
  alternates: { canonical: SITE_URL },
  robots: {
    index: true,
    follow: true,
    googleBot: { index: true, follow: true, 'max-image-preview': 'large' },
  },
  openGraph: {
    title: TITLE,
    description: DESCRIPTION,
    url: SITE_URL,
    siteName: SITE_NAME,
    type: 'website',
    locale: 'en_US',
  },
  twitter: {
    card: 'summary_large_image',
    title: TITLE,
    description: DESCRIPTION,
  },
};

const MONTHS = [['Jun', 58], ['Jul', 64], ['Aug', 55], ['Sep', 61], ['Oct', 59], ['Nov', 142]];
const TALLEST = 150;

const ANSWERS = [
  ['What will be left at payday?', 'Finan estimates $5,214, after the bills due and your everyday spending.'],
  ['Am I on budget?', 'At this pace, you will go $144 over your budget.'],
  ['Which payments repeat?', '12 payments, about $3,150 a month in total. That includes rent and savings.'],
];

const STEPS = [
  {
    title: 'Track',
    lead: 'Type “dinner 42 yesterday”, then check the form.',
    text: 'You can also import a CSV file from your bank. Choose from 10 currencies.',
    shot: { name: 'quick-add', width: 442, height: 376, phoneHeight: 394, alt: 'The line dinner 42 yesterday has filled in the type and the amount of a new entry.' },
  },
  {
    title: 'Understand',
    lead: 'It goes into your food total for the month.',
    text: 'See your spending by category, shop or day, or the full cost of a trip or a renovation.',
    shot: { name: 'spending', width: 638, height: 358, phoneHeight: 376, alt: 'Spending by category, with rent first and food second.' },
  },
  {
    title: 'Get insights',
    lead: 'Finan compares it with what you usually spend.',
    text: 'It also finds payments that repeat, prices that went up and bills that did not arrive. A monthly summary by email is optional.',
    shot: { name: 'repeating', width: 638, height: 376, phoneHeight: 376, alt: 'Repeating payments, with two price rises marked.' },
  },
  {
    title: 'Plan',
    lead: 'Set a goal and see when you could reach it.',
    text: 'Set a budget, build an emergency fund, or compare ways to pay off a debt.',
    shot: { name: 'goal', width: 442, height: 376, phoneHeight: 376, alt: 'A savings goal with its progress and the month it could be reached.' },
  },
];

const GOALS = [
  ['Decide on a purchase', <><b>Can I afford this?</b> checks a price against your budget and savings. <b>50/30/20</b> splits your pay into needs, wants and savings.</>],
  ['Build a cushion', <>Plan an <b>emergency fund</b> or a <b>savings goal</b>, or decide what to do with a bonus in the <b>windfall planner</b>.</>],
  ['Pay off debt', <><b>Debt payoff</b> compares two ways: smallest balance first, or highest interest first.</>],
  ['Look further ahead', <>Follow your <b>net worth</b>, and use the <b>FIRE calculator</b> to estimate the savings you would need to stop working.</>],
  ['Plan for Indonesia', <>Estimate your <b>PPh 21 income tax</b> and your <b>zakat</b>.</>],
];

const PRIVACY = [
  ['No ads, no data sales', 'We do not sell your data or use it for advertising.'],
  ['Passwords are hashed', 'We store a bcrypt hash, so we cannot look up your password.'],
  ['You control who is signed in', 'See your signed-in devices in Settings. Sign out one of them, or all of them.'],
  ['You can leave', 'Export your transactions as a CSV file and delete your account yourself. Copies stay in backups for a while after that.'],
];

const jsonLd = {
  '@context': 'https://schema.org',
  '@type': 'WebApplication',
  name: SITE_NAME,
  url: SITE_URL,
  description: DESCRIPTION,
  applicationCategory: 'FinanceApplication',
  operatingSystem: 'All',
  browserRequirements: 'Requires JavaScript',
  offers: { '@type': 'Offer', price: '0', priceCurrency: 'USD' },
  featureList: [
    'Income & expense tracking',
    'Monthly & yearly analytics',
    'Budget planning tools',
    'Multi-currency support',
    'FIRE calculator',
    'Debt payoff calculator',
    'Indonesian income tax estimator',
    'Anomaly detection',
    'Subscription tracking',
    'Project cost tracking',
    'Entry by typing one line',
    'Questions in your own words (optional AI)',
    'Year in review',
    'CSV import & export, with bank files',
    'Google OAuth',
    'Dark mode',
  ],
};

export default function LandingPage() {
  return (
    <div className={`${styles.page} ${display.variable}`}>
      <ForceLightMode />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <a href="#content" className={styles.skip}>Skip to content</a>
      <LandingNav wrap={styles.wrap} />

      <main id="content" tabIndex={-1}>
        <section className={styles.hero}>
          <div className={styles.wrap}>
            <div>
              <h1>Your money, understood.</h1>
              <p className={styles.lead}>Finan is a personal finance app. Record what you spend, see what changed, and get an estimate of what will be left at payday.</p>
              <div className={styles.actions}>
                <StartLink className={styles.button} />
                <a href="#features" className={styles.link}>Explore features</a>
              </div>
              <p className={styles.free}>Free forever, no ads, no credit card.</p>
            </div>
            <div className={styles.stage}>
              <Shot eager name="dashboard" width={684} height={540} phoneHeight={303}
                alt="The Finan dashboard: balance, income this month and how much of the budget is left." />
            </div>
          </div>
        </section>

        <section id="insights" className={styles.deep}>
          <div className={styles.wrap}>
            <Reveal><h2>Don’t just see your numbers. <span>Understand what they mean.</span></h2></Reveal>
            <div className={styles.pair}>
              <Reveal>
                <p className={styles.caption}>A list of expenses shows you this.</p>
                <p className={styles.figure}>$142</p>
                <p className={styles.caption}>Electricity bill, November</p>
              </Reveal>
              <Reveal delay="70ms" className={styles.meaning}>
                <p className={styles.caption}>Finan shows you what it means.</p>
                <div className={styles.chart} role="img" aria-label="Electricity bills by month. June to October stayed between $55 and $64. November reached $142.">
                  <span className={styles.band} style={{ bottom: `${(55 / TALLEST) * 100}%`, height: `${((64 - 55) / TALLEST) * 100}%` }} />
                  {MONTHS.map(([month, amount]) => <i key={month} data-bar style={{ height: `${(amount / TALLEST) * 100}%` }} />)}
                </div>
                <div className={styles.months} aria-hidden="true">{MONTHS.map(([month]) => <span key={month}>{month}</span>)}</div>
                <p className={styles.key}>Your usual range</p>
                <p className={styles.verdict}><em>This bill is 2.4 times what you usually pay.</em> The five before it were between $55 and $64.</p>
              </Reveal>
            </div>
            <div className={styles.more}>
              <Reveal>
                <dl>
                  {ANSWERS.map(([question, answer]) => <div key={question}><dt>{question}</dt><dd>{answer}</dd></div>)}
                </dl>
                <p className={styles.note}>Finan calculates insights from your own entries, without AI. It needs a few past entries before it can compare. This page shows example data.</p>
              </Reveal>
              <Reveal delay="70ms">
                <Shot name="insights" width={521} height={380} phoneHeight={514}
                  alt="The insights list: repeating payments, a budget warning, one unusual transaction and a rise in food spending." />
              </Reveal>
            </div>
          </div>
        </section>

        <section id="features">
          <div className={styles.wrap}>
            <Reveal className={styles.head}>
              <h2>Follow one dinner through Finan.</h2>
              <p className={styles.lead}>Enter it once. Finan adds it to your totals, your budget and your insights.</p>
            </Reveal>
            <ol className={styles.story}>
              {STEPS.map(({ title, lead, text, shot }, i) => (
                <li key={title}>
                  <Reveal delay={i % 2 ? '70ms' : '0ms'}>
                    <Shot {...shot} />
                    <h3>{title}</h3>
                    <p className={styles.strong}>{lead}</p>
                    <p>{text}</p>
                  </Reveal>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="ask" className={styles.ask}>
          <div className={styles.wrap}>
            <Reveal><h2>Ask questions about your own finances.</h2></Reveal>
            <Reveal>
              <p className={styles.question}>“How much did my <mark>car</mark> cost in the <mark>last 3 months</mark>?”</p>
            </Reveal>
            <div className={styles.asked}>
              <Reveal>
                <h3 className={styles.who}>Finan AI reads your question</h3>
                <p className={styles.result}>Vehicle and gasoline, last&nbsp;3&nbsp;months</p>
                <p>It works out what you are asking. It does not see your saved entries and does not do the maths.</p>
                <h3 className={styles.who}>Finan finds the entries and adds them up</h3>
                <p className={styles.result}>13 entries, $918.68</p>
                <p>This part runs on our own server, without AI. The answer lists the entries it counted, up to the 50 biggest.</p>
                <div className={styles.sent}>
                  <p><b>What the AI receives:</b> your question and your category names. They go to an outside company that runs the AI. Email addresses and long numbers are hidden first. Your saved entries and your balance are not sent.</p>
                  <p>If you add an entry in one line and Finan does not know the words, the AI can suggest a category. It receives the description without its numbers, and your category names.</p>
                  <p>AI can misread a question, so the answer shows how it was read and you can change it. Finan AI is off until you turn it on in Settings, and it has a daily limit.</p>
                </div>
              </Reveal>
              <Reveal delay="70ms">
                <Shot name="ask" width={568} height={817} phoneHeight={602} alt="The question, how Finan AI read it, the total and the categories behind it." />
              </Reveal>
            </div>
          </div>
        </section>

        <section id="planning">
          <div className={`${styles.wrap} ${styles.plan}`}>
            <div>
              <Reveal><h2>Plan what comes next.</h2></Reveal>
              <ul className={styles.goals}>
                {GOALS.map(([title, text]) => <li key={title}><Reveal><h3>{title}</h3><p>{text}</p></Reveal></li>)}
              </ul>
              <p className={styles.note}>These tools give estimates, not professional advice.</p>
            </div>
            <Reveal delay="70ms">
              <Shot name="cash-flow" width={434} height={802} phoneHeight={436} alt="The Cash Flow card: the amount left at payday and how it was worked out." />
            </Reveal>
          </div>
        </section>

        <section id="mobile" className={styles.pocket}>
          <div className={styles.wrap}>
            <Reveal className={styles.words}>
              <h2>On your phone, no app store needed.</h2>
              <p className={styles.lead}>Open Finan in your browser and add it to your home screen. It opens full screen, with your main pages and the Add button at the bottom.</p>
            </Reveal>
            <Reveal delay="70ms" className={styles.phones}>
              <Shot name="phone-dashboard" width={273} height={462} alt="The Finan dashboard on a phone." />
              <Shot name="phone-insights" width={273} height={462} alt="Finan insights on a phone, in dark mode." />
            </Reveal>
          </div>
        </section>

        <section id="privacy">
          <div className={`${styles.wrap} ${styles.privacy}`}>
            <Reveal>
              <h2>Your financial data stays yours.</h2>
              <p>A few companies help us run Finan, for example for hosting and email. The privacy policy explains what each one does with your data, and what our logs hold.</p>
              <p><Link href="/privacy" className={styles.link}>Read the privacy policy</Link></p>
            </Reveal>
            <Reveal delay="70ms">
              <dl>{PRIVACY.map(([title, text]) => <div key={title}><dt>{title}</dt><dd>{text}</dd></div>)}</dl>
            </Reveal>
          </div>
        </section>

        <section className={styles.close}>
          <div className={styles.wrap}>
            <Reveal className={styles.box}>
              <h2>Start understanding your money.</h2>
              <div>
                <StartLink className={styles.button} />
                <p className={styles.free}>Free forever, no ads, no credit card.</p>
              </div>
            </Reveal>
          </div>
        </section>
      </main>

      <PublicFooter wrap={styles.wrap} />
    </div>
  );
}
