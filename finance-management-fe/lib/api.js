// @ts-check

/**
 * Shapes crossing the wire. The backend answers with BaseResponseDTO
 * (finance-management/dtos/base.dto.js), so status is 1 for success and 0 for failure.
 * @typedef {{ status: number, message: string, data?: any, error?: any, code?: string }} ApiResponse
 * @typedef {Error & { code?: string, status?: number }} ApiError
 * @typedef {{ month?: string, category?: string, search?: string, sortBy?: string,
 *   order?: string, page?: number, limit?: number, type?: string, scope?: string }} TransactionQuery
 * @typedef {{ measure: 'total'|'count'|'biggest'|'latest'|'top_category'|'average_per_month'|'average_per_purchase',
 *   type: 'spending'|'saving'|'income', categories: string[], words: string[], period: string, compare: string }} AskFilter
 * @typedef {{ period: { from: string, to: string }, value: number|null, total: number, count: number }} AskFigures
 * `value` is null when nothing was found. At most 50 entries are sent, so `count` can be higher.
 * For the biggest entry, `times` says how often it was paid and `oneOff` is the biggest one that does not repeat.
 * @typedef {{ _id: string, description: string, amount: number, category: string, time: string }} AskEntry
 * @typedef {AskFigures & { filter: AskFilter, categories: { name: string, total: number, count: number }[],
 *   entries: AskEntry[], compare: AskFigures|null, times?: number, oneOff?: AskEntry|null }} AskAnswer
 */

import { clearSession } from '@/lib/clearSession';
import { isPublicPath } from '@/lib/publicPaths';

const BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

const browserTz = () => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; }
};

// All authenticated requests use HttpOnly cookie (set by backend on login).
// credentials: 'include' tells the browser to send the cookie cross-origin.
/** @param {string} url @param {RequestInit} [opts] @returns {Promise<ApiResponse>} */
const apiFetch = (url, opts = {}) => {
  const { headers, ...rest } = opts;
  return fetch(`${BASE_URL}${url}`, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...headers },
    ...rest,
  }).then(handleResponse);
};

/** @param {Response} res @returns {Promise<ApiResponse>} */
const handleResponse = async (res) => {
  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    throw new Error(`Server error (${res.status}) — expected JSON but got ${contentType || 'unknown content type'}. Check that the API is reachable.`);
  }
  const data = await res.json();
  if (!res.ok) {
    // Session expired / revoked — redirect to login from protected pages only
    // EMAIL_NOT_VERIFIED is a 403 that should NOT trigger auto-redirect
    if ((res.status === 401 || res.status === 403) && data.code !== 'EMAIL_NOT_VERIFIED') {
      if (typeof window !== 'undefined') {
        const p = window.location.pathname;
        if (!isPublicPath(p)) {
          const next = `${p}${window.location.search}`;
          clearSession(`/login?next=${encodeURIComponent(next)}`);
        }
      }
    }
    /** @type {ApiError} */
    const err = new Error(data.message || `Request failed: ${res.status}`);
    err.code = data.code;
    err.status = res.status;
    throw err;
  }
  return data;
};

// ── Auth ──────────────────────────────────────────────────────────────────────

/** @param {Record<string, any>} body */
export const register = (body) =>
  fetch(`${BASE_URL}/api/auth/register`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).then(handleResponse);

/** @param {string} identifier @param {string} password */
export const login = (identifier, password) =>
  fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier, password }),
  }).then(handleResponse);

/** @param {string} credential @param {string} [password] */
export const verifyGoogleToken = (credential, password) =>
  fetch(`${BASE_URL}/api/auth/google/verify`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ credential, password }),
  }).then(handleResponse);

export const checkAuth = () =>
  apiFetch('/api/auth/check');

export const logout = () =>
  apiFetch('/api/auth/logout', { method: 'POST' });

export const logoutAllDevices = () =>
  apiFetch('/api/auth/logout-all', { method: 'POST' });

export const getSessions = () =>
  apiFetch('/api/auth/sessions');

/** @param {string} id */
export const revokeSession = (id) =>
  apiFetch(`/api/auth/sessions/${id}`, { method: 'DELETE' });

export const getConnectors = () =>
  apiFetch('/api/auth/connectors');

/** @param {string} clientId */
export const revokeConnector = (clientId) =>
  apiFetch(`/api/auth/connectors/${encodeURIComponent(clientId)}`, { method: 'DELETE' });

