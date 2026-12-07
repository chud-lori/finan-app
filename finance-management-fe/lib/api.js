const BASE_URL = process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001';

const browserTz = () => {
  try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC'; } catch { return 'UTC'; }
};

// All authenticated requests use HttpOnly cookie (set by backend on login).
// credentials: 'include' tells the browser to send the cookie cross-origin.
const apiFetch = (url, opts = {}) => {
  const { headers, ...rest } = opts;
  return fetch(`${BASE_URL}${url}`, {
    credentials: 'include',
    headers: { 'Content-Type': 'application/json', ...headers },
    ...rest,
  }).then(handleResponse);
};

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
        const isPublic = p === '/' || p === '/login' || p === '/register' ||
          p === '/forgot-password' || p.startsWith('/reset-password') ||
          p.startsWith('/verify-email') || p.startsWith('/auth/');
        if (!isPublic) {
          try { localStorage.removeItem('username'); } catch {}
          const next = `${p}${window.location.search}`;
          // Hard navigation on purpose: a full document load drops the client state
          // belonging to the dead session, where router.push() would keep it alive.
          // eslint-disable-next-line @next/next/no-location-assign-relative-destination
          window.location.href = `/login?next=${encodeURIComponent(next)}`;
        }
      }
    }
    const err = new Error(data.message || `Request failed: ${res.status}`);
    err.code = data.code;
    throw err;
  }
  return data;
};

// ── Auth ──────────────────────────────────────────────────────────────────────

export const register = (body) =>
  fetch(`${BASE_URL}/api/auth/register`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  }).then(handleResponse);

export const login = (identifier, password) =>
  fetch(`${BASE_URL}/api/auth/login`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ identifier, password }),
  }).then(handleResponse);

export const verifyGoogleToken = (credential) =>
  fetch(`${BASE_URL}/api/auth/google/verify`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ credential }),
  }).then(handleResponse);

export const checkAuth = () =>
  apiFetch('/api/auth/check');

export const logout = () =>
  apiFetch('/api/auth/logout', { method: 'POST' });

export const logoutAllDevices = () =>
  apiFetch('/api/auth/logout-all', { method: 'POST' });

export const getSessions = () =>
  apiFetch('/api/auth/sessions');

export const revokeSession = (id) =>
  apiFetch(`/api/auth/sessions/${id}`, { method: 'DELETE' });

export const getConnectors = () =>
  apiFetch('/api/auth/connectors');

export const revokeConnector = (clientId) =>
  apiFetch(`/api/auth/connectors/${encodeURIComponent(clientId)}`, { method: 'DELETE' });

export const verifyEmail = (token) =>
  fetch(`${BASE_URL}/api/auth/verify-email/${encodeURIComponent(token)}`, {
    credentials: 'include',
  }).then(handleResponse);

export const resendVerification = (email) =>
  fetch(`${BASE_URL}/api/auth/resend-verification`, {
    method: 'POST',
    credentials: 'include',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  }).then(handleResponse);

export const deleteAccount = () =>
  apiFetch('/api/auth/account', { method: 'DELETE' });

export const changePassword = (body) =>
  apiFetch('/api/auth/password', { method: 'PATCH', body: JSON.stringify(body) });

