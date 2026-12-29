const crypto = require('crypto');
const { OAuth2Client } = require('google-auth-library');
const UAParser = require('ua-parser-js');
const User = require('../models/user.model');
const Balance = require('../models/balance.model');
const PasswordReset = require('../models/passwordReset.model');
const EmailVerification = require('../models/emailVerification.model');
const Session = require('../models/session.model');
const OAuthToken = require('../models/oauthToken.model');
const OAuthClient = require('../models/oauthClient.model');
const OAuthGrant = require('../models/oauthGrant.model');
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const {SECRET_TOKEN, FE_URL, GOOGLE_CLIENT_ID} = require('../config/keys');
const logger = require("../helpers/logger");
const { fail, reportError } = require('../helpers/requestErrors');
const { sendPasswordResetEmail, sendVerificationEmail } = require('../helpers/mailer');
const { seedDefaultCategories } = require('../helpers/seedDefaultCategories');
const { track } = require('../helpers/backgroundJobs');
const limiter = require('../middleware/rateLimit');

// Compared against when no user matches, so an unknown identifier costs the same bcrypt time as a
// wrong password. The value never authenticates anything: it is a hash of random bytes.
const DUMMY_PASSWORD_HASH = bcrypt.hashSync(require('crypto').randomBytes(32).toString('hex'), 10);
const {
    RegisterRequestDTO,
    LoginRequestDTO,
    RegisterResponseDTO,
    AuthCheckResponseDTO,
    BaseResponseDTO,
    MAX_EMAIL_LENGTH,
    PASSWORD_TOO_LONG,
    isPasswordTooLong,
} = require('../dtos/auth.dto');

const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days

// Tokens are stored hashed — the raw token only ever lives in the user's inbox.
const hashToken = (raw) => crypto.createHash('sha256').update(raw).digest('hex');

// Keyed on the identifier alone, so rotating source IPs cannot reset the budget.
const LOGIN_MAX_FAILURES = 5;
const LOGIN_FAILURE_WINDOW_MS = 15 * 60 * 1000;
const loginThrottleKey = (identifier) => `login:${identifier.trim().toLowerCase()}`;
const TOO_MANY_FAILURES_MESSAGE = 'Too many failed sign-in attempts. Try again in 15 minutes.';

const REGISTER_CONFLICT_MESSAGE = 'That account cannot be created. If you already have one, sign in or reset your password.';

const COOKIE_OPTS = {
    httpOnly: true,
    secure:   process.env.NODE_ENV === 'production',
    sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
    maxAge:   SESSION_TTL_MS,
};

// clearCookie must NOT carry maxAge — it overrides the expires:epoch and the cookie is never cleared.
const CLEAR_COOKIE_OPTS = {
    httpOnly: true,
    secure:   process.env.NODE_ENV === 'production',
    sameSite: process.env.NODE_ENV === 'production' ? 'none' : 'lax',
    path:     '/',
};

// Status 409, because the frontend reads a 401 here as an expired Google sign-in.
const SIGN_IN_INTERRUPTED = 'Your account changed while you were signing in. Please try again.';

// `user` must be the document the credential was checked against. Returns false when nobody was signed in.
const createSession = async (user, token, req, res) => {
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');

    const ua      = new UAParser(req.headers['user-agent'] || '').getResult();
    const browser = [ua.browser?.name, ua.browser?.version].filter(Boolean).join(' ') || 'Unknown browser';
    const os      = [ua.os?.name, ua.os?.version].filter(Boolean).join(' ') || 'Unknown OS';
    const deviceName = `${browser} on ${os}`;

    await Session.create({
        user:      user._id,
        tokenHash,
        device: {
            name:    deviceName,
            browser,
            os,
            // req.ip resolves X-Forwarded-For under `trust proxy`; reading the header
            // directly takes the client-controlled end, so a caller can choose what
            // this device list shows.
            ip: req.ip || 'unknown',
        },
        expiresAt: new Date(Date.now() + SESSION_TTL_MS),
    });

    // Read after the insert: whoever raises tokenVersion deletes sessions next, so one of the two catches this row.
    const current = await User.findById(user._id).select('tokenVersion').lean();
    if (!current || (current.tokenVersion || 0) !== (user.tokenVersion || 0)) {
        await Session.deleteOne({ tokenHash });
        return false;
    }

    res.cookie('token', token, COOKIE_OPTS);
    return true;
};