/** @param {string} token */
export const verifyEmail = (token) =>
  fetch(`${BASE_URL}/api/auth/verify-email/${encodeURIComponent(token)}`, {
    credentials: 'include',
  }).then(handleResponse);

/** @param {string} token */
export const unsubscribeEmails = (token) =>
  fetch(`${BASE_URL}/api/email/unsubscribe?token=${encodeURIComponent(token)}`, { method: 'POST' }).then(handleResponse);

/** @param {string} email */
export const resendVerification = (email) =>
  fetch(`${BASE_URL}/api/auth/resend-verification`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  }).then(handleResponse);

/** @param {string} [currentPassword] */
export const deleteAccount = (currentPassword) =>
  apiFetch('/api/auth/account', { method: 'DELETE', body: JSON.stringify({ currentPassword }) });

/** @param {Record<string, any>} body */
export const changePassword = (body) =>
  apiFetch('/api/auth/password', { method: 'PATCH', body: JSON.stringify(body) });

/** @param {string} email */
export const forgotPassword = (email) =>
  fetch(`${BASE_URL}/api/auth/forgot-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  }).then(handleResponse);

/** @param {string} token @param {string} newPassword */
export const resetPassword = (token, newPassword) =>
  fetch(`${BASE_URL}/api/auth/reset-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, newPassword }),
  }).then(handleResponse);

// ── Transactions ──────────────────────────────────────────────────────────────

/** @param {TransactionQuery} [params] */
export const getTransactions = (params = {}) => {
  const qs = new URLSearchParams();
  if (params.month)    qs.set('month',    params.month);
  if (params.category) qs.set('category', params.category.toLowerCase());
  if (params.search)   qs.set('search',   params.search);
  if (params.scope)    qs.set('scope',    params.scope);
  if (params.sortBy)   qs.set('sortBy',   params.sortBy);
  if (params.order)    qs.set('order',    params.order);
  if (params.page)     qs.set('page',     String(params.page));
  if (params.limit)    qs.set('limit',    String(params.limit));
  qs.set('tz', browserTz());
  // Backend route is GET /api/transaction/:type? where type ∈ {income, expense}.
  // Anything else is treated as "all" and the path stays bare.
  const typePath = (params.type === 'income' || params.type === 'expense') ? `/${params.type}` : '';
  return apiFetch(`/api/transaction${typePath}${qs.toString() ? `?${qs}` : ''}`);
};

/** @param {Record<string, any>} body */
export const addTransaction = (body) =>
  apiFetch('/api/transaction', { method: 'POST', body: JSON.stringify(body) });

/** @param {string} id */
export const deleteTransaction = (id) =>
  apiFetch(`/api/transaction/${id}`, { method: 'DELETE' });

/** @param {string} id @param {Record<string, any>} patch */
export const updateTransaction = (id, patch) =>
  apiFetch(`/api/transaction/${id}`, { method: 'PATCH', body: JSON.stringify(patch) });

/** @param {string} start @param {string} end */
export const getRangeTransactions = (start, end) =>
  apiFetch(`/api/transaction/range/${start}/${end}?tz=${encodeURIComponent(browserTz())}`);

/** @param {number} monthly @param {number} spend */
export const getRecommendation = (monthly, spend) =>
  apiFetch(`/api/transaction/recommendation?tz=${encodeURIComponent(browserTz())}`, {
    method: 'POST', body: JSON.stringify({ monthly, spend }),
  });

/** @param {string|null} [type] */
export const getCategorySuggestions = (type = null) => {
  const qs = new URLSearchParams({ hour: String(new Date().getHours()) });
  if (type) qs.set('type', type);
  return apiFetch(`/api/transaction/category/suggestions?${qs}`);
};

// Everything at once and no search text, so what the user types never reaches a URL.
export const getPastDescriptions = () =>
  apiFetch('/api/transaction/descriptions');

/** @param {string|null} [type] @param {{ recent?: boolean }} [opts] */
export const getCategories = (type = null, { recent = false } = {}) => {
  const qs = new URLSearchParams();
  if (type) qs.set('type', type);
  if (recent) { qs.set('sort', 'recent'); qs.set('tz', browserTz()); }
  const q = qs.toString();
  return apiFetch(`/api/transaction/category${q ? `?${q}` : ''}`);
};

