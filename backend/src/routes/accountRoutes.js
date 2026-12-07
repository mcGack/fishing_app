const express = require('express');
const { authenticateToken } = require('../middleware/authMiddleware');
const account = require('../controllers/accountController');

const router = express.Router();

router.get('/export', authenticateToken, account.exportData);
router.delete('/', authenticateToken, account.deleteAccount);

module.exports = router;
