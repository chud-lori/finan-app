const router = require('express').Router();
const limiter = require('../middleware/rateLimit');
const mcpAuth = require('../middleware/mcpAuth');
const { postMcp, getMcp } = require('../controllers/mcp');

// byIp runs before mcpAuth because a rejected bearer never reaches byUser, so without it the 401
// path is unmetered and each attempt still costs an OAuthToken lookup. byUser stays for real callers,
// so authenticated clients are not bucketed together on one egress IP.
router.post('/', limiter.byIp(240), mcpAuth, limiter.byUser(120), postMcp);
router.get('/', limiter.byIp(240), mcpAuth, getMcp);

module.exports = router;
