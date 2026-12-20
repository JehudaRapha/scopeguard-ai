const router = require('express').Router();
const { requireAuth } = require('../middleware/auth');
const { asyncRoute } = require('../utils/errors');
const { getDashboard } = require('../controllers/dashboardController');

router.use(requireAuth);
router.get('/', asyncRoute(getDashboard));

module.exports = router;
