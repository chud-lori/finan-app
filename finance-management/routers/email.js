const router = require('express').Router();
const limiter = require('../middleware/rateLimit');
const { unsubscribe } = require('../controllers/email');

// POST only: mail scanners open every link, so a GET would unsubscribe people who never asked.
router.post('/unsubscribe', limiter.byIp(20), (req, _res, next) => {
    // Mail apps send a form body that no parser here reads, and an unread body keeps the connection open.
    req.resume();
    next();
}, unsubscribe);

module.exports = router;
