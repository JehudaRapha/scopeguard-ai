const { sendError } = require('../utils/errors');

function requireFields(fields) {
  return (req, res, next) => {
    const missing = fields.filter((field) => req.body[field] === undefined || req.body[field] === null || String(req.body[field]).trim() === '');
    if (missing.length) return sendError(res, 400, `Kolom wajib diisi: ${missing.join(', ')}`);
    next();
  };
}

function validId(value) {
  return /^\d+$/.test(String(value || '')) && Number(value) > 0;
}

function requireIdParam(name = 'id') {
  return (req, res, next) => validId(req.params[name]) ? next() : sendError(res, 400, 'Nomor data tidak valid.');
}

module.exports = { requireFields, validId, requireIdParam };