const registerUser = async (req, res, next) => {
  try {
    const registerDTO = new RegisterRequestDTO(req.body);
    const validationErrors = registerDTO.validate();
    if (validationErrors.length > 0) {
      return res.status(400).json(BaseResponseDTO.error(validationErrors[0], validationErrors));
    }

    // One reply for every conflict: naming the field that clashed confirms which
    // usernames and addresses exist to anyone who asks.
    const conflict = () => res.status(409).json(BaseResponseDTO.error(REGISTER_CONFLICT_MESSAGE));

    const existingUserByUsername = await User.findOne({ username: registerDTO.username });
    if (existingUserByUsername) return conflict();

    const existingUserByEmail = await User.findOne({ email: registerDTO.email });
    if (existingUserByEmail) return conflict();

    const isTest = process.env.NODE_ENV === 'test';

    const newUser = new User({
      name: registerDTO.name,
      username: registerDTO.username,
      email: registerDTO.email,
      password: registerDTO.password,
      emailVerified: isTest, // auto-verified in test env so login works immediately
    });

    const salt = await bcrypt.genSalt(10);
    const hash = await bcrypt.hash(newUser.password, salt);
    newUser.password = hash;

    const savedUser = await newUser.save();

    const newBalance = new Balance({
      user: savedUser._id,
      amount: 0
    });

    const savedBalance = await newBalance.save();

    track(seedDefaultCategories(savedUser._id).catch(err =>
        reportError(err, 'Category seeding', savedUser._id)
    ));

    // Non-blocking: a mail failure must not fail registration.
    if (!isTest) {
      try {
        const verifyToken = crypto.randomBytes(32).toString('hex');
        await EmailVerification.create({
          user:      savedUser._id,
          tokenHash: hashToken(verifyToken),
          expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000), // 24 hours
        });
        const verifyUrl = `${FE_URL}/verify-email/${verifyToken}`;
        await sendVerificationEmail(savedUser.email, verifyUrl);
      } catch (mailErr) {
        reportError(mailErr, 'Verification email', savedUser._id);
      }
    }

    const responseDTO = new RegisterResponseDTO(savedUser, savedBalance);
    const message = isTest
      ? 'User created successfully'
      : 'User created successfully. Please check your email to verify your account.';
    res.status(201).json(BaseResponseDTO.success(message, responseDTO));

  } catch (error) {
    if (error.code === 11000) return res.status(409).json(BaseResponseDTO.error(REGISTER_CONFLICT_MESSAGE));
    fail(res, error);
  }
}

// Counted before the slow comparison, so tries sent together cannot all pass the check.
const spendLoginTry = (key) => {
  if (!limiter.peek(key, LOGIN_MAX_FAILURES, LOGIN_FAILURE_WINDOW_MS)) return false;
  limiter.check(key, LOGIN_MAX_FAILURES, LOGIN_FAILURE_WINDOW_MS);
  return true;
};

