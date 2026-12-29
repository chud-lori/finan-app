const router = require('express').Router();
const multer = require('multer');
const authenticateJWT = require('../middleware/authJWT');
const limiter = require('../middleware/rateLimit');
const { transactionValidatorRules, validate } = require('../helpers/validator');
const {
    addTransaction,
    getUserTransaction,
    getCategory,
    seedCategory,
    getByDate,
    getByTimeRange,
    deleteTransaction,
    patchTransaction,
    getRecommendation,
    importCsv,
    previewCsv,
    getSuggestedCategories,
    getPastDescriptions,
} = require('../controllers/transaction');
const {
    getAnalytics,
    getMerchants,
    getAnomalies,
    getExplainability,
    getRecurring,
    getActiveMonths,
    setBudget,
    getMLInsights,
    refreshMLInsights,
    getRecap,
    getYearRecap,
    getYearOverYear,
    getRunway,
} = require('../controllers/transactionAnalytics');

const ALLOWED_CSV_MIMES = new Set(['text/csv', 'text/plain', 'application/csv', 'application/vnd.ms-excel']);
// 15 MB of files, plus room for the form fields around them.
const MAX_UPLOAD_BYTES = 15 * 1024 * 1024 + 16 * 1024;

const refuseUpload = (res, status, message) => {
    // Keep reading, or the browser can report a dropped connection instead of the message.
    res.req.resume();
    return res.status(status).json({ status: 0, message, error: message });
};

// Every file is held in memory, so the total is checked before any of it is read.
const limitUploadSize = (req, res, next) => {
    const size = Number(req.headers['content-length']);
    if (req.headers['transfer-encoding']) return refuseUpload(res, 411, 'The upload did not state its size.');
    if (size > MAX_UPLOAD_BYTES) return refuseUpload(res, 413, 'These files are over 15 MB together. Import fewer at a time.');
    next();
};

const upload = multer({
    storage: multer.memoryStorage(),
    fileFilter: (_req, file, cb) => {
        // Accept standard CSV MIME types; also require .csv extension as a second check.
        // text/plain is included because some OS/browsers send CSV as plain text.
        const validMime = ALLOWED_CSV_MIMES.has(file.mimetype);
        const validExt  = file.originalname.toLowerCase().endsWith('.csv');
        if (validMime && validExt) {
            cb(null, true);
        } else {
            cb(new Error('Only .csv files are allowed'), false);
        }
    },
    limits: {
        fileSize: 5 * 1024 * 1024, // 5 MB per file
    },
});



router.get('/analytics',      authenticateJWT, limiter.byUser(60), getAnalytics);
router.get('/merchants',      authenticateJWT, limiter.byUser(60), getMerchants);
router.get('/anomalies',      authenticateJWT, limiter.byUser(60), getAnomalies);
router.get('/explain',        authenticateJWT, limiter.byUser(60), getExplainability);
router.get('/recurring',      authenticateJWT, limiter.byUser(60), getRecurring);
router.get('/recap',          authenticateJWT, limiter.byUser(30), getRecap);
router.get('/recap/year',     authenticateJWT, limiter.byUser(30), getYearRecap);
router.get('/year-over-year', authenticateJWT, limiter.byUser(30), getYearOverYear);
router.get('/runway',         authenticateJWT, limiter.byUser(30), getRunway);
router.get('/active-months',  authenticateJWT, limiter.byUser(60), getActiveMonths);
router.put('/budget/:yearMonth', authenticateJWT, limiter.byUser(30), setBudget);
router.get('/ml-insights',      authenticateJWT, limiter.byUser(20), getMLInsights);
router.post('/ml-insights/refresh', authenticateJWT, limiter.byUser(10), refreshMLInsights);

