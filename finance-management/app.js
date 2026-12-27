const Sentry = require('@sentry/node');
// Zero-dependency local module, so requiring it here cannot pre-empt Sentry's instrumentation.
const { redactUrl } = require('./helpers/redactUrl');

// Sentry must be initialised before any other import.
if (process.env.NODE_ENV === 'production' && process.env.SENTRY_DSN) {
    // Sentry's own scrubber misses "email"/"identifier" — add any new auth-style body field here.
    const SCRUB_KEYS = new Set([
        'password', 'newpassword', 'currentpassword',
        'token', 'tokenhash', 'secret',
        'email', 'identifier',
        'access_token', 'refresh_token', 'client_secret',
        'code', 'code_verifier', 'consent_token', 'credential',
    ]);
    const scrub = (obj) => {
        if (!obj || typeof obj !== 'object') return obj;
        for (const k of Object.keys(obj)) {
            if (SCRUB_KEYS.has(k.toLowerCase())) obj[k] = '[redacted]';
            else if (typeof obj[k] === 'object') scrub(obj[k]);
        }
        return obj;
    };
    // A query string is immutable and passed by value, so scrub() can never redact one in place.
    const scrubQueryString = (qs) => {
        const params = new URLSearchParams(qs);
        let redacted = false;
        for (const k of [...params.keys()]) {
            if (SCRUB_KEYS.has(k.toLowerCase())) {
                params.set(k, '[redacted]');
                redacted = true;
            }
        }
        return redacted ? params.toString() : qs;
    };
    const cleanReport = (event) => {
        const { request } = event;
        if (request) {
            if (request.url) {
                const [path, qs] = redactUrl(request.url).split('?');
                request.url = qs ? `${path}?${scrubQueryString(qs)}` : path;
            }
            if (request.headers) {
                delete request.headers.authorization;
                delete request.headers.cookie;
                delete request.headers['set-cookie'];
                // The reset page keeps its token in the address, which the browser sends along here.
                delete request.headers.referer;
            }
            delete request.cookies;
            if (request.data) scrub(request.data);
            if (request.query_string) {
                request.query_string = typeof request.query_string === 'string'
                    ? scrubQueryString(request.query_string)
                    : scrub(request.query_string);
            }
        }
        if (event.user) {
            delete event.user.email;
            delete event.user.ip_address;
        }
        // A database or mail error can quote the address it was given.
        for (const reason of event.exception?.values || []) {
            reason.value = reason.value?.replace(/[^\s"'<>]+@[^\s"'<>]+/g, '[email]');
        }
        return event;
    };
    Sentry.init({
        dsn: process.env.SENTRY_DSN,
        tracesSampleRate: 0.2,
        integrations: [
            Sentry.expressIntegration(),
            Sentry.mongooseIntegration(),
        ],
        beforeSend: cleanReport,
        beforeSendTransaction: cleanReport,
    });
}

const express = require('express');
const morgan = require('morgan');
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const connectDB = require("./config/db");
const csrfGuard = require('./middleware/csrfGuard');
const { handleRequestError, reportAndExit } = require('./helpers/requestErrors');
const {PORT: port, HOST: host, FE_URL, PUBLIC_URL} = require("./config/keys");
const logger = require("./helpers/logger");
const { verifyMailer } = require('./helpers/mailer');
const { startMonthlyReportSweeper } = require('./services/monthlyReport');
const mongoose = require('mongoose');

const app = express();

// Sentry forks a scope per request from a Node signal that Bun never sends, and otherwise keeps the first request for good.
// Wrapped here, not in a middleware, because Sentry already writes to the scope when the first one runs.
const handle = app.handle;
app.handle = (req, res, next) => Sentry.withIsolationScope((scope) => {
    const [, query] = req.url.split('?');
    scope.setSDKProcessingMetadata({ normalizedRequest: {
        method: req.method, url: `${PUBLIC_URL}${req.url}`, query_string: query,
    } });
    handle.call(app, req, res, next);
});

// Without this req.ip is nginx's address and the per-IP rate limiter buckets everyone under one key.
app.set('trust proxy', 1);
// Every query value is then a string or a list of strings, never an object.
app.set('query parser', 'simple');

logger.stream = {
    write: function(message, encoding){
        const data = JSON.parse(message);
        data.url = redactUrl(data.url);
        return logger.info("accesslog", data);
    }
};

const morganJSONFormat = () => JSON.stringify({
    method: ':method',
    url: ':url',
    http_version: ':http-version',
    remote_addr: ':remote-addr',
    response_time: ':response-time',
    status: ':status',
    content_length: ':res[content-length]',
    user_agent: ':user-agent',
});

app.use(cors({
    origin:      FE_URL,
    credentials: true,   // required for HttpOnly cookie to be sent cross-origin
    methods:     ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type'],
}));
app.use('/api', (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
app.use(cookieParser());
app.use(csrfGuard);
app.use(helmet({
  // API-only, no HTML rendered; HSTS is handled by the nginx proxy in front.
  contentSecurityPolicy: false,
  crossOriginResourcePolicy: { policy: 'cross-origin' },
}));
app.use(morgan(morganJSONFormat(), {
    stream: logger.stream
}));
// Do NOT mount express.urlencoded() — JSON-only is what forces cross-site form POSTs into a rejected preflight.
app.use(express.json({ limit: '100kb' }));

if (process.env.NODE_ENV !== 'production') {
    // Required here rather than at module load: config/swagger builds the spec from ./routers/*.js
    // on require and then holds it for the process lifetime, in a mount production never reaches.
    const swaggerUi = require('swagger-ui-express');
    const swaggerSpec = require('./config/swagger');
    app.use('/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));
}
const authRoutes = require('./routers/auth');
const transactionRoutes = require('./routers/transaction');
const goalRoutes = require('./routers/goal');
const profileRoutes = require('./routers/profile');
const gamificationRoutes = require('./routers/gamification');
const recommendationRoutes = require('./routers/recommendation');
const categoryRoutes = require('./routers/category');
const netWorthRoutes = require('./routers/netWorth');
const groupBudgetRoutes = require('./routers/groupBudget');
const insightRoutes = require('./routers/insight');
const projectRoutes = require('./routers/project');
const emailRoutes = require('./routers/email');
const aiRoutes = require('./routers/ai');
const oauthRoutes = require('./routers/oauth');
const mcpRoutes = require('./routers/mcp');
const { getProtectedResourceMetadata, getAuthorizationServerMetadata } = require('./controllers/oauth');
// Routes
app.get("/", (req, res) => res.json("HEHHHH"));
app.get('/health', (_req, res) => {
    res.json({ status: 1, message: 'alive' });
});
app.get('/ready', (_req, res) => {
    const ready = mongoose.connection.readyState === 1;
    res.status(ready ? 200 : 503).json({
        status: ready ? 1 : 0,
        message: ready ? 'ready' : 'database not ready',
        data: {
            db: ready ? 'connected' : 'disconnected',
        },
    });
});
app.use('/api/auth', authRoutes);
app.use('/api/transaction', transactionRoutes);
app.use('/api/goal', goalRoutes);
app.use('/api/profile', profileRoutes);
app.use('/api/gamification', gamificationRoutes);
app.use('/api/recommendations', recommendationRoutes);
app.use('/api/category', categoryRoutes);
app.use('/api/networth', netWorthRoutes);
app.use('/api/group-budget', groupBudgetRoutes);
app.use('/api/insights', insightRoutes);
app.use('/api/projects', projectRoutes);
app.use('/api/email', emailRoutes);
app.use('/api/ai', aiRoutes);

// RFC 9728 inserts the resource path into the well-known URL, so a client
// looking for https://host/mcp asks for .../oauth-protected-resource/mcp.
// Clients differ on whether they try the bare path too, so both are served.
app.get('/.well-known/oauth-protected-resource', getProtectedResourceMetadata);
app.get('/.well-known/oauth-protected-resource/mcp', getProtectedResourceMetadata);
app.get('/.well-known/oauth-authorization-server', getAuthorizationServerMetadata);
// Some clients probe the OpenID discovery path before the OAuth one.
app.get('/.well-known/openid-configuration', getAuthorizationServerMetadata);
app.use('/oauth', oauthRoutes);
app.use('/mcp', mcpRoutes);

// Must come after all routes.
Sentry.setupExpressErrorHandler(app);
app.use(handleRequestError);

process.on('uncaughtException', (error) => reportAndExit(error, 10));

// Bun exits on an unhandled rejection without running the uncaughtException handler,
// so without this the container restarts and Sentry never sees why.
process.on('unhandledRejection', (reason) => reportAndExit(reason, 11));

const start = async () => {
    if (process.env.NODE_ENV !== 'test') {
        await connectDB();
    }

    return app.listen(port, () => {
        const baseUrl = `http://${host}:${port}`;
        logger.info(`App started on ${baseUrl}`);
        logger.info(`Swagger UI: ${baseUrl}/api-docs`);
        console.log(`Swagger UI: ${baseUrl}/api-docs`);
        if (process.env.NODE_ENV !== 'test') {
            verifyMailer();
            startMonthlyReportSweeper();
        }
    });
};

// Under Docker's 10s SIGTERM timeout, so the forced exit lands before SIGKILL does.
const SHUTDOWN_GRACE_MS = 8_000;

// Watchtower polls every 5 minutes, so an unhandled SIGTERM kills in-flight writes
// on every deploy. A CSV import interrupted mid-ledger leaves permanent balance drift.
const shutdown = (signal, server) => {
    logger.info(`${signal} received, finishing in-flight requests`);
    const forced = setTimeout(() => {
        logger.error('Shutdown timed out, exiting anyway');
        process.exit(1);
    }, SHUTDOWN_GRACE_MS);
    forced.unref();

    server.close(async () => {
        clearTimeout(forced);
        try {
            await mongoose.connection.close(false);
        } catch (error) {
            logger.error(`Mongo close failed: ${error.message}`);
        }
        process.exit(0);
    });
};

if (require.main === module) {
    start().then((server) => {
        for (const signal of ['SIGTERM', 'SIGINT']) {
            process.on(signal, () => shutdown(signal, server));
        }
    }).catch((error) => {
        logger.error(`Startup failed: ${error.message}`);
        process.exit(1);
    });
}

module.exports = app; // for testing
module.exports.start = start;