const loginUser = async (req, res, next) => {
  let refundKey = null; // Every outcome except a wrong password gives the try back.
  try {
    const loginDTO = new LoginRequestDTO(req.body);
    // Never log the raw identifier — failed logins would funnel guessed PII into the log files.
    const validationErrors = loginDTO.validate();
    if (validationErrors.length > 0) {
      return res.status(400).json(BaseResponseDTO.error('Validation failed', validationErrors));
    }

    // Checked before the lookup so a throttled identifier cannot be told apart
    // from an unthrottled one, and kept only on a failed credential check.
    const throttleKey = loginThrottleKey(loginDTO.identifier);
    if (!spendLoginTry(throttleKey)) {
      return res.status(429).json(BaseResponseDTO.error(TOO_MANY_FAILURES_MESSAGE));
    }
    refundKey = throttleKey;

    // Anti-enumeration: "no such user" and "wrong password" must return the same generic 401.
    const isEmail = loginDTO.identifier.includes('@');
    const user = isEmail
      ? await User.findOne({ email: loginDTO.identifier.toLowerCase() })
      : await User.findOne({ username: loginDTO.identifier });

    const invalid = () => {
      refundKey = null;
      logger.warn('Auth Login: invalid credentials');
      return res.status(401).json(BaseResponseDTO.error('Invalid credentials'));
    };

    if (!user) {
        // Spend the same bcrypt time as a real comparison: returning early made an unknown
        // identifier answer an order of magnitude faster than a wrong password.
        await bcrypt.compare(loginDTO.password, DUMMY_PASSWORD_HASH);
        return invalid();
    }

    // Deliberate enumeration exception: without it the user has no signal to use the Google button.
    if (!user.password) {
      return res.status(400).json(BaseResponseDTO.error('This account was created with Google. Please sign in with Google.'));
    }

    // Must stay distinguishable — apiFetch keys the resend-verification CTA off EMAIL_NOT_VERIFIED.
    if (user.emailVerified === false) {
      return res.status(403).json({ ...BaseResponseDTO.error('Please verify your email before signing in.'), code: 'EMAIL_NOT_VERIFIED' });
    }

    const isMatch = await bcrypt.compare(loginDTO.password, user.password);
    if (!isMatch) return invalid();

    const payload = {
      id: user._id,
      name: user.name,
      // iat is second-resolution, so without this two logins in one second collide on Session.tokenHash.
      jti: crypto.randomUUID(),
    };

    const token = jwt.sign(payload, SECRET_TOKEN, { expiresIn: '7d' });
    if (!await createSession(user, token, req, res)) {
      return res.status(409).json(BaseResponseDTO.error(SIGN_IN_INTERRUPTED));
    }

    logger.info(`Auth Login: user ${user._id} signed in`);
    track(User.findByIdAndUpdate(user._id, { lastLoginAt: new Date() }).catch(() => {}));

    res.status(200).json(BaseResponseDTO.success('Login successful', {
        user: { id: user._id, name: user.name },
    }));

  } catch (error) {
    fail(res, error);
  } finally {
    if (refundKey) limiter.refund(refundKey);
  }
}

const checkAuth = (req, res) => {
    const responseDTO = new AuthCheckResponseDTO(true);
    res.status(200).json(BaseResponseDTO.success('Authorized', {
        ...responseDTO,
        user: { id: req.user.id, name: req.user.name },
    }));
};

const googleClient = new OAuth2Client(GOOGLE_CLIENT_ID);

class LinkRefused extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const confirmLinkPassword = async (user, password) => {
  if (typeof password !== 'string' || !password) {
    throw new LinkRefused(409, 'LINK_PASSWORD_REQUIRED', 'Enter the password of your existing account to connect Google.');
  }
  const throttleKey = loginThrottleKey(user.email);
  if (!spendLoginTry(throttleKey)) {
    throw new LinkRefused(429, 'LINK_THROTTLED', TOO_MANY_FAILURES_MESSAGE);
  }
  if (!await bcrypt.compare(password, user.password)) {
    throw new LinkRefused(401, 'LINK_PASSWORD_INCORRECT', 'That password is not correct.');
  }
  limiter.refund(throttleKey);
};

const findOrCreateGoogleUser = async (googleId, email, name, password) => {
  let user = await User.findOne({ googleId });
  if (user) return user;

  user = await User.findOne({ email });
  if (user) {
    if (user.password && user.emailVerified !== false) await confirmLinkPassword(user, password);
    user.googleId = googleId;
    // A password on an address nobody proved belongs to them was set by whoever
    // registered first, so proving the address now retires that credential.
    if (user.password && user.emailVerified === false) {
      user.password = undefined;
      user.tokenVersion = (user.tokenVersion || 0) + 1;
      logger.warn(`Google link retired an unverified local password for user ${user._id}`);
    }
    user.emailVerified = true;
    await user.save();
    return user;
  }

  const baseUsername = email.split('@')[0].replace(/[^a-zA-Z0-9_]/g, '').slice(0, 20);
  const username = `${baseUsername}_${Math.random().toString(36).slice(2, 6)}`;
  user = new User({ name, username, email, googleId });
  const saved = await user.save();
  await new Balance({ user: saved._id, amount: 0 }).save();
  track(seedDefaultCategories(saved._id).catch(err =>
      reportError(err, 'Category seeding', saved._id)
  ));
  return saved;
};