/**
 * @openapi
 * /api/transaction/import/csv:
 *   post:
 *     tags:
 *       - Transaction
 *     summary: Import transactions from CSV file
 *     description: |
 *       Upload a CSV file to bulk-import transactions. Expected columns, written as here or all in lower case (Timestamp and Date only as here):
 *       - **Title** or **Description** — transaction description
 *       - **Amount** — numeric or formatted like "Rp1,000,000"
 *       - **Type**: "income" or "expense"; common words such as "credit" and "debit" also work
 *       - **Category** — created when it does not exist yet
 *       - **Date & Time**, **Timestamp**, **Date**, or **Time** — date/time in common formats (M/D/YYYY H:mm:ss, YYYY-MM-DD HH:mm:ss, ISO 8601, etc.)
 *       - **Timezone** (optional) — IANA timezone identifier. A missing or unknown one takes `userTimezone`, then UTC
 *       - **Currency** (optional): three-letter code; falls back to the user's saved preference
 *
 *       A title block above the header row is skipped, so this app's own export can be re-imported.
 *       A file with other column names needs the `columns` field, as returned by `POST /api/transaction/import/csv/preview`.
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         multipart/form-data:
 *           schema:
 *             type: object
 *             properties:
 *               files:
 *                 type: array
 *                 maxItems: 10
 *                 items:
 *                   type: string
 *                   format: binary
 *                 description: CSV files to import, at most 5 MB each
 *               userTimezone:
 *                 type: string
 *                 description: IANA timezone for rows without one
 *               columns:
 *                 type: string
 *                 description: JSON list with one entry per file, the columns from the preview or null
 *     responses:
 *       200:
 *         description: Import completed (check success/failed counts)
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: integer
 *                   example: 1
 *                 message:
 *                   type: string
 *                   example: "CSV import completed"
 *                 data:
 *                   type: object
 *                   properties:
 *                     files:
 *                       type: array
 *                       items:
 *                         type: object
 *                         properties:
 *                           filename:
 *                             type: string
 *                           total:
 *                             type: integer
 *                             example: 50
 *                           success:
 *                             type: integer
 *                             example: 45
 *                           skipped:
 *                             type: integer
 *                             description: Rows already in the ledger
 *                             example: 3
 *                           failed:
 *                             type: integer
 *                             example: 2
 *                           errors:
 *                             type: array
 *                             items:
 *                               type: string
 *                           errorsOmitted:
 *                             type: integer
 *                     totalSuccess:
 *                       type: integer
 *                     totalSkipped:
 *                       type: integer
 *                     totalFailed:
 *                       type: integer
 *       400:
 *         description: No file uploaded, a file over 5 MB, over 20,000 rows in one file, or a row over 64 KB
 *       409:
 *         description: The same user's earlier import is still running
 *       413:
 *         description: The files are over 15 MB together
 *       411:
 *         description: The upload does not state its size
 *       500:
 *         description: Server error
 */
const receive = (accept) => (req, res, next) => {
    accept(req, res, (err) => {
        if (!err) return next();
        if (err instanceof multer.MulterError) {
            const msg = err.code === 'LIMIT_FILE_SIZE' ? 'File too large. The limit is 5 MB per file.'
                      : `Upload error: ${err.message}`;
            return refuseUpload(res, 400, msg);
        }
        return refuseUpload(res, 400, err.message || 'Upload failed');
    });
};

router.post('/import/csv', authenticateJWT, limiter.byUser(10), limitUploadSize, receive(upload.array('files', 10)), importCsv);
// Asked again after every choice in the column picker, so it is allowed more often than the import.
router.post('/import/csv/preview', authenticateJWT, limiter.byUser(40), limitUploadSize, receive(upload.single('file')), previewCsv);

