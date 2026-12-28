const express = require('express');
const router  = express.Router();
const authenticateJWT = require('../middleware/authJWT');
const limiter = require('../middleware/rateLimit');
const { getAiStatus, ask, answer } = require('../controllers/ai');

router.get('/status', authenticateJWT, limiter.byUser(60), getAiStatus);

router.post('/ask', authenticateJWT, limiter.byUser(10), ask);

// A corrected filter. No AI, so no daily limit.
router.post('/answer', authenticateJWT, limiter.byUser(60), answer);

module.exports = router;