const verifyGoogleToken = async (req, res) => {
  try {
    const { credential, password } = req.body;
    if (!credential) {
      return res.status(400).json(BaseResponseDTO.error('Google credential is required'));
    }

    const ticket = await googleClient.verifyIdToken({
      idToken: credential,
      audience: GOOGLE_CLIENT_ID,
    });

    const { sub: googleId, email, name, email_verified: googleVerified } = ticket.getPayload();
    if (!googleVerified) {
      logger.warn('Google verify: rejected a token whose email claim is unverified');
      return res.status(401).json(BaseResponseDTO.error('Authentication failed'));
    }

    const user = await findOrCreateGoogleUser(googleId, email, name, password);

    const token = jwt.sign({ id: user._id, name: user.name, jti: crypto.randomUUID() }, SECRET_TOKEN, { expiresIn: '7d' });
    if (!await createSession(user, token, req, res)) {
      return res.status(409).json(BaseResponseDTO.error(SIGN_IN_INTERRUPTED));
    }
    logger.info(`Google verify: issued token for user ${user._id}`);
    track(User.findByIdAndUpdate(user._id, { lastLoginAt: new Date() }).catch(() => {}));

    res.status(200).json(BaseResponseDTO.success('Login successful', {
        user: { id: user._id, name: user.name },
    }));
  } catch (error) {
    if (error instanceof LinkRefused) {
      return res.status(error.status).json({ ...BaseResponseDTO.error(error.message), code: error.code });
    }
    // Only a refused credential is the caller's; the rest is a fault of ours.
    if (/^(Mongo|Validation)/.test(error.name)) return fail(res, error);
    logger.error(`Google verify error: ${error.message}`);
    res.status(401).json(BaseResponseDTO.error('Authentication failed'));
  }
};

const deleteAccount = async (req, res) => {
    try {
        const userId = req.user.id;
        const { currentPassword } = req.body;

        const user = await User.findById(userId).select('password');
        if (user?.password) {
            // 400 rather than 401, which the frontend reads as a session that has ended.
            if (typeof currentPassword !== 'string' || !currentPassword) {
                return res.status(400).json(BaseResponseDTO.error('Current password is required'));
            }
            const isMatch = await bcrypt.compare(currentPassword, user.password);
            if (!isMatch) return res.status(400).json(BaseResponseDTO.error('Current password is incorrect'));
        }

        // Every user-scoped collection must be listed here, or the "all data deleted" promise is false.
        const userScopedModels = [
            require('../models/transaction.model'),
            require('../models/category.model'),
            require('../models/goal.model'),
            require('../models/budget.model'),
            require('../models/groupBudget.model'),
            require('../models/preference.model'),
            require('../models/snapshot.model'),
            require('../models/mlinsight.model'),
            require('../models/passwordReset.model'),
            require('../models/emailVerification.model'),
            require('../models/netWorth.model'),
            require('../models/netWorthSnapshot.model'),
            require('../models/allocation.model'),
            require('../models/insightDismissal.model'),
            require('../models/project.model'),
            require('../models/emailReport.model'),
            require('../models/oauthGrant.model'),
            require('../models/oauthToken.model'),
            require('../models/aiUsage.model'),
        ];

        await Promise.all([
            ...userScopedModels.map(Model => Model.deleteMany({ user: userId })),
            Balance.deleteOne({ user: userId }),
            // Without this the JWT cookie stays valid for 7 days against a ghost user record.
            Session.deleteMany({ user: userId }),
        ]);
        await User.deleteOne({ _id: userId });
        // A sign-in that landed during the deletes; later ones are refused because the user is gone.
        await Session.deleteMany({ user: userId });

        res.clearCookie('token', CLEAR_COOKIE_OPTS);

        logger.info(`Account deleted: ${userId}`);
        res.status(200).json(BaseResponseDTO.success('Account and all data deleted successfully'));
    } catch (error) {
        fail(res, error);
    }
};