/** @param {number|string} year @param {number|string|null} [month] */
export const getAnalytics = (year, month = null) => {
  const qs = new URLSearchParams({ year: String(year), tz: browserTz() });
  if (month) qs.set('month', String(month));
  return apiFetch(`/api/transaction/analytics?${qs}`);
};

// Top merchants for a period. Merchants are derived from description text on
// read, so the period is the only thing to pass.
/** @param {number|string} year @param {number|string|null} [month] @param {number|null} [limit] */
export const getMerchants = (year, month = null, limit = null) => {
  const qs = new URLSearchParams({ year: String(year), tz: browserTz() });
  if (month) qs.set('month', String(month));
  if (limit) qs.set('limit', String(limit));
  return apiFetch(`/api/transaction/merchants?${qs}`);
};

export const getAnomalies = () =>
  apiFetch(`/api/transaction/anomalies?tz=${encodeURIComponent(browserTz())}`);

/** @param {string|null} [month] */
export const getExplainability = (month = null) => {
  const qs = new URLSearchParams({ tz: browserTz() });
  if (month) qs.set('month', String(month));
  return apiFetch(`/api/transaction/explain?${qs}`);
};

export const getRecurring = () =>
  apiFetch(`/api/transaction/recurring?tz=${encodeURIComponent(browserTz())}`);

// Money Recap — monthly in-app "wrapped". Pass a YYYY-MM month, or omit for the
// most recent complete month.
/** @param {string|null} [month] */
export const getRecap = (month = null) => {
  const qs = new URLSearchParams({ tz: browserTz() });
  if (month) qs.set('month', String(month));
  return apiFetch(`/api/transaction/recap?${qs}`);
};

// The server picks the year worth telling, which in January is the last one.
export const getYearRecap = () =>
  apiFetch(`/api/transaction/recap/year?tz=${encodeURIComponent(browserTz())}`);

// Payday Runway — forward safe-to-spend before the next expected income.
export const getRunway = () =>
  apiFetch(`/api/transaction/runway?tz=${encodeURIComponent(browserTz())}`);

// Year-over-year — a complete month against the same month last year. Returns
// available:false when either window has no snapshot, so the card can stay hidden.
/** @param {string|null} [month] */
export const getYearOverYear = (month = null) => {
  const qs = new URLSearchParams({ tz: browserTz() });
  if (month) qs.set('month', String(month));
  return apiFetch(`/api/transaction/year-over-year?${qs}`);
};

export const getMLInsights = () =>
  apiFetch(`/api/transaction/ml-insights?tz=${encodeURIComponent(browserTz())}`);

export const refreshMLInsights = () =>
  apiFetch(`/api/transaction/ml-insights/refresh?tz=${encodeURIComponent(browserTz())}`, { method: 'POST' });

export const getActiveMonths = () =>
  apiFetch('/api/transaction/active-months');

/** @param {string} yearMonth @param {number} amount @param {boolean} [updateDefault] */
export const setBudget = (yearMonth, amount, updateDefault = false) =>
  apiFetch(`/api/transaction/budget/${yearMonth}`, {
    method: 'PUT',
    body: JSON.stringify({ amount, updateDefault }),
  });

// FormData upload — no Content-Type header (browser sets multipart boundary)
/** @param {File|File[]} files @param {(Record<string, any>|null)[]} [columns] one entry per file, null where the import knows the names */
export const importCsv = (files, columns) => {
  const form = new FormData();
  const list = Array.isArray(files) ? files : [files];
  list.forEach(f => form.append('files', f));
  if (columns) form.append('columns', JSON.stringify(columns));
  form.append('userTimezone', browserTz());
  return fetch(`${BASE_URL}/api/transaction/import/csv`, {
    method: 'POST',
    credentials: 'include',
    body: form,
  }).then(handleResponse);
};

/** What the import would make of a file, or its best guess without columns. Saves nothing. @param {File} file @param {Record<string, any>|null} columns @param {AbortSignal} [signal] */
export const previewCsv = (file, columns, signal) => {
  const form = new FormData();
  form.append('file', file);
  if (columns) form.append('columns', JSON.stringify(columns));
  form.append('userTimezone', browserTz());
  return fetch(`${BASE_URL}/api/transaction/import/csv/preview`, {
    method: 'POST',
    credentials: 'include',
    body: form,
    signal,
  }).then(handleResponse);
};