/**
 * @openapi
 * /api/transaction:
 *   post:
 *     tags:
 *       - Transaction
 *     summary: Add a new transaction
 *     description: Creates a new transaction and updates the user's balance accordingly
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - description
 *               - category
 *               - amount
 *               - type
 *               - time
 *               - transaction_timezone
 *             properties:
 *               description:
 *                 type: string
 *                 minLength: 1
 *                 example: "Grocery shopping at supermarket"
 *                 description: Description of the transaction
 *               category:
 *                 type: string
 *                 minLength: 1
 *                 example: "Food & Dining"
 *                 description: Category of the transaction, created when it does not exist yet
 *               amount:
 *                 type: number
 *                 minimum: 0.01
 *                 example: 250000
 *                 description: Amount involved in the transaction
 *               currency:
 *                 type: string
 *                 pattern: '^[A-Z]{3}$'
 *                 example: "IDR"
 *                 description: 3-letter ISO 4217 currency code, in any letter case. Defaults to IDR
 *               type:
 *                 type: string
 *                 enum: [income, expense]
 *                 example: "expense"
 *                 description: Type of transaction
 *               time:
 *                 type: string
 *                 example: "9/27/2025 22:30:00"
 *                 description: Local time as M/D/YYYY H:mm:ss, YYYY-MM-DD HH:mm:ss or ISO 8601
 *               transaction_timezone:
 *                 type: string
 *                 example: "Asia/Jakarta"
 *                 description: IANA timezone identifier
 *     responses:
 *       201:
 *         description: Transaction created successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: integer
 *                   example: 1
 *                 message:
 *                   type: string
 *                   example: "Transaction created successfully"
 *                 data:
 *                   type: object
 *                   properties:
 *                     transaction:
 *                       type: object
 *                       properties:
 *                         id:
 *                           type: string
 *                         description:
 *                           type: string
 *                         amount:
 *                           type: number
 *                         category:
 *                           type: string
 *                         type:
 *                           type: string
 *                         currency:
 *                           type: string
 *                         time:
 *                           type: string
 *                           format: date-time
 *                         transaction_timezone:
 *                           type: string
 *                         createdAt:
 *                           type: string
 *                           format: date-time
 *                         updatedAt:
 *                           type: string
 *                           format: date-time
 *                     balance:
 *                       type: object
 *                       properties:
 *                         id:
 *                           type: string
 *                         amount:
 *                           type: number
 *                         updatedAt:
 *                           type: string
 *                           format: date-time
 *       400:
 *         description: Validation error or invalid data
 *       422:
 *         description: The description, category, amount or type is missing or not valid
 *       404:
 *         description: User balance not found
 *       500:
 *         description: Server error
 */

router.post('', transactionValidatorRules(), validate, authenticateJWT, limiter.byUser(30), addTransaction);

/**
 * @openapi
 * /api/transaction/category:
 *   post:
 *     tags:
 *       - Transaction
 *     summary: Seed transaction categories
 *     description: Populates the database with predefined transaction categories from categories.json
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Categories seeded successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: integer
 *                   example: 1
 *                 message:
 *                   type: string
 *                   example: "Categories seeded"
 *                 data:
 *                   type: object
 *                   properties:
 *                     categories:
 *                       type: array
 *                       items:
 *                         type: object
 *                         properties:
 *                           name:
 *                             type: string
 *                             example: "food"
 *       500:
 *         description: Server error
 */
router.post('/category', authenticateJWT, limiter.byUser(10), seedCategory)

