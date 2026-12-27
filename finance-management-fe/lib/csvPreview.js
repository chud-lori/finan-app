// @ts-check

// The import finds the header with the same words (stripPreamble in controllers/transaction.js).
const HEADER_WORDS = ['description', 'title', 'amount', 'type', 'category'];

/** @param {string} line */
const cellsOf = (line) => {
  /** @type {string[]} */
  const cells = [];
  let cell = '', quoted = false;
  for (const char of line) {
    if (char === '"') quoted = !quoted;
    else if (char === ',' && !quoted) { cells.push(cell.trim()); cell = ''; }
    else cell += char;
  }
  return [...cells, cell.trim()];
};

/**
 * The header and first three rows of a CSV, past any title block above the header.
 * @param {string} text @returns {{ headers: string[], rows: string[][] } | null}
 */
export function csvPreview(text) {
  const lines = text.split('\n').map(line => line.trim()).filter(Boolean);
  const headerAt = lines.findIndex(line => {
    const cells = cellsOf(line.toLowerCase());
    return HEADER_WORDS.filter(word => cells.includes(word)).length >= 2;
  });
  const [headers, ...rows] = lines.slice(Math.max(headerAt, 0)).slice(0, 4).map(cellsOf);
  return headers ? { headers, rows } : null;
}
