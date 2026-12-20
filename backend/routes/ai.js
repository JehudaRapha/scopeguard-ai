const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const { requireAuth } = require('../middleware/auth');
const { asyncRoute } = require('../utils/errors');
const { publicAIStatus, testAIConnection } = require('../services/openrouter');

router.use(requireAuth);

router.get('/status', (req, res) => {
  res.json({ ok: true, data: { ai: publicAIStatus() } });
});

router.post('/test', rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 5,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { ok: false, error: { message: 'Terlalu banyak uji koneksi. Coba lagi beberapa menit.' } }
}), asyncRoute(async (req, res) => {
  const result = await testAIConnection();
  res.json({ ok: true, data: { ...result, status: result.connected ? 'connected' : 'simulation_only' } });
}));

module.exports = router;
