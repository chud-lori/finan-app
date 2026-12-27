const Layer = require('express/lib/router/layer');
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

module.exports = { handleRequestError };
