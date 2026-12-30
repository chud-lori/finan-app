# Developer Guide

Technical reference for the Finan App monorepo: architecture, data schemas, API contract, local setup, testing, and deployment.

---

## Table of contents

1. [Tech stack](#tech-stack)
2. [Repository layout](#repository-layout)
3. [System architecture](#system-architecture)
   - [Service topology](#service-topology)
   - [Request lifecycle](#request-lifecycle)
   - [Authentication flow](#authentication-flow)
   - [Category taxonomy & ML classification](#category-taxonomy--ml-classification)
   - [ML insights pipeline](#ml-insights-pipeline)
   - [Snapshot system](#snapshot-system)
4. [Data schemas](#data-schemas)
5. [ML modules](#ml-modules-servicesml)
6. [Environment variables](#environment-variables)
7. [Local development](#local-development-without-docker)
8. [Docker Compose](#docker-compose-full-stack)
9. [Testing](#testing)
10. [API reference](#api-reference)
11. [Architecture decision notes](#architecture-decision-notes)
12. [CI/CD pipeline](#cicd-pipeline)
13. [Error monitoring](#error-monitoring)
14. [Contributing](#contributing)

---

## Tech stack

| Layer | Technology |
|-------|-----------|
| Backend | Bun 1.x runtime, Express.js (CommonJS via Bun's Node compat) |
| Database | MongoDB 7 (Mongoose ODM, single-node replica set `rs0`) |
| Auth | JWT (jsonwebtoken) in HttpOnly cookies + Google Sign-In (`google-auth-library` verifies the ID token) + stateful session store (MongoDB) |
| Password hashing | bcrypt (salt 10) |
| Email | Resend SDK |
| Error monitoring | Sentry (`@sentry/node` + `@sentry/nextjs`) |
| File upload | Multer (`upload.array` for multi-file CSV) |
| Rate limiting | Custom in-process sliding-window (no Redis dependency) |
| Logging | Winston + Morgan, one line per request, console only. Docker keeps and rotates the output |
| Testing | Mocha + Chai + mongodb-memory-server |
| Frontend | Next.js 16 (App Router), React, Tailwind CSS v4 |
| Charts | Recharts |
| Frontend testing | Vitest unit tests + Playwright E2E |
| Smart insights | `finance-management/services/ml/` — zero-dep TypeScript modules: keyword + TF-IDF classifier, median/MAD anomaly detector, month-end spend forecast, gated recurring/subscription detector |
| Finan AI | `finance-management/services/ai/`: optional and off by default. Turns a question into a filter and picks a category for a one-line entry. The app does all the maths |
| Container | Docker + Docker Compose |
| CI/CD | GitHub Actions → GHCR → deploy over SSH |

---

## Repository layout

```
finan-app/                          ← monorepo root
├── docker-compose.yml              ← full-stack deployment
├── .env.example                    ← root environment template
├── Makefile                        ← dev and ops shortcuts
├── README.md                       ← product overview
├── DEVELOPER.md                    ← this file
│
├── scripts/
│   ├── backup.sh                   ← one-shot migration tarball (mongodump + redacted .env)
│   └── mongo-backup/               ← daily mongodump: host script + systemd service/timer
│
├── finance-management/             ← Backend (Bun + Express.js + MongoDB)
│   ├── app.js                      ← Express entry point (CORS, Helmet, Sentry, routes)
│   ├── Dockerfile
│   ├── controllers/
│   │   ├── auth.js                 ← register, login, Google OAuth, sessions, password reset; seeds default categories on new signup
│   │   ├── transaction.js          ← CRUD, affordability, CSV import with preview; lazy category seed on first getCategory call
│   │   ├── transactionAnalytics.js ← analytics, anomalies, explainability, recurring, recap, runway, ML insight cache
│   │   ├── category.js             ← group summary (includes _id), classify-all, group override, list, rename, delete (all mutations by _id)
│   │   ├── goal.js                 ← savings goals
│   │   ├── profile.js              ← profile, habit title, preferences, CSV export, balance set and reconcile
│   │   ├── gamification.js         ← streaks, budget wins, goal rings, financial health score
│   │   ├── recommendation.js       ← rule-based personalised nudges
│   │   └── ...                     ← Finan AI, projects, net worth, allocation, group budgets, windfall, zakat, dismissals, unsubscribe, OAuth, MCP
│   ├── routers/
│   │   ├── auth.js
│   │   ├── transaction.js
│   │   ├── category.js
│   │   ├── goal.js
│   │   ├── profile.js
│   │   ├── gamification.js
│   │   ├── recommendation.js
│   │   └── ...                     ← one router per path prefix mounted in app.js
│   ├── models/                     ← Mongoose schemas (see Data schemas section)
│   │   ├── user.model.js
│   │   ├── session.model.js
│   │   ├── transaction.model.js
│   │   ├── balance.model.js
│   │   ├── category.model.js
│   │   ├── snapshot.model.js
│   │   ├── goal.model.js
│   │   ├── budget.model.js
│   │   ├── preference.model.js
│   │   ├── mlinsight.model.js
│   │   ├── passwordReset.model.js
│   │   ├── emailVerification.model.js
│   │   └── ...
│   ├── middleware/
│   │   ├── authJWT.js              ← JWT cookie verification + Session doc lookup
│   │   ├── csrfGuard.js            ← refuses writes that come from another site
│   │   ├── mcpAuth.js              ← bearer token and audience check for /mcp
│   │   └── rateLimit.js            ← sliding-window limiter (byIp / byUser)
│   ├── dtos/
│   │   ├── base.dto.ts
│   │   ├── transaction.dto.ts      ← request validation + sanitizeText()
│   │   ├── auth.dto.ts
│   │   ├── goal.dto.ts
│   │   └── ...                     ← one file per resource
│   ├── services/
│   │   ├── ai/                     ← Finan AI: client, question to filter, category for a one-line entry
│   │   ├── mcp/tools.js            ← the read-only tools of the connector
│   │   ├── monthlyReport.js        ← hourly sweeper for the monthly email
│   │   ├── recapEmail.js           ← year in review email
│   │   └── ml/                     ← in-process smart insights and classification
│   │       ├── index.ts            ← facade: classifyBatch() + analyze()
│   │       ├── classifier.ts       ← keyword + TF-IDF char-ngram cosine
│   │       ├── anomaly.ts          ← per-category median/MAD outlier detector
│   │       ├── recurring.ts        ← subscription/bill detection (category + amount + cadence gate)
│   │       ├── merchants.ts        ← top-merchants aggregation (shared merchantKey, one-off roll-up)
│   │       ├── forecast.ts         ← month-end forecast: everyday pace plus bills still due
│   │       ├── keywords.ts         ← bilingual EN/ID taxonomy
│   │       ├── categoryWords.ts    ← known words that name one of the user's categories
│   │       ├── runway.ts           ← money left until the next income
│   │       ├── projection.ts       ← balance walked forward day by day
│   │       ├── recap.ts            ← monthly recap
│   │       └── yearRecap.ts, yearStory.ts ← year in review and habit titles
│   ├── helpers/
│   │   ├── categoryClassifier.ts   ← user-override pre-resolver; delegates remaining names to services/ml
│   │   ├── seedDefaultCategories.ts ← idempotent per-user upsert of default categories from categories.json
│   │   ├── validator.ts            ← express-validator rule sets
│   │   ├── mailer.js               ← Resend SDK (password reset, email verification, monthly report, year in review); markup of the last two is in emailTemplates/
│   │   ├── csvColumns.ts           ← bank CSVs: finds the header, guesses columns, reads rows for preview and import
│   │   ├── csvReader.ts            ← CSV text to cells, for every import: file alphabet, quotes, row size
│   │   ├── snapshot.ts             ← refreshSnapshot() + applySnapshotDelta()
│   │   ├── spendingVolatility.ts  ← classifyVolatility() — CV-based fixed/flexible category class
│   │   ├── savingsCategories.ts   ← getSavingsCategoryNames() — group==='savings' names to exclude from spend
│   │   ├── merchantKey.ts         ← merchantKey() + deriveStopwords() — shared by recurring + merchant analytics
│   │   ├── financialHealth.ts     ← computeFinancialHealth() — 0-100 score from 4 pillars
│   │   ├── resolveBudget.ts        ← the only way to read a month's budget
│   │   ├── materiality.ts          ← smallest change worth showing
│   │   ├── seasonalRadar.ts        ← months the user usually overspends
│   │   ├── withOptionalTransaction.js ← multi-document writes, with a fallback when there is no replica set
│   │   ├── ledgerAnswer.js         ← runs a checked question filter on the ledger
│   │   ├── aiUsage.js              ← daily Finan AI limits
│   │   ├── dropDuplicateIndexes.js ← startup clean-up; migrate*.js and removeCategorySorting.js run there too
│   │   ├── cache.js                ← in-process request cache
│   │   ├── requestErrors.js        ← rejected handlers, fail() for caught errors, reportAndExit() for a crash
│   │   └── logger.js               ← Winston logger
│   ├── config/
│   │   ├── db.js                   ← Mongoose connection (maxPoolSize 10)
│   │   ├── keys.js                 ← env var exports + REQUIRED_IN_PRODUCTION guard
│   │   └── swagger.js              ← Swagger/OpenAPI config
│   └── test/
│       ├── README.md
│       ├── setup.js
│       ├── app.integration.test.js
│       ├── auth.integration.test.js
│       ├── transaction.integration.test.js
│       ├── goal.integration.test.js
│       ├── ml.anomaly.test.js
│       ├── ml.recurring.test.js
│       ├── ml.merchants.test.js
│       ├── merchants.integration.test.js
│       ├── spendingVolatility.test.js
│       ├── financialHealth.test.js
│       ├── dataIntegrity.integration.test.js
│       ├── explain.integration.test.js
│       ├── end-to-end.test.js
│       └── ...
│
└── finance-management-fe/          ← Frontend (Next.js 16 + Tailwind CSS v4)
    ├── Dockerfile
    ├── playwright.config.js
    ├── app/
    │   ├── layout.js               ← root layout, ErrorBoundary, theme script
    │   ├── page.js                 ← Landing page (always light mode)
    │   ├── (app)/layout.js         ← one session check and the navigation bar for every page listed below
    │   ├── dashboard/page.js       ← Balance, transactions, month picker
    │   ├── add/page.js             ← Add an entry, from one line or field by field
    │   ├── projects/page.js        ← Cost of a trip or a renovation across categories
    │   ├── analytics/page.js       ← Monthly/yearly charts, money flow, spending calendar, category breakdown; year nav bounded by availableYears; filter bar + chart drill-down (period and filters live in the URL); every chart click and calendar day opens the shared drill-down modal
    │   ├── insights/page.js        ← Finan AI question field, smart insights, spending alerts, group summary, group budgets, recurring charges
    │   ├── recommendation/page.js  ← planner menu, saved budget and prefill; the tools are in components/planner/
    │   ├── profile/page.js         ← Financial identity and habit title, net worth, preferences, CSV export and import, categories (rename/delete)
    │   ├── recap/page.js           ← Year in review, full screen: story or text view, plus loading, not-ready and error states
    │   └── settings/page.js        ← Password change, sessions, authorised connectors, Finan AI switch, delete account
    ├── components/
    │   ├── AskMoney.js             ← Finan AI question field and answer on Insights; AskMoneyLink is its dashboard link
    │   ├── AiSettings.js           ← the one switch for Finan AI
    │   ├── CsvColumnPicker.js      ← picks the columns of a bank CSV, with a preview
    │   ├── BannerSlot.js           ← the one dashboard banner: order, and handing over to the next
    │   ├── GamificationBanner.js   ← health level-up, streak, budget win or goal ring, one at a time
    │   ├── AnalyticsFilterBar.js   ← category/group/type/amount filters + removable chips; behind a Filters button on phones
    │   ├── Dialog.js               ← native <dialog> shell: focus stays inside, Escape closes, taps are ignored until 600 ms after the last one when it opens, and messages show inside it. Every new dialog uses it
    │   ├── useEscape.js            ← Escape closes an open menu and gives focus back to its button
    │   ├── TransactionDrilldownModal.js ← the single drill-down surface for every chart click
    │   ├── SpendingCalendar.js     ← day-level spend heatmap for the selected month
    │   ├── MoneyFlow.js            ← income → group → category flow (hand-rolled SVG on lg+, composition bar below)
    │   ├── planner/                ← one file per planner tool; ToolParts holds the inputs they share, toolInfo the side panel text
    │   ├── recap/                  ← year in review: StoryPlayer, StoryStart, StoryStage, StoryEnding, RecapTextView and the seasonal YearRecapBanner
    │   ├── Tooltip.js              ← fixed prop for portal rendering on mobile
    │   └── ...
    ├── lib/
    │   ├── api.js                  ← typed fetch wrappers for all backend endpoints
    │   ├── entryLine.js            ← reads a one-line entry and writes the read-back sentence
    │   ├── askAnswer.js            ← wording of the answer to a question
    │   ├── habitTitle.js           ← habit title, its reason and the next step
    │   ├── publicPaths.js          ← pages that open without a session
    │   ├── site.js                 ← public page list, page metadata and the developer page address
    │   ├── rangePresets.js         ← Range tab presets, as local calendar days
    │   ├── analyticsFilters.js     ← pure filter predicate, URL encode/decode, client-side chart re-aggregation
    │   ├── spendingCalendar.js     ← pure day bucketing / grid / intensity math for SpendingCalendar
    │   ├── moneyFlow.js            ← pure money-flow aggregation + SVG geometry for MoneyFlow
    │   ├── dailyAllowance.js       ← budget left per remaining day, for the dashboard budget card
    │   ├── insightFeed.js          ← pure insight composer, materiality floor, ranking, shared change formatter
    │   ├── recap/                  ← year in review, pure: facts, chapters, frame drawing, playback, music score
    │   ├── recapVideo.js           ← makes the year in review video on the device (recapSound, recapFonts and recapFiles sit beside it)
    │   ├── recapSeason.js          ← banner window and the dismissed flag for each month
    │   ├── spendingGroups.js       ← one name and colour per spending group, used by every screen that draws them
    │   ├── nudgeDismissals.js      ← dashboard nudges hidden for the month, kept per user in localStorage
    │   ├── csvPreview.js           ← header and first rows of a CSV, past a title block; whether its columns are known
    │   └── format.js               ← formatCurrency(), dates in one English format (en-GB), dueLabel()
    └── e2e/
        ├── clearer-pages.spec.js
        ├── public-pages.spec.js
        ├── analytics.spec.js       ← late replies and range dates; answers every API call itself
        ├── back-button.spec.js     ← Back outside and inside the installed Android app
        ├── project-transactions.spec.js
        ├── edit-project.spec.js    ← one entry's project from the dashboard edit form
        ├── year-recap.spec.js      ← answers every API call itself, so it needs no backend
        ├── recap-frames.spec.js    ← measures the drawn frames of the year in review; needs no server
        ├── page-weight.spec.js     ← chart code on demand, Google script on login only
        ├── auth-flow.spec.js
        └── ...
```

---

## System architecture

### Service topology

```
┌────────────────────────────────────────────────────────────────┐
│  Client (Browser / PWA)                                        │
└────────────────────────┬───────────────────────────────────────┘
                         │ HTTPS
┌────────────────────────▼───────────────────────────────────────┐
│  nginx  (reverse proxy — TLS termination, HSTS, HTTP/2)        │
└──────────┬──────────────────────────────┬──────────────────────┘
           │ :3000                        │ :3001
┌──────────▼──────────────┐   ┌──────────▼──────────────────────┐
│  Frontend               │   │  Backend (Express / Bun runtime) │
│  Next.js 16 App Router  │   │  container port 3000             │
│  SSR + static assets    │   │  host port 3001                  │
│  Tailwind CSS v4        │   │  JWT · rate limiting · REST API  │
└─────────────────────────┘   └─────────────┬────────────────────────┘
                                            │  (ML runs in-process — services/ml)
                               ┌────────────▼──┐
                               │  MongoDB 7     │
                               │  rs0 replica   │
                               │  set (single)  │
                               │  internal only │
                               └────────────────┘
```

**Network isolation:** MongoDB is not exposed to the host. The backend (3001) and frontend (3000) are published to `127.0.0.1` only, so nginx on the host is the sole path in and `trust proxy` has exactly one hop in front of it. The backend reaches MongoDB via the Docker network hostname `mongo`, authenticating as a user in the `admin` database: Mongo runs with `--auth`, so reaching the port is not the same as reading the data.

**Startup order** (enforced by Docker Compose healthchecks):

```
mongo (healthy) → mongo-init (completes) → backend (healthy) → frontend
```

---

### Request lifecycle

A typical authenticated API request:

```
Browser
  │
  ├─ HTTPS request with HttpOnly cookie (token=<JWT>)
  │
nginx
  │
  ├─ Proxies to backend :3001
  │
Express
  ├─ CORS check (origin must match FE_URL)
  ├─ csrfGuard refuses a write that comes from another site (403)
  ├─ Helmet headers applied
  ├─ Body size limit enforced (100 kb JSON; only `/oauth` also accepts URL-encoded, 10 kb)
  ├─ authJWT middleware
  │    ├─ Extracts JWT from req.cookies.token
  │    ├─ Verifies JWT signature (SECRET_TOKEN)
  │    ├─ SHA-256 hashes the token
  │    ├─ Looks up Session document by tokenHash
  │    ├─ Returns 403 if session not found (revoked or expired)
  │    └─ Attaches req.user, req.token, req.sessionId; updates lastSeen at most every 5 minutes
  ├─ Rate limiter (sliding-window, byUser)
  ├─ Controller handler
  │    ├─ Reads/writes MongoDB via Mongoose
  │    └─ (optional) calls services/ml in-process (synchronous, no network)
  └─ Response JSON
```

---

### Authentication flow

**Session creation (login / Google OAuth):**

1. Credentials validated → bcrypt compare or Google id_token verified server-side
2. `jwt.sign({ id, name, jti }, SECRET_TOKEN, { expiresIn: '7d' })` → raw JWT. `jti` is a random UUID and is **not optional**: `iat` has one-second resolution, so without it two logins in the same second produce a byte-identical token that collides on the `tokenHash` unique index and fails the second request with a 500
3. SHA-256 hash of JWT stored as `tokenHash` in a new `Session` document (raw token never persisted)
4. `User-Agent` parsed → `device.name`, `browser`, `os` stored on the Session
5. `expiresAt = now + 7 days` (MongoDB TTL index auto-deletes expired sessions)
6. JWT set as `HttpOnly; SameSite=none (prod) / lax (dev); Secure (prod)` cookie

**Every authenticated request:**

```
req.cookies.token
    → jwt.verify()          fails → 403 Forbidden
    → SHA-256 hash
    → Session.findOne({ tokenHash })
        not found → 403 (revoked or expired)
        found     → attach req.user; update lastSeen at most every 5 minutes (non-blocking)
```

**Revocation paths:**

| Action | Effect |
|--------|--------|
| `POST /logout` | Deletes current Session doc + clears cookie |
| `DELETE /sessions/:id` | Deletes one Session by ID (can't revoke current) |
| `POST /logout-all` | `Session.deleteMany({ user })`, revokes every connector token + clears cookie |
| `DELETE /connectors/:clientId` | Revokes every live `OAuthToken` the user holds for one client and deletes its unspent codes. Sessions and other connectors are untouched |
| Password change | `Session.deleteMany({ user })`, revokes every connector token + clears cookie |
| Password reset | `Session.deleteMany({ user })`, revokes every connector token |
| `DELETE /account` | `Session.deleteMany({ user })` + clears cookie before user doc deletion — prevents a ~7-day ghost-session window where the JWT cookie would still authenticate against a removed user |
| TTL expiry | MongoDB auto-deletes Session docs past `expiresAt` |

**Anti-enumeration:**

| Endpoint | Behavior |
|----------|----------|
| `POST /login` | Returns generic `401 Invalid credentials` for both "no such user" and "wrong password". `EMAIL_NOT_VERIFIED` (403) is distinguishable so the FE can show a resend-verification CTA. Google-only accounts get a distinct 400 (UX exception) |
| `POST /register` | Every conflict answers one identical 409 (`That account cannot be created…`). A per-field message confirmed which usernames and addresses exist, in a single unauthenticated request |
| `POST /forgot-password` | Always returns 200, regardless of whether the email is registered |
| `POST /resend-verification` | Always returns 200, regardless of whether the email is registered or already verified |

**Login failure budget.** `POST /login` carries a second limit beside its per-IP one: 5 failed credential checks per identifier per 15 minutes, answered with a 429. The per-IP limit alone does nothing against credential stuffing spread over many addresses, which is the whole shape of that attack, so the budget is keyed on the identifier alone. A try is counted before the user lookup, so a throttled identifier cannot be told apart from an unthrottled one, and before the slow password check, so tries sent together cannot all pass. Every outcome except a wrong password gives the try back, so a correct password never spends the budget. A password reset clears the count. The accepted cost is that someone who knows an identifier can hold it at 429 in 15-minute stretches; a lockout that an attacker can trigger is still cheaper than a password they can reach.

**Connecting Google to an account that has a password.** `findOrCreateGoogleUser` finds the account by email. When that account has a password and a verified address, `POST /google/verify` answers 409 `LINK_PASSWORD_REQUIRED`, and links only when the same request also carries the current `password`. A wrong one answers 401 `LINK_PASSWORD_INCORRECT` and spends the login failure budget above, under the same key. After that, signing in with the same Google account does not ask for the password. A different Google account with that address does. A password on an address that was never verified is still removed instead, and Google-only and new accounts are never asked. Someone who forgot the password resets it by email, then links with the new one. The login page keeps the Google credential in component state only.

**Token hashing — all bearer-style tokens are stored as SHA-256 hashes:**

| Token | Model | Raw lives in | Stored as |
|-------|-------|--------------|-----------|
| JWT session | `Session` | HttpOnly cookie | `tokenHash` |
| Password reset | `PasswordReset` | Email body (1h TTL) | `tokenHash` |
| Email verification | `EmailVerification` | Email body (24h TTL) | `tokenHash` |
| Connector access and refresh | `OAuthToken` | The connected app | `tokenHash` |
| Connector authorization code | `OAuthGrant` | Redirect address (60s, single use) | `codeHash` |

A database leak therefore cannot be replayed against the auth endpoints — every consumer-side handler SHA-256s the user-supplied token before `findOne`. The schema migration helper at `helpers/migrateTokenIndexes.js` drops the legacy `token_1` unique index on first startup after this change is deployed.

The password-reset token reaches the backend in a POST body, but the email-verification token is a path parameter of `GET /api/auth/verify-email/:token`, so it would otherwise be written verbatim by the request log and reported to Sentry. `helpers/redactUrl.js#redactUrl` rewrites any `/verify-email/<segment>` to `/verify-email/[redacted]`, and it is applied in the Morgan stream in `app.js` and to the request address in Sentry reports. It matches the path pattern rather than the route, so moving the endpoint does not reopen the leak.

---

### Category taxonomy & ML classification

Categories are stored per-user and classified into one of six semantic spending groups:

| Group | Meaning | Examples |
|-------|---------|---------|
| `essential` | Survival / fixed costs | groceries, rent, utilities, transport, health, insurance |
| `discretionary` | Lifestyle / wants | dining out, coffee, shopping, travel, gym, subscriptions |
| `savings` | Wealth-building / investments | tabungan, saham, reksa dana, crypto, dana darurat |
| `social` | Outflows to others | gifts, donations, zakat, family transfer, wedding |
| `income` | Money coming in | salary, freelance, dividend, bonus, cashback |
| `other` | Unclassified fallback | anything not matched |

**Classification pipeline:**

```
New transaction added
        │
        ▼
Category document upserted (group = 'other' by default)
        │
        ▼ (fire-and-forget)
categoryClassifier.ts
        │
        ├─ 1. Load user's groupOverridden=true categories from MongoDB
        │      (learning hints from past manual overrides)
        │
        ├─ 2. Exact match against override names  → confidence 1.0
        ├─ 3. Whole-phrase match against override names → confidence 0.85
        ├─ 4. Shared-token match (word overlap >2 chars) → confidence 0.75
        │
        └─ 5. If still unmatched → services/ml.classifyBatch() (in-process)
                    │
                    ├─ services/ml/classifier.ts
                    │    ├─ Exact keyword match     → confidence 1.0
                    │    ├─ Whole-word keyword match, longest wins → confidence 0.9
                    │    └─ TF-IDF char-ngram cosine similarity → confidence if > 0.4 (savings: > 0.75)
                    │    └─ Fallback: 'other', confidence 0.0
                    └─ Returns group + confidence
        │
        ▼
Category.updateOne({ group, groupConfidence })
   (skipped if result is still 'other')
```

**User override learning:** When a user manually moves a category to a different group (`PATCH /api/category/:id/group`), `groupOverridden: true` is set. On the next classification run for that user, the overridden categories are loaded and used as learning hints — so future categories with similar names are matched to the user-defined group before the in-process classifier is consulted.

**Default categories:** 31 expense + 9 income categories are seeded per-user from `categories.json` via `seedDefaultCategories()`. This runs fire-and-forget on new user registration (email/password and Google OAuth). For existing users with zero categories, `GET /api/transaction/category` triggers a passive seed before returning results — no manual migration needed. Three of the expense defaults (`savings`, `mutual fund`, `stocks`) carry a `group: "savings"` in `categories.json`; `seedDefaultCategories()` writes that group **only on insert** (`$setOnInsert`), so a later user re-group is never clobbered by an idempotent re-seed, and because the seeded group is not `'other'`, `classifyAll` leaves it untouched.

**`classifyAll` (`POST /api/category/classify-all`):** Processes all categories where `group === 'other'` AND `groupOverridden !== true`. Safe to call repeatedly. Called automatically on the Insights page load.

---

### Savings & investment visibility

Transaction `type` is only `income | expense` — there is no `transfer`. Investing (reksa dana / DCA / a deposit) leaves spendable cash but is **not consumption**, so users would otherwise skip recording it and only enter leftover income, corrupting the savings rate, 50/30/20 split and net-worth flow.

**Option A convention:** record the *full* income and log the investment as an **expense in a `group === 'savings'` category**. The atomic `$inc` balance still decrements (the cash really left), but every "spend" metric treats savings-group outflow as *saved, not spent*:

| Metric | Where | Treatment |
|--------|-------|-----------|
| Savings rate | `controllers/gamification.js#computeHealth` | `(income − nonSavingsExpense) / income` — savings-group outflow is excluded from the expense figure (also excluded from the emergency-fund avg-expense and budget-pace denominators). |
| Analytics savings rate | `finance-management-fe/lib/analyticsFilters.js#savingsRateOf` | savings-group rows of the period are added back, so the rate matches the other screens. `Expense` and `Net` on the same page stay total outflow, with "of which … saved or invested" under `Expense` when there is any. |
| Explainability spend | `controllers/transactionAnalytics.js#getExplainability` | savings-group txns dropped from `totalOutcome`, top categories and the MoM baseline. |
| Anomaly baseline (rule) | `controllers/transactionAnalytics.js#getAnomalies` | savings-group txns removed from the current set, historical baseline and the "first-time category" signal. |
| Anomaly baseline (ML) | `services/ml/anomaly.ts#detectAnomalies` | skips any tx flagged `is_savings`; the flag is set in `_runMLPipeline` and savings-group outflow is also excluded from the forecast's `daily_totals`. |
| Spending calendar | `finance-management-fe/lib/spendingCalendar.js#buildDailySpend` | savings-group categories (from `GET /api/category/group-summary`) are dropped before the per-day totals, so a payday investment transfer never colours the day as heavy spending. |
| 50/30/20 | `finance-management-fe/lib/ruleSplit.js#buildRuleSplit` | savings bucket = `savingsGroup + max(income − nonSavingsExpense − savingsGroup, 0)`. |
| Profile financial identity | `controllers/profile.js#getProfile` | `avgMonthlyExpense`, `avgSavingsRate`, `topCategory` and `spendingStyle` all computed on non-savings expense — see below. |
| Monthly recap | `controllers/transactionAnalytics.js#getRecap` | savings rows subtracted from the snapshot `expense` and from `byCategory` before `buildRecap` sees them, so the `Spent`, `Net saved`, `Savings rate` and `Biggest increase` tiles all read non-savings spend. `services/ml/recap.ts` stays pure and does no lookup. |
| Year in review | `controllers/transactionAnalytics.js#getYearRecap` | savings rows subtracted per month before `buildYearRecap` sees them, lowercased first as in year-over-year. |
| Year-over-year | `controllers/transactionAnalytics.js#getYearOverYear` | savings rows subtracted from `byCategory` for both months. The category is lowercased before the lookup, because `Snapshot.byCategory` keeps the casing the user typed while the savings set is lowercased. |

**The double-count trap (50/30/20):** if savings-group outflow is excluded from expense, the surplus rises by exactly that amount. Adding both the raised surplus *and* the savings-group total to the savings bucket would count the invested rupiah twice. `buildRuleSplit` computes the surplus against **income − total outflow** (`income − nonSavingsExpense − savingsGroup`, i.e. the old `income − totalExpense`), so each rupiah lands in exactly one place: invested money in `savingsGroup`, idle cash in the surplus. Covered by a regression test in `lib/ruleSplit.test.js`.

The category → savings lookup is centralised in `helpers/savingsCategories.ts#getSavingsCategoryNames(userId)` (a lowercased `Set` of `group === 'savings'` category names).

#### Profile financial identity

`GET /api/profile` derives the identity block from the user's last 12 `Snapshot` docs. Snapshots store **raw** rollups, so the savings share is subtracted out of `byCategory` before any figure is derived:

```
savingsOutflow_m = Σ byCategory[c].total  where c.category ∈ savingsCategoryNames
spend_m          = max(0, snapshot.expense − savingsOutflow_m)

avgMonthlyExpense = Σ spend_m / (# months with spend_m > 0)
avgSavingsRate    = (Σ income − Σ spend_m) / Σ income
topCategory       = argmax over byCategory totals, savings categories excluded
habit             = pickHabit(complete months, longest recording run)
```

**Habit title.** `habit` holds figures only; `finance-management-fe/lib/habitTitle.js` writes the title, the reason and what the next title takes. The titles and their rules are the ones the year in review uses (`services/ml/yearStory.ts#pickLabel`), so the two never disagree about what a title means. It reads up to 12 complete months, never the running one, because income often arrives late in a month. Under three months it says how many are needed. No rule uses a fixed amount of money, so it works in any currency.

Two decisions worth keeping:

- **Excluded, not just relabelled.** `avgMonthlyExpense` is presented to the user as *spending*, so an investment transfer must not appear in it, and `topCategory` must never name a savings category — otherwise the profile tells the user their biggest expense is their investing. `expenseMonths` counts months with real spend, so a month of pure investing does not dilute the average.
- **Snapshot subtraction, not a ledger re-read.** `computeHealth` re-reads transactions because it needs per-month windows anyway; `getProfile` does not. This endpoint runs on every profile load on a small VPS, the snapshots are already fetched, and `byCategory` is an exact decomposition of `expense` — so the only added cost is one indexed `Category.find({ user, group: 'savings' })` instead of a 12-month transaction scan. The two paths produce the same savings rate.

Before this, the identity counted savings-group outflow as expense while the Financial Health Score on the same screen did not, so one screen showed two different savings rates for the same user (10M income / 4M spend / 3M invested read as 30% instead of 60%). Regression coverage: `test/profileIdentity.integration.test.js`.

Snapshot months written before the `applySnapshotDelta` `byCategory` fix (see *Snapshot system*) have an empty `byCategory`; `spend_m` then degrades safely to the raw `expense` — the old number, never a negative or inflated one. Those months self-heal on the next `refreshSnapshot()`.

The `user` block also carries `verified` (from `User.emailVerified`, coerced with `!== false` since the field defaults to `true` for pre-verification-flow accounts) so the FE can render a verified badge.

---

### ML insights pipeline

```
GET /api/transaction/ml-insights
        │
        ├─ Check MLInsight cache: does a doc exist for this user+yearMonth
        │   with txCountSnapshot matching current expense count?
        │       Yes → return cached result
        │       No  → continue
        │
        ├─ Fetch 6 months of expense transactions + daily totals + budget
        │
        ├─ services/ml.analyze({ transactions, daily_totals, current_day, days_in_month, budget }) — in-process, synchronous
        │    ├─ detectAnomalies()        → per-category median/MAD (modified z ≥ 3.5, or 5 for categories that vary a lot; samples ≥ 3)
        │    └─ forecastMonthSpend()     → everyday pace across the days left, plus bills still due
        │
        ├─ Store result in MLInsight collection
        │   (auto-expires after 24h via TTL index)
        │
        └─ Return { anomalies, anomaly_count, forecast }

POST /api/transaction/ml-insights/refresh
        Same flow, but always reruns the analyzer: no txCountSnapshot check
```

The budget is baked into the cached payload (`budget`, `over_budget`, `pct_of_budget`), but the freshness check above keys only on `txCountSnapshot`. `setBudget` therefore deletes the `MLInsight` doc for that month, or all of the user's when the default budget changes too, and calls `cache.invalidateUser`; without it a budget change was invisible until the transaction count moved or the 24h TTL lapsed. Covered by `test/budgetCacheInvalidation.integration.test.js`. A category group, `classify-all` and a preferences change (default budget, timezone) feed the same payload, so `setCategoryGroup`, `classifyAll` and `updatePreferences` delete all of the user's rows.

**Graceful degradation:** Native ML is synchronous and never throws on well-formed input — the empty-payload paths return `{ anomalies: [], forecast: { available: false, reason: ... } }` directly.

---

### Snapshot system

`Snapshot` documents store pre-computed monthly `income`, `expense`, `txCount`, and `byCategory` totals. They are used by the monthly and yearly recaps, the year-over-year comparison, the monthly email, profile financial identity, and the active-months list — avoiding full transaction scans for common read paths.

| Operation | Method | Notes |
|-----------|--------|-------|
| Single transaction add | `applySnapshotDelta()` | One atomic pipeline update, rounded to two decimals; no ledger read |
| Transaction delete | `refreshSnapshot()` | Full recompute from ledger — always correct |
| Transaction edit | `refreshSnapshot()` | Full recompute, for both months when the date moves to another month |
| CSV import | `refreshSnapshot()` | Full recompute after all rows inserted |

`refreshSnapshot()` never throws to the caller. If it fails, it logs and swallows the error — snapshots are advisory, not canonical. The `POST /api/profile/reconcile-balance` endpoint corrects the balance, not the snapshots: it sets it to `starting` plus the ledger net.

**One update per addition.** `applySnapshotDelta()` sends a single pipeline update that adds to `income`, `expense`, `txCount` and the category row, and rounds each total to two decimals inside the update, so additions sent together all count and the totals never drift below a cent. A new category is added in the same update. A month whose `byCategory` misses older entries stays incomplete until a `refreshSnapshot()` rebuilds it: on a delete, an edit, an import, or when a year in review reads that month.

`byCategory` is an exact decomposition of `expense` — it is populated from expense transactions only, so the per-category totals sum to the month's `expense`. Consumers rely on that to subtract a subset (e.g. savings-group outflow) without re-reading the ledger.

---

## Data schemas

### User

```
Collection: users
```

| Field | Type | Constraints | Notes |
|-------|------|-------------|-------|
| `name` | String | required, max 100 | |
| `username` | String | required, unique, max 100 | |
| `email` | String | required, unique, lowercase, trim | the schema setter also normalises query filters, so every lookup matches regardless of how the address was typed |
| `password` | String | | bcrypt hash. Nullable: Google OAuth users have no password. A new password needs 8 characters and at most 72 bytes, checked on the request |
| `googleId` | String | unique, sparse | null for password accounts |
| `lastLoginAt` | Date | | |
| `lastActivityAt` | Date | | |
| `lastActivityType` | String | | |
| `tokenVersion` | Number | default 0 | raised on logout-all, password change and reset, always before the Session documents are deleted, which is what ends a login. `createSession` compares it once after saving the new session; it is not in the JWT and no request reads it |
| `emailVerified` | Boolean | default true | false for new password-only accounts until verified |
| `streakDays` | Number | default 0 | current consecutive days on which the user logged a transaction, counted by the logging date rather than the transaction's own date |
| `streakLastDate` | String | `YYYY-MM-DD` | last day a transaction was logged |
| `longestStreak` | Number | default 0 | all-time best streak |
| `aiUnlimited` | Boolean | default false | no daily Finan AI limit for this user; set only by hand in the database |
| `createdAt` | Date | auto | |
| `updatedAt` | Date | auto | |

`RegisterRequestDTO` trims and lowercases the address on the way in as well, so the duplicate check at registration cannot be sidestepped by capitalising a letter. Rows written before that landed keep whatever case they were typed in, and `helpers/migrateUserEmails.js` lowercases them once on startup. It skips any row whose lowercased form already belongs to a different account and logs the pair instead, because two ledgers behind one address is the owner's call to resolve rather than a migration's.

---

### Session

```
Collection: sessions
```

| Field | Type | Constraints | Notes |
|-------|------|-------------|-------|
| `user` | ObjectId | ref: User, indexed | |
| `tokenHash` | String | required, unique, indexed | SHA-256 of the raw JWT |
| `device.name` | String | default 'Unknown device' | parsed from User-Agent |
| `device.browser` | String | | |
| `device.os` | String | | |
| `device.ip` | String | | |
| `createdAt` | Date | default now | |
| `lastSeen` | Date | default now | updated in the background, at most every 5 minutes |
| `expiresAt` | Date | required, TTL index | MongoDB auto-deletes after expiry |

**Indexes:** `{ tokenHash: 1 }` unique, `{ user: 1 }`, `{ expiresAt: 1 }` (TTL)

---

### Transaction

```
Collection: transactions
```

| Field | Type | Constraints | Notes |
|-------|------|-------------|-------|
| `user` | ObjectId | ref: User | |
| `description` | String | required, max 500 | HTML tags + null bytes stripped at DTO layer |
| `category` | String | required, max 100 | lowercased; references Category by name |
| `amount` | Number | required | always positive |
| `currency` | String | required | 3-letter ISO 4217 code, stored in lower case (e.g. `idr`) |
| `type` | String | enum: `income \| expense` | |
| `time` | Date | required | stored as UTC; original timezone in `transaction_timezone` |
| `transaction_timezone` | String | required | IANA identifier (e.g. `Asia/Jakarta`); every write path rejects a name `moment.tz.zone()` cannot resolve with a 400, because `moment.tz` itself accepts any string |
| `project` | ObjectId | ref: Project, default null, indexed | the project this entry is tagged with, if any |
| `createdAt` | Date | auto | |
| `updatedAt` | Date | auto | |

**Indexes:**
- `{ user: 1, time: -1, _id: -1 }`: dashboard list, analytics, anomalies. `_id` breaks ties between equal times so pages never overlap
- `{ user: 1, type: 1, time: -1, _id: -1 }`: expense-only queries
- `{ project: 1 }`: entries of a project

Eight indexes that older versions created are dropped at startup by `helpers/dropDuplicateIndexes.js`: the two ledger indexes without `_id`, `user_1_yearMonth_-1` on snapshots and net worth snapshots, and `user_1` on allocations, email reports, projects and OAuth tokens. Each is dropped by name, and only when the index that covers it exists on the same collection. A failure logs a warning and startup goes on. `test/indexes.test.js` keeps the schemas free of new ones.

---

### Balance

```
Collection: balances
```

| Field | Type | Constraints | Notes |
|-------|------|-------------|-------|
| `user` | ObjectId | ref: User | |
| `amount` | Number | required | running balance; updated via atomic `$inc` on every transaction add, edit of the amount, delete and import |
| `starting` | Number | default 0 | money held before the first recorded transaction; never income |
| `updatedAt` | Date | auto | |

`amount` is `starting` plus the ledger net. For a transaction, never read-modify-write. Always use `Balance.findOneAndUpdate({ user }, { $inc: { amount: delta } })`.

---

### Category

```
Collection: categories
```

| Field | Type | Constraints | Notes |
|-------|------|-------------|-------|
| `user` | ObjectId | ref: User, required | scoped per user |
| `name` | String | required, max 100 | stored lowercase |
| `type` | String | enum: `income \| expense` | default `expense` |
| `group` | String | enum: `essential \| discretionary \| savings \| social \| income \| other` | default `other`; set by ML classifier |
| `groupConfidence` | Number | 0–1, default 0 | confidence score from ML classifier |
| `groupOverridden` | Boolean | default false | when true, `classifyAll` skips this category; used as a learning hint for future classifications |
| `isUtility` | Boolean | default false | utility bill (electricity/internet/`bill`) — recurring detection loosens only its amount gate for these; set from the seed defaults only; no screen or endpoint changes it |
| `createdAt` | Date | auto | |
| `updatedAt` | Date | auto | |

**Indexes:** `{ user: 1, name: 1 }` unique

---

### Snapshot

```
Collection: snapshots
```

| Field | Type | Constraints | Notes |
|-------|------|-------------|-------|
| `user` | ObjectId | ref: User, required | |
| `yearMonth` | String | required, format `YYYY-MM` | |
| `income` | Number | default 0 | sum of all income transactions for the month |
| `expense` | Number | default 0 | sum of all expense transactions for the month |
| `txCount` | Number | default 0 | total transaction count for the month |
| `byCategory` | Array | `[{ category, total, count }]` | expense breakdown, sorted by total desc |
| `createdAt` | Date | auto | |
| `updatedAt` | Date | auto | |

**Indexes:** `{ user: 1, yearMonth: 1 }` unique

---

### Goal

```
Collection: goals
```

| Field | Type | Constraints | Notes |
|-------|------|-------------|-------|
| `user` | ObjectId | ref: User | |
| `description` | String | required | goal name / description |
| `achieve` | Number | enum: `0 \| 1` | 0 = not yet, 1 = achieved |
| `price` | Number | required | target amount |
| `savedAmount` | Number | default 0, min 0 | amount saved so far; progress = `savedAmount / price * 100` |
| `kind` | String | enum: `general \| emergency`, default `general` | structured purpose — `emergency` suppresses the emergency-fund nudge (no name matching); set by the Emergency Fund tool's save, backfilled once by `migrateGoalKinds` |
| `createdAt` | Date | auto | |
| `updatedAt` | Date | auto | |

**Indexes:** `{ user: 1, achieve: 1, createdAt: -1 }`

**Note:** `savedAmount` is goal-specific. Do not use balance or any shared pool.

---

### Allocation

```
Collection: allocations
```

Records a one-tap allocation of a cash-flow surplus or an income windfall into a
`Goal`. **Not a money-movement ledger and never a shared pool** — the money moves
onto the target goal's own `savedAmount` (atomic `$inc`). The row exists so the
prompting nudge can suppress itself: a surplus month or windfall transaction with
an `Allocation` is "handled" and no longer nudged.

| Field | Type | Constraints | Notes |
|-------|------|-------------|-------|
| `user` | ObjectId | ref: User, required | |
| `source` | String | enum: `surplus \| windfall`, required | what prompted the allocation |
| `sourceKey` | String | required, ≤64 chars | `surplus` → `'YYYY-MM'` of the surplus month; `windfall` → the income transaction id |
| `goal` | ObjectId | ref: Goal, required | the funded goal |
| `amount` | Number | required, min 0 | amount added to the goal's `savedAmount` |
| `createdAt` / `updatedAt` | Date | auto | |

**Indexes:** `{ user: 1, source: 1, sourceKey: 1 }` (non-unique — a windfall can be
split across several goals). In `userScopedModels`, so `deleteAccount` clears it.

---

### InsightDismissal

```
Collection: insightdismissals
```

The user's "that was a one-off, stop telling me" record for the insight feed. It is a
**typed correction**, the same pattern as `Category.groupOverridden`, `Category.isUtility`
and `Goal.kind`: a row keyed on an insight *kind* plus its *subject*, matched by indexed
equality — never a match on the rendered sentence. Hiding one rendered string would be
worthless, because the same rule re-fires with new numbers next month.

| Field | Type | Constraints | Notes |
|-------|------|-------------|-------|
| `user` | ObjectId | ref: User, required | |
| `kind` | String | required, enum | the six category-scoped `kind`s `lib/insightFeed.js` emits: `category-concentration`, `category-fixed-base`, `category-change`, `category-one-off`, `category-frequency`, `category-top-expense` |
| `subject` | String | required, ≤120 chars, `sanitizeText` + lowercased + trimmed | the category the insight is about. 120 rather than 64 because it has to clear the 100-char cap on `Category.name`; a cap below what a category can be turns the dismiss button into a dead control |
| `reason` | String | required, enum: `expected \| not_useful` | closed enum, so the reason is never free text to sanitise |
| `expiresAt` | Date | required, TTL index | when the insight comes back |
| `createdAt` / `updatedAt` | Date | auto | `updatedAt` is surfaced as `dismissedAt` |

**Indexes:** `{ user: 1, kind: 1, subject: 1 }` unique — re-dismissing the same pair
updates the row and restarts the clock rather than stacking duplicates.
`{ expiresAt: 1 }` with `expireAfterSeconds: 0` so expiry needs no cron. In
`userScopedModels`, so `deleteAccount` clears it.

**Bounded per user.** `MAX_DISMISSALS_PER_USER = 100` caps how many rows one account can
hold: a POST that would create row 101 returns **409** telling the user to show one again
first (renewing a row that already exists always succeeds, so the cap can never strand
someone). Both reads carry the same `.limit()` — the list endpoint and
`getDismissedSubjects`, which runs on every `GET /api/transaction/explain` at 60/min.
Without the cap a self-registered account could write tens of thousands of 365-day rows
and turn two unbounded reads into a memory and response-size amplifier on a 2 GB VPS.

**A dismissal is bounded, never permanent.** `expected` (a one-off) hides the insight for
**90 days** — a one-off washes out of the six-month baseline within a quarter, so after
that the category deserves a fresh look. `not_useful` is a judgement about the rule
itself rather than one event, so it hides for **365 days**. Reads also filter on
`expiresAt > now`, so expiry is exact rather than waiting on Mongo's TTL sweep.

**Undo is always reachable.** The insight feed card ends with a "N hidden insights"
disclosure listing every active dismissal, its reason and the date it returns, each with
a "Show again" button (`DELETE /api/insights/dismissals/:id`). The feed card renders even
when every insight is hidden, so a dismissal can never become invisible.

**Suppression happens in two places, and they must agree.**

1. *The signal.* `getExplainability` loads the user's active `category-change` subjects
   (`helpers/insightDismissals.ts#getDismissedSubjects`, an indexed equality match — the
   same shape as `getSavingsCategoryNames`) and returns `baseline: null` / `delta: null`
   for those categories. That silences the change insight **and** the currency-delta badge
   in "Where It's Going" in one move, so the same event is never reported in two voices.
   `total`, `count` and `pct` are untouched — the user hid a comparison, not the numbers.
   Both mutations call `cache.invalidateUser`, or the 5-minute analytics cache would keep
   serving the pre-dismissal baseline and the feature would look broken.
2. *The feed.* Every insight `lib/insightFeed.js#buildInsights` produces already carries a
   structured `kind`, `subject` and `key`; `lib/insightDismissals.js#withoutDismissed`
   drops the dismissed ones **before** `selectTopInsights` ranks and slices, so a hidden
   insight promotes the next one instead of leaving a short list. **The dismissal key is
   `insightFeed.js#insightKey`, the feed's own function** — if dismissal derived its key
   any other way, rewording an insight would resurrect everything the user had hidden.
   This is the general path and the only one for the other five kinds, whose numbers stay
   in the breakdown table as plain facts.

**Deliberately not dismissible.** Global insights (runway, forecast, missing bill)
describe a transient condition that resolves itself, and silencing "balance runs out in
3 days" for months would be a safety hole. Anomaly-driven surfaces (Spending Alerts, the
`ml_anomaly` dashboard nudge) are a
separate signal with its own 24h `MLInsight` document keyed on `txCountSnapshot`; a
dismissal does not change the transaction count, so that document would keep serving.
Making anomalies dismissible therefore requires filtering the cached document at read
time — not just `cache.invalidateUser` — and is out of scope here.

---

### Budget

```
Collection: budgets
```

| Field | Type | Constraints | Notes |
|-------|------|-------------|-------|
| `user` | ObjectId | ref: User, required | |
| `yearMonth` | String | required, pattern `YYYY-MM` | |
| `amount` | Number | required, min 0 | monthly budget override |
| `createdAt` | Date | auto | |
| `updatedAt` | Date | auto | |

**Indexes:** `{ user: 1, yearMonth: 1 }` unique

When reading, the backend first looks for a `Budget` document; falls back to `Preference.monthlyBudget` if none exists. Every reader does this through `helpers/resolveBudget.ts#resolveMonthlyBudget`, never by querying `Budget` directly. Writing updates `Preference.monthlyBudget` only when `updateDefault: true` is explicitly passed.

---

### GroupBudget

```
Collection: groupbudgets
```

Optional **envelope-lite soft caps** per spending group, layered on top of the single monthly `Budget` (they do not replace it). Opt-in: a user with no caps has zero rows and the feature stays invisible. Caps are **recurring monthly envelopes** — not keyed on `yearMonth` — so a cap set once applies every month. They are advisory: nothing is blocked when a cap is exceeded, the UI just turns the progress bar red.

| Field | Type | Constraints | Notes |
|-------|------|-------------|-------|
| `user` | ObjectId | ref: User, required | |
| `group` | String | required, enum | one of `essential`, `discretionary`, `savings`, `social` (the steerable groups — `income`/`other` are not cappable) |
| `amount` | Number | required, min 0 | soft cap in the user's currency |
| `createdAt` / `updatedAt` | Date | auto | |

**Indexes:** `{ user: 1, group: 1 }` unique — one cap per group per user. Setting a cap upserts the row; clearing it (`amount ≤ 0`) deletes the row so "no cap" and "cap of 0" are never confused. `GET /api/group-budget` joins each group's cap to the current-month expense for that group (same category→group aggregation as `getGroupSummary`) and returns `spent`, `pct`, `remaining`, and `over`.

---

### Project

```
Collection: projects
```

A **cost grouping that crosses categories and has an end**: a trip, a renovation, a medical episode. The category taxonomy answers "what kind of spending is this" and snapshots answer "which month", and neither can answer "what did that one thing cost in total". Opt-in: a user with no projects has zero rows and the feature stays out of the way.

| Field | Type | Constraints | Notes |
|-------|------|-------------|-------|
| `user` | ObjectId | ref: User, required | |
| `name` | String | required, max 100, trimmed, sanitized | case is preserved, so the unique index is case-sensitive |
| `budget` | Number | min 0, default 0 | `0` means no budget, and then no bar, no percentage and no verdict are shown |
| `startDate` | String | required, `YYYY-MM-DD` | a calendar boundary the user chose, not an instant. Immutable after create |
| `endDate` | String or null | `YYYY-MM-DD`, default null | cannot precede `startDate`, validated on create and on patch |
| `closed` | Boolean | default false | closed projects collapse behind a disclosure; reopening is the same PATCH |
| `createdAt` / `updatedAt` | Date | auto | |

**Indexes:** `{ user: 1, name: 1 }` unique (two users can both have "Bali trip"), and `{ user: 1, closed: 1, startDate: -1 }` for the list query's sort.

`Transaction` carries a single nullable indexed `project` ref. Tagging writes only that field: it touches no Balance, Snapshot or MLInsight state, so a project can be built and torn down without any effect on the ledger. Untagging and deleting both `$set: { project: null }` rather than `$unset`, since the schema default is `null` and a cleared row must be indistinguishable from a never-tagged one.

**`spend` deliberately includes savings-group categories**, which is the one sanctioned exception to the savings-outflow-is-not-spend rule: a project total answers "what did this cost", not "what is my spending rate", so a sofa bought for a renovation counts even if it was logged under a savings category. `savingsOutflow` is returned separately so nothing is hidden, and the UI states it as a subset of the headline rather than adding or subtracting it. `txCount` counts every tagged row including income, while `spend` and `byCategory` are expense-only, so `byCategory` stays an exact decomposition of `spend`.

---

### NetWorth

```
Collection: networths
```

Current holdings — exactly one document per user. User-declared, not derived from the ledger (the app knows cash flow, not houses or car loans). Each entry in `assets` / `liabilities` is a `Holding`: `{ label (≤60 chars), amount (≥0), type }`.

| Field | Type | Constraints | Notes |
|-------|------|-------------|-------|
| `user` | ObjectId | ref: User, required, unique | one doc per user |
| `assets` | Array | `[{ label, amount, type }]` | `type` ∈ cash, emergency_fund, investment, property, vehicle, receivable, other |
| `liabilities` | Array | `[{ label, amount, type }]` | `type` ∈ loan, mortgage, credit_card, bnpl, payable, other |
| `createdAt` / `updatedAt` | Date | auto | |

**Seed row:** `GET /api/networth` copies the app cash `Balance` into a draft `cash` asset row when no holdings exist yet — a read-only copy; `Balance` is never written from here.

### NetWorthSnapshot

```
Collection: networthsnapshots
```

One reading per user per calendar month — the trend history. `assets` / `liabilities` are the totals at write time (row breakdown deliberately not copied; the trend only needs the two sums).

| Field | Type | Constraints | Notes |
|-------|------|-------------|-------|
| `user` | ObjectId | ref: User, required | |
| `yearMonth` | String | required, `YYYY-MM` | |
| `assets` | Number | default 0 | total assets at write time |
| `liabilities` | Number | default 0 | total liabilities at write time |
| `netWorth` | Number | default 0 | `assets − liabilities` |
| `createdAt` / `updatedAt` | Date | auto | |

**Indexes:** `{ user: 1, yearMonth: 1 }` unique

**Endpoints** (all `authenticateJWT` + per-user rate limits):

| Method | Path | Limit | Behaviour |
|--------|------|-------|-----------|
| `GET` | `/api/networth` | 60/min | current holdings + derived net worth (seeds Balance as a draft asset; does not persist) |
| `PUT` | `/api/networth` | 30/min | replace holdings → recompute → **upsert** this month's snapshot (edit twice in a month = overwrite, not append) |
| `GET` | `/api/networth/history` | 60/min | monthly snapshots for the trend line (`?limit=`, default 12, oldest-first) |

Both `NetWorth` and `NetWorthSnapshot` are in `userScopedModels`, so `deleteAccount` clears them (asserted in `test/dataIntegrity.integration.test.js`).

---

### Preference

```
Collection: preferences
```

| Field | Type | Constraints | Notes |
|-------|------|-------------|-------|
| `user` | ObjectId | ref: User, required, unique | |
| `currency` | String | default `IDR` | 3-letter ISO 4217 code |
| `timezone` | String | default `Asia/Jakarta` | IANA identifier |
| `weekStartsOn` | String | enum: `monday \| sunday` | default `monday` |
| `numberFormat` | String | enum: `dot \| comma` | `dot` = 5.000.000; `comma` = 5,000,000 |
| `monthlyBudget` | Number | default 0, min 0 | global default budget; per-month overrides live in Budget collection |
| `monthlyEmailReport` | Boolean | default `false` | opt-in for the monthly summary email; off unless the user turns it on in Preferences |
| `announcementEmails` | Boolean | default `true` | occasional news such as the year in review; turned off in Preferences or by the unsubscribe link |
| `aiQuestions` | Boolean | default `false` | the one switch for Finan AI: questions and picking a category |
| `seasonalTips` | Boolean | default `false` | opt-in for the Ramadan and Lebaran set-aside tip without a rise in the user's own past figures |

---

### MLInsight

```
Collection: mlinsights
```

| Field | Type | Constraints | Notes |
|-------|------|-------------|-------|
| `user` | ObjectId | ref: User, required | |
| `yearMonth` | String | required, format `YYYY-MM` | |
| `generatedAt` | Date | required | TTL base — auto-expires after 24h |
| `txCountSnapshot` | Number | required | expense tx count at generation time; cache invalidated when this changes |
| `anomalies` | Array | default `[]` | from `services/ml.analyze()` |
| `anomalyCount` | Number | default 0 | |
| `forecast` | Object | default null | from `services/ml.analyze()` |

**Indexes:** `{ user: 1, yearMonth: 1 }` unique, `{ generatedAt: 1 }` TTL (expireAfterSeconds: 86400)

---

### AiUsage

```
Collection: aiusages
```

Counts Finan AI use for the daily limits: one row per user and UTC day, plus one row per day with no user for the whole app. It holds counts only, never a question or an answer.

| Field | Type | Constraints | Notes |
|-------|------|-------------|-------|
| `user` | ObjectId | ref: User, default null | null for the row of the whole app |
| `day` | String | required, `YYYY-MM-DD` | UTC |
| `requests` | Number | default 0 | counted against the user's daily limit; a failed request is given back |
| `attempts` | Number | default 0 | failed requests stay counted here |
| `neurons` | Number | default 0 | AI use of the whole app, on the row with no user |
| `expiresAt` | Date | required, TTL index | 3 days after the row is created |

**Indexes:** `{ user: 1, day: 1 }` unique, `{ expiresAt: 1 }` (TTL). In `userScopedModels`, so `deleteAccount` clears it.

---

### PasswordReset

```
Collection: passwordresets
```

| Field | Type | Constraints | Notes |
|-------|------|-------------|-------|
| `user` | ObjectId | ref: User, required | |
| `tokenHash` | String | required, unique | SHA-256 of the emailed token, which is never stored |
| `expiresAt` | Date | required, TTL index | auto-deleted after 1 hour |
| `used` | Boolean | default false | |

---

### EmailVerification

```
Collection: emailverifications
```

| Field | Type | Constraints | Notes |
|-------|------|-------------|-------|
| `user` | ObjectId | ref: User, required | |
| `tokenHash` | String | required, unique | SHA-256 of the emailed token, which is never stored |
| `expiresAt` | Date | required, TTL index | auto-deleted after expiry |

---

## ML modules (`services/ml/`)

The smart insights and the sorting of categories into spending groups run in-process inside the backend, in modules with no dependencies. The optional Finan AI features live in `services/ai/` and are described under [AI](#ai). `categoryWords.ts` holds the known words that match a one-line entry to one of the user's categories without AI.

### Classifier (`services/ml/classifier.ts`)

Three-pass strategy with confidence rounded to 3 decimals:

| Pass | Method | Confidence |
|------|--------|-----------|
| 1 | Exact keyword match | 1.0 |
| 2 | A keyword as whole words, the longest one wins; or the start of a keyword (4+ letters) | 0.9 |
| 3 | TF-IDF char-ngram (2–4, `char_wb`) cosine similarity vs. keyword corpus | score if > 0.4, or > 0.75 for savings, which is left out of spending. Below that the name stays `other` |
| fallback | — | `other`, 0.0 |

The TF-IDF corpus + IDF + L2-normalised keyword vectors are precomputed once at module load. Every classify call is O(grams_in_input). No per-request model fitting.

**API:** `classifyBatch(names)` → `[{ category, group, confidence }, ...]`

---

### Anomaly detection (`services/ml/anomaly.ts`)

Per-category outlier detector. Each current-month transaction is scored against a **leave-one-out** baseline — the other transactions in the same category — using the median and MAD (median absolute deviation), via the Iglewicz–Hoaglin modified z-score `M = 0.6745 · (x − median) / MAD` with the conventional 3.5 cutoff. User-visible severity is driven by `multiple = amount / median` plus that score, and each result carries `baseline_count` so the UI can state what the comparison was made against.

Two properties this design exists for:

- **Small categories can fire.** The earlier implementation scored a transaction against a population that included itself using population stddev, which caps the attainable z at `(n−1)/√n` — 1.15 at n=3, 1.50 at n=4, 1.79 at n=5, all below the old 2.0 threshold. A category with fewer than 6 transactions could therefore never produce an anomaly regardless of amount.
- **Outliers don't mask each other.** Mean and stddev are dragged by extreme values, so two large purchases in one category each inflated the baseline the other was measured against and neither was flagged. Median and MAD have a 50% breakdown point, so a minority of extremes cannot move them.

Guards: only over-spending is reported, and a baseline with no spread at all (`MAD = 0`, e.g. fixed rent) falls back to a pure ratio test. Covered by `test/ml.anomaly.test.js`.

**Volatility-gated sensitivity.** The thresholds are not fixed — they scale with how much the category's monthly total normally swings, classified from its prior months via `classifyVolatility` (the current, in-progress month is excluded so the spike being judged can't soften its own gate). A naturally spiky category (sharing, food) needs a much bigger jump before it alerts, because spikiness is its normal state; a flat category (rent, a utility) alerts on a small deviation, because any jump there is genuinely unexpected:

| Class | min multiple | modified-z |
|-------|-------------|-----------|
| `fixed`    | 1.3 | 3.5 |
| `semi`     | 1.5 | 3.5 |
| `flexible` | 3.0 | 5.0 |
| `unknown`  | 1.3 | 3.5 (too little history → default) |

The rule-based fallback `getAnomalies` applies the same idea to its mean-ratio test: flag threshold is `{ fixed: 1.5, semi: 2, flexible: 4, unknown: 3 }`×.

**Lumpy-category gate (gotcha#566).** The volatility class is derived from *monthly totals*, but the score runs on a *single transaction*. Low-frequency lumpy categories — social "traktir"/gifts, one big irregular hit a month — read as tame or `unknown`, so a normal 2–3× treat cried wolf. Both detectors now promote a category to the **flexible** bar when either structured lumpiness signal holds: (1) its semantic `group` is `social` or `discretionary` (expected-lumpy by nature), or (2) it posts ≤ 2 transactions per active month. The promotion never touches a genuinely flat `fixed` category, whose small jumps are the real signal. `unknown` was also raised 2→3× so sparse history no longer fires at a low bar. `services/ml/anomaly.ts` reads the group off `tx.group` (attached by `_runMLPipeline` from the category → group map); `getAnomalies` loads it directly.

**Seasonal suppression (Seasonal Radar).** During a month the user habitually overspends (Ramadan/Lebaran/holidays — see below), every gate is widened by a multiplier so an expected festive spike is not flagged, while a genuine blow-out still clears the raised bar. `detectAnomalies(transactions, { seasonal: { active, multiplier } })`; `getAnomalies` multiplies its ratio gate by the same factor and reframes the message ("…a lot even for Ramadan / Lebaran season").

| Samples per category | Algorithm | Threshold |
|----------------------|-----------|-----------|
| ≥ 3 (leave-one-out ≥ 2) | Median + MAD, Iglewicz–Hoaglin modified z | `M` and `multiple` gated by category volatility (see table above) |
| < 3 | Skipped | insufficient context |

---

### Category volatility & pace-corrected insights (`helpers/spendingVolatility.ts` + `getExplainability`)

The rule-based insight feed ("What your data is saying") weights each category by whether the user can actually *act* on it, derived from data rather than a fixed taxonomy — the `essential`/`discretionary` group is too coarse (rent and food are both `essential` yet behave oppositely).

**Classification.** `classifyVolatility(monthlyTotals, txPerMonth)` computes the coefficient of variation (`std / mean`, sample stddev) of a category's monthly totals across the trailing 6 complete months:

| Class | Rule | Meaning |
|-------|------|---------|
| `fixed` | CV ≤ 0.15 **and** ≤ 1.5 tx/month | committed cost (rent, insurance) — not a monthly lever |
| `flexible` | CV ≥ 0.35 | discretionary (food, shopping) — the actionable lever |
| `semi` | between the two | variable bill (some utilities) |
| `unknown` | < 3 active months | not enough history — treated like flexible |

Thresholds are tunable defaults, **not** tuned on production data. Unit-tested in `test/spendingVolatility.test.js`.

**Two complete windows, never a partial one.** `getExplainability` used to compare the month *so far* against the previous month pro-rated to the elapsed fraction (`baseline = prevTotal × daysElapsed / daysInMonth`). Pro-rating assumes spending accrues uniformly across the month; real spending is front-loaded (income lands at month start), so dividing by a fraction of `0.1` on day 3 multiplied ordinary clustering by ten. A category with byte-identical behaviour for six months read **+275% "a place you can trim"** for the first ~20 days of every month, and the mirror image ("down X% — great progress") fired just as often. The estimator, not the wording, was the defect. The comparison is now:
- **non-`fixed`, current month → rolling 30 days vs the 30 days before** (`windowKind: 'rolling-30d'`). Both windows are complete and equal-length, so there is no `fraction` to divide by and front-loading cancels out.
- **`fixed` categories, and any completed past month (`?month=`) → calendar month vs previous calendar month** (`windowKind: 'calendar-month'`). A rolling window holds 0, 1 or 2 instances of a once-a-month charge depending on the day of the month, which would reintroduce the same false alarm for exactly the categories that post as a single lump; `delta` is `null` until this month's charge exists.
- **lumpy** categories get **no delta at all**, in either window. A category the user buys from once every few months has no usual level to run above — last month's single purchase is not a baseline, it is just whatever they happened to buy then. `lumpy = volatility !== 'fixed' && txPerMonth <= LUMPY_TX_PER_MONTH`, and both `baseline` and `delta` come back `null`.

Residual, accepted: a rolling window is phase-sensitive for sparse categories — one posting 3–4 transactions a month can hold n or n±1 events depending on the day, i.e. up to ~±33%. That is bounded and small next to the unbounded `1/fraction` blow-up it replaces, and the categories where it bites hardest are the ones the lumpy gate already silences.

`LUMPY_TX_PER_MONTH` (= 2) is exported from `helpers/spendingVolatility.ts` and imported by `getAnomalies`, `getExplainability` and `services/ml/anomaly.ts` — **one definition of "lumpy" for the whole app**. Three copies of the same threshold is how a detector and its explanation drift apart.

Each `topCategories` entry carries `volatility`, `cv`, `lumpy`, `windowKind`, `windowTotal` (the current window's spend — **this is what `delta` and the money-at-stake figure are measured on**, not the calendar-month `total` shown beside it), `baseline` (the prior window, `null` when there is none) and `baselineMonths`. The response root also carries `rolling: { days, currentTotal, priorTotal }` — whole-user spend in each window, which is what the frontend's materiality floor takes its share of. The frontend `buildInsights` branches on `volatility`: it suppresses the "high dependency" warning for fixed costs (stating them neutrally), treats a fixed-cost change as an informational "new baseline?" at a low threshold, and reserves the actionable "you can trim this" / "great progress" framing for flexible categories at higher thresholds. A lumpy category that is a meaningful share of the month on a *single* transaction gets a plain informational line ("all from one purchase — a one-off, not a new habit") instead of an alert. The fields are additive, so cached pre-upgrade payloads degrade to the prior behaviour. Covered by `test/explain.integration.test.js`.

**A dismissed change insight nulls the comparison.** When the user hides a category's
`category-change` insight (see [InsightDismissal](#insightdismissal)),
`getExplainability` returns `baseline: null` and `delta: null` for that category until
the dismissal expires. Nulling the signal rather than filtering the sentence is what
keeps the feed line and the colour and percentage in "Where It's Going" from disagreeing,
and it reuses the `baseline == null` branch `formatChange` already has. `total`, `count`,
`pct` and `prevTotal` are untouched — the user hid a comparison, not the numbers.

`volatilityBreakdown` also carries `categories: { fixed, semi, flexible, unknown }` — the category names in each class. The Spending Mix bar uses it to drill from a segment into the transactions behind it without a second aggregation endpoint. Also additive; a cached pre-upgrade payload just renders the bar as non-clickable.

**"Where It's Going" row presentation (`components/CategorySpendRow.js` + `lib/categorySpendRow.js`).** The row never shows a percentage change without the two currency totals it was measured from — a large ratio on a near-zero baseline (the low base effect) is arithmetically right and informationally useless. `describeCategorySpend(topCategoriesEntry)` is the pure decision function:

**The comparability gate is the whole design.** `delta` compares the two totals on screen only for `fixed` categories and for a past month. In the running month every other class compares the last 30 days with the 30 days before. So on day 3 of 30 a category at 150,000 against a previous month of 1,000,000 can carry `delta = +50`, a rise, next to two totals that fell. The row therefore never trusts `delta` on its own: `totalsAreComparable({ current, previous, delta })` re-derives the ratio from the two totals it is about to print and only accepts `delta` when the two agree to within a point of rounding. That is a property of the numbers rather than a proxy through `volatility`, so a completed past month reads correctly for every class.

| Output | Rule |
|--------|------|
| `comparison` | `{ previousTotal, currentTotal, periodsAlign }` in currency, rendered as `before → after` — real posted totals, never a derived difference. Suppressed when `delta === 0` and when `moneyAtStake` is below `MATERIALITY_FLOOR`, 2% of the largest of the month's spend and the two 30-day windows. When the money that moved cannot be measured, `moneyAtStake` is `null` and the floor abstains rather than gating on an inflated figure. `periodsAlign: false` makes the row spell the periods out (`… last month → … so far`) so a 30-day figure is never silently placed beside a 3-day one |
| `isSinglePurchase` | `count === 1` **and** `volatility === 'flexible'` — the only class that asserts an irregular history. `unknown` (fewer than 3 active months) is not enough to call a row a one-off, or a brand-new user would see every row hatched, rent included. The row drops the trend colour and renders its share bar as vertical segments (`.bar-one-off` in `globals.css`, with a `.dark` counterpart) — quieter than the solid habit bar in both themes, and pixel-aligned rather than a diagonal hatch that aliases on a high-DPR phone |
| `isOnPace` | `delta === 0` against a real baseline. The row says `On pace` and shows no figures — confirmation that a large committed cost behaved, without a bare transaction count standing in for it |
| `trend` | `up`/`down` only when a `comparison` is on screen, `periodsAlign`, and the row is not a single purchase. Otherwise the two totals still render, in neutral grey — figures without a verdict, never an unexplained blank and never a colour the totals contradict |
| `percent` | the same gate as `trend`. A percentage never appears without the two totals it was measured from |

`formatOccurrenceLabel(count, volatility)` counts *purchases* for a flexible category and *charges* for a `fixed`/`semi` one, and says nothing at all about a recurring commitment that posted once — "One purchase" under a rent row is both wrong vocabulary and a count masquerading as the story.

`MATERIALITY_FLOOR` lives in `lib/insightFeed.js` and the row imports it, so the row and the insight feed share one floor. `totalsAreComparable` and the row's own `moneyAtStake` live in `lib/categorySpendRow.js`: that one measures the two totals on screen, while the feed's `moneyAtStake` measures the comparison window. Unit-tested in `lib/categorySpendRow.test.js`.

`detectAnomalies` (`services/ml/anomaly.ts`) returns the top 10 results sorted by anomaly score, each with `severity` (high/medium/low), `multiple` (N times the category's median), and a plain-English `label`.

**Severity thresholds:** `multiple ≥ 3` or `score ≥ 0.7` → high; `multiple ≥ 1.8` → medium; else low.

---

### Forecast (`services/ml/forecast.ts`)

A month is a recurring bill paid once plus everyday spending repeated daily, so the two are projected separately:

```
variable  = spent_so_far - fixed_paid        ← recurring charges already posted this month
pace      = variable / current_day
result    = max(spent_so_far + pace * days_left + due_later, spent_so_far)
```

`fixed_paid` and `due_later` come from `services/ml/recurring.ts`, split by `services/ml/index.ts#splitRecurringForMonth`: a detected charge whose `lastDate` is in this month is set aside from the pace, and one whose `nextDue` still falls inside this month is added back once. Savings-group transactions are filtered out before the detector runs, so a transfer cannot enter the forecast through it.

It replaced a least-squares fit on cumulative spend, which read a bill paid early in the month as a daily rate and charged it for every remaining day: rent paid on the 2nd projected a month-end total several times the real one.

| Days tracked | Confidence |
|----|-----------|
| ≥ 14 | high |
| ≥ 7 | medium |
| < 7 | low |

The trend compares the mean of the first half of the elapsed days with the second half, and reports `early` below 6 days rather than guessing a direction.

Requires ≥ 4 days of data. Returns `{ available: false, reason, days_tracked }` otherwise.

**API:** `analyze({ transactions, daily_totals, current_day, days_in_month, budget?, seasonal?, as_of?, utility_categories? })` → `{ anomalies, anomaly_count, forecast }`. Without `as_of` the recurring split is skipped and the forecast is pace-only.

---

### Recurring detection (`services/ml/recurring.ts`)

Groups expenses by the shared merchant key (`helpers/merchantKey.ts` — see Merchant analytics below), then reads the median gap between consecutive charges to pick a cadence bucket (daily → yearly).

Periodicity alone is **not** enough to call a group a subscription — a fixed-price lunch bought roughly monthly is indistinguishable from a streaming bill on cadence and amount alone. A group is promoted to a subscription/bill only when **all three gates** pass:

| Gate | Rule | Why |
|------|------|-----|
| Category | dominant category not on `BLOCKED_CATEGORY_TERMS` (food, coffee, snack, cigar, grocery, sharing, … EN + ID, whole-word match) | This is the discriminator that separates real bills from look-alike food/drink repeats |
| Amount | coefficient of variation (stddev/mean) ≤ `0.12` (≤ `0.35` for flagged utility categories) | Removes variable-amount spend; deliberately **not** MAD-based, so a single price hike still registers as drift |
| Cadence | canonical period ≥ 26 days **and** `MAD(gaps)/median(gaps)` ≤ `0.15` | Real bills post on a precise ~30-day schedule; coincidental spend is irregular and often sub-weekly |

The category rule is a **blocklist, not an allowlist** — a bill the user filed under an odd or invented category still gets detected, which an allowlist would have silently dropped. The group's category is the *dominant* one across its transactions, so one stray re-tag can't knock out a year-long bill.

**Utility amount leeway.** Utilities (electricity, internet, the catch-all `bill`) post on a tight monthly schedule but the *amount* genuinely swings with usage — the flat `0.12` amount gate would drop them, and being monthly they can't fall back to `frequent[]` either, so a real bill would vanish. The caller passes `utilityCategories` (a Set of exact lowercased category names) and those categories get the looser `0.35` amount ceiling while keeping the tight cadence gate. This is a **structured signal** — `Category.isUtility`, seeded on electricity/internet/`bill`; no screen or endpoint changes it — never a fuzzy match on the category text. The controller unions the seed defaults (`DEFAULT_UTILITY_CATEGORY_NAMES`) with any category that has `isUtility` set in the database, so existing users are covered without a migration.

**Missing-bill and price-jump alerts fire only for groups that clear all three gates.** Anything that fails them is either dropped or filed as frequent spend, and neither can raise an alert.

Stable sub-monthly repeats (a weekly gym pass, a near-daily coffee) are surfaced separately in `frequent[]` — informational only: no `nextDue`, no alerts, a looser CV ceiling (`0.20`), and, below weekly cadence, a minimum of 5 occurrences before a handful of charges counts as a habit. Blocklisted categories are welcome here; a daily coffee is exactly what the list is for.

`recurring[]` rows also carry `priceHistory[]`: consecutive charges within 2% collapse into one level, so a steady bill yields nothing and only a real step produces `[{ amount, since, until, count }, …]` (most recent 4 levels). It is empty for a bill whose price never moved, because a one-element list is not history. This is what the `price_up` alert cannot say, that alert compares latest against typical and forgets, while the levels are what decide a cancellation. The newest level also sets `typicalAmount` once it holds two charges, so a bill that went up is listed, projected and logged at its new price. One charge at a new price is not enough, and a usage bill rarely repeats an amount within 2%, so both stay on the median.

**`cadence` is a bucket name, not a schedule — never render it raw.** The label comes from the *median* gap, so "biweekly" means the typical gap was 12–16 days, not that the charge lands every two weeks; half the gaps can sit well outside the bucket. The word is also ambiguous: in English "biweekly" reads as both *every two weeks* and *twice a week*, and "bimonthly" the same. `frequent[]` rows therefore carry `intervalDays` (the rounded median gap, as `recurring[]` already did), and the UI renders it through `lib/format.js#cadenceLabel`, which prints the measured gap (`every ~16 days`) when `intervalDays` is present and otherwise spells out the two ambiguous buckets. Keep `cadence` itself unchanged as the machine-readable value — `app/(app)/insights/page.js` branches on `cadence !== 'monthly'` and the detector tests assert the exact strings. `services/ml/runway.ts` has its own `cadenceLabel(gap)` with equivalent ranges; it does **not** import `CADENCES`, so the two drift independently.

The buckets are **not contiguous**: 17-25 days sits between `biweekly [12,16]` and `monthly [26,35]`, with five more such gaps. A median landing in one used to be dropped from the card with no explanation, which looked like the spend had stopped. `cadenceFor` now returns a synthetic bucket for those, carrying the measured median as its own canonical length and **`label: null`** — so `monthlyEquivalent` stays mathematically right instead of being normalized against the nearest named bucket. A row with `cadence: null` therefore has only `intervalDays` to display it; `lib/format.js#billCadenceLabel` handles that for bills (bucket name when there is one, measured days when there is not), while `frequent[]` rows keep preferring measured days. Gaps outside 1-380 days are still dropped.

Grouping is unchanged by this gate — this is a classification step, not a clustering one. No external AI, no embeddings, no fuzzy merchant matching: those would only add false-*merge* risk (joining two merchants that share a word) for no benefit.

**API:** `detectRecurring(transactions, { asOf, utilityCategories })` → `{ recurring[], monthlyTotal, count, alerts[], frequent[], frequentMonthlyTotal }`. `utilityCategories` is an optional Set of exact lowercased category names that earn the looser amount gate. Also exports `merchantKey()` (re-exported from `helpers/merchantKey.ts`) and `isBlockedCategory()`.

### Merchant analytics (`services/ml/merchants.ts` + `helpers/merchantKey.ts`)

Answers "how much at this particular place", using the merchant dimension recurring detection already computed but never exposed.

**One definition of "merchant".** `merchantKey()` moved out of `services/ml/recurring.ts` into `helpers/merchantKey.ts` and is imported by both. Merchant bucketing is **exact**, not fuzzy: lowercase → drop punctuation → drop quantities such as `2x` or `500ml` → drop the remaining digits → keep the first 3 tokens. The merchant list also drops filler words first (`stripFiller`); recurring detection does not. `Spotify`, `SPOTIFY ID` and `spotify premium` are three merchants, not one. A false *split* costs a duplicate row; a false *merge* silently corrupts a total — so splits are the accepted failure mode and no two distinct keys are ever merged.

**Filler words.** `FILLER` in `helpers/merchantKey.ts` is a fixed list of English and Indonesian verbs and small words (`beli`, `bayar`, `ke`, `di`, `top`, `up`, `buy`, `pay`) that would otherwise split one merchant across two rows. It is not derived from how often a word appears, because frequency cannot tell a merchant name from a verb. A description made only of filler keeps its words, and one without Latin letters is keyed on its first 40 characters, so its spend still has a row.

**Computed on read, never stored.** No field on `Transaction`, no precomputed key, no worker. A stored key goes stale the moment a description is edited — so a merchant key is a **derived view, never an identifier**: never store one, never join on one. The result is cached per `(year, month, limit, tz)` in the same 5-minute `helpers/cache.js` the other analytics reads use.

**Savings-group outflow is excluded** via `helpers/savingsCategories.ts`, so a monthly transfer into an investment category never tops the merchant list. Shares are computed against the period's non-savings spend, so a merchant's share does not move when the list is capped.

**Single-transaction merchants are collapsed** into one `oneOff` roll-up (count + total + share + its transaction ids) rather than listed. A ranked list has no cadence gate to hide fragments and one-offs behind the way recurring detection does, so without the roll-up the tail would drown the repeat spend the list exists to show.

**API:** `topMerchants(transactions, { limit, savingsCategories })` → `{ merchants[], oneOff, total, merchantCount }`. Each merchant carries `{ key, total, count, share, avg, category, lastDate, txIds }`; `txIds` is what the frontend drills down on, so the client never re-derives a key the server owns. Covered by `test/ml.merchants.test.js` (pure) and `test/merchants.integration.test.js`.

### Money Recap (`services/ml/recap.ts`)

A rule-based, fully in-process monthly "wrapped", no LLM, nothing leaves the box. `buildRecap(input)` is a pure function that stitches a plain-language `narrative[]` and a set of stat `tiles[]` out of signals the app already computes: the monthly `Snapshot` (this month vs the one before), the Financial Health score (`computeHealth`, reused from `controllers/gamification.js`), the logging streak, the net-worth reading (`NetWorthSnapshot`) and the per-category top mover. It says nothing about unusual purchases, because `MLInsight` is built for the running month only, so a finished month has a count that is missing or stopped early.

Narrative discipline: lines never bake in a formatted amount — they speak in percentages, counts, category names and month labels so they read correctly in any currency. Raw amounts ride only on `tiles`, which the frontend formats via `useFormatAmount()`. Each tile carries `{ key, label, value, format: 'currency'|'percent'|'number', tone, text?, baseline?, count?, floor?, max?, unit? }`.

Materiality and the low base effect: tiles no longer carry a bare `delta` percentage. They carry the raw `baseline` (last month's figure, the prior net-worth reading, the mover's previous total) and the recap publishes a `materialityFloor` — `helpers/materiality.ts`, 2% of the larger of this month's and last month's spend. The frontend (`lib/materiality.js#describeChange`) renders the change in currency, shows the before figure beside it, and only adds a percentage when the baseline is positive and itself clears the floor — a percentage off a negative baseline (a shrinking debt) would carry the opposite sign to the money beside it, so it is withheld and only the money is shown; a change under the floor gets no badge at all, so "unchanged" costs no ink. The same floor gates `topMover`, which now picks the biggest **money** move rather than the biggest ratio — a category going from a near-zero baseline to an ordinary purchase is not the month's headline. A mover carried by a single transaction reports `count: 1`, and both the narrative and the tile say so instead of quoting a ratio. A tile whose natural base is not the month's spend carries its own `floor` (the net-worth tile is judged against net worth, since a month of spend is a rounding error against it) and the frontend reads `tile.floor ?? materialityFloor`.

Graceful degradation: `buildRecap` returns `{ available: false, reason }` when either the target month or its prior month is missing — a recap needs ≥1 full prior month to compare against. The `getRecap` controller reads snapshots O(1), caches per `(month, tz)`, and is invalidated by `cache.invalidateUser` on any transaction mutation. Covered by `test/ml.recap.test.js` (pure) and `test/recap.integration.test.js`. On the frontend it renders only in the dashboard's month-turn slot (`components/MonthTurnRecap.js`), for days 1 to 7 of the month on the viewer's own calendar; `lib/monthTurn.test.js` pins the boundaries in zones ahead of and behind UTC.

### Year in review story (`app/(app)/recap/page.js`)

Plays `GET /api/transaction/recap/year` back as up to nine chapters with music, 80 seconds when a year has everything. The page never sends `year`, so the server decides which one to tell; in January that is the year that just ended. If the endpoint is missing or fails, the page offers a retry and the dashboard banner stays away.

- **Facts:** `lib/recap/story.js#buildStory(recap, { formatAmount, formatCount, amounts })` turns the payload's `story` into plain data. With `amounts: false`, `story.money` throws, so an amount cannot slip into the version without amounts: a chapter shows a share, or leaves the words out when there is nothing to take a share of.
- **Chapters:** `lib/recap/chapters/`, one module each, in the order of `chapters/index.js`. A chapter has `when` (is there data), `say` (its sentences, used by the live region and by "Read as text"), `draw` (areas and words at a moment) and `bars` (its music). Areas are exact: every filled shape covers the share of the screen its amount stands for. A net worth at or below zero is told in words, because a circle cannot show a debt.
- **Drawing:** `lib/recap/frame.js#drawFrame(ctx, story, moment, view)` reads no DOM and no clock, and no module holds state for the current story, so the player and the video draw different versions at once. Words are set once for each ink and clipped to the areas under them, so an edge can cross a number and it still reads at 4.5:1.
- **Player:** `components/recap/StoryStage.js` runs the loop, `lib/recap/playback.js` decides what a tap or a key does, and `lib/recapSound.js` plays `lib/recap/score.js` beside it. Tap right or left to move, tap the middle or hold to pause; arrow keys, Space, M for sound, 1 to 3 to guess, Escape to close. It pauses when the tab is hidden. Under reduced motion each chapter is drawn finished and moves only when asked.
- **Image:** 1080x1440 PNG of the closing picture, always without amounts.
- **Video:** `lib/recapVideo.js` draws, encodes (WebCodecs) and muxes (`mediabunny`, loaded on demand) a 720x1280 H.264 MP4 at 30 frames a second with AAC sound. It runs on the device: the file is kept in memory only and nothing is uploaded. Without an H.264 encoder the option is hidden, and without a working AAC encoder the video has no sound and the page says so. Firefox reports H.264 as supported but writes a header other players reject, so it is excluded by name. When it is ready it downloads by itself, except on an iPhone or iPad, where only the share sheet can put a video in Photos and opening it needs a tap.
- **Fonts:** two cuts of Bricolage Grotesque in `public/fonts/recap/` with their licence, loaded by the recap alone. Other scripts use the system font.
- **Entry points:** a permanent row on Profile, and `components/recap/YearRecapBanner.js` at the top of the dashboard from 1 December to 31 January. The banner asks the endpoint first and shows only when there is a story to play. It draws spending by month as bars without amounts. Opening or dismissing it sets `year_recap_hidden_<year>_<month>` in localStorage, which holds no financial data. December and January have separate flags, so dismissing the year so far does not hide the finished one.

Covered by the unit tests in `lib/recap/`, `lib/recapSeason.test.js`, `e2e/year-recap.spec.js` (the page, including a real video export) and `e2e/recap-frames.spec.js` (finished frames of every kind of year in `lib/recap/fixtures.js`: words cut off or touching, contrast, areas against amounts). The frame test reads the modules from disk and needs no server.

### Payday Runway (`services/ml/runway.ts`)

A forward-looking "safe to spend before your next income". Pure math, fully in-process. `detectIncomeCadence(incomeEvents, asOf)` reads the income rhythm (weekly / biweekly / monthly) from the median gap between income transactions and projects the next pay date; `computeRunway(input)` walks the balance forward day by day — subtracting a discretionary daily run-rate, subtracting recurring bills on their due dates (from `services/ml/recurring.ts` `nextDue` + `typicalAmount`), and adding projected income on pay dates — to answer two questions: how much is safe to spend before the next payday, and the day the balance would go negative (the runway).

The `getRunway` controller supplies the balance, the income history (9 months), the upcoming recurring bills, and a discretionary run-rate computed as last-30-day expense minus the recurring monthly share (so bills are not double-counted). It caches per `tz` (invalidated by `cache.invalidateUser`).

Recurring price rises: `detectRecurring` has always produced `price_up` alerts (a charge whose latest amount is well above the median of the prior ones) and nothing rendered them. `computeRunway` now passes them through as `priceChanges[] = { merchant, from, to }` — money only, no percentage, no advice — filtered by `materialPriceChanges` to rises that clear 2% of the user's recurring monthly total (`helpers/materiality.ts`). `components/CashFlowCard.js` lists them under the bills. This is a multi-month, multi-observation signal, which is exactly why it should outrank single-month ratios.

Graceful degradation: when income cadence can't be read (variable / gig income — fewer than 3 events or an irregular schedule), it falls back to `mode:'rolling'` — a plain rolling runway with no payday horizon. Framed as a guide, not a guarantee (`note` is always returned). Covered by `test/ml.runway.test.js` (pure) and `test/runway.integration.test.js`.

---

### Balance projection (`services/ml/projection.ts`)

`projectBalance({ asOf, balance, dailyPace, bills, income, horizonDays })` walks the balance forward one day at a time: the everyday pace comes off every day, each recurring bill comes off on its due date and repeats on its own interval (`intervalDays` from `detectRecurring`), and income is added on its cadence dates. Day 0 is the current balance; anything due today lands in the first step. It returns one point per day, checkpoints at 30/60/90 days, the bill and income events it used, the lowest point and the first day below zero.

`computeRunway` runs this walk for both the runway (120 days) and the `projection` it returns (90 days), so the card's "Balance runs out" and the curve can never disagree. `getRunway` sends `status: null` until the user has an entry: a new account has a zero balance too, and that is not running out of money. Honesty rules: a bill whose due date passed without a charge is reported in `projection.overdueBills` and that instance is not projected (its later cycles are); a bill more than one full cycle late is treated as ended; when income cadence is irregular no income is assumed at all (`incomeAssumed: false`), so the line is the balance if nothing comes in. The card lists every assumption: the pace, the income and dates, and each bill with its dates. Covered by `test/ml.projection.test.js`.

### Seasonal Radar (`helpers/seasonalRadar.ts`)

Learns a user's recurring seasonal spending spikes from their **own monthly `Snapshot` history**, with an in-process Hijri/Ramadan calendar as a cold-start prior for the Ramadan / Lebaran / THR season (the biggest recurring spike for Indonesian users). **No external API and no network** — Hijri dates are a bundled static table (`RAMADAN_SEASON`, the Gregorian month(s) each year's fasting-and-Lebaran spend lands in) and the personal signal is learned entirely from which calendar months the user historically overspends.

- `monthlyProfile(snapshots, excludeYm)` buckets months by calendar month (1–12), takes each month's average expense, and divides by the user's overall monthly average. A month at ≥ `SEASONAL_RATIO` (1.25×) the baseline is a personal spike. The in-progress month is excluded so the spike being judged can't move its own baseline. The tip on the dashboard is given each month's expense without savings categories.
- `seasonalContext(snapshots, year, monthNum, excludeYm)` → `{ isSeasonal, ratio, multiplier, source, label }`. Learned spikes win (`source: 'history'`, or `'both'` when the month is also on the Hijri calendar) with the gate multiplier = the observed ratio clamped to `[1.25, 2.0]`; a Hijri-only month (`source: 'hijri'`) gets a modest fixed 1.4× prior. Consumed by both anomaly detectors for the suppression above.
- `lookAhead(snapshots, { year, month }, horizon = 2, { calendar = true })` returns the soonest upcoming seasonal month with a suggested set-aside. With ≥ 12 months of history it quotes a number (`baseline × (ratio − 1)`); under a year (`coldStart`) or on a Hijri-only signal it degrades to a generic, numberless heads-up. `ownRise` says whether the user spent at least 1.25× their average in that calendar month, or in the past Ramadan and Lebaran months, which move every year. With `calendar: false` a season without that rise is skipped. Powers the recommendation nudge below.

Two consumers: **anomaly suppression** (`getAnomalies` + `services/ml/anomaly.ts`) and the **look-ahead set-aside nudge** in `controllers/recommendation.js`. Covered by `test/seasonalRadar.test.js` and the seasonal cases in `test/ml.anomaly.test.js`.

---

## Environment variables

### Root `.env` (used by Docker Compose)

Copy `.env.example` → `.env` and fill in values:

| Variable | Default | Required | Description |
|----------|---------|----------|-------------|
| `SECRET_TOKEN` | — | **production** | JWT signing secret — `openssl rand -hex 32`. Under 32 characters logs a warning at startup |
| `MONGO_ROOT_USER` | — | **always** | MongoDB root username, in the `admin` database. Compose refuses to start without it |
| `MONGO_ROOT_PASSWORD` | — | **always** | Its password — `openssl rand -hex 24`. Hex avoids percent-encoding inside `DB_URI`. Rotating it means changing it in MongoDB with `changeUserPassword`, then updating this value and recreating the mongo service |
| `MONGO_APP_PASSWORD` | none | unless `DB_URI` is set | Password of the `finan-app` user, which `mongo-init` creates with `readWrite` on the `finan` database only. `openssl rand -hex 24`, letters and digits only because it goes into a URL |
| `DB_URI` | the `finan-app` user against `mongo:27017/finan?replicaSet=rs0&authSource=admin` | | MongoDB connection string. Set it to connect as another user; `authSource=admin` is required because the user lives in `admin` |
| `NEXT_PUBLIC_API_URL` | `http://localhost:3001` | on a server | Backend URL as seen by the browser (**build-time**, so the published image takes it from a GitHub Actions variable) |
| `FE_URL` | `http://localhost:3000` | | Allowed CORS origin (must match frontend URL) |
| `PUBLIC_URL` | falls back to `FE_URL` | | Public origin of the app. Becomes the OAuth issuer and the MCP resource id (`<PUBLIC_URL>/mcp`), both baked into issued tokens — changing it invalidates every authorised connector |
| `GOOGLE_CLIENT_ID` | — | **production** | Google OAuth client ID. The backend exits at startup without it, because it is the audience every Google token is checked against |
| `NEXT_PUBLIC_GOOGLE_CLIENT_ID` | — | | Same as `GOOGLE_CLIENT_ID` (exposed to browser) |
| `RESEND_API_KEY` | — | | Resend API key. The app starts without it, but no email is sent, so nobody can verify an address or reset a password |
| `FROM_EMAIL` | `noreply@lori.my.id` | | Sender address (must be on a verified Resend domain) |
| `REPORT_FROM_EMAIL` | falls back to `FROM_EMAIL` | | Sender of the monthly report, kept apart so a spam mark cannot hurt password reset mail |
| `SENTRY_DSN` | — | | Backend Sentry DSN (runtime env var) |
| `NEXT_PUBLIC_SENTRY_DSN` | — | | Frontend Sentry DSN (**build-time** — set as GitHub Actions variable) |
| `SENTRY_ORG`, `SENTRY_PROJECT`, `SENTRY_AUTH_TOKEN` | — | | Upload the frontend source maps to Sentry. Only `next build` reads them, from its own environment. The Dockerfile and `cd.yml` do not pass them, so the published image is built without the upload |
| `CF_AI_ACCOUNT_ID` | — | | Cloudflare account ID for Finan AI. The AI features stay hidden unless this and the token are both set |
| `CF_AI_API_TOKEN` | — | | Token for that one account, with only "Workers AI - Read" and "Workers AI - Edit" |
| `AI_DAILY_NEURONS` | `3000` | | Most neurons the whole app may use per UTC day. `0` allows none |
| `AI_USER_DAILY_LIMIT` | `10` | | Finan AI requests per user per UTC day: questions, and categories picked by AI. `0` allows none |

### Backend local dev (`finance-management/.env`)

```env
NODE_ENV=development
PORT=3001
HOST=0.0.0.0
DB_URI=mongodb://localhost:27017/finan
SECRET_TOKEN=your_jwt_secret_here
GOOGLE_CLIENT_ID=your_google_client_id
FE_URL=http://localhost:3000
# Optional: without a key no email is sent
RESEND_API_KEY=
# Optional: without both, the Finan AI features stay hidden
CF_AI_ACCOUNT_ID=
CF_AI_API_TOKEN=
```

### Frontend local dev (`finance-management-fe/.env.local`)

```env
NEXT_PUBLIC_API_URL=http://localhost:3001
# Optional: only the Google button and error reports need these
NEXT_PUBLIC_GOOGLE_CLIENT_ID=
NEXT_PUBLIC_SENTRY_DSN=
```

---

## Local development (without Docker)

### Prerequisites

| Tool | Min version | Required for |
|------|-------------|-------------|
| Bun | 1.3 | Backend runtime + package manager (`curl -fsSL https://bun.sh/install \| bash`) |
| Node.js | 22 | Frontend (Next.js still uses Node) |
| npm | 10 | Frontend |
| MongoDB | 7 | Backend |
| Docker | 25 | Container deployment (`start_interval` in the health check) |
| Docker Compose | v2 | Container deployment |

### 1. Start MongoDB

Use one of these. A replica set is recommended, because transactions need it.

```bash
# Docker, with a replica set
docker run -d --name finan-dev-mongo -p 127.0.0.1:27017:27017 mongo:7 --replSet rs0
sleep 5   # the first start takes a moment
docker exec finan-dev-mongo mongosh --quiet --eval "rs.initiate({ _id: 'rs0', members: [{ _id: 0, host: 'localhost:27017' }] })"

# mongod directly, with a replica set
mkdir -p ~/finan-dev-db
mongod --replSet rs0 --dbpath ~/finan-dev-db
# in another terminal, once only:
mongosh --eval "rs.initiate()"

# Homebrew (macOS), without a replica set
brew services start mongodb-community
```

### 2. Backend

```bash
cd finance-management
cp docker.env.template .env   # the values work as they are for local use
bun install
bun run dev                   # bun --watch, http://localhost:3001
# or: make dev-be
```

Swagger UI (non-production): `http://localhost:3001/api-docs`

### 3. Frontend

```bash
cd finance-management-fe
# create .env.local with the content shown above
npm install
npm run dev                   # http://localhost:3000
# or: make dev-fe
```

### 4. First account

Register at `http://localhost:3000/register`. Without a `RESEND_API_KEY` the verification email is not sent, and sign-in stays blocked until the address is verified. Mark it verified in the database instead:

```bash
# with the Docker database; with your own mongod, run only the part from `mongosh`
docker exec finan-dev-mongo mongosh --quiet finan --eval 'db.users.updateOne({ email: "you@example.com" }, { $set: { emailVerified: true } })'
```

Then sign in at `http://localhost:3000/login`.

---

## Docker Compose (full stack)

```bash
# from finan-app/ root
make setup   # .env from .env.example + secrets/mongo-keyfile (both skip if present)
# edit .env — set SECRET_TOKEN and other required vars

make up      # docker compose up -d (builds if needed; runs setup first)
make logs    # tail all container logs
make down    # stop everything
```

### Container summary

| Container | Image | Internal port | Host port | Memory limit |
|-----------|-------|--------------|-----------|-------------|
| `finan-mongo` | `mongo:7` | 27017 | — | 1 GB |
| `finan-mongo-init` | `mongo:7` | — | — | — (exits after init) |
| `finan-be` | `ghcr.io/.../finan-app-backend` | 3000 | **3001** | 512 MB |
| `finan-fe` | `ghcr.io/.../finan-app-frontend` | 3000 | **3000** | 256 MB |

MongoDB is capped at 256 MB WiredTiger cache (`--wiredTigerCacheSizeGB 0.25`) to prevent it consuming all RAM on a small VPS.

### MongoDB authentication

Mongo runs with `--auth` and `--keyFile /etc/mongo/keyfile`. The keyfile is what a replica set uses for internal member authentication, and it is mandatory once `--auth` is on even for a single member.

- `make setup` generates `secrets/mongo-keyfile` when absent, inside a `mongo:7` container so the file is mode 400 owned by uid 999 (`mongod`) without needing `sudo`. `secrets/` is gitignored. The compose file bind-mounts it read-only.
- `MONGO_ROOT_USER` / `MONGO_ROOT_PASSWORD` are required. Compose fails to parse without them rather than starting an unauthenticated database, which is the one failure mode worth being loud about.
- Mongo receives them as `MONGO_INITDB_ROOT_USERNAME` / `MONGO_INITDB_ROOT_PASSWORD`. The image's entrypoint drops `--auth`, `--keyFile` and `--replSet` for the one-off startup that creates this user, and skips the whole step on a non-empty `/data/db`, so an existing deployment is unaffected.
- `mongo-init` reads the same two variables from its environment rather than from its command line, so `docker inspect finan-mongo-init --format '{{.Config.Cmd}}'` holds variable names and no credential. Without them its `rs.status()` fails and `backend`'s `depends_on` never clears.
- After the replica set is ready, `mongo-init` creates the `finan-app` user with `readWrite` on `finan` and nothing else, and the backend logs in as that user. It runs again on every `up` and sets the password from `MONGO_APP_PASSWORD` each time, so changing that value and running `docker compose up -d` is the whole rotation.
- With an `.env` from before this user existed, `mongo-init` fails and the backend does not start. `docker logs finan-mongo-init` says `set MONGO_APP_PASSWORD in .env ...`. Add the line and run `make up` again: the user is created in the existing database and the data stays. An `.env` that sets `DB_URI` is not affected, and without `MONGO_APP_PASSWORD` no user is created or changed.
- The `mongo` healthcheck is a plain `db.adminCommand('ping')`, which MongoDB allows before authentication. It runs every 5 seconds while the container boots and every 60 seconds after that, because each check starts a full `mongosh`. It connects to `mongo` rather than `localhost`, so the temporary server that creates the root user on a first boot does not count as ready.

To rotate the root password, change it in MongoDB with `changeUserPassword` on the `admin`
database, update `MONGO_ROOT_PASSWORD` in the host's `.env`, then `docker compose up -d mongo`.
Confirm with `getUser(...).roles` which user actually holds root first: a user stored in the
`admin` database can still hold narrowly scoped roles, so `authSource=admin` in `DB_URI` does
not mean the application connects as root.

### Deploy over SSH

The last job in `cd.yml` logs in to the server and runs, in `/opt/finan-app`:

1. `docker compose pull backend frontend`
2. `docker compose up -d --wait --wait-timeout 120 backend`, which passes only once `/ready` answers
3. the same for the frontend, with 60 seconds. It has no health check, so this only proves the container is running
4. `docker image prune -f`

The first command that fails stops the script and fails the job. After a failed backend wait, the new backend container is still there (restarting or unhealthy), the frontend keeps running its previous version, and no image is pruned. Compose has already replaced the old backend by then, so the API stays down until you fix or roll back. Every image is also tagged with its commit, so a rollback is one line on the server:

```bash
cd /opt/finan-app
IMAGE_TAG=<full commit hash> docker compose up -d --no-deps --wait --wait-timeout 120 backend
```

Use a commit that changed `finance-management/`, since only those have a backend image. The next deploy goes back to `latest`.

The job reads four repository secrets: `DEPLOY_HOST`, `DEPLOY_PORT`, `DEPLOY_USER` and `DEPLOY_SSH_KEY`. The GHCR packages are private, so the deploy user on the server needs a `docker login ghcr.io` with a `read:packages` token.

**The deployed `/opt/finan-app/docker-compose.yml` is maintained by hand**, and CD never touches it. Merging a change to the file in this repository does not change production: make the same edit on the server, then run `docker compose up -d`. The rollback line needs the server's file to use `${IMAGE_TAG:-latest}` as this one does.

---

## Backups & server migration

`scripts/backup.sh` produces a single tarball with: a live `mongodump --archive --gzip` of the `finan` database, a **redacted** `.env`, and the current `docker-compose.yml`. The tarball lands in `./backups/` (gitignored).

```bash
# On the host finan-app is running on:
./scripts/backup.sh
# → ./backups/finan-YYYYMMDD-HHMMSSZ.tar.gz

# Or pull from a remote server to your laptop in one shot:
./scripts/backup.sh --from root@vps.example:/opt/finan-app
# Same output path, but on your laptop.
```

The script uses `mongodump`'s live archive stream, so no container downtime is needed. It logs in with the root user the mongo container was started with. In `.env`, only a short list of plain settings keeps its value (`NODE_ENV`, the public URLs, the sender addresses, `MONGO_ROOT_USER`, `IMAGE_TAG`). Every other value becomes `<redacted>`, `DB_URI` included because it holds the database password, and comments are dropped. `docker-compose.yml` is copied as it is, so keep secrets out of it.

### What's in the tarball

```
./env.redacted              ← secrets stripped, hand-fill on restore
./docker-compose.yml        ← snapshot of compose at backup time (useful for diffing)
./finan.archive.gz          ← mongodump --archive --gzip stream of the `finan` DB
```

The tarball is the only thing that needs to leave the host. Move it to encrypted storage (S3 with KMS, an encrypted external drive, your laptop's FileVault disk, etc.) — the redacted `.env` is safe, but the database dump still contains user PII and transaction history.

### Daily automated backup (systemd timer)

`scripts/mongo-backup/` holds a host script plus a systemd service and timer that dump the `finan` database every day at 03:00 WIB. It covers the database only. Use `scripts/backup.sh` when you also need the `.env` and compose file for a migration.

Each run:

- runs `mongodump --archive --gzip` inside `finan-mongo` and writes `/var/backups/finan/finan-YYYYMMDD-HHMMSSZ.archive.gz` (directory and files are root-only). With `BACKUP_AGE_RECIPIENT` set the dump goes through `age` first, only the encrypted file reaches the disk, and its name ends in `.age`
- writes to a `.partial` name and renames it only after the dump succeeded, is non-empty and passes `gzip -t`. An encrypted dump gets the same check on its way to `age`, because the server cannot read the file afterwards. A failed or empty dump exits non-zero and leaves no file behind
- deletes local dumps older than `BACKUP_RETENTION_DAYS`, but only after a good dump, so a broken run never eats the last good backups
- copies the new dump off-site with `rclone copy` when `BACKUP_RCLONE_REMOTE` is set, otherwise logs a warning that the backup exists on this host only
- posts to `BACKUP_DISCORD_WEBHOOK` when anything above fails, including a systemd timeout kill

`Persistent=true` on the timer means a run missed while the host was down fires at the next boot.

Settings live in `/etc/finan-backup.env` (template: `scripts/mongo-backup/backup.env.example`):

| Variable | Default | Purpose |
|---|---|---|
| `MONGO_CONTAINER` | `finan-mongo` | Container that runs mongod |
| `MONGO_DB` | `finan` | Database to dump |
| `MONGO_BACKUP_URI` | empty (no login) | **Required with this compose file**, because its Mongo needs a login. Connection string, e.g. `mongodb://backup:<password>@localhost:27017/?authSource=admin&directConnection=true`. No database in the path; percent-encode special characters in the password. It reaches mongodump through a config file on stdin, so it never appears in `ps` or the journal |
| `BACKUP_DIR` | `/var/backups/finan` | Where dumps land on the host |
| `BACKUP_RETENTION_DAYS` | `14` | Local dumps older than this many days are deleted |
| `BACKUP_AGE_RECIPIENT` | empty (not encrypted) | `age` public key that encrypts each dump, see [Encrypt the backups](#encrypt-the-backups). When it is set and `age` is missing or fails, the run fails and nothing is deleted. It never writes a plain dump instead |
| `BACKUP_RCLONE_REMOTE` | empty (local only) | rclone destination, e.g. `r2:finan-backups` |
| `BACKUP_DISCORD_WEBHOOK` | empty (no alert) | Discord webhook URL that receives a message on failure. Never logged |

#### Install on the server

The files are not deployed by CD. Copy them from a checkout:

```bash
# from your laptop, in the repo root
scp scripts/mongo-backup/{backup-mongo.sh,finan-backup.service,finan-backup.timer,backup.env.example} ubuntu@your-vps:/tmp/
```

```bash
# on the server
sudo install -m 755 /tmp/backup-mongo.sh /usr/local/sbin/finan-backup-mongo
sudo install -m 644 /tmp/finan-backup.service /tmp/finan-backup.timer /etc/systemd/system/
sudo install -m 600 /tmp/backup.env.example /etc/finan-backup.env   # then edit to set the webhook / remote
rm /tmp/backup-mongo.sh /tmp/finan-backup.service /tmp/finan-backup.timer /tmp/backup.env.example
sudo systemctl daemon-reload
sudo systemctl enable --now finan-backup.timer
```

The dump needs a database user. Create one that can only read for backups and put it in `MONGO_BACKUP_URI`. Open a root shell with `sudo docker exec -it finan-mongo mongosh -u <root user> --authenticationDatabase admin`, which asks for the password, then:

```js
db.getSiblingDB('admin').createUser({ user: 'backup', pwd: passwordPrompt(), roles: ['backup'] })
```

To update later, repeat the `scp` and the first two `install` lines, then `sudo systemctl daemon-reload`.

#### Encrypt the backups

A plain dump holds everything in the ledger. With an `age` public key on the server, the server can write backups but cannot read them back. The private key stays off the server.

1. On your own computer, install `age` (`brew install age` or `sudo apt-get install age`) and make the key pair:

   ```bash
   age-keygen -pq=false -o finan-backup-key.txt     # prints "Public key: age1..."
   ```

   The public key must be 62 characters long. Without `-pq=false`, newer versions of `age` make a much longer post-quantum key, which the `age` 1.1.1 of Ubuntu 24.04 cannot use, and the backup fails with `age-plugin-pq`. Leave the option out if your `age-keygen` does not know it.

2. Save the whole content of `finan-backup-key.txt` in your password manager, then delete the file. **Without this key no encrypted backup can be opened, by anyone.** Losing it means losing the backups.
3. On the server, run `sudo apt-get install -y age` and set `BACKUP_AGE_RECIPIENT=age1...` (the public key) in `/etc/finan-backup.env`.
4. Run `sudo systemctl start finan-backup.service`, check that the new file ends in `.archive.gz.age`, then do the check under [Restore an encrypted backup](#restore-an-encrypted-backup) once, so you know the saved key works.

Older plain dumps are not rewritten. The ones on the server are deleted after `BACKUP_RETENTION_DAYS`, by the first good runs that find them too old. Off-site ones go when the bucket's lifecycle rule deletes them, and stay forever without that rule. The tarball from `scripts/backup.sh` is not encrypted.

#### Run it manually and verify

```bash
sudo systemctl start finan-backup.service          # blocks until the dump finishes
systemctl status finan-backup.service --no-pager   # expect status=0/SUCCESS
journalctl -u finan-backup -n 30 --no-pager
systemctl list-timers finan-backup.timer           # NEXT should be 03:00 WIB
sudo ls -lh /var/backups/finan/
```

Reading a dump back needs the root login, which the mongo container already holds. Paste this function into the server shell first. The restore steps below use it too:

```bash
finan_restore() {
  sudo docker exec -i finan-mongo bash -c '
    p=${MONGO_INITDB_ROOT_PASSWORD//\\/\\\\}; p=${p//\"/\\\"}
    exec mongorestore --username "$MONGO_INITDB_ROOT_USERNAME" --authenticationDatabase admin \
      --config <(printf "password: \"%s\"\n" "$p") --archive --gzip "$@"' _ "$@"
}
```

Check that the newest plain dump is readable and lists the expected collections. `--dryRun` writes nothing:

```bash
F=$(sudo sh -c 'ls -t /var/backups/finan/finan-*.archive.gz | head -1')
sudo gzip -t "$F" && echo gzip ok
sudo cat "$F" | finan_restore --dryRun --verbose 2>&1 | grep 'found collection'
```

#### Restore

`--drop` replaces every `finan.*` collection with the dump's contents. Stop the backend first so nothing writes mid-restore. Define `finan_restore` from the section above, then:

```bash
F=/var/backups/finan/finan-YYYYMMDD-HHMMSSZ.archive.gz
cd /opt/finan-app && sudo docker compose stop backend
sudo cat "$F" | finan_restore --drop --nsInclude='finan.*'     # last line should say 0 document(s) failed
sudo docker compose start backend
```

Rehearsed on 27 December 2026 on a throwaway MongoDB 7.0 with a login and invented data: a dump from each script was restored, one over damaged data and one into an empty database with a different root password, and the database hash matched the original both times.

To restore an off-site copy, fetch it first with `sudo rclone copy r2:finan-backups/finan-YYYYMMDD-HHMMSSZ.archive.gz /var/backups/finan/` and use the same commands.

#### Restore an encrypted backup

Run this on the computer that has the private key, in `bash`. The key and the decrypted data are never written on the server. Save the key from your password manager as `finan-backup-key.txt` and paste the `finan_restore` function from above. The server user must be able to use `sudo` without a password prompt.

```bash
F=finan-YYYYMMDD-HHMMSSZ.archive.gz.age
ssh ubuntu@your-vps "sudo cat /var/backups/finan/$F" > "$F"     # or download it from the bucket

# Go on only when this prints "file ok". The next command lists every collection even for a damaged file:
age -d -i finan-backup-key.txt "$F" | gzip -t && echo "file ok"

# Check only, writes nothing:
age -d -i finan-backup-key.txt "$F" | ssh ubuntu@your-vps "$(declare -f finan_restore); finan_restore --dryRun --verbose" 2>&1 | grep 'found collection'

# Restore, with the backend stopped as described above:
age -d -i finan-backup-key.txt "$F" | ssh ubuntu@your-vps "$(declare -f finan_restore); finan_restore --drop --nsInclude='finan.*'"
```

Delete `finan-backup-key.txt` from the computer afterwards. A wrong key stops with `no identity matched any of the recipients` and restores nothing.

Rehearsed on 27 December 2026 with `age` 1.1.1 on Ubuntu 24.04 and two throwaway MongoDB 7 servers with logins: an encrypted dump restored into the empty one gave the same counts and database hash. A wrong key, a missing `age` and a dump cut short each failed, and no older backup was deleted.

#### Set up off-site copies to Cloudflare R2 (later)

1. In the Cloudflare dashboard, create an R2 bucket (e.g. `finan-backups`), then an R2 API token with **Object Read & Write** scoped to that bucket. Note the access key ID, the secret, and the S3 endpoint `https://<account_id>.r2.cloudflarestorage.com`.
2. On the server, install rclone and create the remote interactively, so the secret stays out of shell history:

   ```bash
   sudo apt-get install -y rclone
   sudo rclone config
   # n (new remote) → name: r2 → storage: s3 → provider: Cloudflare
   # env_auth: false → access_key_id / secret_access_key from step 1
   # region: auto → endpoint: https://<account_id>.r2.cloudflarestorage.com → accept the rest
   sudo rclone config update r2 no_check_bucket true   # a bucket-scoped token cannot create buckets
   sudo rclone ls r2:finan-backups                      # no error = credentials work
   ```

   This writes `/root/.config/rclone/rclone.conf`, which is where `finan-backup.service` points `RCLONE_CONFIG`.
3. Set `BACKUP_RCLONE_REMOTE=r2:finan-backups` in `/etc/finan-backup.env`, run `sudo systemctl start finan-backup.service`, and confirm the file shows in `sudo rclone ls r2:finan-backups`.

The script never deletes anything off-site. Add an object lifecycle rule on the bucket (e.g. delete after 90 days) to bound its size.

---

### Full migration runbook — moving to a new VPS

This is the end-to-end procedure to move finan-app from VPS A to VPS B. Plan for ~30 minutes of total downtime depending on your DNS TTL; the data window where new writes might be lost is the gap between the final backup and DNS cutover.

#### Phase A — On VPS A (the host that's currently live)

1. **Take a fresh backup just before the move:**
   ```bash
   ssh root@vpsA
   cd /opt/finan-app
   ./scripts/backup.sh
   exit
   ```
2. **Pull the tarball to your laptop:**
   ```bash
   # From your laptop
   mkdir -p ~/finan-migration
   scp root@vpsA:/opt/finan-app/backups/finan-*.tar.gz ~/finan-migration/
   ```
3. **(Optional) Stop accepting new writes** if data consistency matters more than uptime — `docker compose stop backend` on VPS A. Otherwise leave it running and accept that the few minutes of writes after the backup may be lost.

#### Phase B — On VPS B (the fresh target)

4. **Provision the VPS** with enough resources to match the [2 GB constraint](#docker-compose-full-stack) (mongo 1G + backend 512M + frontend 256M = 1.75 GB stack ceiling). Ubuntu 22.04 LTS or 24.04 LTS works.
5. **Install Docker + Compose:**
   ```bash
   curl -fsSL https://get.docker.com | sh
   # Compose is bundled with the modern docker-ce package — verify:
   docker compose version
   ```
6. **Authenticate to GHCR** so Docker can pull the private `ghcr.io/chud-lori/finan-app-*` images. Generate a GitHub PAT with `read:packages` scope at https://github.com/settings/tokens, then:
   ```bash
   echo "<your-pat>" | docker login ghcr.io -u <your-github-username> --password-stdin
   ```
7. **Clone the repo:**
   ```bash
   cd /opt                       # the deploy job expects /opt/finan-app
   git clone https://github.com/chud-lori/finan-app.git
   cd finan-app
   ```
8. **Copy the tarball over, extract it and restore `.env`:**
   ```bash
   # From your laptop
   ssh root@vpsB mkdir -p finan-migration
   scp ~/finan-migration/finan-YYYYMMDD-HHMMSSZ.tar.gz root@vpsB:finan-migration/

   # On VPS B, in /opt/finan-app
   mkdir -p /tmp/finan-restore
   tar -xzf ~/finan-migration/finan-YYYYMMDD-HHMMSSZ.tar.gz -C /tmp/finan-restore
   cp /tmp/finan-restore/env.redacted .env
   nano .env                     # hand-fill every <redacted> value
   ```
   `MONGO_ROOT_PASSWORD` and `MONGO_APP_PASSWORD` become passwords of the new database, so they can be new ones (`openssl rand -hex 24`). Delete the `DB_URI` line to connect as the `finan-app` user that `mongo-init` creates, or fill it in and create its user in step 10: database users are not part of the dump.
9. **Boot mongo only and wait until it accepts writes:**
   ```bash
   make keyfile                  # Mongo does not start without it (apt-get install make)
   docker compose up -d --wait mongo
   docker compose up mongo-init  # prints "replica set initiated"
   until docker exec finan-mongo mongosh --quiet --eval 'quit(db.hello().isWritablePrimary ? 0 : 1)'; do sleep 1; done
   ```
10. **Restore the database.** Define `finan_restore` from [Run it manually and verify](#run-it-manually-and-verify), then:
    ```bash
    finan_restore --drop --nsInclude='finan.*' < /tmp/finan-restore/finan.archive.gz
    ```
    `--drop` is destructive — it wipes existing `finan.*` collections before restoring. On a fresh VPS there's nothing to drop, but if you're re-running the restore for any reason, double-check you're on the right host.

    If `DB_URI` names its own user, create it now in the same kind of root shell as in [Install on the server](#install-on-the-server):
    ```js
    db.getSiblingDB('admin').createUser({ user: '<user>', pwd: passwordPrompt(), roles: [{ role: 'readWrite', db: 'finan' }] })
    ```
11. **Bring up the rest of the stack:**
    ```bash
    docker compose up -d
    ```
12. **Smoke test locally on the VPS** (before touching DNS):
    ```bash
    curl -s http://localhost:3001/ready -w '\n%{http_code}\n'   # backend and its database
    curl -s http://localhost:3000/ -o /dev/null -w '%{http_code}\n'  # frontend
    docker compose ps                                          # all services healthy
    docker compose logs --tail 50 backend                      # no errors
    ```

#### Phase C — DNS cutover

13. **Update DNS A-record(s)** at your registrar / Cloudflare to point `finance.lori.my.id` to VPS B's IP. If you use Cloudflare's proxy (orange cloud), the change propagates in seconds. If using raw DNS, propagation depends on your TTL — set TTL to 60s a day before the move to shorten the window.
14. **Verify from outside the VPS:**
    ```bash
    # From your laptop
    curl -s https://finance.lori.my.id/api/auth/login \
      -H 'Content-Type: application/json' \
      -d '{"identifier":"nobody","password":"wrong"}'
    # → {"status":0,"message":"Invalid credentials"} from the NEW server
    ```
    Confirm the response includes a recently-added user's name by logging in as yourself.
15. **Watch Sentry** for ~30 minutes for any new error spikes — `@sentry/node` will tag events with the new server's hostname so you can tell old vs new.

#### Phase D — Decommission VPS A

16. Once VPS B has been serving traffic cleanly for 24 hours **and** you have a second backup on your laptop, stop services on VPS A: `docker compose down` then `docker volume rm finan-app_mongo_data` if you want to wipe the data. Keep the VPS itself for another week as an emergency rollback before destroying it.

### Things the migration **doesn't** handle automatically

- **Frontend env-var changes**: `NEXT_PUBLIC_API_URL` is baked into the frontend image at GitHub Actions build time (see `build-args` in `cd.yml`). If the new VPS uses a *different* domain, update the GitHub Actions variable `NEXT_PUBLIC_API_URL` and push any small change to `finance-management-fe/` to trigger a frontend rebuild. Same-domain migrations don't need this.
- **Cloudflare WAF rules**: per-zone, follow the domain — no action needed.
- **TLS certificates**: terminated at Cloudflare, also follows the domain.
- **GHCR rate limits**: anonymous pulls are limited; the `docker login` in step 6 raises your quota.
- **Deploy target**: point the `DEPLOY_HOST`, `DEPLOY_PORT`, `DEPLOY_USER` and `DEPLOY_SSH_KEY` repository secrets at the new server, or the next merge deploys to the old one.

---

## Testing

### Backend (Mocha + Chai)

```bash
cd finance-management

bun run test            # all suites (mocha runs via `bun --bun x mocha` under the hood)
bun run test:file test/auth.integration.test.js   # one file
```

| File | What it covers |
|------|---------------|
| `app.integration.test.js` | CORS, security headers, 404 handling, Swagger availability |
| `auth.integration.test.js` | Register, login, JWT, duplicate prevention |
| `transaction.integration.test.js` | CRUD, balance updates, categories, CSV import, analytics |
| `csvImport.integration.test.js` | Import type words, rows already in the ledger, batches saved with their balance change on a replica set |
| `csvColumns.integration.test.js` | Bank files with picked columns: made-up samples where the preview must equal the saved rows, questions, refused rows, the `columns` field, limits |
| `csvBankFiles.integration.test.js` | Harder bank files: broken quotes, other alphabets, currency text, dates without a year, footers, how long reading may take |
| `requestLimits.integration.test.js` | Field, password, connector registration and CSV upload limits, text cleaning on edit and import, `no-store` on `/api` |
| `patchTransaction.integration.test.js` | Edits: balance difference, both months refreshed, category change, parallel edits with and without a replica set |
| `seasonalTip.integration.test.js` | The seasonal tip needs a rise in the user's own history or the `seasonalTips` preference |
| `yearlyTotals.integration.test.js` | Yearly totals on each entry's own clock, suggestions from the last 180 days |
| `indexes.test.js` | No schema declares an index that another one already covers |
| `dropDuplicateIndexes.test.js` | Old duplicate indexes are dropped once, and only when the covering index exists |
| `twoDecimalFigures.integration.test.js` | Snapshots, assistant tools, analytics, recaps and group budgets keep cents, and whole amounts stay whole |
| `ledgerEntries.integration.test.js` | Manual Other group kept, stable paging and its index, refused entries create no category, midnight suggestions |
| `csvAmountParsing.integration.test.js` | CSV amount separators: decimal vs thousands, rejected values |
| `errorReporting.integration.test.js` | A failed request is logged, reported once and answered with a generic 500; unreadable values get a 400; reports are flushed on shutdown |
| `requestErrors.integration.test.js` | Input types on the token, authorize, category and group budget routes, text length limits, and the generic 500 for an unhandled error |
| `goal.integration.test.js` | Goal creation, savings calculations, multi-goal |
| `pastDescriptions.integration.test.js` | Past descriptions for the add form: usual category, type split, read and send caps, per-user isolation |
| `comingBackNudge.integration.test.js` | Who sees the coming-back nudge, its wording, and that an entry removes it |
| `entryCategory.test.js` | Word lists for categories, and what the AI step may send and accept |
| `aiCategory.integration.test.js` | Category for a new entry: works without AI, consent, daily limits, failures leave it empty |
| `ai.question.test.js` | What a question sends, and which filters from the AI are accepted, corrected or refused |
| `ai.integration.test.js` | Questions end to end: consent, totals, savings kept apart, comparisons, daily limits, per-user isolation |
| `end-to-end.test.js` | Full user journey, multi-user data isolation, error recovery |
| `sessions.integration.test.js` | Logout, password change and log out everywhere end sessions; listing and revoking stay inside one user |
| `categoryRules.integration.test.js` | A category in use cannot be deleted; group totals for a month |
| `insightDismissal.integration.test.js` | Insight dismissal: typed record, expiry windows, per-user isolation, undo, pace suppression in `/explain` |

The table names the main suites; `test/` holds the rest, one file per feature. Tests run against `mongodb-memory-server` — no real DB connection required. Rate limiting is disabled in `NODE_ENV=test`.

### Frontend (Vitest unit + Playwright E2E)

Pure frontend logic (no DOM) is unit-tested with Vitest — colocated `*.test.js`
next to the module. Config: `vitest.config.mjs` (node env, `@/` alias mirrors
jsconfig). CI runs `npm run test` on any `finance-management-fe/**` change.

```bash
cd finance-management-fe

npm run test              # Vitest unit tests (run once)
npm run test:watch        # Vitest watch mode

npm run test:e2e          # requires running app on localhost:3000
npm run test:e2e:ui       # Playwright UI mode
                          # with CI=1, tests tagged @timing are left out

# Authenticated tests
TEST_EMAIL=you@example.com TEST_PASSWORD=yourpass npm run test:e2e

# Against a remote environment
PLAYWRIGHT_BASE_URL=https://your-domain.com npm run test:e2e
```

| File | What it covers |
|------|---------------|
| `lib/spendingCalendar.test.js` | Spending-calendar day bucketing (per-transaction timezone), month-boundary fetch window across east/west zones, weekday alignment for both `weekStartsOn` values, savings-group exclusion and its failure path, intensity scaling |
| `lib/csvPreview.test.js` | The import preview finds the header under the title block our own export writes |
| `lib/nudgeDismissals.test.js` | A hidden nudge returns next month, and two users of one browser do not share it |
| `lib/insightFeed.test.js` | Insight ranking by money at stake vs severity, the materiality floor, the no-pace rule for lumpy categories, currency-led change formatting, and dedupe against both Spending Alerts payload shapes |
| `edit-project.spec.js` | One entry's project on the dashboard's edit form: add, change, clear, a failure on either half of the save, a lost reply, a move on another device, a failed project load, and the row's width |
| `project-transactions.spec.js` | A project's entries: paging after a removal, refreshed totals, and Retry after a failed load or removal |
| `public-pages.spec.js` | Landing, auth pages, legal pages, auth guard redirects, each on desktop and mobile |
| `content-policy.spec.js` | Every page, the login button's frame, and the year in review with its image and video, with no violation of either content policy |
| `sign-out.spec.js` | Every way out forgets the person; a log out that failed says so and stays |
| `password-confirm.spec.js` | The password asked for before Google is connected and before an account is deleted; answers every API call itself |
| `verify-email.spec.js` | Opening the link confirms nothing until the button is pressed |
| `auth-flow.spec.js` | Login, dashboard, add transaction, analytics, logout-all (skipped without credentials) |
| `one-line-entry.spec.js` | The one-line field on the add form: filling, marks, unclear amounts, category lookup, saving only with the button; answers every API call itself |
| `faster-add.spec.js` | Past entries on the add form (mouse, keyboard, phone layout, category rules) and the currency picker before the first entry; answers every API call itself |
| `ask-money.spec.js` | Finan AI: off at first, the switch in Settings, asking and correcting a question, comparisons, limits and failures; hidden on a server without it |
| `csv-columns.spec.js` | The column picker for an unknown bank file: choices, preview, several files, phone and desktop layouts |
| `lib/entryLine.test.js` | Reading a one-line entry in English and Indonesian, what it refuses to guess, and the read-back sentence |

### Type checking (opt-in, per file)

The codebase is being converted to TypeScript gradually, one domain at a time.
`services/ml/`, `services/ai/` and `dtos/` in `finance-management/` are fully
`.ts`. A file not yet converted can carry `// @ts-check` and JSDoc types instead,
and `tsc` checks only the files on the roster:

```bash
cd finance-management     && bun run typecheck
cd finance-management-fe  && npm run typecheck
```

`checkJs` is **off** in both `tsconfig.typecheck.json` files. A `.js` file is
checked only when it both carries `// @ts-check` and appears in that config's
`files` roster, so adding one is a deliberate two-line change and an unannotated
file can never start failing the build by accident. A `.ts` file is checked by
virtue of being on the roster.

**Converting a file is a translation, not a rename.** JSDoc type annotations are
ignored in a `.ts` file; TypeScript reads them only in `.js`. Renaming a fully
annotated file therefore makes every type vanish and floods `tsc` with
`TS7006: implicitly has an 'any' type`. Each annotation has to be rewritten as
real TS syntax, which is cheaper than typing from scratch only because the types
are already decided.

Conversion rules, settled while converting `services/ml`:

- Drop `// @ts-check`. It is a `.js`-only directive.
- Use `export const` per declaration, never `module.exports =` and never
  `export =`. This package has no `type` field, so it is CommonJS, and both
  `tsc` and Bun emit `exports.x`. Extensionless `require()` from the remaining
  `.js` consumers keeps working with no call-site change, including directory
  resolution of `require('../services/ml')` to `index.ts`.
- Promote a JSDoc `@typedef` to an `interface`, exported only when a caller
  names or builds that shape.
- **Declare class properties with `declare`.** TypeScript requires a property
  declaration for every `this.x = ...` in a class, but that declaration is not
  inert here. The package has no `tsconfig.json`, Bun transpiles `.ts` directly,
  and at `target: es2022` a declared-but-uninitialised field is emitted as a real
  ES2022 class field. A class that assigns conditionally, as `BaseResponseDTO`
  does with `if (data !== null) this.data = data`, then silently gains that key
  as an own property set to `undefined`, changing `Object.keys()` and `in` on
  every object it builds. For the DTOs that would have altered the shape of every
  API response. `declare` emits nothing and is exempt from
  `strictPropertyInitialization`, so it is the default for any converted class.
- Keep a field typed `any` where the `.js` had it that way. Narrowing an
  unvalidated JSON body to a concrete type is a claim the code cannot back, and
  it turns the DTO's own `typeof` guards into dead code.
- Bun runs `.ts` natively, in dev and in `oven/bun:1-alpine`, so no build step
  was added. Mocha is the one exception: plain `bun x mocha` cannot resolve a
  `.ts` module and dies with `MODULE_NOT_FOUND`, so every `test*` script in
  `finance-management/package.json` uses `bun --bun x mocha`.
- Prove a conversion is behaviour-neutral rather than asserting it. Extract the
  pre-change file with `git show HEAD:<path>` into a scratch tree that mirrors
  the directory depth so its relative requires still resolve, feed both versions
  the same inputs, and compare. Then perturb a constant in a copy and confirm
  the harness reports mismatches: a differential that reports zero without a
  passing negative control proves nothing.

To run a single mocha file, use `bun run test:file test/<file>`. It passes
`--no-config` because the
`spec` glob in `.mocharc.json` is merged with positional arguments rather than
overridden by them, so naming one test file otherwise runs the whole suite.

CI runs both commands, so a roster file that stops type-checking fails the build.

Two traps when adding a file to a roster. Verify with the project config, not an
ad-hoc `tsc` command: the flag form carries no `paths`, so a frontend file
importing through `@/*` reports a spurious `TS2307`. And a scratch config used to
test a slice must keep `checkJs: false`, because `true` drags transitive imports
into checking and reports errors that belong to no slice.

Currently opted in:

| File | Why it earns the types |
|------|------------------------|
| `finance-management-fe/lib/api.js` | Every request shape the frontend sends. `ApiResponse` matches `BaseResponseDTO`, and `TransactionQuery` names the query object `getTransactions` accepts |
| `finance-management-fe/playwright.config.js` | Already carried `// @ts-check` before this convention existed |
| `finance-management/dtos/*.ts` | The request-validation and response-shaping boundary, every file |
| `finance-management/services/ml/*.ts` | Every module. Pure arithmetic with no Mongoose in reach, where a wrong type is a silently wrong number on the dashboard rather than a crash |
| `finance-management/services/ai/*.ts` | Every module. What is sent to the AI and what is accepted back |
| `finance-management/helpers/` | `validTz`, `toCents`, `unsubscribeToken`, `merchantKey`, `materiality`, `spendingVolatility`, `financialHealth`, `snapshot`, `resolveBudget`, `savingsCategories`, `insightDismissals`, `seedDefaultCategories`, `csvColumns`, `csvReader`, `categoryClassifier`, `cache`, `seasonalRadar`, `oauth`, `zakat`, `validator`, `windfall`, `logger` |
| `finance-management-fe/lib/` | The pure decision modules: `addPrefill`, `analyticsFilters`, `askAnswer`, `backupReminder`, `categoryEntries`, `categorySpendRow`, `csvPreview`, `dailyAllowance`, `entryLine`, `goals`, `habitTitle`, `inTime`, `insightFeed`, `moneyFlow`, `monthTurn`, `nudgeDismissals`, `pickerPlacement`, `pieData`, `plannerPrefill`, `projects`, `publicPaths`, `rangePresets`, `recapSeason`, `ruleSplit`, `savingsCategories`, `spendingCalendar`, `spendingGroups`, `windfallSplit`; signing out and error reports: `clearSession`, `redactEvent`, `reportError`, `sentryBrowser`; plus the year in review: `recap/` and `recapFiles`, `recapFonts`, `recapSound`, `recapVideo` |

`services/ml/types.d.ts` holds the shapes those modules pass between each other
(`MlTransaction`, `DailyTotal`, `SeasonalContext`, `RecurringEntry`). It is
type-only, so nothing requires it at runtime, and its snake_case keys are the
response contract the controllers and frontend read. `MlTransaction.category`
and `.date` are **required** there because `category` and `time` are
`required: true` on the Transaction schema.

Two deliberate limits:

- **The config is named `tsconfig.typecheck.json`, not `tsconfig.json`.** A file
  called `tsconfig.json` makes Next.js treat the app as a TypeScript project and
  rewrite it on the next build
- **Only the annotated file is checked, not its callers.** A wrong argument
  passed from a component to `api.js` is still not caught. Call-site checking
  needs those components opted in too

Mongoose is the weak spot: `Model.statics` does not survive into the inferred
type, so `dtos/insightDismissal.dto.ts` casts the model once to read the
constants off it. Aggregation pipelines return `any[]` for the same reason.

---

## API reference

JSON responses under `/api` use `{ status: 1|0, message: string, data: any }`. An error has no `data` and can carry the details in `error`. Category, group budget and some recommendation replies leave out `message` on success. The session check answers 401 or 403 with only `message`. A failed field check on register, sign-in or a new transaction is a 422 with `errors`. Swagger UI at `/api-docs` when `NODE_ENV !== production`.

### Auth

| Method | Path | Rate limit | Auth | Description |
|--------|------|-----------|------|-------------|
| POST | `/api/auth/register` | 10/min per IP | — | Create account; returns user + balance |
| POST | `/api/auth/login` | 10/min per IP, plus 5 failures/15 min per identifier | — | Credentials login — sets HttpOnly session cookie |
| GET | `/api/auth/check` | — | ✓ | Verify session validity; returns current user |
| POST | `/api/auth/google/verify` | 20/min per IP | — | Verify Google `id_token` — sets HttpOnly session cookie. Also takes `password`, needed once to connect Google to an account that already has one: 409 `LINK_PASSWORD_REQUIRED` without it, 401 `LINK_PASSWORD_INCORRECT` when wrong, 429 after 5 failures |
| POST | `/api/auth/logout` | — | ✓ | Delete current session + clear cookie |
| POST | `/api/auth/logout-all` | 5/min per user | ✓ | Delete all sessions + clear cookie |
| GET | `/api/auth/sessions` | — | ✓ | List all active sessions with device info |
| DELETE | `/api/auth/sessions/:id` | — | ✓ | Revoke a specific session (cannot revoke current) |
| GET | `/api/auth/connectors` | — | ✓ | Authorised connectors: one row per client holding a live token (`id`, `name`, `scopes`, `authorisedAt`, `lastUsedAt`). Never returns token values or hashes |
| DELETE | `/api/auth/connectors/:clientId` | 20/min per user | ✓ | Revoke every access and refresh token for that client. 404 when the caller holds none, including another user's client |
| PATCH | `/api/auth/password` | 5/min per user | ✓ | Change password (deletes all sessions). 400 when a password is missing or is not text |
| GET | `/api/auth/verify-email/:token` | 20/min per IP | — | Confirm an address with the emailed token. 400 when it is wrong or expired |
| POST | `/api/auth/resend-verification` | 5/min per IP | — | Send a new verification email; body: `{ email }`. The reply is the same whether or not the account exists |
| DELETE | `/api/auth/account` | 3/min | ✓ | Body: `{ currentPassword }`, required when the account has a password; missing or wrong answers 400 and deletes nothing. Delete account and **every** user-scoped document: transactions, categories, goals, allocations, projects, budgets, group budgets, preferences, snapshots, ML insights, insight dismissals, net worth and its history, email reports, AI usage, connector codes and tokens, password-reset and email-verification tokens, balance and sessions. Any new user-scoped collection must be added to `userScopedModels` in `deleteAccount`, or the "all data deleted" response becomes a false claim |
| POST | `/api/auth/forgot-password` | 5/min per IP | — | Send password reset email (always returns 200) |
| POST | `/api/auth/reset-password` | 10/min per IP | — | Validate token + set new password (deletes all sessions) |

### MCP connector (remote MCP server + OAuth 2.1)

Finan is a Claude/ChatGPT **custom connector**: an MCP server at `/mcp` plus the OAuth 2.1 authorization server that protects it. Both live inside the existing backend — the tools are thin readers over the same models the app uses, so a separate service would only duplicate the model layer.

**It is served from a path, not a subdomain.** nginx already routes `/api` to the backend on `finance.lori.my.id`; `/mcp`, `/oauth/` and `/.well-known/oauth-` join it. The deciding reason is the session cookie: the consent screen at `/oauth/authorize` has to read it to know who is approving, and it is scoped to that exact host. A `mcp.` subdomain would mean widening the cookie to `.lori.my.id` — handing it to every other app on a shared VPS.

```nginx
location /mcp                { proxy_pass http://backend; }
location /oauth/             { proxy_pass http://backend; }
location /.well-known/oauth- { proxy_pass http://backend; }
```

`PUBLIC_URL` is the origin those are reached at. It becomes the OAuth issuer and the MCP resource identifier (`<PUBLIC_URL>/mcp`), and both are written into every token — **changing it invalidates every connector already authorised.**

**Discovery.** RFC 9728 inserts the resource path into the well-known URL, so a client after `https://host/mcp` fetches `/.well-known/oauth-protected-resource/mcp`. Clients differ on whether they also try the bare path, so `app.js` serves the same document at both. The authorization-server metadata needs no such treatment because the issuer is the bare origin. A request to `/mcp` without a token gets a 401 whose `WWW-Authenticate` header names the metadata URL — that header is the entire bootstrap, not decoration.

**What is stored, and how.**

| Model | Holds | Notes |
|---|---|---|
| `OAuthClient` | registered clients | **Not** user-scoped — one record serves every user who authorises it. A dynamically registered client carries `expiresAt` (TTL index): 30 days after registration, moved to 30 days past the refresh token's end each time tokens are issued, so a client with a live refresh token is never removed. Records without the field, manual or from before it existed, stay |
| `OAuthGrant` | pending authorization codes | hash only, 60s TTL, `usedAt` marks spend |
| `OAuthToken` | access + refresh tokens | hash only, `resource` is the audience, TTL index. `authorisedAt` is carried across refresh rotation; `lastUsedAt` is stamped by `mcpAuth` on both halves of the pair, at most once per 5 minutes |

Tokens are opaque random values stored as SHA-256 hashes, matching `Session` / `PasswordReset` / `EmailVerification` — not JWTs. `OAuthGrant` and `OAuthToken` are in `userScopedModels`; `OAuthClient` deliberately is not.

**The security properties that are not obvious from the code:**

- **PKCE is S256-only.** OAuth 2.1 drops `plain`, and accepting it would make the challenge worthless against an intercepted code.
- **Loopback redirect URIs ignore the port** (RFC 8252 §7.3). A native client registers `http://127.0.0.1:0/cb` and listens on whatever port the OS hands it; scheme, host and path must still match exactly, and a non-loopback URI gets no latitude at all.
- **An unregistered `redirect_uri` is never redirected to.** A bad `client_id` or `redirect_uri` renders an error page instead — redirecting an unverified URI is exactly how open-redirect phishing starts. A signed-out user goes to the sign-in page, and an approval form that is expired or fails its check also gets an error page. The other errors redirect, per spec.
- **A replayed authorization code burns every token minted from it.** A second use means the first exchange may have been intercepted, so the whole grant is revoked rather than merely refused.
- **Refresh tokens rotate.** The presented token is revoked before the replacement is issued, so a stolen copy is good for one use at most.
- **The consent form carries an HMAC bound to the session, client and PKCE challenge.** In production the session cookie is `SameSite=none`, so a cross-site form could otherwise POST an approval using the victim's cookie. `helpers/oauth.ts#consentToken` closes that.
- **`express.urlencoded` is mounted on the `/oauth` router only.** The app is JSON-only on purpose (see Input sanitization), but the token endpoint is form-encoded by specification and the consent screen is a real HTML form. Scoping the parser to one router keeps the global guarantee intact.
- **No JSON-RPC batching.** Arrays are rejected outright. The protocol version this server advertises removed batching, and accepting it let one request inside the 100kb body limit fan out into hundreds of full-ledger exports — measured at ~80MB of response and 171MB of heap from 100 batched calls, while counting as a single hit against the rate limiter.
- **Access and refresh tokens share a `pairId`.** Revoking either takes the other with it (RFC 7009 §2.1), so a disconnect is immediate rather than leaving the access token alive for its remaining hour.
- **Reusing a rotated refresh token burns the family.** Presenting an already-rotated token means a copy leaked, so every live token for that user and client is revoked — whoever rotated first does not get to keep the account.
- **Each connector is listed and revocable on its own.** `/settings` lists clients from `OAuthToken`, not `Session`, so a connector shows up even though it never had a browser session. Revoking one also deletes its unspent authorization codes, or a code minted seconds earlier could still be exchanged for a fresh pair.
- **Account recovery cuts connectors.** `changePassword`, `logoutAllDevices` and `resetPassword` all revoke `OAuthToken` alongside `Session`. Without that, a compromised account stays readable through a connector for as long as the thief keeps refreshing.
- **Authentication precedes every error redirect.** A registered https `redirect_uri` plus a deliberately bad parameter would otherwise make `/oauth/authorize` an open redirector needing no cookie at all — the classic error-redirect phishing vector.
- **The consent HMAC binds every field the grant is built from** — session, client, challenge, scope, `redirect_uri` and `resource`. Binding a subset let a valid token be replayed with a wider scope or a different registered redirect.
- **Client lookups reject non-string ids.** `/oauth` sits under the global JSON parser, so `{"client_id":{"$regex":"^ab"}}` would otherwise turn the token endpoint into a client enumerator.
- **A spent code only burns tokens for the client it was issued to.** Otherwise anyone holding a used code could revoke a stranger's live connector.
- **Audience binding.** `resolveAccessToken` rejects a token whose `resource` is not this server's, which is what stops a token issued elsewhere being replayed here.

**Transport.** `controllers/mcp.js` implements Streamable HTTP as plain JSON-RPC over POST. This server only ever answers requests — it opens no SSE stream and sends nothing unprompted — and the transport spec allows a JSON response in that case, so there is no dependency on the MCP SDK. `GET /mcp` returns 405. Notifications (no `id`) get 202 with no body.

**Tools** live in `services/mcp/tools.js`, all `finan:read`, the only scope there is. `finan:write` was offered once and no tool used it. A client that still asks for it is asked to approve read access, and tokens that hold it keep the read access they have and lose the name at the next refresh:

| Tool | Returns |
|---|---|
| `get_monthly_summary` | income, spend, savings rate, tx count for N recent months |
| `get_spending_by_category` | one month ranked by amount, with shares |
| `get_net_worth` | assets, liabilities, per-holding breakdown |
| `get_goals` | target, saved, progress |
| `list_transactions` | individual rows, newest first (a screenful) |
| `get_ledger_range` | total count, first/last date, how many export pages it will take |
| `export_transactions` | the whole ledger for analysis, oldest first, cursor-paged |

`export_transactions` is the one to reach for when a model should analyse the whole history rather than glance at it: 1000 rows a call unless `limit` asks for another number, 2000 at most, ordered oldest-first so appended pages read as one series, with a `next_cursor` to walk the rest. **The cursor is the last row's time and id, not a numeric offset**: an offset skips or repeats rows when the ledger changes mid-walk, and a time alone skips rows that share it. `get_ledger_range` exists so a caller can size the job before starting it.

Everything a tool returns travels to the model provider, so **`list_transactions` and `export_transactions` withhold `description` unless `include_descriptions: true` is passed.** Amounts and categories are aggregate-ish; free-text descriptions carry merchant names, people and places. Spend figures exclude savings-group outflow via `getSavingsCategoryNames`, so a tool cannot disagree with the app.

`mcpAuth` also sets `req.user = { id }` — `limiter.byUser()` keys on it, and without that every MCP caller would share one bucket keyed on the provider's egress IP.

**Connecting from Claude:** Settings → Connectors → Add custom connector → `https://finance.lori.my.id/mcp`. Claude registers itself through `/oauth/register`, opens the consent screen, and the tools appear once approved.

### MCP connector & OAuth

| Method | Path | Rate limit | Auth | Description |
|---|---|---|---|---|
| GET | `/.well-known/oauth-protected-resource` | — | — | RFC 9728 metadata. Also served at `/mcp` suffixed, because RFC 9728 inserts the resource path |
| GET | `/.well-known/oauth-authorization-server` | — | — | RFC 8414 metadata. The backend serves the same document at `/.well-known/openid-configuration`, which some clients try first |
| GET | `/oauth/authorize` | 20/min per IP | session cookie | Consent screen. Logged out → `FE_URL/login?next=…`. An unregistered `redirect_uri` renders an error rather than redirecting |
| POST | `/oauth/authorize` | 20/min per IP | session cookie | Approval. Requires the HMAC `consent_token` from the page; mints a 60s single-use code |
| POST | `/oauth/token` | 30/min per IP | client credentials | `authorization_code` (S256 PKCE verified, code single-use) and `refresh_token` (rotating). A `code`, `code_verifier` or `refresh_token` that is not a string gets 400 `invalid_request` |
| POST | `/oauth/register` | 5/min per IP | — | RFC 7591 dynamic registration. Redirect URIs must be https, or localhost for development; at most 10, of 2,000 characters each |
| POST | `/oauth/revoke` | 20/min per IP | — | Revokes one token. Always 200, so it cannot be used to probe which tokens exist |
| POST | `/mcp` | 120/min per user, plus 240/min per IP | Bearer | JSON-RPC 2.0: `initialize`, `ping`, `tools/list`, `tools/call`. Notifications get 202 |
| GET | `/mcp` | 240/min per IP | Bearer | 405 — no SSE stream is opened |

### Monthly email report

An hourly sweeper (`services/monthlyReport.js`, started in `app.js`) asks whether any opted-in user has no `EmailReport` record for last month. It never checks the clock: the answer flips when the month rolls over, so a restart or a deploy at the wrong moment costs nothing and the next pass picks it up. That also gives backfill — a month missed entirely while the app was down still sends when it comes back.

`EmailReport` is unique on `(user, yearMonth)` and carries **no TTL index**, unlike the token models — it is the idempotency key and must outlive the month. Send happens before the record is written: a duplicate email is recoverable, a silently missing month is not.

Only verified addresses are mailed, and reports send from `REPORT_FROM_EMAIL` (falling back to `FROM_EMAIL`) so that a spam complaint cannot degrade password-reset deliverability. Spend excludes savings-group outflow via `getSavingsCategoryNames`, so the emailed figure cannot disagree with the app.

**What the report contains.** The email is assembled entirely from documents already on disk, no ledger scan, so the per-user cost stays flat as history grows. `buildReportPayload` reads the target `Snapshot`, the prior month's `Snapshot`, both `NetWorthSnapshot` readings and `User.streakDays`/`longestStreak`, then composes five blocks:

| Block | Built by | Source |
|---|---|---|
| Headline + comparison chip | `buildHeadline`, `buildBadge` | current vs prior `Snapshot` |
| Money in / money out cards, savings rate | `buildMoneyCards`, `buildSummaryLines` | `Snapshot` + `getSavingsCategoryNames` |
| Where it went (top 5 + rolled-up tail, bars) | `buildCategories` | `Snapshot.byCategory` |
| Versus the month before | `buildComparison` | prior `Snapshot`, via `recap.ts#topMover` |
| The month at a glance | `buildGlance` | `Snapshot.txCount`, `NetWorthSnapshot`, streak |

`buildComparison` and `buildBadge` reuse `helpers/materiality.ts` and `services/ml/recap.ts#topMover`, so a change the app calls immaterial is not one the email calls a trend. Currency always leads and a percentage only ever trails it, per the insight rules. `buildGlance` omits a tile it has no reading for rather than printing a zero, so a user with no net-worth entries simply does not see that tile.

**Subject lines** front-load the figure, because a phone client truncates around 30-35 characters: `You kept IDR 3.015.100 in August`, `You overspent by IDR 3.000.000 in August`, `Nothing recorded in August`. `subjectMonthOf` drops the year when the report month falls in the current year and keeps it otherwise, so a backfilled month is never ambiguous. The rest of the preview line is the template's hidden preheader.

`buildCategories` filters savings-group categories out of the breakdown, keeping the bars an exact decomposition of the "money out" figure above them.

A month with no activity gets `nothingRecordedEmail`, which is a re-activation mail rather than a stub: `buildBlankPayload` reads the newest earlier `Snapshot` and, when that month has entries, shows what it looked like, so the ask is anchored to their own history instead of a generic pitch. Below that it names the four things a month of entries turns on (category ranking, recurring-charge detection, per-category anomaly baselines, savings-rate and net-worth trends) and ends on a single action.

Templates live in `helpers/emailTemplates/monthlyReport.js`; `helpers/mailer.js` only transports. Manual trigger:

```bash
docker exec finan-be bun scripts/sendMonthlyReport.js --dry
docker exec finan-be bun scripts/sendMonthlyReport.js --force --user=<id>
docker exec finan-be bun scripts/sendMonthlyReport.js --to=you@example.com --force --as-of=2026-10-01
```

`--to` sends elsewhere and deliberately writes **no** record, so a test cannot consume the real month.

### Year in review email

Sent by hand only, once a year. Nothing schedules it.

```bash
docker exec finan-be bun scripts/sendYearRecapEmail.js                       # count, send nothing
docker exec finan-be bun scripts/sendYearRecapEmail.js --to=you@example.com  # one test with invented figures
docker exec finan-be bun scripts/sendYearRecapEmail.js --send                # send for real
```

`services/recapEmail.js` picks verified users who have a story to play (3 complete months, the same default year as the endpoint) and have not turned off `Preference.announcementEmails`. The email carries no amounts. Each send writes an `EmailReport` with the key `recap-YYYY`, so running it again reaches only people who were missed, and one sent in December is not sent again in January. It pauses between emails and stops after three refusals in a row, which is what a used-up daily limit looks like.

### Transactions

| Method | Path | Rate limit | Auth | Description |
|--------|------|-----------|------|-------------|
| POST | `/api/transaction` | 30/min | ✓ | Add transaction; body: `{ description, amount, category, type, time, transaction_timezone, currency? }` |
| GET | `/api/transaction/:type?` | 60/min | ✓ | List transactions; `:type` is `income` or `expense`, anything else is a 404, and without it both are listed. Query: `?month=YYYY-MM&category=X&search=X&page=N&limit=N&tz=IANA` (`limit` defaults to 20, at most 100). A `type` in the query is ignored. `scope=all` widens the list to every month while the monthly totals still describe `month`; the dashboard sends it with a search. `sortBy=time\|amount\|description` with `order=asc\|desc`; equal values are ordered by id, so paging lists every entry once |
| PATCH | `/api/transaction/:id` | 30/min | ✓ | Update `description`, `category`, `amount` and/or `time` (at least one required; optional `transaction_timezone` alongside `time`). An `amount` change adjusts Balance by the signed difference inside the same atomic transaction, measured from the values the update itself replaced, so overlapping edits stay correct; a `time` change can move the row to another month, so both the old and new month's snapshot and ML-insight cache are refreshed. `type` and `currency` are immutable — delete and re-add instead |
| DELETE | `/api/transaction/:id` | 20/min | ✓ | Delete transaction; balance updated atomically |
| GET | `/api/transaction/analytics` | 60/min | ✓ | Monthly/yearly analytics; query: `?year=YYYY&month=M`. Each category row carries its `group`. `yearly[]` is summed in the database, each entry in the year of its own timezone |
| GET | `/api/transaction/merchants` | 60/min | ✓ | Top merchants for a period; query: `?year=YYYY&month=M&limit=N&tz=` (`month` omitted = whole year, `limit` defaults to 12 and is clamped to 50). Returns `{ merchants[], oneOff, total, merchantCount, year, month, limit }`. Merchants are grouped on read by the shared `merchantKey()`, savings-group outflow is excluded, and single-transaction merchants are collapsed into `oneOff` — see Merchant analytics |
| GET | `/api/transaction/anomalies` | 60/min | ✓ | Rule-based check of this month's entries; query: `?tz=IANA`. Flags the first entry in a category, and an amount several times the category's average of the last three months. How many times depends on how much the category usually varies, and is higher in a month the user usually spends more. Savings categories are left out |
| GET | `/api/transaction/explain` | 60/min | ✓ | Top-5 category breakdown with `pct`, `delta` over two complete windows + its `windowKind`/`windowTotal`/`baseline`/`baselineMonths`, `lumpy`, and `volatility`/`cv` (fixed/semi/flexible/unknown) per category, plus `volatilityBreakdown.categories` (names per class) and `rolling` window totals — see Category volatility section |
| GET | `/api/transaction/recurring` | 60/min | ✓ | Detected subscriptions/bills: `recurring[]` (merchant, cadence, typicalAmount, monthlyEquivalent, nextDue, priceHistory, confidence), `monthlyTotal`, `count`, and `alerts[]` (missing bill / price jump). Only groups clearing the category-blocklist + amount-stability (CV ≤ 0.12, or ≤ 0.35 for flagged utility categories) + monthly-or-longer-precise-cadence gate appear here or raise alerts. Stable sub-monthly repeats come back separately in `frequent[]` / `frequentMonthlyTotal` (merchant, cadence, `intervalDays`, typicalAmount, monthlyEquivalent, occurrences) — no due dates, never alerted. 13-month window; yearly cadences not detected |
| GET | `/api/transaction/recap` | 30/min | ✓ | Money Recap, shown in the dashboard's month-turn slot (first 7 days of a month), rule-based, fully in-process monthly "wrapped". Query: `?month=YYYY-MM` (defaults to the most recent complete month). Returns `{ available, month, monthLabel, materialityFloor, narrative[], tiles[] }` stitched from the monthly Snapshot (this month vs prior), Financial Health score, streak, net-worth delta and top category mover. `available:false` with a `reason` until there is ≥1 full prior month. Narrative lines are currency-free; raw amounts ride only on `tiles` for the FE to format |
| GET | `/api/transaction/recap/year` | 30/min | ✓ | Year in review. Query: `?year=YYYY&tz=`; the default is the year of the last complete month, or the year before it until the new year has 3 complete months. Returns `{ available, year, inProgress, monthsCovered, coverage[], materialityFloor, narrative[], tiles[], months[], topCategories[], story, fingerprint }`. `story` (from `services/ml/yearStory.ts`) holds the figures the full-screen story tells: totals, longest run of days with an entry, the month that stood out and its cause, savings outflow as `invested`, net worth at each end, up to 3 projects and goals, the same months a year earlier, and a label with the months behind it; anything never recorded is `null` or empty. A project's cost leaves out savings outflow, and its budget is `null` when some of its cost is savings or falls outside the covered months. Goals come only with the default year, and a reached one only when it was also created that year, because a goal keeps no completion date. Reads Snapshots, net-worth readings, projects, goals and the days that have an entry; an old month whose category rows are missing is rebuilt from the ledger first. The running month and months with no transactions are left out, and savings-group outflow is not spending. `fingerprint` hashes the whole payload, so a client holding a rendered copy can tell when it is out of date; display currency is not in the payload, so the client adds that to its own key. `available:false` with a `reason` below 3 complete months |
| GET | `/api/transaction/runway` | 30/min | ✓ | Payday Runway — forward "safe to spend before next income". Infers income cadence from income history, projects the balance to the next expected payday using upcoming recurring bills + a discretionary run-rate, and returns `{ mode:'payday'\|'rolling', nextIncomeDate, daysUntilIncome, expectedIncome, safeToSpend, safeToSpendPerDay, billsBeforeIncome[], billsTotal, priceChanges[], runwayDays, runwayDate, projection, status, note }`, where `projection` is the 90-day balance walk (`points[]`, `checkpoints[]` at 30/60/90, `bills[]`, `income[]`, `overdueBills[]`, `incomeAssumed`, `dailyPace`). Degrades to a rolling-30-day runway when income cadence is unclear. A guide, not a guarantee |
| GET | `/api/transaction/year-over-year` | 30/min | ✓ | A complete month against the same calendar month a year earlier — the only baseline that holds still while a habit moves with the season. Query: `?month=YYYY-MM` (defaults to the most recent complete month). Reads two Snapshots and nothing else. Returns `{ available, yearMonth, baselineYearMonth, monthLabel, baselineLabel, spend, baselineSpend, spendDelta, income, baselineIncome, incomeDelta, materialityFloor, movers[] }`, where `movers[]` is up to 5 categories by absolute delta, each `{ category, total, baselineTotal, delta }`. Spending excludes `group='savings'` categories, subtracted from `byCategory` rather than re-read from the ledger. `available:false` when either month has no Snapshot — never a 100% fall against a zero. Both windows are whole months; a partial current month would read as a collapse in spending |
| GET | `/api/transaction/active-months` | 60/min | ✓ | List of months with at least one transaction (reads from Snapshots) |
| PUT | `/api/transaction/budget/:yearMonth` | 30/min | ✓ | Set budget for a month; body: `{ amount, updateDefault? }`. Clears the cached forecast of that month, or of every month with `updateDefault` |
| GET | `/api/transaction/ml-insights` | 20/min | ✓ | ML anomaly detection + month-end forecast (cached; degrades gracefully) |
| POST | `/api/transaction/ml-insights/refresh` | 10/min | ✓ | Force-refresh ML insights; bypasses tx-count cache check |
| POST | `/api/transaction/import/csv` | 10/min | ✓ | Bulk CSV import; `multipart/form-data`, field: `files`, up to 10 files, max 5 MB each. 413 when the upload is over 15 MB in total, 411 when it does not state its size, 400 when one file has over 20,000 rows or a row over 64 KB; nothing is saved in any of these cases. Blank rows are skipped and count towards nothing. An optional per-row `Timezone` column wins when it names a real zone, otherwise the row falls back to the request's `userTimezone`. The app always sends that field, because without it the row is read as UTC, which can move it to a different calendar day. An unknown `userTimezone` is a 400. Accepts this app's own export, title block and `Date & Time` header included. Returns `{ files[], totalSuccess, totalSkipped, totalFailed }`, each file with `total`, `success`, `skipped`, `failed` and up to 100 `errors`. 409 while the same user's earlier import still runs. An optional `columns` field holds a JSON list with one entry per file: the columns from the preview below, or `null` for a file with the names in the table below. 400 when an entry is not valid or leaves a question open. See CSV import rules |
| POST | `/api/transaction/import/csv/preview` | 40/min | ✓ | Reads one CSV the way the import would and saves nothing; `multipart/form-data`, field: `file`, with the same limits. Without `columns` it answers with a first guess. Returns `names`, `sample`, `columns`, `questions` (what the file leaves open, each with an example and what it becomes for every answer), `missing`, `needsCategory` (some rows have no category), `categories` (only then), and once nothing is missing `ready`, `failed`, the first `rows` and `errors`, and the count and totals of `income` and `expense` |
| GET | `/api/transaction/category` | 60/min | ✓ | List categories; query: `?search=X&type=income\|expense&sort=recent&tz=<IANA>`. `sort=recent` puts categories used today (in `tz`) first, then ranks by use over the last 90 days with a 14-day half-life, ties by name; unused categories follow in default order. One aggregate on the `(user, type, time)` index |
| GET | `/api/transaction/category/suggestions` | 60/min | ✓ | Smart category suggestions based on time of day and the last 180 days |
| GET | `/api/transaction/descriptions` | 60/min | ✓ | The user's own past descriptions, for the add form. Returns `{ descriptions: [{ description, category, type }] }`, newest first within each type. Reads the latest 500 entries of each type on the `(user, type, time)` index and sends at most 200 per type. Upper and lower case count as the same description; `category` is the one used most often with it, the newest on a tie. Takes no search text on purpose, see Past entries on the Add form |
| POST | `/api/transaction/category` | 10/min | ✓ | Seed default categories (idempotent) |
| GET | `/api/transaction/date/:date` | 60/min | ✓ | Transactions on a specific date; `YYYY-MM-DD` |
| GET | `/api/transaction/range/:start/:end` | 60/min | ✓ | Transactions in date range (`YYYY-MM-DD`) with income/expense summary. Unpaginated — the whole range comes back, which is what the spending calendar needs. Query: `?tz=IANA` bounds the range in the user's zone (defaults to UTC) |
| POST | `/api/transaction/recommendation` | 30/min per user | ✓ | Affordability verdict; body: `{ monthly, spend }`, query: `?tz=IANA`. Saves nothing: it is a POST so the amounts stay out of server logs and browser history. Reads `Balance` and `NetWorth` alongside the budget and returns `verdict` as one of `fits_budget`, `from_savings`, `from_investments`, `uses_emergency_fund`, `not_enough`, or `over_budget` when no balances are recorded. Spendable money is cash, then investments, then the emergency fund; property, vehicle and receivable are excluded. Response also carries `cashSource: { from: 'networth' \| 'balance', amount, savedAt }` (`savedAt` is when the net worth was last saved, null for the balance) and `liveBalance`, two readings of the same money that are never added together, plus `cashOnHand` (the amount in `cashSource`), `investments`, `emergencyFund`, `knowsBalances` and `projectionConfidence`. `canAfford` is true for the first three verdicts, so read `verdict` when the distinction matters |

**CSV import column mapping.** Names are read as written here or all in lower case, except `Timestamp` and `Date`, which must be written as here. A file with other names needs the `columns` field:

| CSV header | Field | Notes |
|------------|-------|-------|
| `Title` or `Description` | description | sanitized |
| `Amount` | amount | strips a currency prefix and spaces, then resolves the decimal separator: the later of `.` and `,` when both appear, a lone separator before one, two or four-plus digits. A lone separator before exactly three digits stays a thousands separator, so `1.234` reads as one thousand two hundred and thirty four. The export therefore writes that amount as `1.2340`. Above 1e15 is a row error, and `POST` and `PATCH /api/transaction` refuse it too |
| `Type` | type | any case. Income: `income`, `credit`, `cr`, `in`, `deposit`, `pemasukan`, `pendapatan`, `kredit`, `masuk`, `uang masuk`, `dana masuk`. Expense: `expense`, `expenses`, `debit`, `dr`, `db`, `out`, `withdraw`, `withdrawal`, `purchase`, `spending`, `pengeluaran`, `debet`, `keluar`, `uang keluar`, `dana keluar`, or empty. Anything else is a row error |
| `Category` | category | created if not exists, only for a row that is saved. An empty name or one over 100 characters is a row error |
| `Date & Time`, `Timestamp`, `Date`, or `Time` | time | ISO 8601, `M/D/YYYY H:mm:ss`, `YYYY-MM-DD HH:mm:ss`. `Date & Time` is what `GET /api/profile/export` writes |
| `Timezone` | transaction_timezone | IANA. A missing or unknown name takes the request's `userTimezone`, then UTC |
| `Currency` | currency | three-letter code; falls back to the user's `Preference.currency` |

A title block above the header is skipped: the parser scans for the first line holding at least two known
column names, so the preamble `GET /api/profile/export` writes does not become the header row.

**CSV import rules**

- **Rows already in the ledger are skipped.** Two entries are the same when all of these match: time to the second, amount, currency, type, and description (trimmed, line ends as `\n`, without the quote the export puts before a leading `=`, `+`, `-` or `@`). Category is left out, because the user may have moved the entry since. Counts are compared per file, not presence: a file with three identical coffees against a ledger with two adds one. Only the dates the file covers are read, on the `(user, time)` index.
- **A row without a `Timezone` or `Currency` is matched with the values it is read with**, the browser's zone and the preferred currency, so the same file is not recognised after either one changes. A row timed inside the hour that repeats when clocks go back may not be recognised either.
- **Older imports read `credit` as an expense.** Those entries are still stored as expenses, so importing the same file again adds the rows as income instead of recognising them. Delete the old entries first.
- **Each batch of 100 rows and its balance change are saved together** through `withOptionalTransaction`. A row the database refuses undoes its batch, which is then saved again without that row. After an import that did not finish, importing the file again adds only what is missing.
- **One reader for every file, `helpers/csvReader.ts`.** A quote opens a quoted cell only at the start of the cell, so `TV 24" LG` is text. A quote that does not close where its cell ends refuses the file and names the row. A file with more broken UTF-8 letters than whole ones is read as Windows-1252; `lib/csvPreview.js#csvDecode` does the same in the browser.
- A row the database refuses gets one plain sentence; the original error goes to the log. An error repeats at most 40 characters of a cell.
- One import per user at a time, held in the backend process.

**Files with other column names** go through `helpers/csvColumns.ts`, for the preview and the import alike, so what the user confirms is what is saved.

- Columns are known by position, never by name, because a name in a file is untrusted and can appear twice.
- The app guesses from the header and proves the guess with the cells. What it cannot prove, it asks: the date order when every date fits two, `1.234` when no other amount settles it, what a minus sign means, rows with no CR or DB, a year the dates leave out, and which currency a plain `$` is. An answer counts only while the file leaves that question open.
- Only a row that can be saved proves anything, so a total under the table cannot settle how amounts are written.
- Dates without a year take it from a period above the table (`Periode : 01/12/2026 - 31/12/2026`), only when that places every row and no other period disagrees.
- A row with more cells than the header is refused, because a comma inside an amount splits it. A separator at the end of every row is fine.
- Everything beside an amount must be understood (a sign, CR or DB, a known currency), otherwise the row is refused.
- A row with only a date counts as already saved when an entry has the same local day, so another browser zone adds nothing twice.
- A row that contradicts the rest is refused with a reason: money in both columns, a sign unlike the other rows, letters that disagree with their column.
- A row without a category takes the one used most often with the same description, otherwise the category the user picked for money out or money in.
- `lib/csvPreview.js#hasKnownColumns` decides whether the picker opens. It must accept only names `readImportRow` reads; a wrong "no" just opens the picker.

### Goals

| Method | Path | Rate limit | Auth | Description |
|--------|------|-----------|------|-------------|
| POST | `/api/goal/add` | 20/min | ✓ | Create a savings goal; body: `{ description, price, savedAmount?, kind? }`. `kind` is `general` (default) or `emergency`. A goal whose `savedAmount` already covers the price is created as achieved |
| GET | `/api/goal/goals` | 60/min | ✓ | List all goals with progress percentage |
| GET | `/api/goal/goal/:id` | 60/min | ✓ | One goal, with the same fields as in the list |
| PATCH | `/api/goal/:id` | 30/min | ✓ | Update `description`, `price`, `savedAmount` or `achieve`. `addSavings` adds to the saved amount instead of replacing it, may be negative, and never takes it below 0; sent together with `savedAmount` it is a 400. An amount that is not finite or is above `MAX_AMOUNT`, or a sum above it, is a 400. A goal is achieved when the saved amount covers the price, and stops being achieved when the saved amount drops or the price rises past it |
| DELETE | `/api/goal/:id` | 20/min | ✓ | Delete a goal |

### Profile

| Method | Path | Rate limit | Auth | Description |
|--------|------|-----------|------|-------------|
| GET | `/api/profile` | 60/min | ✓ | Profile, account dates, averages with the habit title (`identity.habit`), preferences, and the last 6 snapshots |
| PATCH | `/api/profile/identity` | 10/min | ✓ | Update name, username |
| PATCH | `/api/profile/preferences` | 30/min | ✓ | Update timezone, currency, weekStartsOn, numberFormat, monthlyBudget, monthlyEmailReport, announcementEmails, seasonalTips, aiQuestions |
| POST | `/api/email/unsubscribe?token=` | 20/min per IP | — | Turns off `Preference.announcementEmails` for the user the signed token names. No login, because mail apps call it for the one-press unsubscribe button (RFC 8058). POST only: mail scanners open links |
| GET | `/api/profile/export` | 10/min | ✓ | Export transactions as CSV. All of them by default; `?period=monthly&month=YYYY-MM`, `?period=yearly&year=YYYY` or `?period=range&start=YYYY-MM&end=YYYY-MM` narrows it, with the period read in `tz` |
| POST | `/api/profile/reconcile-balance` | 5/min | ✓ | Recompute balance as the starting balance plus the ledger net |
| PUT | `/api/profile/balance` | 10/min | ✓ | Body `{ amount }`, what the user really has. Sets the balance and moves `starting` to absorb the difference. Writes no transaction |

### Category management

| Method | Path | Rate limit | Auth | Description |
|--------|------|-----------|------|-------------|
| POST | `/api/category/classify-all` | 10/min | ✓ | Classify all unclassified categories (`group === 'other'`) for the user; skips `groupOverridden` |
| POST | `/api/category/repair-types` | 10/min | ✓ | Set each category to income or expense from the entries that use it: income only when all of them are income |
| GET | `/api/category/group-summary` | 30/min | ✓ | Spending totals by semantic group; query: `?month=YYYY-MM&tz=IANA`. Each category entry includes `_id` |
| GET | `/api/category` | 60/min | ✓ | List all user categories with `_id`, `name`, `type`, `group`, `groupOverridden` |
| PATCH | `/api/category/:id/group` | 30/min | ✓ | Override a category's spending group; body: `{ group }` — sets `groupOverridden: true` |
| PATCH | `/api/category/:id/rename` | 30/min | ✓ | Rename a category; body: `{ name }`. Updates the transactions that use it, then the monthly snapshots, then the category itself, so a rename that failed partway can be sent again. 409 if new name already exists |
| DELETE | `/api/category/:id` | 30/min | ✓ | Delete a category. 409 if any transaction uses it (returns count). 400 if `:id` is not a valid ObjectId |

### Group budgets (envelope-lite soft caps)

| Method | Path | Rate limit | Auth | Description |
|--------|------|-----------|------|-------------|
| GET | `/api/group-budget` | 30/min | ✓ | The four cappable groups, each with `cap`, current-month `spent`, `pct`, `remaining`, `over`; query: `?month=YYYY-MM&tz=IANA`. `hasCaps` is false until the user sets one |
| PUT | `/api/group-budget/:group` | 30/min | ✓ | Set or clear a soft cap; body: `{ amount }`, a number, a numeric string or null (400 for any other type). `:group` ∈ essential/discretionary/savings/social. `amount ≤ 0`/null clears (deletes the row) |

### Projects (cross-category cost grouping)

| Method | Path | Rate limit | Auth | Description |
|--------|------|-----------|------|-------------|
| GET | `/api/projects` | 60/min | ✓ | All projects with `spend`, `savingsOutflow`, `txCount`, `remaining`, `byCategory[]`, computed in one aggregate. Returns `data.projects` |
| GET | `/api/projects/:id/transactions` | 60/min | ✓ | Entries tagged to the project, newest first, `?page=` and `?limit=` (default 50, at most 100). Returns `{ transactions, total, page, totalPages }`, rows shaped as in `GET /api/transaction`, each with its `project` id or null. 404 for a project of another user |
| POST | `/api/projects` | 30/min | ✓ | Create; body `{ name, budget, startDate, endDate }`. 201 on success, 409 on a duplicate name for that user |
| PATCH | `/api/projects/:id` | 30/min | ✓ | Patch `name`, `budget`, `endDate` or `closed`. `startDate` is deliberately immutable: moving it would change what a past date-range tag meant |
| DELETE | `/api/projects/:id` | 30/min | ✓ | Clears the tag off every tagged transaction, then deletes the project. Never deletes a transaction |
| POST | `/api/projects/:id/tag` | 30/min | ✓ | Tag by `{ transactionIds }` (max 500) or `{ from, to }`, never both. Send `?tz=IANA` with the range form or the day boundaries are read as UTC |
| DELETE | `/api/projects/:id/tag/:txId` | 30/min | ✓ | Untag one transaction |

The dashboard's edit form sets one entry's project through these two calls, before the `PATCH` for the other fields and without it when only the project changed. A project moves no figures, so if its call fails no other edit has been sent. The form then reads the list again before the next try, because the change may have been saved without a reply or made on another device. A 404 on removal means the entry has moved, and is reported as that.

### AI

| Method | Path | Rate limit | Auth | Description |
|--------|------|-----------|------|-------------|
| GET | `/api/ai/status` | 60/min | ✓ | `{ available, enabled, limit, left }`. `limit` and `left` are null for an unlimited user |
| POST | `/api/ai/ask` | 10/min | ✓ | Body: `question` (3 to 200 characters), `tz`. Waits for the AI, at most 30 seconds. `{ status: answered or cannot, answer, limit, left }`. 409 `AI_OFF`, 429 `AI_LIMIT`, 502 `AI_FAILED`, 503 `AI_UNAVAILABLE` |
| POST | `/api/ai/answer` | 60/min | ✓ | Body: `filter`, `tz`. The same answer for a filter the user corrected. No AI, no daily limit |
| POST | `/api/ai/category` | 30/min | ✓ | Body: `description` (up to 500 characters), `type`. `{ category, byAi }`, where `category` is one of the user's own or null. Known words answer without AI. Every AI refusal or failure is a 200 with null |

**Ask your money a question** (`services/ai/question.ts`, `helpers/ledgerAnswer.js`, `controllers/ai.js`). The model turns a question into a filter: measure, type, categories, words, period and an optional second period. The app checks the filter, reads the ledger and does the maths, so an amount cannot be invented. For the biggest entry it also counts equal payments to the same place (`times`) and finds the biggest one that does not repeat in the period (`oneOff`), so monthly rent is not presented as one special payment. When a question is only about salary, gifts, a car or a motorcycle, `services/ai/namedCategories.ts` adds the matching categories of the user that the model left out; any other word in the question leaves the model's choice alone. When the model lists every category of a type and there are 5 or more, that counts as no choice, so a category the question names wins. The field sits on Insights; people who turned it on also get a link on the dashboard, `/insights#ask-question`, which puts the cursor in the field. Enter asks, Shift + Enter starts a new line, and an example is asked on the first tap, so it uses a question.

- **Naming.** The app calls these features Finan AI. The forecasts, alerts and trends in Insights are calculated in `services/ml`, are called smart and never AI, and work with it off.
- **Consent and data.** One switch in Settings covers every Finan AI feature. Preferences on Profile only shows if it is on and links to it (`/settings#finan-ai`). Nothing is sent until `Preference.aiQuestions` is on. When a feature starts sending something new, the card in Settings and the privacy page must say it. A question request holds the question, the user's category names and today's date. No entry, description or amount. `hidePrivate` hides email addresses and numbers of seven digits or more, but keeps dates. A category request (`services/ai/entryCategory.ts`) holds the description that was typed and the category names, with digits, email addresses, and number and currency words taken out of the description. The text of a request is never stored or logged.
- **Refuse, do not widen.** `checkFilter` returns null for an unknown category, period or measure. Dropping the bad part would answer a wider question.
- **Spending never includes savings.** Categories with `group: savings` are their own type, also when their category type is income. Whether a category like gift means money in or out comes from the question.
- **Comparing.** While a period is still running, both sides are cut to the same number of days. Totals of periods with different lengths are refused. The app drops a comparison with the current period unless the question names that period, and a comparison of a period with itself.
- **Monthly average.** Counted from the first entry the user has, up to today. For less than one month the answer is a plain total.
- **Limits** (`helpers/aiUsage.js`, model `AiUsage`). `AI_USER_DAILY_LIMIT` requests per user (10), where a question and a category lookup that reaches the AI each count as one, and `AI_DAILY_NEURONS` for the whole app (3,000), per UTC day. Each request first reserves the most it can cost (`maxNeurons`) and settles to the real use, so parallel requests cannot pass the amount. A failed request does not count for the user, up to three tries for each request of the limit, but the amount it reserved stays spent.
- **Unlimited user.** `User.aiUnlimited` lifts the per-user limit only. No endpoint can set it: change it in the database.
- **Never 403** from these routes: the frontend reads 401 and 403 as signed out.

### Insight dismissals

| Method | Path | Rate limit | Auth | Description |
|--------|------|-----------|------|-------------|
| GET | `/api/insights/dismissals` | 60/min | ✓ | Active (unexpired) dismissals: `{ id, kind, subject, reason, dismissedAt, expiresAt }` |
| POST | `/api/insights/dismissals` | 30/min | ✓ | Hide an insight kind for a subject; body: `{ kind, subject, reason }`. Upserts on `(user, kind, subject)` — re-dismissing restarts the clock. 400 on an unknown kind, reason or over-long subject; 409 once the account holds 100 active dismissals |
| DELETE | `/api/insights/dismissals/:id` | 30/min | ✓ | Show the insight again. 404 when the id is not the caller's, 400 when it is not an ObjectId |

`kind` is one of the six category-scoped kinds `lib/insightFeed.js` emits
(`category-concentration`, `category-fixed-base`, `category-change`, `category-one-off`,
`category-frequency`, `category-top-expense`); `reason` ∈ `expected` (one-off, 90 days)
or `not_useful` (365 days). Both mutations call `cache.invalidateUser` because
`GET /api/transaction/explain` returns `baseline: null` for a category whose
`category-change` insight is dismissed. The frontend surfaces the 409 and any 429 in the
dismiss panel rather than swallowing it — a dismiss button that does nothing and says
nothing is indistinguishable from a broken feature. See the
[InsightDismissal](#insightdismissal) schema for the full rationale.

### Gamification

| Method | Path | Rate limit | Auth | Description |
|--------|------|-----------|------|-------------|
| GET | `/api/gamification/summary` | 30/min | ✓ | Streak count, budget win, goal ring progress, and `health`, the Financial Health Score (0–100 + band + per-pillar breakdown). Its emergency part uses the net worth `emergency_fund` rows when there are any, as the planner does, and the balance otherwise |

### Recommendations (smart nudges)

| Method | Path | Rate limit | Auth | Description |
|--------|------|-----------|------|-------------|
| GET | `/api/recommendations` | 20/min | ✓ | Up to 5 personalised rule-based nudges, or none; query: `?tz=IANA`. A nudge may carry `figures` — either `{ from, to, fromLabel, toLabel, count }` for a change or `{ amount, amountLabel }` for a single figure — as raw numbers the frontend formats; the server never formats money |
| POST | `/api/recommendations/allocate` | 30/min | ✓ | one-tap allocation of a surplus/windfall into a goal; body: `{ source, sourceKey, goalId, amount }`. An amount above `MAX_AMOUNT`, or a saved total above it, is a 400 |
| GET | `/api/recommendations/windfall` | 30/min | ✓ | detect a recent unusually large income (THR/bonus) + active goals to split into; query: `?tz=IANA` |
| GET | `/api/recommendations/zakat` | 30/min | ✓ | zakat-maal estimate from net-worth + social-group giving YTD; query: `?tz=IANA`, optional `?nisab=` |

**Money leads, percentages follow.** A nudge never states a percentage change on
its own. Amount-driven nudges (category overspend, spending over income, surplus
sweep) ship raw `figures` and let the frontend format them, and they only fire
when the amount clears the materiality floor in `helpers/materiality.ts` (2% of
the larger of this month's spend and the 3-month average; for the surplus sweep,
2% of last month's expenses). The seasonal set-aside has no floor, and carries
`figures` only when a year of history supports an amount. A category whose month rests on one transaction is reported as a
one-off `info` nudge, not a `warning` to trim.

**Every nudge CTA must lead to a persistent action.** A nudge is only suppressed by
state stored in the database, so its CTA has to be able to create that state — a link
into a pure calculator is a dead end and the nudge reappears forever. The
emergency-fund nudge is the reference case: it is suppressed only by STRUCTURED
records — a `Goal` with `kind: 'emergency'` (achieved or not — hence the goal query
is unfiltered on `achieve`) or a net-worth asset row typed `emergency_fund`. No name
matching at runtime (users name things anything); legacy emergency-named goals were
flagged once by the `migrateGoalKinds` startup migration. The CTA links to
`?tool=emergency` and carries `cta.prefill: { monthly, saved }`, so the Emergency Fund
tool prefills and offers a one-click "Track this as a goal", which saves with `kind: 'emergency'`.

**A nudge never puts an amount in its link.** It puts them in `cta.prefill`, and
`components/SmartNudges.js` hands that to the planner in memory through
`lib/plannerPrefill.js`, read once. In the URL they would reach browser history and
server logs. A CTA opened in a new tab, or reloaded, arrives without the prefill. The link
uses `onNavigate`, not `onClick`, so a new-tab click leaves nothing behind for the next user.

**Savings are not spending here either.** The savings rate, overspending, category and
emergency-fund nudges leave out `group: 'savings'` categories. The surplus sweep still
counts them, because it answers how much cash is left.

**Coming-back nudge (`no_activity`).** Shown when the newest entry is more than 7 days
old. A new entry dated today removes it. A user with no entries does not get it: the
dashboard's own welcome already asks for the first one. Its text does not mention
streaks or missed days.

**Surplus-sweep nudge (`surplus_sweep`).** When the last completed month ran a
surplus (`Snapshot.income − Snapshot.expense > 0`) and the user has an unachieved
goal, the nudge invites them to earmark part of that surplus to a goal. Its CTA
links to `?tool=goal&sweep=YYYY-MM` with `cta.prefill: { amount }`, opening the Savings Goal tool with a
one-tap "sweep here" button per active goal. Tapping it calls `POST
/api/recommendations/allocate` with `source: 'surplus'`, `sourceKey: 'YYYY-MM'`,
which (a) increments that goal's **own** `savedAmount` via an atomic `$inc` — never
a shared pool — and (b) writes an `Allocation` row. The nudge query suppresses
itself the moment an `Allocation` exists for `(user, source: 'surplus', sourceKey:
that month)`. Copy never claims money was moved anywhere real — it is cash-flow
surplus, a suggestion, and the amount is carried only in `cta.prefill` so the FE
formats it in the user's currency (the server never embeds a currency figure).

The same `allocate` endpoint backs the windfall planner with `source: 'windfall'`
and `sourceKey` = the large income transaction's id (see the Windfall section).

**Windfall planner (`GET /api/recommendations/windfall`).** `helpers/windfall.ts`
`detectWindfall()` finds the largest income in the last 45 days and calls it a
windfall when it is ≥ 1.8× the median of the user's income over the last 365 days
(median is robust — a single windfall barely moves it). The endpoint returns the
detected windfall (with `allocated` / `remaining` / `handled` derived from existing
`Allocation` rows for that transaction) plus the user's active goals. The FE
Windfall Planner tool pre-fills a suggested split (`lib/windfallSplit.js`, fill
goals oldest-first up to each goal's remaining need) and each "Allocate" button
calls `/allocate` with `source: 'windfall'`. The `windfall_<txnId>` dashboard nudge
appears when a windfall is detected and the user has an active goal, and suppresses
itself once any `Allocation` exists for that transaction id. Emergency fund and
debt payoff are not special-cased — they are just goals; there is no debt-account
model, so a debt-payoff target is a user-created goal.

**Zakat estimator (`GET /api/recommendations/zakat`).** `helpers/zakat.ts`
`estimateZakat()` returns 2.5% of a zakatable base = liquid assets
(`cash + emergency_fund + investment + receivable` holding types) − short-term debts
(`credit_card + bnpl + payable + loan`), with illiquid personal-use assets
(property, vehicle, mortgage) excluded. Giving YTD sums this year's **expense**
transactions in categories grouped `social` (zakat / donation / sharing). Nisab is
an optional `?nisab=` input — below it, `zakatDue` is 0 (`meetsNisab: false`). It is
an **estimate, not a fatwa** (no haul tracking); the FE labels it as such and lets
any user hide the tool. The zakatable-asset and deductible-liability type lists live
in `helpers/zakat.ts` and are keyed to the `NetWorth` holding `type` enum.

The **Seasonal Radar look-ahead** nudge follows the same suppression contract:
Seasonal Radar's `lookAhead()` pre-warns before a season in which the user's own past
figures rose, or before Ramadan and Lebaran when `Preference.seasonalTips` is on. A
user with neither never gets it, and the text says the month may cost more, not that
it will. It is suppressed once the user has a `Goal` reading as a seasonal fund
(`/ramadan|lebaran|thr|hari raya|seasonal|holiday|festive/i`), or a goal named after that
month and year, such as "March 2027 set-aside". Its CTA opens the goal planner with that
name, and with a target when there is enough history for one, so the suppressing state is
one click away.

---

## Architecture decision notes

### MongoDB replica set

Single-node `rs0` (`--replSet rs0`) so multi-document transactions are available. A standalone MongoDB does not support transactions. The `mongo-init` container initiates it idempotently on first boot.

### Balance updates

Use atomic `$inc` — never read-modify-write. Balance is a derived value. `POST /api/profile/reconcile-balance` recomputes it as the starting balance plus the ledger net if it ever drifts. It and `PUT /api/profile/balance` are the only two writers that use `$set`, inside a transaction that also reads the ledger.

Multi-document writes go through `helpers/withOptionalTransaction.js`. The normal test database is standalone, so transactions and their retries run only in `test/concurrentWrites.integration.test.js`, which starts a replica set.

### Input sanitization

`sanitizeText()` in `transaction.dto.ts` strips HTML tags and null bytes from `description` and `category` (on add, edit and CSV import), project names, insight subjects and net worth labels before they reach the database. A new name from a category rename is cleaned too. Prevents stored XSS.

Text over `MAX_RAW_TEXT_LENGTH` (10,000 characters, counted before cleaning) is returned uncleaned, so every caller must check the length of the result and reject it. A net worth label is shortened to that length first, because it is truncated to 60 characters instead of rejected.

### Errors outside a handler's `try`

Express 4 ignores the promise a handler returns. `helpers/requestErrors.js` replaces the one internal method that runs every route, nested router and middleware, so a rejection goes to the error handlers like a synchronous throw. New routes need nothing extra. Sentry receives the original error as the `cause`, and the client gets `500 { status: 0, message: 'Internal server error' }`. Errors with a 4xx status, such as a malformed JSON body, keep Express's own reply. The process-level `unhandledRejection` handler stays for work that no request is waiting on.

The method is internal to Express 4. Express 5 forwards rejections itself, so remove the replacement on that upgrade; the `require` fails at startup if it is left in.

### String length caps

Mongoose's `max` is a Number and Date validator; on a String it is silently ignored, so the schemas that carried `max: 100` had no cap at all and the effective bound was the 100kb body limit. The caps are `maxlength` on the schema plus a check in the DTO:

| Field | Cap | Enforced in |
|-------|-----|-------------|
| `User.name` | 100 | `dtos/auth.dto.ts` (register), `controllers/profile.js#updateIdentity` (update) |
| `User.email` | 254 | `dtos/auth.dto.ts` (register, and the identifier on sign-in), `controllers/auth.js` (forgot password, resend verification), always before the text becomes a rate limit key |
| `User.username` | 100 | `dtos/auth.dto.ts` (register); `updateIdentity` applies a stricter `^[a-z0-9_]{3,30}$` on update |
| `Category.name` | 100 | `dtos/transaction.dto.ts` (created via a transaction), `controllers/category.js#renameCategory` |
| `Transaction.description` | 500 | `dtos/transaction.dto.ts`, `controllers/transaction.js#patchTransaction` |
| `Transaction.category` | 100 | same as `Category.name`, the field stores the resolved category name |

`maxlength` only runs on `save()` and on an update passing `runValidators`. Every update path here uses `findOneAndUpdate`, so a cap that must hold on an edit is checked in the handler as well, not only on the schema.

`User.password` carries no cap on the schema: the stored value is a bcrypt hash. The plaintext is checked where it exists. The 8-char minimum is in `helpers/validator.ts` for register and `controllers/auth.js` for change-password and reset. The maximum is 72 bytes, all that bcrypt reads (`dtos/auth.dto.ts#isPasswordTooLong`), and applies only when a password is set: sign-in still accepts a longer one chosen earlier.

### Rate limiting

`rateLimit.js` is an in-process sliding-window limiter. Two strategies:

- `limiter.byIp(N)` — unauthenticated endpoints (keyed by `req.ip`)
- `limiter.byUser(N)` — authenticated endpoints (keyed by `req.user.id`)

No external dependencies (no Redis). **Scaling note:** replace with `express-rate-limit` + Redis store when running multiple backend instances.

Rate limiting is disabled in `NODE_ENV=test`.

### Connection pool

MongoDB connection pool is capped at `maxPoolSize: 10`, `minPoolSize: 2`. The default of 100 would waste sockets on a small VPS.

### Dark mode

Theme preference is stored in `localStorage`. The root layout injects a blocking inline script before first paint to apply `.dark` (prevents flash). Dark mode is implemented via CSS class overrides in `globals.css` (`.dark .bg-white { ... }`) — not Tailwind's `dark:` variant — because Tailwind v4 without explicit config uses the OS media query strategy, which would bypass the app's own toggle.

A colour class with no `.dark` rule keeps its light colour in dark mode, so add the rule when you use a new one, including its hover. Recharts writes light colours of its own; `globals.css` overrides them once with the `--chart-*` variables, so charts and progress rings must not hardcode a grey. Chart tooltips use normal text with a coloured mark, and axis labels go through `lib/format.js#compactAmount`, which keeps one decimal.

Text and button colours are set apart from the rest of the palette. In `globals.css`, `--text-color-*` changes only `text-*` classes and `--background-color-*` changes only `bg-*` classes and gradient stops, so `text-teal-600` and `bg-teal-600` both render teal 700 while borders keep teal 600. The values are chosen so normal text reaches 4.5:1 on white, the page background and grey chips. `e2e/contrast-and-touch.spec.js` measures this on six pages in both themes, and on the landing page, which stays light whatever theme is saved. It reads plain backgrounds only. White text on a gradient has to be checked by hand. Never dim text with `opacity`: it lowers the contrast of a colour that passes.

### Tooltip (fixed mode)

`Tooltip.js` supports a `fixed` prop that renders the bubble via `createPortal` at `position: fixed`, escaping any `overflow: hidden` / `overflow: auto` container. Always use `<Tooltip text="..." fixed />` in dashboards and tight layouts to prevent viewport clipping on mobile.

It opens on mouse hover, on keyboard focus and on tap; a second tap or Escape closes it. The press decides whether it was a mouse, because Safari reports the click after a tap as `pointerType: 'mouse'`.

### Charts on mobile

The app is used mostly on a phone, installed as a PWA. Every chart is designed at **390px first**. Checklist for a new chart or any chart-adjacent control:

- **No fixed pixel width.** Wrap the chart in `ResponsiveContainer` (or `max-w-[Npx] mx-auto` around one) — a hardcoded `<PieChart width={260}>` overflows its card on a 320-360px phone and gives the whole page a horizontal scrollbar.
- **~40px per category, or scroll.** A 12-category axis in 320px is unreadable and untappable. Put the chart in `overflow-x-auto scroll-x-hint -mx-5 px-5 sm:mx-0 sm:px-0` with an inner `min-w-[Npx] sm:min-w-0`. Contained scroll is fine; page-level horizontal scroll is not.
- **Axis labels ellipsis, never overlap.** Truncate long category ticks with a `tickFormatter` and keep the *full* name in the chart tooltip (pass the untruncated value in the data). Use `minTickGap` on a dense time axis.
- **Legends wrap, entries truncate.** `flex flex-wrap` on the legend, `truncate` + `title` on each label. Carry the share (%) in the legend so a 1% slice stays readable when the slice itself is a hairline.
- **Segments are not the only affordance.** A thin slice/segment is not a tap target, and `title=` does nothing on touch. Every segmented chart needs the same data as a list below it (that list is the fallback), and segments get `minWidth: 3` so they stay visible.
- **Tooltips inside cards and scroll containers pass `fixed`.** Cards use `overflow-hidden` and mobile grids are 2 columns wide — an absolutely positioned `w-56` bubble gets clipped or pushes the page sideways.
- **Chart-adjacent inputs are `text-base sm:text-*`.** Anything under 16px (`text-sm` = 14px) makes iOS Safari zoom the viewport on focus, and an installed PWA never zooms back out. Applies to `<select>` too.
- Money in and around charts: `tabular-nums`, `whitespace-nowrap`, and the existing money-table rules (`min-w-[…]` inside `overflow-x-auto`, `sticky left-0` first column). Under `sm`, a table with 3+ money columns renders as a stacked list instead.

### Prefilling the Add form

`setAddPrefill()` in `lib/addPrefill.js` hands a type, description, category and amount to `/add`, which reads it once and always uses today's date. It is held in memory, not in the URL, so amounts and descriptions stay out of browser history and server logs. Nothing is saved until the user submits. "Log it" on a recurring bill uses the detected merchant name, which the detector groups with the earlier charges, so saving clears a missing alert.

### One line on the Add form

`readEntryLine()` in `lib/entryLine.js` reads a line such as "lunch 12 yesterday" or "makan siang 25rb kemarin" in the browser and `/add` fills the form with it. It never saves. A field is filled only when the line is clear about it. Otherwise it stays empty, or at its default. A field the user entered is never replaced. No rule catches every line, so `readBack()` always says what the form now holds ("Money out, $12, Tue 29 Dec 2026. Check it, then add it."), with what is unclear and what was kept.

- **Amount.** One number with a currency sign, `rb`, `ribu`, `k`, `thousand`, `jt`, `juta`, `million` or `miliar`, or the only number in the line. A number after a word such as "at", "size" or "jam", a year next to this one or after "pajak" or a month, a long account number, a sum and a foreign currency are not used. Beside the amount only a number of the item is fine ("iphone 15 $999", not "lunch $12 tip 5"). In rupiah a bare number needs to be 1,000 or more, and smaller ones before it count things.
- **Date.** Day before month, never in the future. Without a year it is the most recent past one, unless the next one is nearer and within 45 days: then the page asks. A weekday counts at the end of the line or after "on", "last" or "hari", and is 1 to 7 days ago. "12 dec 28" fills neither amount nor date.
- **Time.** "20:17", "7.30 pm", "jam 8 malam" or "tadi malam jam 8". It needs a colon, am or pm, or "jam", "pukul" or "pkl" with a part of the day, a dot or an hour after 12. Without a day it is today. A time still to come, or one after midnight on a "night", leaves the date for the user. Two times in a line are not used.
- **Type.** Income when the line is only an income word, such as "gaji" or "refund from the shop", or starts with a plus. Any other hint of money coming in, "from" and "dari" included, leaves the default type and the page asks. Without a hint, a description used only for income before is income.
- **Category.** The first that answers: a past entry with the same description, a category name or known word (`services/ml/categoryWords.ts`), then AI (`services/ai/entryCategory.ts`). A name or word counts only when the description says nothing else ("lunch with Kim", not "coffee table"). A savings category needs the exact word. None is ever created. The form does not wait, and an answer for a description that has changed is dropped.
- **What AI gets.** The category names and the description without digits, email addresses, and common number and currency words in English and Indonesian. It is not asked when hardly anything is left. It needs `Preference.aiQuestions` and counts as one question of the daily limit.

### Past entries on the Add form

`/add` fetches `GET /api/transaction/descriptions` when the form opens, and again after "Save and add another". Matching happens in the browser, so what the user types never reaches a URL or a log. Choosing a past entry fills the description and category, never the amount, and it leaves a category the user picked by hand (or that came with a prefill) alone.

An empty list means the user has no entries at all. Only then does the form show the currency picker, which saves through `PATCH /api/profile/preferences`. A failed request shows neither.

### Ending a session in the browser

`lib/clearSession.js` is the only way out: log out, log out everywhere, a changed password, a deleted account, and a refused request in `lib/api.js`. It removes what was saved for the person (name, currency settings, dismissed banners), keeps what belongs to the device (theme), and opens the login page with a full load so nothing stays in memory for the next person. A new `localStorage` key that is not tied to an account id belongs in its list. It does not remove `last_export_at_*`, or the backup reminder would call every returning user late.

The session cookie is HttpOnly, so only the server can end the session. `lib/useLogout.js` leaves the page only when the server confirms, or answers 401 or 403. Otherwise it stays and says the user is still signed in.

### Email verification needs a press

Opening `/verify-email/<token>` changes nothing. The address is confirmed by the button on the page, because mail scanners open links too.

### One session check for every signed-in page

Signed-in pages live in the route group `app/(app)/`. Its layout renders `components/AuthGuard.js`, which checks the session once, draws the navigation bar, and mounts the page only after the check passes. Moving between pages does not check again: a session that ends later is caught by the next refused request (`lib/api.js`). Put a new signed-in page in this folder, without a guard or a bar of its own. The folder name is not part of the address.

`components/PageTransition.js` is used in the root layout and in the guard, and restarts on the segment below the layout it sits in. Keying it on the full path would remount the guard on every page.

### A failed session check is not a logout

`AuthGuard` sends the user to login only when the API itself answers 401 or 403 (`err.status`, set in `lib/api.js`). A dropped connection, no answer within 15 seconds, a proxy error page or a 5xx shows a retry screen, keeps the stored username, and checks again when the device comes back online.

Pages that open without a session are listed once in `lib/publicPaths.js`. A refused request there never leads to login, and the phone navigation bar is hidden.

### Public pages

About, Help, Contact, Privacy, Terms and Security live in the route group `app/(public)/`. Its layout draws `LandingNav` and `PublicFooter`, so only the page content changes between them. `components/public/Doc.js` holds the shared parts: the page heading, the long text layout with its contents list, and rows.

- **Adding one.** Create the page in this folder, export `pageMetadata({ title, description, path })`, and add it to `PUBLIC_PAGES` in `lib/site.js`. That list feeds the footer, the sitemap and `isPublicPath`.
- **Contact.** The pages link to `/contact`, which links to the developer page in `lib/site.js#DEVELOPER_URL`. No email address is printed.
- **Search engines.** Every other page sends `X-Robots-Tag: noindex` from the `UNLISTED` list in `next.config.mjs`. It is not blocked in `robots.txt`, because a crawler has to open a page to see that header. `e2e/content-policy.spec.js` fails when a page is in neither group.
- **Motion.** `.rise` for the heading, `Reveal` for sections, `.fold` for `<details>`. Text on Privacy, Terms and Security does not wait for scrolling. All of it is off under `prefers-reduced-motion`.
- **Accuracy.** Privacy, Terms, Security and Help describe what the code does. A change to stored data, retention, an outside company, export, account deletion or Finan AI has to update them in the same change.

### Landing page

`app/page.js` holds the text and the order of the sections. `components/landing/landing.module.css` holds every style, and the page is always light.

- **Pictures.** `components/landing/Shot.js` shows real app screens from `public/landing/`, named `<name>-<width>x<scale>.webp`. Each file is saved at the exact width it is shown, with a separate 350 px version for phones, so small text stays sharp. Do not use `next/image` here: it resizes the files and blurs them. Take a new picture at the same widths when a screen changes, with invented data only.
- **Heading font.** `next/font` loads the display font that the year in review already ships in `public/fonts/recap/`.
- **Accuracy.** The page makes claims about Finan AI, passwords, sessions, export and deletion. They follow the privacy page, so change both together.

### A failed load is not an empty account

On the dashboard, Analytics, Insights, Settings, Profile, Projects, `/add` and the planner's goal, emergency fund, 50/30/20, windfall and zakat tools, a failed request shows a message with a Retry (`components/LoadFailed.js`) in place of the figures, the empty state or the form. Keep "failed" apart from "empty" in state: `null` means not known yet, and `[]` means the server said there is nothing. A form that saves what it holds (preferences, net worth, name and username) stays hidden until its data has loaded, because saving the defaults would overwrite the real values. The emergency fund tool offers to create its goal only once the goals have loaded, so a failure cannot lead to a second one.

Still silent on failure: optional prefills and suggestions, such as the saved budget and the averages the other planner tools start from.

### Currency

The app is multi-currency. Never hardcode `Rp`, `IDR`, or `jt` in UI text. Use `formatAmount()` / `useCurrency()` from `CurrencyContext` for all amounts. The provider loads preferences once at app start, so anything that signs a user in without a page load must `await refreshCurrency()` before it navigates.

Cents show only when an amount has some, and never for IDR or a currency without minor units. An amount field is `components/MoneyInput.js`: its value is a number, 0 shows as empty, and it regroups when the number format changes. `onChange(amount, text)` also gives the text, for a field where a typed 0 differs from an empty one. When the currency changes to one without cents, the field rounds the amount and reports it. Never strip an amount down to its digits.

Typed text is read in the field's own format. In a currency without cents, typed cents stay on screen until the field loses focus and are never part of the value. Text that fills the whole field at once (a paste, a keyboard's clipboard, autofill) goes through `parsePastedAmount()`, which reads the text by itself: a last separator with one or two digits after it marks cents, and `1.500` or `1,500` is always 1500. A paste into the middle of an amount is treated as typing.

The server stores budgets, group caps, project budgets, holdings and goal allocations to two decimals through `helpers/toCents.ts`. Every figure read back from the ledger keeps them too: snapshots, analytics, group budgets, project totals, both recaps and the assistant tools. Percentages stay whole, and so do estimates: the forecast (the affordability check compares in cents), the runway and its projection, bill costs per month, zakat and suggested amounts. An average of whole amounts can carry decimals in the response, which the browser drops for a currency without cents. The monthly email rounds for display.

### Page weight

Charts load through `next/dynamic` with a placeholder of the chart's exact height, never by a direct import, so a page does not download Recharts before a chart is on screen and does not move when it arrives. Google's sign-in script comes from `GoogleProvider`, which wraps the login page alone. Any other page that gets a Google button needs its own `GoogleProvider`. `e2e/page-weight.spec.js` checks both.

### Content Security Policy

`next.config.mjs` sends two policies with every page. The enforced one holds only rules that cannot break the app: nobody may frame it, no `<base>` from another site, no plugins, and forms post only to the app itself. The full one, for scripts, styles, images, connections, workers and frames, is report-only: the browser writes each violation to its console and blocks nothing. No report is collected anywhere. The connector's consent page comes from the backend, so neither policy reaches it.

The API and Sentry addresses in the policy come from `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_SENTRY_DSN` at build time. A new outside address (script, image, API) has to be added there, and `e2e/content-policy.spec.js` fails when a page asks for one that is missing. The spec answers all API calls itself, so it does not see screens that need richer data, and a stand-in replaces Google's script. Open `/login` with a real client ID and look at the console before you enforce the full policy.

Inline scripts stay allowed, so the policy limits where scripts load from but does not stop an injected inline one. Next writes different inline scripts into every page, and only a nonce covers those. A nonce must be new for each request, so all 19 page routes that are static today would be rendered on the server every time.

### Spending calendar is derived client-side

The Analytics spending heatmap adds **no backend endpoint**. `SpendingCalendar` fetches the selected month once through the existing `GET /api/transaction/range/:start/:end` (unpaginated — the paginated list endpoint caps at 100 rows and would silently truncate a busy month's day totals) plus `GET /api/category/group-summary` for the savings-group names, then derives everything locally in `lib/spendingCalendar.js`:

- **Day bucketing** uses each transaction's own `transaction_timezone` via a cached `Intl.DateTimeFormat` — a 23:40 charge must not slide into the next day. Same rule the backend analytics aggregation follows; zero new dependencies.
- **The fetch window is padded two days on each side** (`monthFetchRange`). The server bounds `/range` in the *browser's* zone while rows bucket in their own zone, so an unpadded window can miss a boundary row and it disappears from both months. Two days covers the full 26h zone spread; `buildDailySpend` still drops any key outside `yearMonth`, so the padding never leaks into the grid or the busiest-day figure.
- **Both requests must succeed** (`resolveCalendarState` over `Promise.allSettled`). If `group-summary` fails — a 500, a blip, or a 429 from its 30/min limiter — the calendar shows an error with Retry instead of silently treating savings transfers as spend. A confidently wrong number is worse than an error.
- **Intensity** is relative to the month's own maximum (4 quartile levels), never an absolute currency band — the scale has to work for any currency and any income level. A zero-spend day is level 0 and renders empty, not pale-but-coloured.
- **Savings-group outflow is excluded** from the day totals (see *Savings & investment visibility*) but the drill-down still lists every transaction of the day, income included.
- **Week alignment** honours `Preference.weekStartsOn`. That preference reaches the component through `CurrencyContext`, which already loads `GET /api/profile` once per session — no extra request and no new settings surface.
- The day drill-down reuses the same modal component as the yearly-bar → month drill-down (`components/TransactionDrilldownModal.js`); the calendar already holds the day's rows so it opens without a fetch.

Covered by `lib/spendingCalendar.test.js`.

### Money flow is derived client-side

The Analytics *Money flow* card adds **no backend endpoint**. It reuses the payload the page already fetched (`GET /api/transaction/analytics`) and derives the whole diagram locally in `lib/moneyFlow.js`:

- **The one thing that has to be true is conservation.** Every unit of money entering the diagram terminates in exactly one leaf: `totalIn = income + drawdown` and `totalOut = outflow + surplus`, and the two are equal by construction. `lib/moneyFlow.test.js` asserts it on every scenario — normal month, income with no expense, expense exceeding income, savings larger than income, unknown groups, an empty breakdown, and 200 randomised months.
- **A deficit month gets a second source node**, `From balance`, sized `outflow − income`. Clamping the surplus at zero would leave the diagram unbalanced and quietly wrong; a deficit is a real thing to show, so it is shown.
- **Savings-group outflow is its own branch, flagged `retained`** — money that left the wallet but was kept — and so is the surplus. Same rule the savings rate and the 50/30/20 split follow (see *Savings & investment visibility*).
- **The middle layer comes from the analytics payload, not a second request.** `getAnalytics` now tags each category row with its `group` (one indexed `Category.find` inside the same `Promise.all`, and the response is already per-user cached). An unknown, missing or `income` group buckets to `other`; an expense logged under an income-grouped category is still outflow, and an `income → income` branch reads as a bug.
- **An incomplete breakdown shows as an unlabelled branch, never as a wrong one.** When the period's expense total exceeds the categories it decomposes into, the remainder becomes one `Uncategorised` leaf (it carries no category names, so it opens nothing). A gap under 0.1% is rounding and is ignored.
- **The leaf count is capped at 8.** The tail collapses into a per-group `Other (n)` — per group, so folding can never move money between branches. The roll-up keeps the names it folded in and drills into all of them, exactly like the donut's `Other` slice.
- **Two renderings over one model.** A three-lane flow cannot carry readable labels in the ~318px a phone card has, and scrolling one sideways defeats the point of seeing the whole path — so the hand-rolled SVG renders on `lg+` only, and below that the same split renders as a composition bar. The group/category list is present at every width and is both the drill-down surface and the accessible one (the SVG is `aria-hidden`).
- **Whole-period only** — the card is hidden while filters are active, for the same reason the savings rate is suppressed: over a subset, "what you kept" is just what the filter left behind.
- No new dependency. The SVG is ~120 lines of geometry in `layoutMoneyFlow` / `ribbonPath`: a two-stage stacked flow, not an arbitrary DAG. Source nodes sit flush so a ribbon never has to straddle a gap, and leaf labels are pushed down when two thin neighbours would print on top of each other.

### The insight feed is one pure module (`lib/insightFeed.js`)

"What your data is saying" used to be composed inside `app/(app)/insights/page.js`: 21 rules, no export, no tests, ranked by `sort((a,b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level])`. Severity was the only key, so an insight about a rounding error outranked one about a month's rent, and a single furniture purchase reached the screen as "running 7998% above your usual pace". The composer now lives in `lib/insightFeed.js` — pure, exported, and the surface every other insight consumer imports rather than reimplements.

**Exported contract**

| Export | Signature | Purpose |
|---|---|---|
| `buildInsights` | `(explain, runway, anomaly, ml, recurring, formatAmount) → Insight[]` | every candidate, unranked and uncut |
| `insightKey` | `(insight) → 'kind:subject'` | stable identity — `subject` is a lowercased category name or merchant, never prose |
| `formatChange` | `(topCategoryRow, formatAmount) → Change \| null` | the single delta formatter, shared by the feed and the "Where It's Going" badge |
| `moneyAtStake` | `(topCategoryRow) → number` | `\|windowTotal − baseline\|`, the one correct sizing of a category move |
| `MATERIALITY_FLOOR` | `{ shareOfSpend, denominator(explain), of(explain) → number }` | the suppression floor policy, its denominator rule and its resolver |
| `selectTopInsights` | `(insights, floor, limit = 5) → Insight[]` | filter below the floor, then rank |
| `listedAlerts` / `biggestAlertIn` | payload → alerts / alert | what Spending Alerts is currently showing |

An `Insight` is `{ key, kind, subject, level, icon, text, anchor, cta, amountAtStake, baseline: { value, kind, periods, txCount } }`. `key` is derived from `kind` + `subject`, **not** from `text` — a dismissal keyed on wording resurrects itself the next time the copy changes.

**Ranking is money first, severity second.** `selectTopInsights` orders by materiality *band* (`floor(log10(amountAtStake / floor))`), then by severity, then by raw amount. Banding rather than raw amount is deliberate: a `danger` and a `warn` about comparable sums should still be ordered by urgency, but a `danger` about a rounding error must never outrank a `warn` about a month's rent.

**The floor is a share of a window that does not shrink.** `MATERIALITY_FLOOR.of(explain)` is `shareOfSpend × denominator(explain)`, where `shareOfSpend = 0.02` and the denominator is `max(rolling.currentTotal, rolling.priorTotal, totalOutcome)`. Three deliberate choices:
- *Why a share and not an absolute sum* — the app is multi-currency and carries no per-currency magnitude table, so a hardcoded floor is a different policy in every currency: a threshold meant as "about a cup of coffee" in IDR would suppress a user's entire month in USD.
- *Why not a share of this month's spend* — that is the shape the first cut used, and it fails exactly where noise lives. Early in the month, month-to-date spend is small, so the floor shrinks with it: at Rp 67.800 spent so far, 2% is Rp 1.356 and a Rp 7.800 line sails through. The trailing 30-day window is stable on day 3, currency-neutral, and already computed for the delta — the same window supplies both, so they are not two parameters to tune.
- *Why 2%* — at the `.slice(0, 5)` budget an insight has to be worth one of five slots; below a fiftieth of a month's spend it cannot change the month. On a Rp 3.200.000 window the floor is Rp 64.000: it hides the "Coffee down 80% — great progress" line built on a single small purchase, and leaves a genuine multi-month uptrend worth ~Rp 285.000 untouched.

`moneyAtStake(category)` is exported alongside it and is the *only* correct way to size a category move: `|windowTotal − baseline|`. Computing it as `|total − prevTotal|` compares month-to-date against a full prior month and reproduces the bug the estimator change removes.

**Currency leads, percentages follow.** `formatChange` returns `badge` (a signed currency delta), `range` (baseline → current window), `against` (which window the comparison is over) and `pctSuffix`, which is **empty unless the category's baseline is stable** (`fixed` or `semi`, i.e. CV below the flexible threshold). A percentage on an unstable baseline is the low-base effect and is never the only number shown. The badge in "Where It's Going" and the feed line are rendered from the same call, so they cannot disagree about the same move.

**One event, one voice.** Before it emits a category move, `buildInsights` checks the alerts the Spending Alerts card is *currently* rendering (`ml.anomalies` when ML is up, `anomaly.anomalies` in fallback — the lookup reads only `category` and `amount`, which both shapes carry). If a single flagged transaction accounts for at least half the move, the feed says nothing; the one-off line that remains links to the alert instead of restating it. Suppression happens before the cut, so a dropped insight promotes the next one rather than leaving four.

Covered by `lib/insightFeed.test.js`.

### Per-month budget resolution

1. Check for `Budget` document with `{ user, yearMonth }`
2. If none, fall back to `Preference.monthlyBudget`

Writing a budget updates `Preference.monthlyBudget` only when `updateDefault: true` is explicitly passed — prevents one-off month overrides from silently becoming the global default.

**Every reader goes through `helpers/resolveBudget.ts#resolveMonthlyBudget(userId, yearMonth)`.** Both steps live in that one function, because three of the four read sites once implemented step 1 alone: `getTransactions` had the fallback while the health score's budget pillar, the budget-win banner and the ML payload did not. The visible symptom was the dashboard showing a budget bar for a month in which Insights printed "set a monthly budget to include this", and `computeFinancialHealth` renormalizing over three pillars so the score looked fine. A `yearMonth` of `null` skips step 1 and returns the preference alone.

**A budget caps spending, so no budget comparison counts savings-group outflow.** `getTransactions#monthlyExpense`, `computeHealth#budgetPaceRatio`, `getGamificationSummary#budgetWin` and `getRecommendation` all drop categories in `group: 'savings'` via `helpers/savingsCategories.ts`. `monthlyExpense` is therefore non-savings spend, not total outflow. The aggregation groups on `{ type, category }` rather than `type` alone so the exclusion costs no extra query.

Covered by `test/budgetResolution.integration.test.js`.

### Category mutations use `_id`, not `:name`

All category mutation routes (`PATCH /:id/group`, `PATCH /:id/rename`, `DELETE /:id`) address categories by MongoDB `_id`, not by name. Reasons:

- **Stability** — the URL is unchanged even after a rename.
- **Performance** — `_id` lookup is an indexed equality scan; name-based regex matching is slower and requires escaping special characters.
- **Correctness** — `encodeURIComponent` edge cases (parentheses, `+`, etc.) are avoided entirely.

`getGroupSummary` includes `_id` in each category entry so the frontend can address categories by id after a single data fetch. `listCategories` (`GET /api/category`) also returns `_id` for use by the ManageCategories UI.

Regex escaping is still applied internally in `deleteCategory` and `renameCategory` when matching by category name: the delete check counts `Transaction` documents, and a rename updates `Transaction` and `Snapshot` documents (both store the name as a string, not an `_id` reference).

### Analytics drill-down & filters (client-side)

The Analytics filter bar (category / group / type / amount range) recomputes the charts, not a table below them. It does that **client-side**, with no new endpoint:

- The period's raw transactions are fetched **lazily** through the existing `GET /api/transaction/range/:start/:end`, only once a filter is active or a drill-down is opened. An unfiltered visit costs exactly what it did before.
- `lib/analyticsFilters.js` holds the pure parts — the predicate, the URL encode/decode, and re-aggregation helpers that emit the *same row shape* the analytics endpoint returns, so the charts never learn where the numbers came from. Unit-tested in `lib/analyticsFilters.test.js`.
- Months are bucketed by `monthKey()`, which reads each row's own `transaction_timezone` through a cached `Intl.DateTimeFormat` (browser zone as fallback, `RangeError` on an unknown zone caught). It has to match how `getAnalytics` buckets — `new Date(t.time).getMonth()` moves a late-night charge into the next month and halves `avgMonthly`.
- The group filter needs a category → group map, fetched from `GET /api/category` only when a group filter is actually chosen. Bucketing everything as `other` would flash a false empty state.
- Period **and** filters live in the URL (`tab`, `y`, `m`, `cat`, `grp`, `type`, `min`, `max`), so a view survives a refresh and can be bookmarked. `useSearchParams` requires the page to sit inside a `<Suspense>` boundary. `min=0` is not a filter — it excludes nothing, so it must not flip the page onto the client path.
- **While the filtered set is in flight the page renders the loading skeleton**, not the unfiltered server payload. Chips over whole-period numbers is a lie the user cannot see.
- **A filtered figure never keeps a whole-period label.** Summary cards gain a `(filtered)` suffix; the savings rate is suppressed entirely, because a rate over a subset is arithmetically true and semantically false (`type = income` would always read 100%). Period comparison (`vs Last Month` / `vs My Average`) is hidden for the same reason — the reference payload is server-aggregated and unfiltered.
- The chart `kind` (income vs expense breakdown) falls back to income when the filtered set has no expenses at all, so a `group = income` filter does not render an empty expense chart under a non-zero income card.
- Both month drill-down paths — filtered and not — read the same uncapped period set, so the count in the modal does not change with filter state.

### Top merchants card

`components/TopMerchants.js` sits at the bottom of the Monthly and Yearly tabs and fetches its own period from `GET /api/transaction/merchants`. Unlike the calendar and the filter bar this one is **not** derived client-side: merchant identity is `helpers/merchantKey.ts`, and a second implementation in the browser is exactly the divergence the shared helper exists to prevent.

- The card is **hidden while filters are active**. Its numbers come from the server's grouping of the whole period, so showing them under filter chips would repeat the mistake the `(filtered)` suffix and the suppressed savings rate were added to avoid.
- Each row carries the `txIds` the server grouped, so tapping one opens the shared `TransactionDrilldownModal` off the period set the page already caches — no per-merchant request, and the client never re-derives a key the backend owns.
- Below `sm` the rows are a **stacked list**, not the table: at 390px the usable width is 318px (page `px-4` + card `p-5`), which four money columns cannot share without colliding. The `sm+` table follows the same rules as the category table — `min-w-[440px]`, `whitespace-nowrap`, `overflow-x-auto`, a `sticky left-0` first column and `tabular-nums` amounts.
- Merchant keys render as **text**, so nothing a user types becomes markup. They are built from `[a-z ]`, or from the first 40 characters of the description when it has no Latin letters.

Every chart click lands in one modal, `components/TransactionDrilldownModal.js` — month bars, donut slices, category bars, category rows and Spending Mix segments all use it. Thin segments (a 3% slice, a narrow mix band) are not the only affordance: the donut legend, the category list rows and the mix legend rows are buttons that open the same drill-down.

---

### Insights: one question per surface

Recorded from the Insights ADR (issue #91). Each card on Insights answers one question; two cards that print the same number are one card too many.

- **Runway removed.** Its balance ÷ 30-day burn figure was a weaker copy of the cash-flow card's "Balance runs out", and so was `GET /api/transaction/time-to-zero`, which is gone. The feed's runway line reads the same `GET /api/transaction/runway` response as the card: the page fetches it once and hands it to both. The line takes its day count from `runwayDays` and its tone from `status`, so it cannot warn under a card that says "On track". Past the 120-day horizon it says "at least 120 days".
- **Month Forecast and Payday Runway are one card** (`components/CashFlowCard.js`). It leads with what is left at the next income and shows the arithmetic behind it (balance, bills before payday, pace × days), then the 90-day balance projection, then month-end spend against budget with its own breakdown. Every headline on it must reproduce from the numbers on screen (`lib/cashFlow.js`, `lib/cashFlow.test.js`). `safeToSpendPerDay` is shown only when no budget is set, because the dashboard already gives a daily figure from the budget. A user with no entries sees a prompt instead of a status.
- **Project the balance, not just the spend.** `services/ml/projection.ts` composes what already existed: recurring bills with their intervals, income cadence and the everyday pace. The card states every assumption, names a bill that is overdue instead of projecting it, and assumes no income when income is irregular.
- **Money Recap left Insights.** A monthly artifact does not hold permanent space on a page opened weekly. It shows in the dashboard banner slot for the first 7 days of a month in the viewer's own timezone (`components/MonthTurnRecap.js`, `lib/monthTurn.js`) until it is dismissed, and the monthly email already carries the same readings. The cost is discoverability: someone without the email who does not open the app in that first week will not see the recap. Measure that rather than assume it away.

### Dashboard: one banner at a time

`components/BannerSlot.js` shows at most one banner, in this order: year in review (December and January), Money Recap (first 7 days of a month), `GamificationBanner` (health level-up, streak, budget win, goal milestones, also one at a time), then `SmartNudges`. The shortest-lived go first. Nudges go last because the endpoint nearly always returns one, so anything after it would rarely be seen. A nudge can be hidden until next month (`lib/nudgeDismissals.js`).

- A banner is asked for its content only when its turn comes, and calls `onDone` when it has none, when its request fails or takes longer than 5 seconds (`lib/inTime.js`), or when it is dismissed. Until it knows, it draws a placeholder. So a banner is never swapped for a more important one that answered later.
- Opening the year in review clears its banner until the next month, like dismissing it. Profile keeps a permanent link to the story.
- A new banner must be dismissible or end by itself, or it hides everything after it. For this reason the streak can now be dismissed for the day before anything is logged.
- Dismissals are flags in localStorage and hold no financial data. Money Recap uses `month_recap_hidden_<year>_<month>_<username>`.

### Dashboard: budget left per day

The budget card adds "About $12 a day until the month ends" (`lib/dailyAllowance.js`): budget minus spending, divided by the days left with today included, rounded down to three figures, or to the cent below 10 in a currency that has cents. It uses the numbers already on the card and shows only for the current month, with a budget that is not used up. It replaced the Planner's Daily Budget tool; an old `?tool=daily` link opens "Can I Afford This?".

## CI/CD pipeline

Two workflows in `.github/workflows/`:

**`ci.yml`** runs on pull requests to `main`. Uses `dorny/paths-filter` to detect which subtree changed. The backend job (type check, tests, `npm audit`) runs when `finance-management/**` changed; the frontend job (lint, type check, unit tests, `npm audit`, build) runs when `finance-management-fe/**` changed. A change in `.github/workflows/**` runs both. Every action in both workflows is pinned to a full commit hash with its version in a comment. To update one, change the hash and the comment together.

**`cd.yml`** runs on push to `main`. Same path filtering, so only changed images are rebuilt. Before an image is built, the backend passes its type check and tests, and the frontend passes lint, type check and unit tests. Backend and frontend build jobs run in parallel. Each image is pushed under its commit SHA, then `:latest` moves to it only if `main` has no newer code in that folder, so quick merges cannot leave an older build live. If the newest run fails its gate, `:latest` stays where it was. The deploy job then restarts the server over SSH and fails if the backend does not become ready (see [Deploy over SSH](#deploy-over-ssh)).

**Important:** Changing `docker-compose.yml` or other root-level files does **not** trigger an image rebuild. The server keeps its own copy of the compose file, so make the same edit there and run `docker compose up -d`.

---

## Error monitoring

Two separate Sentry projects:

| Service | SDK | DSN env var | When applied |
|---------|-----|-------------|--------------|
| Backend (Express) | `@sentry/node` | `SENTRY_DSN` | Runtime — add to `.env`, recreate container |
| Frontend (Next.js) | `@sentry/nextjs` | `NEXT_PUBLIC_SENTRY_DSN` | **Build-time** — set as GitHub Actions variable, triggers on next image build |

**Backend:** `Sentry.init()` runs before all other imports in `app.js`, guarded by `NODE_ENV === 'production' && SENTRY_DSN`. `Sentry.setupExpressErrorHandler(app)` registered after all routes. `uncaughtException` and `unhandledRejection` report through `helpers/requestErrors.js#reportAndExit`, which waits up to 2 seconds for the report to leave before it exits. A controller that catches an error answers with `fail(res, error, message)` from the same file: the reason goes to the log and Sentry with the route pattern and the user id, the client gets only `message`, and a value Mongoose cannot read as an id, date or number is answered with a 400 instead. Code that shapes its own reply, such as the MCP and OAuth controllers or a reply that must stay the same for every address, calls `reportError()`. A refused Google credential is logged but not reported. `app.handle` runs each request in its own Sentry scope that holds its method and address, because Bun never sends the signal Sentry uses for this and every report would carry the first request served; a report from work outside a request has no address. `cleanReport` runs on error reports and on timing reports (`beforeSend`, `beforeSendTransaction`). It replaces email addresses in error messages and drops the `authorization`, `cookie`, `set-cookie` and `referer` headers and the parsed cookies, replaces any `SCRUB_KEYS` field in the body with `[redacted]`, redacts the token segment of `request.url`, and removes everything after `?` in it, because a search or a category name can be there. Bun runtime is supported by `@sentry/node` via its Node compatibility layer, verify AsyncLocalStorage-based request context still tags errors with `req.user.id` after any future SDK upgrade.

**Frontend server:** `instrumentation.js` initialises the SDK via the Next.js instrumentation hook. Every event and trace passes through `lib/redactEvent.js`, which hides the secrets in reset, verification and unsubscribe links, in addresses and in the router's state header, and drops cookies and authorization headers.

**Browser:** errors only, with no tracing, Session Replay or breadcrumbs. `instrumentation-client.js`, `app/error.js` and `components/ErrorBoundary.js` call `lib/reportError.js`, which downloads `lib/sentryBrowser.js` (51 KB compressed) the first time something fails. Loading it with every page would add those 51 KB to each first visit; this way a page gains about 0.6 KB. Browser and server events use the same redaction, which also removes everything after `?` or `#` in an address. Nothing is sent without `NEXT_PUBLIC_SENTRY_DSN` or outside production.

**Source maps:** `cd.yml` uploads them to Sentry while it builds the frontend image, so a report names the original file and line. It needs the repository variables `SENTRY_ORG` and `SENTRY_PROJECT` and the repository secret `SENTRY_AUTH_TOKEN`, a Sentry organization token. Without them the build skips the upload. The token reaches the build as a secret mount, so it is not stored in the image, and the maps are deleted after the upload, so the site never serves them.

A new link that carries a secret needs its path or query name in `lib/redactEvent.js`.

---

## Contributing

1. Fork the repo and create a branch from `main`.
2. Run `bun run typecheck` and `bun run test` inside `finance-management/`, and `npm run lint`, `npm run typecheck` and `npm run test` inside `finance-management-fe/`. All must pass.
3. Run `npm run test:e2e` inside `finance-management-fe/` against a running instance.
4. Keep commits focused — one logical change per commit.
5. Update this file if you add new routes, models, environment variables, or change service topology.
