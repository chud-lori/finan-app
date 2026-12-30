import Link from 'next/link';
import Image from 'next/image';
import Reveal from '@/components/Reveal';
import LandingNav from '@/components/LandingNav';
import LandingHeroCTA from '@/components/LandingHeroCTA';
import LandingAppMotion from '@/components/LandingAppMotion';
import LandingInsightMotion from '@/components/LandingInsightMotion';
import LandingAskMotion from '@/components/LandingAskMotion';
import ForceLightMode from '@/components/ForceLightMode';

const SITE_URL = 'https://finance.lori.my.id';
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

const FEATURES = [
  { icon: '📊', title: 'Smart Dashboard',   desc: 'Balance, income and expenses at a glance, and what is left of your budget per day. Search, sort and filter your entries.' },
  { icon: '📈', title: 'Deep Analytics',    desc: 'Months, years or any dates you pick: category breakdowns, top merchants, a spending calendar and your savings rate. Tag a trip or a renovation as a project to see its full cost.' },
  { icon: '🔍', title: 'Smart Insights',    desc: 'What is left at payday, your balance up to 90 days out, and unusual spending, all calculated from your own entries.' },
  { icon: '💬', title: 'Finan AI',          desc: 'Ask what your car cost in the last 3 months, in your own words. The AI works out what you are asking. The app finds the entries and does the maths. Off until you turn it on.' },
  { icon: '🎬', title: 'Year in Review',    desc: 'Your year as a short story with music, once you have three complete months. Save it as a picture or, in most browsers, a video made on your own device.' },
  { icon: '💡', title: 'Planning Tools', desc: 'Debt snowball, FIRE calculator, 50/30/20 budgeting, Indonesian income tax, windfall and zakat planners, all built in.' },
  { icon: '🔌', title: 'Connect to Claude',  desc: 'Add Finan as a custom connector and ask about your own money in plain language. It can only read your data, never change it. Remove its access in Settings at any time.' },
  { icon: '✉️', title: 'Monthly Email Report', desc: 'On the 1st, a summary of the month just closed: what you kept, where it went, and what moved against last month. Off until you turn it on.' },
  { icon: '🔁', title: 'Subscription Radar', desc: 'Finan finds repeating charges in your entries. See when each is due next, what it costs a month, and whether its price went up.' },
];

const TOOLS = [
  { icon: '🛒', name: 'Can I Afford This?', desc: 'Real-time budget check' },
  { icon: '📊', name: '50/30/20 Rule',      desc: 'Split income into buckets' },
  { icon: '🎯', name: 'Savings Goal',       desc: 'Timeline to any target' },
  { icon: '🛡️', name: 'Emergency Fund',     desc: '3–6 month safety net' },
  { icon: '💳', name: 'Debt Payoff',        desc: 'Snowball vs avalanche' },
  { icon: '🔥', name: 'FIRE Calculator',    desc: 'Savings needed to retire' },
  { icon: '🧾', name: 'Indonesian Tax',     desc: 'PPh 21 estimate' },
  { icon: '📋', name: 'Net Worth',          desc: 'Assets vs liabilities' },
  { icon: '🎁', name: 'Windfall Planner',   desc: 'Split a bonus into goals' },
  { icon: '🕌', name: 'Zakat Estimator',    desc: 'Estimate and track giving' },
];

const STEPS = [
  { n: '1', title: 'Create your account',   desc: 'Sign up free, no credit card. Or continue with Google.' },
  { n: '2', title: 'Log your transactions', desc: 'Type a line like "lunch 12 yesterday" and check the filled-in form. Or import a CSV, also from your bank.' },
  { n: '3', title: 'See the full picture',  desc: 'Analytics and insights update as you add data.' },
  { n: '4', title: 'Plan with confidence',  desc: 'Use the built-in tools to make smarter decisions every month.' },
];


const SECURITY_POINTS = [
  { icon: '🔐', title: 'Passwords hashed with bcrypt',     desc: 'Your password is never stored in plaintext. We store only a bcrypt hash of it.' },
  { icon: '🔄', title: 'Sessions invalidated on change',   desc: 'Changing your password instantly revokes every active session on every device.' },
  { icon: '📧', title: 'Email verification required',      desc: 'A new account with a password opens only after you confirm your email address.' },
  { icon: '🚫', title: 'No data selling, ever',            desc: 'No third-party analytics, no ads, no data brokers. Finan AI and connected apps stay off until you turn them on.' },
  { icon: '🔍', title: 'Ownership enforced on every call', desc: 'Every API request verifies you own the data you\'re accessing. No cross-user data access possible.' },
  { icon: '⚡', title: 'Rate-limited endpoints',           desc: 'Sign-in and other sensitive requests are limited, which slows down password guessing and abuse.' },
];

