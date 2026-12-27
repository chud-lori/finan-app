# Backend Integration Tests

Unit and integration tests for the Finance Management API. The table names the main suites; the folder holds the rest, one file per feature.

---

## Test structure

| File | What it covers |
|------|---------------|
| `setup.js` | In-memory MongoDB setup shared by all suites |
| `app.integration.test.js` | CORS policy, security headers, 404 handling, Swagger availability |
| `auth.integration.test.js` | Register, login, JWT validation, duplicate prevention |
| `transaction.integration.test.js` | Add/delete transactions, balance updates, category management, CSV import, analytics, date range queries, budget recommendation |
| `goal.integration.test.js` | Create goals, savings calculations, goal detail, multi-goal per user |
| `end-to-end.test.js` | Full user journey, multi-user data isolation, error recovery |
| `sessions.integration.test.js` | Logout, password change and log out everywhere; listing and revoking devices |
| `categoryRules.integration.test.js` | Deleting a category in use, group totals for a month |

---

## Running tests

```bash
cd finance-management

bun run test                                      # all suites
bun run test:file test/auth.integration.test.js   # one file
```

---

## Test environment

- **Database:** in-memory MongoDB via `mongodb-memory-server` — no real DB needed
- **Framework:** Mocha + Chai
- **HTTP client:** `chai-http`
- **Isolation:** each test starts with a clean database state
- **Rate limiting:** disabled in `NODE_ENV=test` (no-op middleware)

---

## Coverage

- ✅ Request/response validation and DTO normalization
- ✅ Authentication: JWT issue, sessions ended by logout and password change
- ✅ Linking a Google sign-in to an existing account, including the password asked for before the first link. The check of Google's own signature is stubbed
- ✅ Input sanitization (HTML/null-byte stripping)
- ✅ Balance calculation on transaction create/delete
- ✅ Category scoping per user
- ✅ CSV import (valid rows, skipped rows, error reporting)
- ✅ Multi-user data isolation
- ✅ Error handling and edge cases