export const forgotPassword = (email) =>
  fetch(`${BASE_URL}/api/auth/forgot-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email }),
  }).then(handleResponse);

export const resetPassword = (token, newPassword) =>
  fetch(`${BASE_URL}/api/auth/reset-password`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ token, newPassword }),
  }).then(handleResponse);

// ── Transactions ──────────────────────────────────────────────────────────────

export const getTransactions = (params = {}) => {
  const qs = new URLSearchParams();
  if (params.month)    qs.set('month',    params.month);
  if (params.category) qs.set('category', params.category.toLowerCase());
  if (params.search)   qs.set('search',   params.search);
  if (params.sortBy)   qs.set('sortBy',   params.sortBy);
  if (params.order)    qs.set('order',    params.order);
  if (params.page)     qs.set('page',     params.page);
  if (params.limit)    qs.set('limit',    params.limit);
  qs.set('tz', browserTz());
  // Backend route is GET /api/transaction/:type? where type ∈ {income, expense}.
  // Anything else is treated as "all" and the path stays bare.
  const typePath = (params.type === 'income' || params.type === 'expense') ? `/${params.type}` : '';
  return apiFetch(`/api/transaction${typePath}${qs.toString() ? `?${qs}` : ''}`);
};

export const addTransaction = (body) =>
  apiFetch('/api/transaction', { method: 'POST', body: JSON.stringify(body) });

export const deleteTransaction = (id) =>
  apiFetch(`/api/transaction/${id}`, { method: 'DELETE' });

export const updateTransaction = (id, patch) =>
  apiFetch(`/api/transaction/${id}`, { method: 'PATCH', body: JSON.stringify(patch) });

export const getRangeTransactions = (start, end) =>
  apiFetch(`/api/transaction/range/${start}/${end}?tz=${encodeURIComponent(browserTz())}`);

export const getRecommendation = (monthly, spend) =>
  apiFetch(`/api/transaction/recommendation/${monthly}/${spend}?tz=${encodeURIComponent(browserTz())}`);

export const getCategorySuggestions = (type = null) => {
  const qs = new URLSearchParams({ hour: new Date().getHours() });
  if (type) qs.set('type', type);
  return apiFetch(`/api/transaction/category/suggestions?${qs}`);
};

export const getCategories = (type = null, { recent = false } = {}) => {
  const qs = new URLSearchParams();
  if (type) qs.set('type', type);
  if (recent) { qs.set('sort', 'recent'); qs.set('tz', browserTz()); }
  const q = qs.toString();
  return apiFetch(`/api/transaction/category${q ? `?${q}` : ''}`);
};

export const getAnalytics = (year, month = null) => {
  const qs = new URLSearchParams({ year, tz: browserTz() });
  if (month) qs.set('month', month);
  return apiFetch(`/api/transaction/analytics?${qs}`);
};

// Top merchants for a period. Merchants are derived from description text on
// read, so the period is the only thing to pass.
export const getMerchants = (year, month = null, limit = null) => {
  const qs = new URLSearchParams({ year, tz: browserTz() });
  if (month) qs.set('month', month);
  if (limit) qs.set('limit', limit);
  return apiFetch(`/api/transaction/merchants?${qs}`);
};

export const getAnomalies = () =>
  apiFetch(`/api/transaction/anomalies?tz=${encodeURIComponent(browserTz())}`);

export const getExplainability = (month = null) => {
  const qs = new URLSearchParams({ tz: browserTz() });
  if (month) qs.set('month', month);
  return apiFetch(`/api/transaction/explain?${qs}`);
};

export const getRecurring = () =>
  apiFetch(`/api/transaction/recurring?tz=${encodeURIComponent(browserTz())}`);

export const getTimeToZero = () =>
  apiFetch(`/api/transaction/time-to-zero?tz=${encodeURIComponent(browserTz())}`);

// Money Recap — monthly in-app "wrapped". Pass a YYYY-MM month, or omit for the
// most recent complete month.
export const getRecap = (month = null) => {
  const qs = new URLSearchParams({ tz: browserTz() });
  if (month) qs.set('month', month);
  return apiFetch(`/api/transaction/recap?${qs}`);
};

// Payday Runway — forward safe-to-spend before the next expected income.
export const getRunway = () =>
  apiFetch(`/api/transaction/runway?tz=${encodeURIComponent(browserTz())}`);

// Year-over-year — a complete month against the same month last year. Returns
// available:false when either window has no snapshot, so the card can stay hidden.
export const getYearOverYear = (month = null) => {
  const qs = new URLSearchParams({ tz: browserTz() });
  if (month) qs.set('month', month);
  return apiFetch(`/api/transaction/year-over-year?${qs}`);
};

export const getMLInsights = () =>
  apiFetch(`/api/transaction/ml-insights?tz=${encodeURIComponent(browserTz())}`);

export const refreshMLInsights = () =>
  apiFetch(`/api/transaction/ml-insights/refresh?tz=${encodeURIComponent(browserTz())}`, { method: 'POST' });

export const getActiveMonths = () =>
  apiFetch('/api/transaction/active-months');

export const setBudget = (yearMonth, amount, updateDefault = false) =>
  apiFetch(`/api/transaction/budget/${yearMonth}`, {
    method: 'PUT',
    body: JSON.stringify({ amount, updateDefault }),
  });

// FormData upload — no Content-Type header (browser sets multipart boundary)
export const importCsv = (files) => {
  const form = new FormData();
  const list = Array.isArray(files) ? files : [files];
  list.forEach(f => form.append('files', f));
  form.append('userTimezone', browserTz());
  return fetch(`${BASE_URL}/api/transaction/import/csv`, {
    method: 'POST',
    credentials: 'include',
    body: form,
  }).then(handleResponse);
};

// ── Goals ─────────────────────────────────────────────────────────────────────

export const addGoal = (description, price, kind = 'general', savedAmount = 0) =>
  apiFetch('/api/goal/add', { method: 'POST', body: JSON.stringify({ description, price, kind, savedAmount }) });

export const getAllGoals = () =>
  apiFetch('/api/goal/goals');

export const updateGoal = (id, patch) =>
  apiFetch(`/api/goal/${id}`, { method: 'PATCH', body: JSON.stringify(patch) });

export const deleteGoal = (id) =>
  apiFetch(`/api/goal/${id}`, { method: 'DELETE' });

// ── Net worth ─────────────────────────────────────────────────────────────────

export const getNetWorth = () =>
  apiFetch('/api/networth');

// Replaces the whole balance sheet — the backend recomputes totals and upserts
// the current month's snapshot, so tz decides which month the point lands in.
export const saveNetWorth = (assets, liabilities) =>
  apiFetch(`/api/networth?tz=${encodeURIComponent(browserTz())}`, {
    method: 'PUT',
    body: JSON.stringify({ assets, liabilities }),
  });

export const getNetWorthHistory = (limit = 12) =>
  apiFetch(`/api/networth/history?limit=${limit}`);

// ── Profile ───────────────────────────────────────────────────────────────────

export const getProfile = () =>
  apiFetch('/api/profile');

export const updateIdentity = (body) =>
  apiFetch('/api/profile/identity', { method: 'PATCH', body: JSON.stringify(body) });

export const updatePreferences = (body) =>
  apiFetch('/api/profile/preferences', { method: 'PATCH', body: JSON.stringify(body) });

// Returns a raw Response (CSV blob) — caller handles the blob directly
export const exportTransactions = (params = {}) => {
  const qs = new URLSearchParams({ tz: browserTz(), ...params });
  return fetch(`${BASE_URL}/api/profile/export?${qs}`, { credentials: 'include' });
};

// ── Gamification ──────────────────────────────────────────────────────────────

export const getGamificationSummary = () =>
  apiFetch(`/api/gamification/summary?tz=${encodeURIComponent(browserTz())}`);

// ── Smart recommendations ─────────────────────────────────────────────────────

export const getSmartRecommendations = () =>
  apiFetch(`/api/recommendations?tz=${encodeURIComponent(browserTz())}`);

// One-tap allocation of a surplus or windfall into a goal. Atomic per-goal
// increment server-side; writes the state that suppresses the prompting nudge.
// body: { source: 'surplus'|'windfall', sourceKey, goalId, amount }
export const allocateToGoal = (body) =>
  apiFetch('/api/recommendations/allocate', { method: 'POST', body: JSON.stringify(body) });

// Detects a recent unusually large income (THR / bonus) + returns active goals.
export const getWindfall = () =>
  apiFetch(`/api/recommendations/windfall?tz=${encodeURIComponent(browserTz())}`);

// Zakat-maal estimate from net-worth holdings + social-group giving YTD.
export const getZakat = (nisab = null) => {
  const qs = new URLSearchParams({ tz: browserTz() });
  if (nisab) qs.set('nisab', nisab);
  return apiFetch(`/api/recommendations/zakat?${qs}`);
};

// ── Category groups ───────────────────────────────────────────────────────────

export const getGroupSummary = (month) => {
  const qs = new URLSearchParams({ tz: browserTz() });
  if (month) qs.set('month', month);
  return apiFetch(`/api/category/group-summary?${qs}`);
};

// ── Group budgets (envelope-lite soft caps) ───────────────────────────────────

export const getGroupBudgets = (month) => {
  const qs = new URLSearchParams({ tz: browserTz() });
  if (month) qs.set('month', month);
  return apiFetch(`/api/group-budget?${qs}`);
};

// amount <= 0 / null clears the cap
export const setGroupBudget = (group, amount) =>
  apiFetch(`/api/group-budget/${group}`, {
    method: 'PUT',
    body: JSON.stringify({ amount }),
  });

export const classifyAllCategories = () =>
  apiFetch('/api/category/classify-all', { method: 'POST' });

export const setCategoryGroup = (categoryId, group) =>
  apiFetch(`/api/category/${categoryId}/group`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ group }),
  });

export const listAllCategories = () =>
  apiFetch('/api/category');

export const renameCategoryApi = (categoryId, newName) =>
  apiFetch(`/api/category/${categoryId}/rename`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: newName }),
  });

export const deleteCategoryApi = (categoryId) =>
  apiFetch(`/api/category/${categoryId}`, { method: 'DELETE' });

export const repairCategoryTypes = () =>
  apiFetch('/api/category/repair-types', { method: 'POST' });

// ── Insight dismissals ────────────────────────────────────────────────────────

export const getInsightDismissals = () =>
  apiFetch('/api/insights/dismissals');

export const dismissInsight = ({ kind, subject, reason }) =>
  apiFetch('/api/insights/dismissals', {
    method: 'POST',
    body: JSON.stringify({ kind, subject, reason }),
  });

export const restoreInsight = (id) =>
  apiFetch(`/api/insights/dismissals/${id}`, { method: 'DELETE' });

// ── Projects (spend that spans categories, with a start and an end) ────────────

export const getProjects = () =>
  apiFetch('/api/projects');

export const createProject = (body) =>
  apiFetch('/api/projects', { method: 'POST', body: JSON.stringify(body) });

export const updateProject = (id, patch) =>
  apiFetch(`/api/projects/${id}`, { method: 'PATCH', body: JSON.stringify(patch) });

// Deletes the grouping only — the transactions stay in the ledger.
export const deleteProject = (id) =>
  apiFetch(`/api/projects/${id}`, { method: 'DELETE' });

// Either { transactionIds: [...] } or { from, to } for a trip already spent.
// tz matters for the range form: without it the server reads the day boundaries as UTC.
export const tagProjectTransactions = (id, body) =>
  apiFetch(`/api/projects/${id}/tag?tz=${encodeURIComponent(browserTz())}`, {
    method: 'POST',
    body: JSON.stringify(body),
  });