const MOBILE_FEATURES = [
  { icon: '📲', title: 'Install as an app', desc: 'Add to your iPhone or Android home screen, with no App Store. It opens full-screen.' },
  { icon: '🧭', title: 'Bottom navigation', desc: 'Thumb-friendly tab bar: Home, Analytics, Add, Insights, Profile. The main pages are one tap away.' },
  { icon: '👆', title: 'Swipe to delete', desc: 'Swipe any transaction left to reveal the delete button. You are asked to confirm before it goes.' },
  { icon: '✨', title: 'Smooth transitions', desc: 'Pages slide into place, so moving around feels like an app and not a website.' },
  { icon: '🌙', title: 'Dark mode', desc: 'Switch between light and dark from the top bar. Finan remembers your choice on this device.' },
  { icon: '🔒', title: 'Secure on any device', desc: 'See every device you are signed in on, and sign out any of them in Settings.' },
];

const FOOTER_LINKS = {
  Product: [
    { label: 'Features',       href: '#features' },
    { label: 'Planning Tools', href: '#tools' },
    { label: 'How it works',   href: '#how' },
    { label: 'Dashboard',      href: '/dashboard' },
  ],
  Account: [
    { label: 'Sign in',        href: '/login' },
    { label: 'Create account', href: '/register' },
  ],
  Tools: [
    { label: 'Can I Afford This?', href: '/register' },
    { label: 'FIRE Calculator',    href: '/register' },
    { label: 'Debt Payoff',        href: '/register' },
    { label: 'Indonesian Tax',     href: '/register' },
    { label: 'Net Worth',          href: '/register' },
  ],
};

function FeatureCard({ icon, title, desc, delay }) {
  return (
    <Reveal delay={delay}>
      <div className="group bg-white rounded-2xl border border-gray-200 p-5 hover:shadow-lg hover:shadow-teal-100/60 hover:-translate-y-1 hover:border-teal-200 transition-all duration-300 h-full">
        <div className="w-11 h-11 rounded-xl bg-teal-50 flex items-center justify-center text-xl mb-4 group-hover:bg-teal-100 group-hover:scale-110 transition-all duration-300">
          {icon}
        </div>
        <h3 className="font-semibold text-gray-900 mb-1.5">{title}</h3>
        <p className="text-sm text-gray-500 leading-relaxed">{desc}</p>
      </div>
    </Reveal>
  );
}

function ToolPill({ icon, name, desc, delay }) {
  return (
    <Reveal delay={delay} variant="scale">
      <div className="flex items-center gap-3 bg-white rounded-xl border border-gray-200 px-4 py-3 hover:border-teal-300 hover:bg-teal-50 hover:shadow-md hover:shadow-teal-100/50 hover:-translate-y-0.5 transition-all duration-200 group cursor-default h-full">
        <span className="text-xl shrink-0 group-hover:scale-125 transition-transform duration-200">{icon}</span>
        <div className="min-w-0">
          <p className="text-sm font-semibold text-gray-800 group-hover:text-teal-700 transition-colors leading-tight">{name}</p>
          <p className="text-xs text-gray-400 leading-tight mt-0.5 truncate">{desc}</p>
        </div>
      </div>
    </Reveal>
  );
}

