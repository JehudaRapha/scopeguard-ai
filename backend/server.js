const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const express = require('express');
const migrate = require('./migrate');
const auth = require('./routes/auth');
const projects = require('./routes/projects');
const { aiStatus } = require('./services/ai');

const app = express();
app.disable('x-powered-by');
// Di Vercel, alamat IP pengunjung diteruskan oleh proksi.
if (process.env.VERCEL) app.set('trust proxy', 1);
app.use((req, res, next) => {
  res.set({
    'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'",
    'X-Content-Type-Options': 'nosniff'
  });
  next();
});
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, '..', 'public')));

// Tolak permintaan tulis dari situs lain.
app.use('/api', (req, res, next) => {
  const origin = req.get('origin');
  if (req.method !== 'GET' && origin && URL.parse(origin)?.host !== req.get('host')) {
    return res.status(403).json({ error: 'Asal permintaan tidak diizinkan.' });
  }
  req.body ??= {};
  next();
});

app.use('/api/auth', auth.router);
app.get('/api/ai-status', auth.requireAuth, (req, res) => res.json(aiStatus()));
app.use('/api', auth.requireAuth, projects);
app.use('/api', (req, res) => res.status(404).json({ error: 'Alamat tidak ditemukan.' }));

app.use((error, req, res, next) => {
  if (error.name === 'MulterError') return res.status(400).json({ error: 'Ukuran berkas paling besar 4 MB.' });
  const status = error.status || 500;
  if (status === 500) console.error(error);
  res.status(status).json({ error: status === 500 ? 'Terjadi kesalahan pada peladen. Periksa terminal.' : error.message });
});

const port = Number(process.env.PORT || 3000);
// Di Vercel, migrasi dijalankan manual dari laptop (npm run migrate).
(process.env.VERCEL ? Promise.resolve() : migrate())
  .then(() => app.listen(port, () => console.log(`ScopeSentinel AI aktif di http://localhost:${port} (AI: ${aiStatus().mode})`)))
  .catch((error) => {
    console.error(`Database belum siap: ${error.message}\nPastikan MySQL/MariaDB aktif dan akses database di .env benar.`);
    process.exit(1);
  });
