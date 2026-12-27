const express = require('express');
const router  = express.Router();
const authenticateJWT = require('../middleware/authJWT');
const limiter = require('../middleware/rateLimit');
const { getAiStatus, getBreakdown, startBreakdown, moveEntry } = require('../controllers/ai');

router.get('/status', authenticateJWT, limiter.byUser(60), getAiStatus);

// The page asks again every two seconds while a run is going.
router.get('/breakdown', authenticateJWT, limiter.byUser(60), getBreakdown);

router.post('/breakdown', authenticateJWT, limiter.byUser(10), startBreakdown);

router.patch('/breakdown', authenticateJWT, limiter.byUser(30), moveEntry);

module.exports = router;