const changePassword = async (req, res) => {
  try {
    const userId = req.user.id;
    const { currentPassword, newPassword } = req.body;

    if (!newPassword || newPassword.length < 8) {
      return res.status(400).json(BaseResponseDTO.error('New password must be at least 8 characters'));
    }
    if (isPasswordTooLong(newPassword)) return res.status(400).json(BaseResponseDTO.error(PASSWORD_TOO_LONG));

    const user = await User.findById(userId).select('password googleId');
    if (!user) return res.status(404).json(BaseResponseDTO.error('User not found'));
    if (!user.password) {
      return res.status(400).json(BaseResponseDTO.error('Google accounts cannot change password here'));
    }

    if ([currentPassword, newPassword].some((value) => typeof value !== 'string' || !value)) {
      return res.status(400).json(BaseResponseDTO.error('Current and new password are required'));
    }

    const isMatch = await bcrypt.compare(currentPassword, user.password);
    if (!isMatch) return res.status(400).json(BaseResponseDTO.error('Current password is incorrect'));

    const salt = await bcrypt.genSalt(10);
    const hash = await bcrypt.hash(newPassword, salt);
    await User.findByIdAndUpdate(userId, { password: hash, $inc: { tokenVersion: 1 } });
    await Session.deleteMany({ user: userId });
    // A connector token outlives a session, so recovery has to cut it too.
    await OAuthToken.updateMany({ user: userId, revokedAt: null }, { revokedAt: new Date() });
    res.clearCookie('token', CLEAR_COOKIE_OPTS);

    res.status(200).json(BaseResponseDTO.success('Password changed. Please log in again.'));
  } catch (e) {
    fail(res, e, 'Failed to change password');
  }
};

const logout = async (req, res) => {
    try {
        const tokenHash = crypto.createHash('sha256').update(req.token).digest('hex');
        await Session.deleteOne({ tokenHash });
        res.clearCookie('token', CLEAR_COOKIE_OPTS);
        res.status(200).json(BaseResponseDTO.success('Logged out successfully.'));
    } catch (e) {
        fail(res, e, 'Failed to logout');
    }
};

const logoutAllDevices = async (req, res) => {
    try {
        // Raised before the sessions go, as createSession relies on.
        await User.findByIdAndUpdate(req.user.id, { $inc: { tokenVersion: 1 } });
        await Session.deleteMany({ user: req.user.id });
        // A connector token outlives a session, so "log out everywhere" has to cut it too.
        await OAuthToken.updateMany({ user: req.user.id, revokedAt: null }, { revokedAt: new Date() });
        res.clearCookie('token', CLEAR_COOKIE_OPTS);
        res.status(200).json(BaseResponseDTO.success('All sessions invalidated. Please log in again.'));
    } catch (e) {
        fail(res, e, 'Failed to logout all devices');
    }
};

const getSessions = async (req, res) => {
    try {
        const sessions = await Session.find({ user: req.user.id })
            .select('device createdAt lastSeen expiresAt')
            .sort({ lastSeen: -1 })
            .lean();

        const currentHash = crypto.createHash('sha256').update(req.token).digest('hex');
        const data = sessions.map(s => ({
            id:        s._id,
            device:    s.device,
            createdAt: s.createdAt,
            lastSeen:  s.lastSeen,
            isCurrent: String(s._id) === String(req.sessionId),
        }));

        res.status(200).json(BaseResponseDTO.success('Sessions retrieved', { sessions: data }));
    } catch (e) {
        fail(res, e, 'Failed to retrieve sessions');
    }
};

const revokeSession = async (req, res) => {
    try {
        const { id } = req.params;
        if (String(id) === String(req.sessionId)) {
            return res.status(400).json(BaseResponseDTO.error('Use /logout to end your current session'));
        }
        const result = await Session.deleteOne({ _id: id, user: req.user.id });
        if (result.deletedCount === 0) {
            return res.status(404).json(BaseResponseDTO.error('Session not found'));
        }
        res.status(200).json(BaseResponseDTO.success('Session revoked'));
    } catch (e) {
        fail(res, e, 'Failed to revoke session');
    }
};

