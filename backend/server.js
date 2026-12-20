require('dotenv').config();
const express = require('express');
const session = require('express-session');
const helmet = require('helmet');
const rateLimit = require('express-rate-limit');
const path = require('path');
const fs = require('fs');
const db = require('./config/db');
const MySQLSessionStore = require('./config/mysqlSessionStore');
const api = require('./routes');
const { HttpError, sendError } = require('./utils/errors');

const app = express();
const port = Number(process.env.PORT || 3000);
const uploadDir = path.resolve(process.env.UPLOAD_DIR || 'uploads/contracts');
if (process.env.NODE_ENV === 'production' && (!process.env.SESSION_SECRET || process.env.SESSION_SECRET === 'development-secret-change-this')) {
  throw new Error('SESSION_SECRET must be configured before starting in production.');
}
fs.mkdirSync(uploadDir, { recursive: true });

app.disable('x-powered-by');
app.use(helmet({ contentSecurityPolicy: { directives: {
  defaultSrc: ["'self'"], scriptSrc: ["'self'"], styleSrc: ["'self'", "'unsafe-inline'", 'https://fonts.googleapis.com'],
  fontSrc: ["'self'", 'https://fonts.gstatic.com'], imgSrc: ["'self'", 'data:'], connectSrc: ["'self'"]
} } }));
app.use(express.json({ limit: '1mb' }));
app.use(express.urlencoded({ extended: false, limit: '1mb' }));
app.use(session({
  name: 'scopeguard.sid',
  secret: process.env.SESSION_SECRET || 'development-secret-change-this',
  store: new MySQLSessionStore(db),
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', maxAge: 1000 * 60 * 60 * 12 }
}));
app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, limit: 30, standardHeaders: 'draft-7', legacyHeaders: false,
  handler: (req, res) => sendError(res, 429, 'Terlalu banyak percobaan masuk. Coba lagi nanti.')
}));
app.use('/api', (req, res, next) => {
  if (['GET', 'HEAD', 'OPTIONS'].includes(req.method) || !req.get('origin')) return next();
  try {
    const originHost = new URL(req.get('origin')).host;
    if (originHost === req.get('host')) return next();
  } catch (_) {}
  return sendError(res, 403, 'Cross-origin API requests are not allowed.');
});
app.use('/api', api);
app.use('/uploads', (req, res) => sendError(res, 404, 'File not found.'));
app.use(express.static(path.join(__dirname, '../frontend')));
app.get('*', (req, res) => res.sendFile(path.join(__dirname, '../frontend/index.html')));

app.use((err, req, res, next) => {
  if (err instanceof HttpError) return sendError(res, err.status, err.message);
  if (err.code === 'LIMIT_FILE_SIZE') return sendError(res, 413, 'Ukuran file kontrak melebihi batas unggah.');
  if (err.message === 'Hanya file PDF yang dapat diunggah.') return sendError(res, 400, err.message);
  if (err.type === 'entity.parse.failed') return sendError(res, 400, 'Data permintaan tidak dapat dibaca.');
  if (err.status === 413) return sendError(res, 413, 'Data yang dikirim terlalu besar.');
  console.error(err);
  return sendError(res, 500, 'Terjadi kesalahan. Coba lagi.');
});

if (require.main === module) {
  db.query('SELECT 1').then(() => {
    app.listen(port, () => console.log(`ScopeGuard AI running at http://localhost:${port}`));
  }).catch((error) => {
    console.error('Database connection failed:', error.message);
    process.exitCode = 1;
  });
}

module.exports = app;
