const Layer = require('express/lib/router/layer');
const Sentry = require('@sentry/node');
const logger = require('./logger');
const { BaseResponseDTO } = require('../dtos/base.dto');

// Express 4 drops the promise a handler returns. Every route, router and middleware runs through this one method.
Layer.prototype.handle_request = function handleRequest(req, res, next) {
    const fn = this.handle;
    if (fn.length > 3) return next();

    // Wrapped, because next() reads an empty reason or 'route' as "carry on" and a stray `status` as the reply code.
    const forward = (reason) => next(new Error('Unhandled rejection in a request handler', { cause: reason }));
    try {
        const returned = fn(req, res, next);
        if (typeof returned?.then === 'function') returned.then(undefined, forward);
    } catch (error) {
        next(error);
    }
};

// Client errors, such as a malformed body, keep the reply Express already gives them.
const handleRequestError = (error, req, res, next) => {
    if (res.headersSent || (error.status || error.statusCode) < 500) return next(error);

    const source = error.cause || error;
    logger.error(`Unhandled request error: ${source.stack || source}`);
    return res.status(500).json(BaseResponseDTO.error('Internal server error'));
};

const reportError = (error, where, userId) => {
    logger.error(`${where} failed${userId ? ` for user ${userId}` : ''}: ${error?.stack || error}`);
    Sentry.captureException(error, { tags: { where }, user: userId ? { id: String(userId) } : undefined });
};

// For a handler's own catch block: the reason goes to the log and Sentry, never to the client.
const fail = (res, error, message = 'Internal server error') => {
    const { req } = res;
    // The route pattern, because the real path can hold a token.
    const where = `${req.method} ${req.baseUrl}${req.route?.path ?? ''}`;

    // Mongoose could not read a request value as an id, a date or a number.
    if (error?.name === 'CastError') {
        logger.warn(`${where} refused: ${error.message}`);
        return res.status(400).json(BaseResponseDTO.error('The request has a value that is not valid'));
    }

    reportError(error, where, req.user?.id);
    return res.status(500).json(BaseResponseDTO.error(message));
};

const FLUSH_LIMIT_MS = 2_000;

// Sentry sends in the background, so an immediate exit would lose the report.
const reportAndExit = (error, code) => {
    const exit = () => process.exit(code);
    setTimeout(exit, FLUSH_LIMIT_MS);
    console.error(error);
    Sentry.captureException(error);
    Sentry.flush(FLUSH_LIMIT_MS).then(exit, exit);
};

module.exports = { handleRequestError, reportError, fail, reportAndExit };