/**
 * @openapi
 * /api/transaction/category:
 *   get:
 *     tags:
 *       - Transaction
 *     summary: Get transaction categories
 *     description: Retrieves available transaction categories, optionally filtered by search term
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: query
 *         name: search
 *         required: false
 *         schema:
 *           type: string
 *         description: Text the category name starts with (case insensitive)
 *         example: "food"
 *       - in: query
 *         name: type
 *         required: false
 *         schema:
 *           type: string
 *           enum: [income, expense]
 *       - in: query
 *         name: sort
 *         required: false
 *         schema:
 *           type: string
 *           enum: [recent]
 *         description: Categories used today come first, then by use over the last 90 days weighted by recency (14-day half-life), ties by name. Unused categories follow in their default order.
 *       - in: query
 *         name: tz
 *         required: false
 *         schema:
 *           type: string
 *         description: IANA timezone that decides what "today" means for sort=recent (default UTC)
 *         example: "Asia/Jakarta"
 *     responses:
 *       200:
 *         description: Categories retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: integer
 *                   example: 1
 *                 message:
 *                   type: string
 *                   example: "Categories retrieved"
 *                 data:
 *                   type: object
 *                   properties:
 *                     categories:
 *                       type: array
 *                       items:
 *                         type: string
 *                       example: ["Food & Dining", "Transportation", "Entertainment"]
 *       500:
 *         description: Server error
 */
router.get('/category/suggestions', authenticateJWT, limiter.byUser(60), getSuggestedCategories);
router.get('/descriptions', authenticateJWT, limiter.byUser(60), getPastDescriptions);
router.get(`/category`, authenticateJWT, limiter.byUser(60), getCategory);

router.get('/date/:date', authenticateJWT, limiter.byUser(60), getByDate);
router.get('/range/:start/:end', authenticateJWT, limiter.byUser(60), getByTimeRange);
router.post('/recommendation', authenticateJWT, limiter.byUser(30), getRecommendation);

/**
 * @openapi
 * /api/transaction/{type}:
 *   get:
 *     tags:
 *       - Transaction
 *     summary: Get user transactions
 *     description: Retrieves a list of transactions for the authenticated user, optionally filtered by type, category, and month.
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: type
 *         required: false
 *         schema:
 *           type: string
 *           enum: [income, expense]
 *         description: Optional transaction type filter ('income' or 'expense'). If omitted, returns all types.
 *       - in: query
 *         name: category
 *         required: false
 *         schema:
 *           type: string
 *         description: Optional category filter (case insensitive).
 *       - in: query
 *         name: month
 *         required: false
 *         schema:
 *           type: string
 *           pattern: '^\d{4}-(0[1-9]|1[0-2])$'
 *         description: Optional month filter in YYYY-MM format.
 *       - in: query
 *         name: scope
 *         required: false
 *         schema:
 *           type: string
 *           enum: [all]
 *         description: With `all`, the list covers every month while the monthly totals still describe `month`.
 *       - in: query
 *         name: search
 *         required: false
 *         schema:
 *           type: string
 *         description: Text to find in the description (case insensitive).
 *       - in: query
 *         name: sortBy
 *         required: false
 *         schema:
 *           type: string
 *           enum: [time, amount, description]
 *           default: time
 *         description: Field to sort by.
 *       - in: query
 *         name: order
 *         required: false
 *         schema:
 *           type: string
 *           enum: [asc, desc]
 *           default: desc
 *         description: Sort direction.
 *       - in: query
 *         name: page
 *         required: false
 *         schema:
 *           type: integer
 *           default: 1
 *         description: Page number.
 *       - in: query
 *         name: limit
 *         required: false
 *         schema:
 *           type: integer
 *           default: 20
 *           maximum: 100
 *         description: Entries per page.
 *       - in: query
 *         name: tz
 *         required: false
 *         schema:
 *           type: string
 *         description: IANA timezone that bounds the month (default UTC).
 *     responses:
 *       200:
 *         description: A list of transactions and the user's current balance.
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: number
 *                   example: 1
 *                 message:
 *                   type: string
 *                   example: user transactions
 *                 data:
 *                   type: object
 *                   properties:
 *                     transactions:
 *                       type: array
 *                       items:
 *                         type: object
 *                         properties:
 *                           id:
 *                             type: string
 *                             description: Unique transaction ID.
 *                           description:
 *                             type: string
 *                           category:
 *                             type: string
 *                           amount:
 *                             type: number
 *                           currency:
 *                             type: string
 *                             description: The 3-letter ISO 4217 currency code for the amount (e.g., IDR).
 *                           type:
 *                             type: string
 *                             enum: [income, expense]
 *                           time:
 *                             type: string
 *                             format: date-time
 *                             description: The transaction date and time stored in **UTC**.
 *                           transaction_timezone:
 *                             type: string
 *                             description: The IANA timezone identifier used when the transaction was originally logged (e.g., Asia/Jakarta).
 *                     balance:
 *                       type: object
 *                       properties:
 *                         amount:
 *                           type: number
 *                           description: The user's current balance amount.
 *                     total:
 *                       type: integer
 *                     page:
 *                       type: integer
 *                     totalPages:
 *                       type: integer
 *                     limit:
 *                       type: integer
 *                     monthlyIncome:
 *                       type: number
 *                     monthlyExpense:
 *                       type: number
 *                       description: Spending without savings categories.
 *                     monthlyBudget:
 *                       type: number
 *       404:
 *         description: Not Found (e.g., invalid path type).
 *       500:
 *         description: Server error.
 */