const getConnectors = async (req, res) => {
    try {
        const tokens = await OAuthToken.find({ user: req.user.id, revokedAt: null, expiresAt: { $gt: new Date() } })
            .select('clientId scope authorisedAt lastUsedAt createdAt')
            .lean();

        const byClient = new Map();
        for (const t of tokens) {
            const entry = byClient.get(t.clientId) || { scopes: new Set(), authorisedAt: null, lastUsedAt: null };
            (t.scope || []).forEach(s => entry.scopes.add(s));
            const authorisedAt = t.authorisedAt || t.createdAt;
            if (!entry.authorisedAt || authorisedAt < entry.authorisedAt) entry.authorisedAt = authorisedAt;
            if (t.lastUsedAt && (!entry.lastUsedAt || t.lastUsedAt > entry.lastUsedAt)) entry.lastUsedAt = t.lastUsedAt;
            byClient.set(t.clientId, entry);
        }

        const clients = await OAuthClient.find({ clientId: { $in: [...byClient.keys()] } })
            .select('clientId clientName')
            .lean();
        const names = new Map(clients.map(c => [c.clientId, c.clientName]));

        const data = [...byClient.entries()]
            .map(([clientId, e]) => ({
                id:           clientId,
                name:         names.get(clientId) || 'Unknown application',
                scopes:       [...e.scopes],
                authorisedAt: e.authorisedAt,
                lastUsedAt:   e.lastUsedAt,
            }))
            .sort((a, b) => new Date(b.lastUsedAt || b.authorisedAt) - new Date(a.lastUsedAt || a.authorisedAt));

        res.status(200).json(BaseResponseDTO.success('Connectors retrieved', { connectors: data }));
    } catch (e) {
        fail(res, e, 'Failed to retrieve connectors');
    }
};

const revokeConnector = async (req, res) => {
    try {
        const clientId = String(req.params.clientId);
        // Scoped to req.user, so another user's client id matches nothing and reads as not found.
        const result = await OAuthToken.updateMany(
            { user: req.user.id, clientId, revokedAt: null },
            { revokedAt: new Date() },
        );
        // An unspent code would otherwise mint a fresh pair after the revoke.
        await OAuthGrant.deleteMany({ user: req.user.id, clientId });
        if (result.matchedCount === 0) {
            return res.status(404).json(BaseResponseDTO.error('Connector not found'));
        }
        res.status(200).json(BaseResponseDTO.success('Connector revoked'));
    } catch (e) {
        fail(res, e, 'Failed to revoke connector');
    }
};

const forgotPassword = async (req, res) => {
  // Always return 200 to prevent user enumeration
  const OK = () => res.status(200).json(BaseResponseDTO.success('If that email is registered, a reset link has been sent'));
  try {
    const rawEmail = (req.body.email || '').trim().toLowerCase();
    if (!rawEmail) return res.status(400).json(BaseResponseDTO.error('Email is required'));
    if (rawEmail.length > MAX_EMAIL_LENGTH) return res.status(400).json(BaseResponseDTO.error(`Email must be ${MAX_EMAIL_LENGTH} characters or fewer`));

    // Per-email throttle, checked before the existence lookup so it can't leak account presence.
    const allowed = limiter.check(`forgot-pw:${rawEmail}`, 1, 10 * 60 * 1000);
    if (!allowed) return OK();

    const user = await User.findOne({ email: rawEmail });
    if (!user || !user.password) return OK();

    await PasswordReset.deleteMany({ user: user._id });

    const token     = crypto.randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + 60 * 60 * 1000); // 1 hour
    await PasswordReset.create({ user: user._id, tokenHash: hashToken(token), expiresAt });

    const resetUrl = `${FE_URL}/reset-password/${token}`;
    await sendPasswordResetEmail(user.email, resetUrl);

    return OK();
  } catch (err) {
    reportError(err, 'Forgot password');
    return OK(); // still 200 to avoid leaking info
  }
};