// ── Goals ─────────────────────────────────────────────────────────────────────

/** @param {string} description @param {number} price @param {string} [kind] @param {number} [savedAmount] */
export const addGoal = (description, price, kind = 'general', savedAmount = 0) =>
  apiFetch('/api/goal/add', { method: 'POST', body: JSON.stringify({ description, price, kind, savedAmount }) });

export const getAllGoals = () =>
  apiFetch('/api/goal/goals');

/** @param {string} id @param {Record<string, any>} patch */
export const updateGoal = (id, patch) =>
  apiFetch(`/api/goal/${id}`, { method: 'PATCH', body: JSON.stringify(patch) });

/** @param {string} id */
export const deleteGoal = (id) =>
  apiFetch(`/api/goal/${id}`, { method: 'DELETE' });

// ── Net worth ─────────────────────────────────────────────────────────────────

export const getNetWorth = () =>
  apiFetch('/api/networth');

// Replaces the whole balance sheet — the backend recomputes totals and upserts
// the current month's snapshot, so tz decides which month the point lands in.
/** @param {Array<Record<string, any>>} assets @param {Array<Record<string, any>>} liabilities */
export const saveNetWorth = (assets, liabilities) =>
  apiFetch(`/api/networth?tz=${encodeURIComponent(browserTz())}`, {
    method: 'PUT',
    body: JSON.stringify({ assets, liabilities }),
  });

/** @param {number} [limit] */
export const getNetWorthHistory = (limit = 12) =>
  apiFetch(`/api/networth/history?limit=${limit}`);

// ── Profile ───────────────────────────────────────────────────────────────────

export const getProfile = () =>
  apiFetch('/api/profile');

/** @param {Record<string, any>} body */
export const updateIdentity = (body) =>
  apiFetch('/api/profile/identity', { method: 'PATCH', body: JSON.stringify(body) });

/** States what the user really has. No transaction is written. @param {number} amount */
export const setBalance = (amount) =>
  apiFetch('/api/profile/balance', { method: 'PUT', body: JSON.stringify({ amount }) });

/** @param {Record<string, any>} body */
export const updatePreferences = (body) =>
  apiFetch('/api/profile/preferences', { method: 'PATCH', body: JSON.stringify(body) });

// Returns a raw Response (CSV blob) — caller handles the blob directly
/** @param {Record<string, string>} [params] @returns {Promise<Response>} */
export const exportTransactions = (params = {}) => {
  const qs = new URLSearchParams({ tz: browserTz(), ...params });
  return fetch(`${BASE_URL}/api/profile/export?${qs}`, { credentials: 'include' });
};

// ── AI ────────────────────────────────────────────────────────────────────────

export const getAiStatus = () =>
  apiFetch('/api/ai/status');

/** @param {string} question */
export const askMoney = (question) =>
  apiFetch('/api/ai/ask', { method: 'POST', body: JSON.stringify({ question, tz: browserTz() }) });

/** The answer for a corrected filter. Uses no AI and no request. @param {AskFilter} filter */
export const answerFilter = (filter) =>
  apiFetch('/api/ai/answer', { method: 'POST', body: JSON.stringify({ filter, tz: browserTz() }) });

/** One of the user's own categories for a new entry, or null. @param {string} description @param {'income'|'expense'} type */
export const suggestCategory = (description, type) =>
  apiFetch('/api/ai/category', { method: 'POST', body: JSON.stringify({ description, type }) });

// ── Gamification ──────────────────────────────────────────────────────────────

export const getGamificationSummary = () =>
  apiFetch(`/api/gamification/summary?tz=${encodeURIComponent(browserTz())}`);

// ── Smart recommendations ─────────────────────────────────────────────────────

export const getSmartRecommendations = () =>
  apiFetch(`/api/recommendations?tz=${encodeURIComponent(browserTz())}`);

// One-tap allocation of a surplus or windfall into a goal. Atomic per-goal
// increment server-side; writes the state that suppresses the prompting nudge.
// body: { source: 'surplus'|'windfall', sourceKey, goalId, amount }
/** @param {{ source: string, sourceKey?: string, goalId: string, amount: number }} body */
export const allocateToGoal = (body) =>
  apiFetch('/api/recommendations/allocate', { method: 'POST', body: JSON.stringify(body) });