function LandingFooter() {
  return (
    <footer className="bg-teal-950">
      <div className="max-w-6xl mx-auto px-4 sm:px-6 pt-12 pb-10">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-10">
          <div className="lg:col-span-2">
            <div className="mb-4">
              <Link href="/">
                <Image src="/logo.png" alt="Finan App" width={140} height={74} className="h-8 w-auto brightness-0 invert" />
              </Link>
            </div>
            <p className="text-sm leading-relaxed text-gray-400 max-w-xs mb-3">
              A free personal finance tracker built to help you take full control of your money, without complexity, ads, or paywalls.
            </p>
            <p className="text-sm leading-relaxed text-gray-400 max-w-xs">
              Planning tools, multi-currency support, smart insights, optional AI, CSV import/export. Free forever.
            </p>
            <p className="mt-5 text-xs font-medium text-teal-400">Free · No ads · No paywalls</p>
          </div>
          {Object.entries(FOOTER_LINKS).map(([section, links]) => (
            <div key={section}>
              <p className="text-gray-200 text-sm font-semibold mb-4">{section}</p>
              <ul className="space-y-2.5">
                {links.map(({ label, href }) => (
                  <li key={label}>
                    <Link href={href} className="text-sm text-gray-400 hover:text-teal-400 transition-colors duration-200">{label}</Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </div>
      <div className="max-w-6xl mx-auto px-4 sm:px-6"><div className="border-t border-teal-900" /></div>
      <div className="max-w-6xl mx-auto px-4 sm:px-6 py-6 flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
        <div className="flex items-center gap-4 text-xs text-gray-400">
          <span>© {new Date().getFullYear()} Finan App</span>
          <Link href="/privacy" className="hover:text-teal-400 transition-colors">Privacy Policy</Link>
          <Link href="/terms"   className="hover:text-teal-400 transition-colors">Terms</Link>
        </div>
        <div className="flex items-center gap-2 text-xs text-gray-400">
          <span>Built by</span>
          <a href="https://profile.lori.my.id/" target="_blank" rel="noopener noreferrer"
            className="text-teal-400 font-semibold hover:text-teal-300 transition-colors">Lori</a>
        </div>
      </div>
    </footer>
  );
}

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
    <>
      <ForceLightMode />
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd) }} />
      <div className="bg-white overflow-x-hidden">

        {/* ── Sticky nav ── */}
        <LandingNav />

        {/* ── Hero ── */}
        <section className="relative overflow-hidden bg-white pt-20 pb-24 sm:pt-28 sm:pb-32">
          <div className="relative max-w-4xl mx-auto px-4 sm:px-6 text-center">
            <p className="animate-fade-in delay-0 text-xs font-semibold uppercase tracking-widest text-teal-700 mb-6">
              Financial tools · Free · Multi-currency
            </p>

            <h1 className="animate-fade-in-up delay-75 text-4xl sm:text-5xl lg:text-6xl font-black text-gray-900 leading-tight tracking-tight mb-6">
              Finally know where
              <span className="block text-teal-600">your money goes</span>
            </h1>

            <p className="animate-fade-in-up delay-200 text-lg sm:text-xl text-gray-500 max-w-2xl mx-auto mb-10 leading-relaxed">
              Track every transaction, spot the patterns you have been missing, and make smarter money decisions in one free, private dashboard. No spreadsheets. No subscriptions.
            </p>

            <LandingHeroCTA />

            <p className="animate-fade-in delay-400 text-xs text-gray-400 mt-4">
              No credit card · Free forever · Google sign-in · 10 currencies
            </p>
          </div>

          <LandingAppMotion />
        </section>

        {/* ── Features ── */}
        <section id="features" className="py-24 bg-white">
          <div className="max-w-6xl mx-auto px-4 sm:px-6">
            <Reveal variant="blur" className="text-center mb-14">
              <p className="text-xs font-semibold text-teal-600 uppercase tracking-widest mb-3">Features</p>
              <h2 className="text-3xl sm:text-4xl font-black text-gray-900 mb-4">Everything you need</h2>
              <p className="text-gray-500 max-w-xl mx-auto">One app for tracking, analytics, smart insights and planning. No spreadsheet juggling.</p>
            </Reveal>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {FEATURES.map((f, i) => (
                <FeatureCard key={f.title} {...f} delay={`${i * 80}ms`} />
              ))}
            </div>
          </div>
        </section>

        {/* ── Mobile ── */}
        <section id="mobile" className="py-24 bg-white overflow-hidden">
          <div className="max-w-6xl mx-auto px-4 sm:px-6">
            <div className="flex flex-col lg:flex-row items-center gap-16">

              {/* Phone mockup */}
              <Reveal variant="left" className="shrink-0 mx-auto lg:mx-0">
                <div className="relative" style={{ width: 240 }}>
                  {/* Outer frame */}
                  <div className="relative bg-gray-900 rounded-[3rem] p-2.5 shadow-2xl shadow-gray-900/30">
                    {/* Dynamic island */}
                    <div className="absolute top-4 left-1/2 -translate-x-1/2 w-24 h-6 bg-gray-950 rounded-full z-20" />
                    {/* Screen */}
                    <div className="relative bg-gray-50 rounded-[2.4rem] overflow-hidden" style={{ height: 480 }}>
                      {/* App top bar */}
                      <div className="bg-white border-b border-gray-100 px-4 pt-9 pb-2.5 flex items-center justify-between">
                        <span className="text-[11px] font-black text-teal-600 tracking-tight">Finan App</span>
                        <div className="flex items-center gap-1.5">
                          <div className="w-5 h-5 rounded-md bg-teal-600 flex items-center justify-center">
                            <span className="text-white text-[8px] font-bold">+</span>
                          </div>
                        </div>
                      </div>
                      {/* Content */}
                      <div className="px-3 py-3 space-y-2 flex-1">
                        {/* Balance card */}
                        <div className="bg-white rounded-xl border border-gray-200 p-3 shadow-sm">
                          <p className="text-[8px] text-gray-400 mb-0.5">Balance</p>
                          <p className="text-[15px] font-bold text-gray-900 tabular-nums">$8,400</p>
                        </div>
                        {/* Income/Expense row */}
                        <div className="grid grid-cols-2 gap-2">
                          <div className="bg-white rounded-xl border border-gray-200 p-2.5">
                            <p className="text-[7px] text-gray-400">Income</p>
                            <p className="text-[11px] font-bold text-emerald-600">$12,000</p>
                          </div>
                          <div className="bg-white rounded-xl border border-gray-200 p-2.5">
                            <p className="text-[7px] text-gray-400">Expense</p>
                            <p className="text-[11px] font-bold text-rose-500">$3,600</p>
                          </div>
                        </div>
                        {/* Transaction list */}
                        <div className="bg-white rounded-xl border border-gray-200 overflow-hidden">
                          {[
                            { desc: 'Freelance project', amt: '+12,000', type: 'income' },
                            { desc: 'Apartment rent',    amt: '−1,200',  type: 'expense' },
                            { desc: 'Groceries',         amt: '−340',    type: 'expense' },
                          ].map((r, i) => (
                            <div key={i} className="flex items-center gap-2 px-2.5 py-2 border-b border-gray-50 last:border-0">
                              <div className={`w-1 self-stretch rounded-full shrink-0 ${r.type === 'income' ? 'bg-emerald-400' : 'bg-rose-400'}`} />
                              <span className="text-[8px] text-gray-700 flex-1 truncate font-medium">{r.desc}</span>
                              <span className={`text-[8px] font-semibold tabular-nums ${r.type === 'income' ? 'text-emerald-600' : 'text-rose-500'}`}>{r.amt}</span>
                            </div>
                          ))}
                        </div>
                      </div>
                      {/* Bottom nav */}
                      <div className="absolute bottom-0 left-0 right-0 bg-white border-t border-gray-100 px-2 py-2 flex items-center justify-around rounded-b-[2.4rem]">
                        {[
                          { label: 'Home',      active: true,  icon: 'M3 9l9-7 9 7v11a1 1 0 01-1 1H5a1 1 0 01-1-1z' },
                          { label: 'Analytics', active: false, icon: 'M9 19v-6a2 2 0 00-2-2H5a2 2 0 00-2 2v6a2 2 0 002 2h2a2 2 0 002-2z' },
                          { label: 'Add',       active: false, fab: true },
                          { label: 'Insights',  active: false, icon: 'M9 17v-2m3 2v-4m3 4v-6m2 10H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586l5.414 5.414V19a2 2 0 01-2 2z' },
                          { label: 'Profile',   active: false, icon: 'M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z' },
                        ].map((tab) => (
                          <div key={tab.label} className="flex flex-col items-center gap-0.5">
                            {tab.fab ? (
                              <div className="w-8 h-8 rounded-full bg-teal-600 flex items-center justify-center -mt-3 shadow-md">
                                <span className="text-white text-sm font-bold">+</span>
                              </div>
                            ) : (
                              <svg className={`w-4 h-4 ${tab.active ? 'text-teal-600' : 'text-gray-300'}`} fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={tab.icon} />
                              </svg>
                            )}
                            <span className={`text-[6px] font-medium ${tab.active ? 'text-teal-600' : 'text-gray-400'}`}>{tab.label}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                    {/* Side buttons */}
                    <div className="absolute right-0 top-24 w-1 h-10 bg-gray-700 rounded-l-full" />
                    <div className="absolute left-0 top-20 w-1 h-8 bg-gray-700 rounded-r-full" />
                    <div className="absolute left-0 top-32 w-1 h-8 bg-gray-700 rounded-r-full" />
                  </div>
                  {/* Glow */}
                  <div aria-hidden className="absolute -bottom-6 left-1/2 -translate-x-1/2 w-40 h-10 bg-teal-300/40 blur-2xl rounded-full" />
                </div>
              </Reveal>

              {/* Text content */}
              <div className="flex-1">
                <Reveal variant="right">
                  <p className="text-xs font-semibold text-teal-600 uppercase tracking-widest mb-3">Mobile</p>
                  <h2 className="text-3xl sm:text-4xl font-black text-gray-900 mb-4 leading-tight">
                    Feels like a native app.<br />
                    <span className="text-teal-600">No app store needed.</span>
                  </h2>
                  <p className="text-gray-500 mb-8 leading-relaxed">
                    Finan App is built mobile-first. Install it to your home screen and it opens full-screen, without the browser bar.
                  </p>
                </Reveal>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  {MOBILE_FEATURES.map(({ icon, title, desc }, i) => (
                    <Reveal key={title} delay={`${i * 70}ms`}>
                      <div className="flex gap-3 p-4 rounded-xl border border-gray-200 hover:border-teal-200 hover:shadow-sm transition-all duration-200 h-full">
                        <span className="text-xl shrink-0">{icon}</span>
                        <div>
                          <p className="text-sm font-semibold text-gray-800 mb-0.5">{title}</p>
                          <p className="text-xs text-gray-500 leading-relaxed">{desc}</p>
                        </div>
                      </div>
                    </Reveal>
                  ))}
                </div>
                <Reveal>
                  <div className="mt-8 flex items-center gap-3">
                    <Link href="/register"
                      className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl btn-cta text-white text-sm font-semibold shadow-md shadow-teal-300/30 hover:shadow-lg hover:shadow-teal-300/50 hover:-translate-y-0.5 active:scale-95 transition-all duration-200">
                      Try it on your phone
                      <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M17 8l4 4m0 0l-4 4m4-4H3" />
                      </svg>
                    </Link>
                    <span className="text-xs text-gray-400">No install required · Just open in browser</span>
                  </div>
                </Reveal>
              </div>
            </div>
          </div>
        </section>

        {/* ── Tools ── */}
        <section id="tools" className="py-24 relative overflow-hidden">
          <div className="absolute inset-0 bg-gradient-to-br from-gray-50 to-teal-50/40" />
          <div aria-hidden className="absolute top-0 right-0 w-96 h-96 rounded-full bg-teal-100/30 blur-3xl pointer-events-none" />
          <div className="relative max-w-6xl mx-auto px-4 sm:px-6">
            <Reveal variant="blur" className="text-center mb-14">
              <p className="text-xs font-semibold text-teal-600 uppercase tracking-widest mb-3">Planner</p>
              <h2 className="text-3xl sm:text-4xl font-black text-gray-900 mb-4">Financial planning tools</h2>
              <p className="text-gray-500 max-w-xl mx-auto">From a single purchase to retirement planning, each tool works out the numbers for you.</p>
            </Reveal>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-5 gap-3 mb-10">
              {TOOLS.map((t, i) => (
                <ToolPill key={t.name} {...t} delay={`${i * 60}ms`} />
              ))}
            </div>
            <Reveal className="text-center">
              <Link href="/register"
                className="inline-flex items-center gap-2 px-6 py-3 rounded-xl btn-cta text-white text-sm font-semibold shadow-md shadow-teal-300/30 hover:shadow-lg hover:shadow-teal-300/50 hover:-translate-y-0.5 active:scale-95 transition-all duration-200">
                Try all tools free
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2.5} d="M17 8l4 4m0 0l-4 4m4-4H3" />
                </svg>
              </Link>
            </Reveal>
          </div>
        </section>

        {/* ── How it works ── */}
        <section id="how" className="py-24 bg-white">
          <div className="max-w-5xl mx-auto px-4 sm:px-6">
            <Reveal variant="blur" className="text-center mb-16">
              <p className="text-xs font-semibold text-teal-600 uppercase tracking-widest mb-3">Quick start</p>
              <h2 className="text-3xl sm:text-4xl font-black text-gray-900 mb-4">Up and running in minutes</h2>
              <p className="text-gray-500 max-w-xl mx-auto">No complex setup, no tutorials. Sign up and start adding transactions.</p>
            </Reveal>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 relative">
              <div aria-hidden className="hidden lg:block absolute top-5 left-[calc(12.5%+20px)] right-[calc(12.5%+20px)] h-0.5 border-t-2 border-dashed border-teal-200" />
              {STEPS.map(({ n, title, desc }, i) => (
                <Reveal key={n} delay={`${i * 120}ms`} variant="up">
                  <div className="relative text-center lg:text-left">
                    <div className="w-10 h-10 rounded-xl bg-teal-600 text-white font-black text-base flex items-center justify-center mb-4 shadow-lg shadow-teal-200 mx-auto lg:mx-0 relative z-10">
                      {n}
                    </div>
                    <h3 className="font-semibold text-gray-900 mb-2">{title}</h3>
                    <p className="text-sm text-gray-500 leading-relaxed">{desc}</p>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* ── Why Finan App ── */}
        <section className="py-20 bg-white">
          <div className="max-w-5xl mx-auto px-4 sm:px-6">
            <Reveal variant="blur" className="text-center mb-12">
              <p className="text-xs font-semibold text-teal-600 uppercase tracking-widest mb-3">Why choose us</p>
              <h2 className="text-3xl sm:text-4xl font-black text-gray-900 mb-4">Built for real people</h2>
              <p className="text-gray-500 max-w-xl mx-auto">No bloat, no subscription, no data selling. Just a fast, honest finance tool.</p>
            </Reveal>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-6">
              {[
                {
                  icon: '🔒',
                  title: 'Private by design',
                  desc: 'No ads, no trackers, no data brokers. Your data is never sold, and an AI reads your words only if you turn that on.',
                  anim: 'left',
                },
                {
                  icon: '⚡',
                  title: 'Fully free, always',
                  desc: 'No credit card required. No freemium gates. Tracking, analytics, planning tools, smart insights and Finan AI are all free. Finan AI has a daily limit.',
                  anim: 'up',
                },
                {
                  icon: '🌏',
                  title: 'Multi-currency ready',
                  desc: 'Supports 10 currencies with dot or comma formatting preferences. An income tax estimator for Indonesia is built in.',
                  anim: 'right',
                },
              ].map(({ icon, title, desc, anim }, i) => (
                <Reveal key={title} delay={`${i * 100}ms`} variant={anim}>
                  <div className="flex gap-4 p-5 rounded-2xl border border-gray-200 hover:border-teal-200 hover:shadow-md transition-all duration-200 h-full">
                    <div className="w-10 h-10 rounded-xl bg-teal-50 flex items-center justify-center text-xl shrink-0">{icon}</div>
                    <div>
                      <h3 className="font-semibold text-gray-900 mb-1">{title}</h3>
                      <p className="text-sm text-gray-500 leading-relaxed">{desc}</p>
                    </div>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>
        </section>


        {/* ── Trust & Security ── */}
        <section className="py-24 relative overflow-hidden">
          <div className="absolute inset-0 bg-gradient-to-br from-gray-50 to-teal-50/30" />
          <div className="relative max-w-6xl mx-auto px-4 sm:px-6">
            <Reveal variant="blur" className="text-center mb-14">
              <p className="text-xs font-semibold text-teal-600 uppercase tracking-widest mb-3">Security & Privacy</p>
              <h2 className="text-3xl sm:text-4xl font-black text-gray-900 mb-4">Your data is safe with us</h2>
              <p className="text-gray-500 max-w-xl mx-auto">
                Financial data is sensitive. Here is how the app protects it.
              </p>
            </Reveal>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {SECURITY_POINTS.map(({ icon, title, desc }, i) => (
                <Reveal key={title} delay={`${i * 70}ms`}>
                  <div className="flex gap-4 p-5 bg-white rounded-2xl border border-gray-200 hover:border-teal-200 hover:shadow-md transition-all duration-200 h-full">
                    <div className="w-10 h-10 rounded-xl bg-teal-50 flex items-center justify-center text-xl shrink-0">{icon}</div>
                    <div>
                      <h3 className="font-semibold text-gray-900 mb-1 text-sm">{title}</h3>
                      <p className="text-xs text-gray-500 leading-relaxed">{desc}</p>
                    </div>
                  </div>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* ── How an insight is reached ── */}
        <section className="py-24 bg-white">
          <div className="max-w-6xl mx-auto px-4 sm:px-6">
            <div className="grid gap-12 lg:grid-cols-2 lg:items-center lg:gap-16">
              <Reveal variant="left">
                <p className="text-xs font-semibold text-teal-600 uppercase tracking-widest mb-3">Anomaly detection</p>
                <h2 className="text-3xl sm:text-4xl font-black text-gray-900 mb-4">
                  Unusual for you, not unusual in general
                </h2>
                <p className="text-gray-500 leading-relaxed mb-4">
                  A fixed threshold flags the wrong things. Someone who spends 2 million a month on
                  groceries is not having an emergency, and someone who spends 200 thousand suddenly is.
                </p>
                <p className="text-gray-500 leading-relaxed">
                  Each category is measured against its own recent months, and categories that move
                  around a lot need a bigger jump before anything is said. Quiet months stay quiet.
                </p>
              </Reveal>
              <Reveal variant="right">
                <LandingInsightMotion />
              </Reveal>
            </div>
          </div>
        </section>

        {/* ── Finan AI ── */}
        <section className="py-24 bg-gray-50">
          <div className="max-w-6xl mx-auto px-4 sm:px-6">
            <div className="grid gap-12 lg:grid-cols-2 lg:items-center lg:gap-16">
              <Reveal variant="right" className="lg:order-last">
                <p className="text-xs font-semibold text-teal-700 uppercase tracking-widest mb-3">Finan AI</p>
                <h2 className="text-3xl sm:text-4xl font-black text-gray-900 mb-4">
                  Ask about your money in your own words
                </h2>
                <p className="text-gray-600 leading-relaxed mb-4">
                  The AI only works out what you are asking. The app then finds the entries and does the
                  maths, and shows you which entries it counted.
                </p>
                <p className="text-gray-600 leading-relaxed">
                  If it read your question wrong, change the category or the period and the answer
                  updates. Finan AI stays off until you turn it on in Settings.
                </p>
              </Reveal>
              <Reveal variant="left">
                <LandingAskMotion />
              </Reveal>
            </div>
          </div>
        </section>

        {/* ── Stats strip ── */}
        <section className="py-16 bg-teal-600 relative overflow-hidden">
          <div aria-hidden className="absolute inset-0 pointer-events-none">
            <div className="absolute -top-16 -left-16 w-64 h-64 rounded-full bg-teal-500/40 blur-3xl" />
            <div className="absolute -bottom-16 -right-16 w-64 h-64 rounded-full bg-teal-700/50 blur-3xl" />
          </div>
          <div className="relative max-w-4xl mx-auto px-4 sm:px-6">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-8 text-center text-white">
              {[
                { val: String(TOOLS.length),  label: 'Planning tools' },
                { val: '10', label: 'Currencies supported' },
                { val: 'CSV', label: 'Import & export' },
                { val: '$0',  label: 'Forever free' },
              ].map(({ val, label }, i) => (
                <Reveal key={label} delay={`${i * 100}ms`} variant="scale">
                  <p className="text-4xl font-black mb-1">{val}</p>
                  <p className="text-sm text-teal-100">{label}</p>
                </Reveal>
              ))}
            </div>
          </div>
        </section>

        {/* ── CTA ── */}
        <section className="py-28 relative overflow-hidden">
          <div className="absolute inset-0 bg-gradient-to-br from-gray-50 via-white to-teal-50" />
          <div aria-hidden className="absolute top-0 left-0 w-full h-px bg-gradient-to-r from-transparent via-teal-200 to-transparent" />
          <div className="relative max-w-2xl mx-auto px-4 sm:px-6 text-center">
            <Reveal>
              <div className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-full bg-teal-100 text-teal-700 text-xs font-semibold mb-6">
                <span className="w-1.5 h-1.5 rounded-full bg-teal-500" />
                Join today, completely free
              </div>
              <h2 className="text-3xl sm:text-4xl font-black text-gray-900 mb-4">
                Start tracking today.
                <span className="block text-teal-600">It&apos;s completely free.</span>
              </h2>
              <p className="text-gray-500 mb-10 text-lg leading-relaxed">
                No ads, no paywalls, no data selling, no credit card. A clean, private finance dashboard that respects your money and your privacy.
              </p>
              <LandingHeroCTA />
            </Reveal>
          </div>
        </section>

        {/* ── Landing footer ── */}
        <LandingFooter />

      </div>
    </>
  );
}