const resetPassword = async (req, res) => {
  try {
    const { token, newPassword } = req.body;
    if ([token, newPassword].some((value) => typeof value !== 'string' || !value)) {
      return res.status(400).json(BaseResponseDTO.error('Token and new password are required'));
    }
    if (newPassword.length < 8) {
      return res.status(400).json(BaseResponseDTO.error('Password must be at least 8 characters'));
    }
    if (isPasswordTooLong(newPassword)) return res.status(400).json(BaseResponseDTO.error(PASSWORD_TOO_LONG));

    const record = await PasswordReset.findOne({
      tokenHash: hashToken(token),
      used:      false,
      expiresAt: { $gt: new Date() },
    });
    if (!record) {
      return res.status(400).json(BaseResponseDTO.error('Invalid or expired reset link. Please request a new one.'));
    }

    const salt = await bcrypt.genSalt(10);
    const hash = await bcrypt.hash(newPassword, salt);

    const user = await User.findByIdAndUpdate(record.user, {
        password: hash,
        $inc: { tokenVersion: 1 },
    });
    // Failures against the old password should not keep its owner out.
    if (user) [user.email, user.username].forEach((name) => limiter.clear(loginThrottleKey(name)));
    await Session.deleteMany({ user: record.user });
    // A connector token outlives a session, so recovery has to cut it too.
    await OAuthToken.updateMany({ user: record.user, revokedAt: null }, { revokedAt: new Date() });

    record.used = true;
    await record.save();

    res.status(200).json(BaseResponseDTO.success('Password reset successfully. You can now log in.'));
  } catch (err) {
    fail(res, err, 'Failed to reset password');
  }
};

const verifyEmail = async (req, res) => {
  try {
    const { token } = req.params;
    if (!token) return res.status(400).json(BaseResponseDTO.error('Verification token is required'));

    const record = await EmailVerification.findOne({ tokenHash: hashToken(token), expiresAt: { $gt: new Date() } });
    if (!record) {
      return res.status(400).json(BaseResponseDTO.error('Invalid or expired verification link. Please request a new one.'));
    }

    await User.findByIdAndUpdate(record.user, { emailVerified: true });
    await EmailVerification.deleteOne({ _id: record._id });

    logger.info(`Email verified for user ${record.user}`);
    res.status(200).json(BaseResponseDTO.success('Email verified successfully. You can now sign in.'));
  } catch (err) {
    fail(res, err, 'Failed to verify email');
  }
};

const resendVerification = async (req, res) => {
  // Always return 200 to prevent user enumeration
  const OK = () => res.status(200).json(BaseResponseDTO.success('If that account exists and is unverified, a new verification email has been sent'));
  try {
    const rawEmail = (req.body.email || '').trim().toLowerCase();
    if (!rawEmail) return res.status(400).json(BaseResponseDTO.error('Email is required'));
    if (rawEmail.length > MAX_EMAIL_LENGTH) return res.status(400).json(BaseResponseDTO.error(`Email must be ${MAX_EMAIL_LENGTH} characters or fewer`));

    // Per-email throttle, checked before the existence lookup so it can't leak account presence.
    if (!limiter.check(`resend-verify:${rawEmail}`, 1, 10 * 60 * 1000)) return OK();

    const user = await User.findOne({ email: rawEmail });
    if (!user || user.emailVerified !== false) return OK();

    await EmailVerification.deleteMany({ user: user._id });

    const verifyToken = crypto.randomBytes(32).toString('hex');
    await EmailVerification.create({
      user:      user._id,
      tokenHash: hashToken(verifyToken),
      expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
    });

    const verifyUrl = `${FE_URL}/verify-email/${verifyToken}`;
    await sendVerificationEmail(user.email, verifyUrl);

    return OK();
  } catch (err) {
    reportError(err, 'Resend verification');
    return OK();
  }
};

module.exports = { registerUser, loginUser, checkAuth, verifyGoogleToken, findOrCreateGoogleUser, deleteAccount, changePassword, logout, logoutAllDevices, getSessions, revokeSession, getConnectors, revokeConnector, forgotPassword, resetPassword, verifyEmail, resendVerification };