router.get('/:type?', authenticateJWT, limiter.byUser(60), getUserTransaction);

/**
 * @openapi
 * /api/transaction/date/{date}:
 *   get:
 *     tags:
 *       - Transaction
 *     summary: Get transactions by specific date
 *     description: Retrieves all transactions for a specific date
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: date
 *         required: true
 *         schema:
 *           type: string
 *           format: date
 *         description: Date in YYYY-MM-DD format
 *         example: "2025-01-15"
 *     responses:
 *       200:
 *         description: Transactions retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: integer
 *                   example: 1
 *                 message:
 *                   type: string
 *                   example: "transactions at 2025-01-15"
 *                 data:
 *                   type: object
 *                   properties:
 *                     transactions:
 *                       type: array
 *                       items:
 *                         type: object
 *                         properties:
 *                           id:
 *                             type: string
 *                           description:
 *                             type: string
 *                           amount:
 *                             type: number
 *                           category:
 *                             type: string
 *                           type:
 *                             type: string
 *                           currency:
 *                             type: string
 *                           time:
 *                             type: string
 *                             format: date-time
 *       500:
 *         description: Server error
 */

/**
 * @openapi
 * /api/transaction/range/{start}/{end}:
 *   get:
 *     tags:
 *       - Transaction
 *     summary: Get transactions by date range
 *     description: Retrieves transactions within a specific date range with income/expense summary
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: start
 *         required: true
 *         schema:
 *           type: string
 *           format: date
 *         description: Start date in YYYY-MM-DD format
 *         example: "2025-01-01"
 *       - in: path
 *         name: end
 *         required: true
 *         schema:
 *           type: string
 *           format: date
 *         description: End date in YYYY-MM-DD format
 *         example: "2025-01-31"
 *     responses:
 *       200:
 *         description: Transactions retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: integer
 *                   example: 1
 *                 message:
 *                   type: string
 *                   example: "sum all transaction by date"
 *                 data:
 *                   type: object
 *                   properties:
 *                     income:
 *                       type: number
 *                       description: Total income amount in the range
 *                       example: 5000000
 *                     expense:
 *                       type: number
 *                       description: Total expense amount in the range
 *                       example: 2500000
 *                     transactions:
 *                       type: array
 *                       items:
 *                         type: object
 *                         properties:
 *                           id:
 *                             type: string
 *                           description:
 *                             type: string
 *                           amount:
 *                             type: number
 *                           category:
 *                             type: string
 *                           type:
 *                             type: string
 *                           currency:
 *                             type: string
 *                           time:
 *                             type: string
 *                             format: date-time
 *       500:
 *         description: Server error
 */

