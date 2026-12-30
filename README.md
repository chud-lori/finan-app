# Finan App

A free, private personal finance tracker for people who want to know where their money goes. No spreadsheets, no subscription, no ads.

## Try it live

**[finance.lori.my.id](https://finance.lori.my.id/)**

Sign up with an email address or with Google. No credit card.

Help, privacy, terms and security: [finance.lori.my.id/help](https://finance.lori.my.id/help)

---

## The problem it solves

Most people have no clear picture of their finances. They earn money, spend it, and wonder at the end of the month where it went. Finan App gives you that picture: a running balance, spending broken down by category, anomaly alerts when something looks off, and planning tools to answer questions like "can I afford this?", "when can I retire?", and "how should I split this bonus?"

---

## What it does

### Track
- **Running balance**: starts from what you already have, and stays up to date after every transaction
- **Income & expenses**: log any transaction with description, amount, category, and exact datetime
- **One-line entry**: type "lunch 12 yesterday" and the form fills in for you to check before you save it
- **Smart category suggestions**: predicts your most likely category based on time of day and past habits
- **Past entries as you type**: start typing a description and pick one you used before to fill in its usual category too
- **Inline editing**: fix the description, amount, date, category or project of a transaction directly on the dashboard
- **Multi-file CSV import**: bulk-import months of history from Excel or Google Sheets exports; select or drag multiple files at once, up to 20,000 rows and 5 MB per file and 15 MB together. Rows you already have are skipped, so importing a file twice adds nothing. A statement from any bank works too: choose which column is which, and check the first rows before anything is saved
- **CSV export**: download your full transaction history at any time. The file holds transactions only, not goals, projects, net worth or budgets
- **Full timezone support**: records each transaction in the timezone it was made

### Understand
- **Finan AI (optional)**: ask a question about your money in your own words, on Insights. Off until you turn it on in Settings
- **Analytics**: monthly and yearly charts, category breakdown, and savings rate; year selector bounded to years with actual transactions; filter the charts by category / group / type / amount range (filters and period live in the URL, so a view can be bookmarked); click any chart element (month bar, donut slice, category bar, calendar day) to see the transactions behind it
- **Money flow**: where the month's money actually went: income splits across spending groups and lands in categories, with savings and leftover surplus shown as money you kept rather than money you spent; tap any branch for the transactions behind it
- **Spending calendar**: a day-by-day heatmap of the selected month: shade is relative to your own busiest day, savings transfers are not counted as spend, tap a day to see its transactions
- **Top merchants**: where the money actually went in the selected period: total, visit count and share per place, derived from your own transaction descriptions (no bank feed, no third-party lookup); savings transfers are not counted as spending, one-off purchases are rolled up so repeat spend stands out, and tapping a merchant shows its transactions
- **Period comparison**: this month vs last month or vs your average, with per-category deltas and spike warnings
- **Anomaly detection**: flags unusually large transactions compared to your spending baseline
- **Spending explainability**: shows which categories drive your spending the most, with changes against the 30 days before stated in money, and one-off purchases marked as such
- **Money Recap**: a monthly "wrapped" on the dashboard for the first week of each month (and in the monthly email): a plain-language narrative plus stat tiles (net saved, spend vs last month, top category, streak, net-worth change) stitched entirely from your own numbers, no AI
- **Year in review**: your year played back as a full-screen story with music, about a minute long. It covers what came in and where it went, the month that stood out, projects, net worth, goals and how the year compares with the one before. Skip, pause, or read it all as text, then save a picture or a video. The video is made on your device, with or without amounts. Open it from Profile at any time, or from the dashboard in December and January
- **Cash Flow**: one Insights card for "will I make it to payday": what is left of your balance at your next expected income (detects your income cadence, subtracts the bills due before it and your everyday pace, and shows that arithmetic on the card), the day the balance would run out, this month's projected spend against your budget, and the balance projected 30, 60 and 90 days out from your recurring bills, income cadence and everyday pace, with every assumption listed and any overdue bill called out. Degrades to a rolling view for variable income, and lists any recurring bill whose price went up
- **Category management**: rename categories (updates all transactions automatically) or delete unused ones; 40 default categories pre-loaded for every new account

### Plan
Built-in financial planning tools, no external apps needed:

| Tool | What it answers |
|------|----------------|
| Can I Afford This? | Will this purchase break my budget this month? Says which cash figure it counted and when you last saved it |
| 50/30/20 Rule | How should I split my income? |
| Savings Goal | How long until I reach my target? Saved goals can be topped up, edited or marked done |
| Emergency Fund | How much should I keep in reserve? Saves the 3- or 6-month target as a tracked goal |
| Debt Payoff | Snowball or avalanche: which saves more interest? |
| FIRE Calculator | What's my financial independence number? |
| Indonesian Tax | Estimate Indonesian PPh 21 tax (progressive + TER awareness), always in rupiah; can fill in your average income when your currency is IDR |
| Net Worth (on the Profile page) | Track assets vs liabilities with a saved monthly trend, one point per month |
| Windfall Planner | Detects a THR / bonus / large one-off income and splits it into your goals, one tap each |
| Zakat Estimator | Estimates zakat-maal (2.5% of zakatable assets) and tracks your giving this year. Clearly labelled as an estimate |

**Smart nudges** on the dashboard turn your data into one-tap actions. The **surplus sweep** nudge appears when last month's income beat its spending: one tap adds that leftover to a savings goal (added to that goal's own balance; nothing leaves any account), and the nudge clears itself once you act. Any nudge can be hidden until next month.

### Preferences
- **Currency**: IDR and other currencies; affects all formatting throughout the app
- **Number format**: dot grouping (5.000.000) or comma grouping (5,000,000)
- **Per-month budget**: set a budget for each month independently; optionally update the global default
- **Timezone**: each transaction is recorded and shown in the timezone it was made in. The one in your preferences is for emails and connected apps
- **MCP connector**: connect Finan to Claude or ChatGPT as a custom connector and ask about your own money in plain language. OAuth 2.1 with PKCE, scoped and revocable; read-only, and transaction descriptions stay out unless you ask for them
- **Monthly email report**: off by default; when on, a summary of the month just ended arrives on the 1st: what you kept, money in and out, your top spending categories with bars, what moved against the month before, and net worth and streak tiles. A month you recorded nothing in gets a note showing your last tracked month instead of an empty report
- **News emails**: on by default; an occasional email such as your year in review being ready. Each one has an unsubscribe link, and Profile → Preferences turns them off

---

## Features

| Page | Description |
|------|-------------|
| Dashboard | Running balance, monthly income/expense, searchable + sortable transaction list with inline editing and filters by type (income/expense) and category; what is left of this month's budget as an amount per day; one banner at a time at the top: your year in review (December and January), Money Recap for last month (first 7 days of a new month), streaks and milestones, then nudges. Dismissing one shows the next. One of the nudges is a Seasonal Radar heads-up before a month in which you spent more in the past, with a suggested set-aside. A Ramadan and Lebaran reminder that needs no history is off until you turn it on in Profile |
| Add transaction | One line such as "lunch 12 yesterday" or "makan siang 25rb kemarin" fills in the form for you to check, no AI needed. Income or expense with smart category suggestions, matching past entries as you type a description, a currency check before your first entry, a category list ordered by what you used today and most often lately, plus a savings/investment nudge: money moved to savings belongs in a savings category, so it counts as saved and not as spent |
| Analytics | Monthly/yearly charts, money flow (income → group → category), spending calendar heatmap (day-level density for the month), category breakdown, top merchants for the period, period comparison, chart drill-down + shareable filter bar |
| Insights | Finan AI question field (once it is on), Cash Flow (what is left at your next income, and month-end spend against budget), unusual spending, a list of what changed ranked by the money involved, what drives your spending, a financial health score, recurring bills and subscriptions, and a comparison with the same month a year earlier. Changes compare two full 30-day windows and are shown in money. Expected peaks, such as Ramadan, are not flagged. Each category sits in a spending group that you can change, with optional limits per group. Mark an insight as expected or unhelpful and it stops repeating; a list of hidden insights brings it back. Money put into savings or investments counts as saved, not spent |
| Planner | Planning tools: affordability check, data-connected 50/30/20, savings goals, emergency fund, debt payoff, FIRE, Indonesian income tax, windfall planner and zakat estimator |
| Analytics → Custom range | Any custom date range (income/expense summary and breakdown), as a tab in Analytics |
| Projects | What one trip, renovation or medical episode actually cost, across every category it touched. Tag transactions by date range, or one at a time from the edit form on the dashboard, list what is tagged, take an entry out of the project without deleting it, and set an optional budget. Spending stays in its own categories and months: a project is a view over the ledger, not a second copy of it |
| Finan AI (optional) | Ask a question about your money in your own words, on Insights. The AI works out what you are asking; the app finds the entries and does the maths. It also picks a category for a one-line entry when the app does not know the words. Off until you turn it on in Settings |
| Profile | Financial identity, habit title with what the next one takes, year in review, net worth, preferences (currency, format, budget, emails), CSV import/export, rename or delete categories |
| Year in review | Full-screen story with music, built from your own totals, with a text view, a picture and a video to save. Needs at least 3 complete months |
| Settings | Change password, logout all devices, active sessions, authorised connectors, the Finan AI switch, delete account. The theme toggle is in the top bar |
| Password reset | Email-based reset link via Resend (1-hour expiry) |
| Privacy & Terms | Full Privacy Policy and Terms of Service |

---

## Security

- **Passwords hashed with bcrypt** (salt 10), never stored in plaintext
- **HttpOnly cookie sessions**: JWT never touches JavaScript or localStorage; XSS cannot steal it
- **Stateful session store**: every request validated against a live MongoDB Session document; revoke = instant, no waiting for token expiry
- **All bearer-style tokens hashed in the database**: JWT session, password-reset, and email-verification tokens are stored as SHA-256 hashes. The raw token only lives in your cookie or your inbox, so a database leak cannot be replayed for account takeover
- **Per-device session management**: see and revoke any active session in Settings
- **Logout all devices**: deletes every session, so old tokens stop working immediately
- **Authorised connectors**: every app connected over OAuth is listed in Settings with its scopes, when it was authorised and when it was last used, and can be revoked on its own
- **Password change / reset**: automatically deletes all sessions across all devices and disconnects every connected app
- **Account deletion revokes all sessions immediately**: no ghost-session window after you delete your account. It asks for your current password first, if the account has one
- **Google OAuth**: sign in without a password; server-side token verification. An account that already has a password asks for it once before Google is connected
- **Email verification**: new accounts must verify before full access, with a button on the page, so opening the link alone confirms nothing
- **Anti-enumeration**: both login and forgot-password return generic, indistinguishable responses regardless of whether the email/username is registered
- **Per-address password-reset throttle**: at most one reset email per address every 10 minutes, on top of the per-IP cap, so a single attacker can't spam victim inboxes
- **CSRF-resistant API**: JSON-only body parser + CORS origin allow-list. Cross-site form posts can't reach the API
- **CORS**: restricted to the frontend origin with `credentials: true`
- **Security headers**: `X-Content-Type-Options`, `X-Frame-Options: DENY`, `Referrer-Policy`, `Permissions-Policy`, and a Content Security Policy whose script and connection rules are report-only for now
- **Input sanitization**: HTML tags and null bytes stripped from descriptions and categories when adding, editing and importing
- **No caching of API responses**: every `/api` reply is sent with `Cache-Control: no-store`
- **Rate limiting**: IP-based for auth endpoints, user-based for authenticated routes; correctly bound to the real client IP behind the reverse proxy
- **PII-scrubbed error reporting**: Sentry error and timing reports pass through one filter that drops passwords, email addresses, identifiers, cookies and auth headers before any payload leaves the process. The frontend hides link secrets and cookies the same way, and the browser reports errors only, with no session recording
- **No PII in login logs**: the user-supplied email/username is never logged on failure; only the resolved user id is logged on success
- **Ownership enforced**: every data query is scoped to the authenticated user; no cross-user data access possible
- **Authenticated database**: MongoDB runs with access control on plus a replica-set keyfile, so reaching the port is not the same as reading the data. By default the backend logs in as a user limited to its own database. The root credential is an environment reference, never a literal in the repository

---

## For developers

See [DEVELOPER.md](./DEVELOPER.md) for setup, environment variables, architecture notes, API reference, and contribution guide.

---

## License

ISC
