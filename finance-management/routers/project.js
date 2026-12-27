const express = require('express');
const router  = express.Router();
const authenticateJWT = require('../middleware/authJWT');
const limiter = require('../middleware/rateLimit');
const {
    listProjects,
    listProjectTransactions,
    createProject,
    updateProject,
    deleteProject,
    tagTransactions,
    untagTransaction,
} = require('../controllers/project');

router.get('/', authenticateJWT, limiter.byUser(60), listProjects);

router.get('/:id/transactions', authenticateJWT, limiter.byUser(60), listProjectTransactions);

router.post('/', authenticateJWT, limiter.byUser(30), createProject);

router.patch('/:id', authenticateJWT, limiter.byUser(30), updateProject);

router.delete('/:id', authenticateJWT, limiter.byUser(30), deleteProject);

router.post('/:id/tag', authenticateJWT, limiter.byUser(30), tagTransactions);

router.delete('/:id/tag/:txId', authenticateJWT, limiter.byUser(30), untagTransaction);

module.exports = router;
