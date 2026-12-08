// @ts-check
// Pure decisions behind the Projects page, kept out of the component so they are testable.
// A project groups spend that crosses categories and has a start and an end (a trip, a
// renovation, a medical episode), which month-and-category analytics cannot see.

/**
 * A project as `GET /api/projects` sends it (dtos/project.dto.js#ProjectResponseDTO).
 * @typedef {{ id?: string, name?: string, budget?: number, spend?: number, remaining?: number|null,
 *   savingsOutflow?: number, txCount?: number, closed?: boolean, startDate?: string,
 *   endDate?: string|null, byCategory?: ProjectCategoryRow[] }} Project
 * @typedef {{ category: string, total: number, count: number }} ProjectCategoryRow
 */

// Above this share of the budget the bar changes tone, while still inside it.
const NEAR_BUDGET_PERCENT = 80;

/** @param {unknown} value @returns {number} */
const toAmount = (value) => (Number.isFinite(value) ? /** @type {number} */ (value) : 0);

/** @param {number} value @param {number} min @param {number} max @returns {number} */
const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

/** @param {Project|null|undefined} project @returns {boolean} */
export const hasBudget = (project) => toAmount(project?.budget) > 0;

// A project with nothing tagged has no spend to report, not a spend of zero.
/** @param {Project|null|undefined} project @returns {boolean} */
export const isEmptyProject = (project) => !(toAmount(project?.txCount) > 0);

// Returns null when no budget is set, which withholds the remaining figure, the percentage,
// the bar and the tone together: they are all the same comparison in a different coat.
/**
 * @typedef {{ budget: number, spend: number, remaining: number, percentUsed: number,
 *   barWidth: number, over: boolean, tone: 'ok'|'near'|'over' }} BudgetState
 * @param {Project} project
 * @returns {BudgetState|null}
 */
export const budgetState = (project) => {
  if (!hasBudget(project)) return null;
  const budget = toAmount(project.budget);
  const spend = toAmount(project.spend);
  // `remaining` comes from the server: only it knows whether savings outflow counts against
  // a project budget. Derived locally only when the field is missing.
  const remaining = Number.isFinite(project.remaining) ? /** @type {number} */ (project.remaining) : budget - spend;
  const percentUsed = Math.round((spend / budget) * 100);
  const over = remaining < 0;
  return {
    budget,
    spend,
    remaining,
    percentUsed,
    barWidth: clamp(percentUsed, 0, 100),
    over,
    tone: over ? 'over' : percentUsed >= NEAR_BUDGET_PERCENT ? 'near' : 'ok',
  };
};

// Breakdown rows, biggest first. `share` is a share of the headline spend sitting right above
// it, so it has a real baseline; it is withheld when that headline is zero.
/** @param {Project|null|undefined} project */
export const categoryRows = (project) => {
  const rows = (project?.byCategory ?? [])
    .filter(row => toAmount(row?.total) > 0)
    .sort((a, b) => b.total - a.total);
  const spend = toAmount(project?.spend);
  const biggest = rows.length ? toAmount(rows[0].total) : 0;
  return rows.map(row => ({
    category: row.category,
    total: toAmount(row.total),
    count: toAmount(row.count),
    share: spend > 0 ? (toAmount(row.total) / spend) * 100 : null,
    barWidth: biggest > 0 ? (toAmount(row.total) / biggest) * 100 : 0,
  }));
};

/** @param {Project} a @param {Project} b @returns {number} */
const byNewestStart = (a, b) => String(b.startDate ?? '').localeCompare(String(a.startDate ?? ''));

// Closed projects stay available behind a disclosure rather than disappearing from the page.
/** @param {Project[]|null|undefined} projects @returns {{ open: Project[], closed: Project[] }} */
export const splitProjects = (projects) => {
  const list = Array.isArray(projects) ? [...projects] : [];
  list.sort(byNewestStart);
  return {
    open: list.filter(p => !p.closed),
    closed: list.filter(p => p.closed),
  };
};

// Date inputs hand over ISO `YYYY-MM-DD`, which compares correctly as a string.
/** @param {{ from?: string|null, to?: string|null }} range */
export const validateDateRange = ({ from, to }) => {
  if (!from || !to) return { valid: false, reason: 'Pick both a start and an end date.' };
  if (to < from) return { valid: false, reason: 'The end date is before the start date.' };
  return { valid: true, reason: null };
};

/** @param {string|number|null|undefined} raw @returns {number|null} */
const parseBudget = (raw) => {
  if (raw == null || String(raw).trim() === '') return 0; // blank means no budget
  const amount = Number(raw);
  if (!Number.isFinite(amount) || amount < 0) return null;
  return amount;
};

// Also shapes the POST body, so the page never assembles one itself.
/** @param {{ name?: string|null, budget?: string|number|null, startDate?: string|null,
 *   endDate?: string|null }} form */
export const validateNewProject = ({ name, budget, startDate, endDate }) => {
  const trimmed = (name ?? '').trim();
  if (!trimmed) return { valid: false, reason: 'Give the project a name.', body: null };
  if (!startDate) return { valid: false, reason: 'Pick the date the project starts.', body: null };
  if (endDate && endDate < startDate) return { valid: false, reason: 'The end date is before the start date.', body: null };
  const amount = parseBudget(budget);
  if (amount === null) return { valid: false, reason: 'Budget must be a positive number, or blank for no budget.', body: null };
  return {
    valid: true,
    reason: null,
    body: { name: trimmed, budget: amount, startDate, endDate: endDate || null },
  };
};

// Formatted in UTC: a bare `YYYY-MM-DD` parses as UTC midnight, which a viewer west of
// Greenwich would otherwise read as the day before.
/** @param {string|number|Date} value @returns {string} */
const formatDay = (value) => new Intl.DateTimeFormat('en-GB', {
  day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC',
}).format(new Date(value));

/** @param {string|null|undefined} startDate @param {string|null|undefined} endDate @returns {string|null} */
export const formatDateRange = (startDate, endDate) => {
  if (!startDate) return null;
  if (!endDate) return `From ${formatDay(startDate)}`;
  return `${formatDay(startDate)} – ${formatDay(endDate)}`;
};

// The API speaks 'YYYY-MM-DD' and DateTimePicker speaks Date, so both hops stay local:
// parsing a bare date as UTC would land on the previous day west of Greenwich.
/** @param {string|null|undefined} value @returns {Date|undefined} */
export function toPickerDate(value) {
  if (!value) return undefined;
  const [y, m, d] = value.split('-').map(Number);
  if (!y || !m || !d) return undefined;
  const parsed = new Date(y, m - 1, d);
  return Number.isNaN(parsed.getTime()) ? undefined : parsed;
}

/** @param {Date|null|undefined} date @returns {string} */
export function toApiDate(date) {
  if (!date || Number.isNaN(date.getTime())) return '';
  /** @param {number} n @returns {string} */
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}