/**
 * @openapi
 * /api/transaction/{id}:
 *   delete:
 *     tags:
 *       - Transaction
 *     summary: Delete a transaction
 *     description: Deletes a transaction and updates the user's balance accordingly
 *     security:
 *       - bearerAuth: []
 *     parameters:
 *       - in: path
 *         name: id
 *         required: true
 *         schema:
 *           type: string
 *         description: Transaction ID to delete
 *         example: "507f1f77bcf86cd799439011"
 *     responses:
 *       200:
 *         description: Transaction deleted successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: integer
 *                   example: 1
 *                 message:
 *                   type: string
 *                   example: "delete success"
 *                 data:
 *                   type: object
 *                   properties:
 *                     id:
 *                       type: string
 *                     description:
 *                       type: string
 *                     amount:
 *                       type: number
 *                     category:
 *                       type: string
 *                     type:
 *                       type: string
 *                     currency:
 *                       type: string
 *                     time:
 *                       type: string
 *                       format: date-time
 *       404:
 *         description: Transaction not found
 *       500:
 *         description: Server error
 */
router.patch('/:id', authenticateJWT, limiter.byUser(30), patchTransaction);
router.delete('/:id', authenticateJWT, limiter.byUser(20), deleteTransaction);

/**
 * @openapi
 * /api/transaction/recommendation:
 *   post:
 *     tags:
 *       - Transaction
 *     summary: Get budget recommendation
 *     description: Says whether a planned purchase fits this month's budget, and otherwise whether savings, investments or the emergency fund cover it. Saves nothing
 *     security:
 *       - bearerAuth: []
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [monthly, spend]
 *             properties:
 *               monthly:
 *                 type: number
 *                 description: Monthly budget amount
 *                 example: 2000
 *               spend:
 *                 type: number
 *                 description: Amount you plan to spend
 *                 example: 50
 *     responses:
 *       200:
 *         description: Budget recommendation retrieved successfully
 *         content:
 *           application/json:
 *             schema:
 *               type: object
 *               properties:
 *                 status:
 *                   type: integer
 *                   example: 1
 *                 message:
 *                   type: string
 *                   example: "recommendation"
 *                 data:
 *                   type: object
 *                   properties:
 *                     verdict:
 *                       type: string
 *                       enum: [fits_budget, from_savings, from_investments, uses_emergency_fund, not_enough, over_budget]
 *                     canAfford:
 *                       type: integer
 *                       enum: [0, 1]
 *                       description: 1 for the first three verdicts and 0 for the rest
 *                     resultRecommendation:
 *                       type: integer
 *                       enum: [0, 1]
 *                       description: The same value as canAfford, for older clients
 *                     actualSpend:
 *                       type: number
 *                       description: Spending so far this month, without savings categories
 *                     projectedTotal:
 *                       type: number
 *                       description: Spending expected by the end of the month
 *                     budgetRemaining:
 *                       type: number
 *                       description: The monthly budget minus projectedTotal
 *                     desiredSpend:
 *                       type: number
 *                     dailyBurnRate:
 *                       type: number
 *                     daysElapsed:
 *                       type: integer
 *                     daysRemaining:
 *                       type: integer
 *                     savingsRateWithout:
 *                       type: integer
 *                     savingsRateWith:
 *                       type: integer
 *                     velocityStatus:
 *                       type: string
 *                       enum: [on_track, fast, very_fast]
 *                     cashOnHand:
 *                       type: number
 *                     cashSource:
 *                       type: object
 *                       properties:
 *                         from:
 *                           type: string
 *                           enum: [networth, balance]
 *                         amount:
 *                           type: number
 *                         savedAt:
 *                           type: string
 *                           format: date-time
 *                           nullable: true
 *                     liveBalance:
 *                       type: number
 *                     investments:
 *                       type: number
 *                     emergencyFund:
 *                       type: number
 *                     knowsBalances:
 *                       type: boolean
 *                     projectionConfidence:
 *                       type: string
 *                       enum: [ok, low]
 *       400:
 *         description: The monthly budget or the amount to spend is not valid
 *       500:
 *         description: Server error
 */
module.exports = router;
