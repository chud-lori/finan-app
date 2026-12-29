const router = require('express').Router();
const { loginValidatorRules, registerValidatorRules, validate } = require('../helpers/validator');
const { registerUser, loginUser, checkAuth, verifyGoogleToken, deleteAccount, changePassword, logout, logoutAllDevices, getSessions, revokeSession, getConnectors, revokeConnector, forgotPassword, resetPassword, verifyEmail, resendVerification } = require('../controllers/auth');
const authenticateJWT = require('../middleware/authJWT');
const limiter = require('../middleware/rateLimit');

/**
 * @openapi
 * /api/auth/login:
 *   post:
 *     tags:
 *       - Auth
 *     summary: Login user
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - identifier
 *               - password
 *             properties:
 *               identifier:
 *                 type: string
 *                 description: Username or email. The older field name `username` still works
 *                 example: "jajang_aja"
 *               password:
 *                 type: string
 *                 example: "password123"
 *     responses:
 *       200:
 *         description: Login successful. The session is set as an HttpOnly cookie, not returned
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
 *                   example: "Login successful"
 *                 data:
 *                   type: object
 *                   properties:
 *                     user:
 *                       type: object
 *                       properties:
 *                         id:
 *                           type: string
 *                         name:
 *                           type: string
 *       400:
 *         description: A field is not valid, or the account was created with Google and has no password
 *       401:
 *         description: Invalid credentials. The same reply for an unknown user and a wrong password
 *       403:
 *         description: The email address is not verified yet (code EMAIL_NOT_VERIFIED)
 *       409:
 *         description: The account changed during sign-in, try again
 *       422:
 *         description: The identifier or the password is missing
 *       429:
 *         description: Too many requests, or too many failed sign-in attempts for this account
 *       500:
 *         description: Server error
 */
router.post('/login', limiter.byIp(10), loginValidatorRules(), validate, loginUser);

/**
 * @openapi
 * /api/auth/register:
 *   post:
 *     tags:
 *       - Auth
 *     summary: Register user
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - name
 *               - username
 *               - email
 *               - password
 *             properties:
 *               name:
 *                 type: string
 *                 example: "Jajang Aja"
 *               username:
 *                 type: string
 *                 example: "jajan_aja"
 *               email:
 *                 type: string
 *                 example: "jajang@example.com"
 *               password:
 *                 type: string
 *                 example: "password123"
 *     responses:
 *       201:
 *         description: User registered successfully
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
 *                   example: "User created successfully"
 *                 data:
 *                   type: object
 *                   properties:
 *                     user:
 *                       type: object
 *                       properties:
 *                         id:
 *                           type: string
 *                         name:
 *                           type: string
 *                         username:
 *                           type: string
 *                         email:
 *                           type: string
 *                         createdAt:
 *                           type: string
 *                     balance:
 *                       type: object
 *                       properties:
 *                         id:
 *                           type: string
 *                         amount:
 *                           type: number
 *                         updatedAt:
 *                           type: string
 *       400:
 *         description: A field is not valid or is too long
 *       409:
 *         description: The account cannot be created. The reply does not say which field was taken
 *       422:
 *         description: A field is missing, or the password has fewer than 8 characters
 *       500:
 *         description: Server error
 */
router.post('/register', limiter.byIp(10), registerValidatorRules(), validate, registerUser)

/**
 * @openapi
 * /api/auth/check:
 *   get:
 *     tags:
 *       - Auth
 *     summary: Check auth token
 *     security:
 *       - bearerAuth: []
 *     responses:
 *       200:
 *         description: Token is valid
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
 *                   example: "Authorized"
 *                 data:
 *                   type: object
 *                   properties:
 *                     authorized:
 *                       type: boolean
 *                       example: true
 *       401:
 *         description: Unauthorized - No token or invalid token format
 *       403:
 *         description: Forbidden - Invalid token
 *       500:
 *         description: Server error
 */
router.get('/check', authenticateJWT, checkAuth);

/**
 * @openapi
 * /api/auth/google/verify:
 *   post:
 *     tags:
 *       - Auth
 *     summary: Verify Google id_token and sign in
 *     description: |
 *       Accepts the Google credential (id_token) obtained by the frontend via
 *       the Google Identity Services popup. Verifies it server-side with google-auth-library,
 *       then finds or creates a user and sets the session cookie.
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required: [credential]
 *             properties:
 *               credential:
 *                 type: string
 *                 description: Google id_token JWT from the frontend
 *               password:
 *                 type: string
 *                 description: Current password, needed when a Google account is first connected to an account that has one
 *     responses:
 *       200:
 *         description: Login successful. The session is set as an HttpOnly cookie
 *       400:
 *         description: Missing credential
 *       401:
 *         description: Invalid Google token, or a wrong password (code LINK_PASSWORD_INCORRECT)
 *       409:
 *         description: The account has a password and is not connected to Google yet (code LINK_PASSWORD_REQUIRED)
 *       429:
 *         description: Too many failed sign-in attempts for this account
 */
router.post('/google/verify', limiter.byIp(20), verifyGoogleToken);
router.delete('/account', authenticateJWT, limiter.byUser(3), deleteAccount);
router.patch('/password', authenticateJWT, limiter.byUser(5), changePassword);
router.post('/logout', authenticateJWT, logout);
router.post('/logout-all', authenticateJWT, limiter.byUser(5), logoutAllDevices);
router.get('/sessions', authenticateJWT, getSessions);
router.delete('/sessions/:id', authenticateJWT, revokeSession);
router.get('/connectors', authenticateJWT, getConnectors);
router.delete('/connectors/:clientId', authenticateJWT, limiter.byUser(20), revokeConnector);
router.post('/forgot-password', limiter.byIp(5), forgotPassword);
router.post('/reset-password', limiter.byIp(10), resetPassword);
router.get('/verify-email/:token', limiter.byIp(20), verifyEmail);
router.post('/resend-verification', limiter.byIp(5), resendVerification);

module.exports = router;