// Detects a recent unusually large income (THR / bonus) + returns active goals.
export const getWindfall = () =>
  apiFetch(`/api/recommendations/windfall?tz=${encodeURIComponent(browserTz())}`);

// Zakat-maal estimate from net-worth holdings + social-group giving YTD.
/** @param {number|null} [nisab] */
export const getZakat = (nisab = null) => {
  const qs = new URLSearchParams({ tz: browserTz() });
  if (nisab) qs.set('nisab', String(nisab));
  return apiFetch(`/api/recommendations/zakat?${qs}`);
};

// ── Category groups ───────────────────────────────────────────────────────────

/** @param {string} [month] */
export const getGroupSummary = (month) => {
  const qs = new URLSearchParams({ tz: browserTz() });
  if (month) qs.set('month', String(month));
  return apiFetch(`/api/category/group-summary?${qs}`);
};

// ── Group budgets (envelope-lite soft caps) ───────────────────────────────────

/** @param {string} [month] */
export const getGroupBudgets = (month) => {
  const qs = new URLSearchParams({ tz: browserTz() });
  if (month) qs.set('month', String(month));
  return apiFetch(`/api/group-budget?${qs}`);
};

// amount <= 0 / null clears the cap
/** @param {string} group @param {number|null} amount */
export const setGroupBudget = (group, amount) =>
  apiFetch(`/api/group-budget/${group}`, {
    method: 'PUT',
    body: JSON.stringify({ amount }),
  });

export const classifyAllCategories = () =>
  apiFetch('/api/category/classify-all', { method: 'POST' });

/** @param {string} categoryId @param {string} group */
export const setCategoryGroup = (categoryId, group) =>
  apiFetch(`/api/category/${categoryId}/group`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ group }),
  });

export const listAllCategories = () =>
  apiFetch('/api/category');

/** @param {string} categoryId @param {string} newName */
export const renameCategoryApi = (categoryId, newName) =>
  apiFetch(`/api/category/${categoryId}/rename`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: newName }),
  });

/** @param {string} categoryId */
export const deleteCategoryApi = (categoryId) =>
  apiFetch(`/api/category/${categoryId}`, { method: 'DELETE' });

export const repairCategoryTypes = () =>
  apiFetch('/api/category/repair-types', { method: 'POST' });

// ── Insight dismissals ────────────────────────────────────────────────────────

export const getInsightDismissals = () =>
  apiFetch('/api/insights/dismissals');

/** @param {{ kind: string, subject: string, reason?: string }} arg */
export const dismissInsight = ({ kind, subject, reason }) =>
  apiFetch('/api/insights/dismissals', {
    method: 'POST',
    body: JSON.stringify({ kind, subject, reason }),
  });

/** @param {string} id */
export const restoreInsight = (id) =>
  apiFetch(`/api/insights/dismissals/${id}`, { method: 'DELETE' });

// ── Projects (spend that spans categories, with a start and an end) ────────────

export const getProjects = () =>
  apiFetch('/api/projects');

/** @param {Record<string, any>} body */
export const createProject = (body) =>
  apiFetch('/api/projects', { method: 'POST', body: JSON.stringify(body) });

/** @param {string} id @param {Record<string, any>} patch */
export const updateProject = (id, patch) =>
  apiFetch(`/api/projects/${id}`, { method: 'PATCH', body: JSON.stringify(patch) });

// Deletes the grouping only — the transactions stay in the ledger.
/** @param {string} id */
export const deleteProject = (id) =>
  apiFetch(`/api/projects/${id}`, { method: 'DELETE' });

// Either { transactionIds: [...] } or { from, to } for a trip already spent.
// tz matters for the range form: without it the server reads the day boundaries as UTC.
/** @param {string} id @param {Record<string, any>} body */
export const tagProjectTransactions = (id, body) =>
  apiFetch(`/api/projects/${id}/tag?tz=${encodeURIComponent(browserTz())}`, {
    method: 'POST',
    body: JSON.stringify(body),
  });

/** @param {string} id @param {number} page @param {number} limit */
export const getProjectTransactions = (id, page, limit) =>
  apiFetch(`/api/projects/${id}/transactions?page=${page}&limit=${limit}`);

// Takes the entry out of the project only. The transaction itself is not changed.
/** @param {string} id @param {string} transactionId */
export const untagProjectTransaction = (id, transactionId) =>
  apiFetch(`/api/projects/${id}/tag/${transactionId}`, { method: 'DELETE' });
