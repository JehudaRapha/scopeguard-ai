const { sendError } = require('../utils/errors');

function requireAuth(req, res, next) {
  if (!req.session || !req.session.user) return sendError(res, 401, 'Masuk terlebih dahulu untuk melanjutkan.');
  req.user = req.session.user;
  next();
}

module.exports = { requireAuth };
