const router = require('express').Router();
const bcrypt = require('bcrypt');
const db = require('../config/db');
const { asyncRoute, sendError } = require('../utils/errors');
const { requireFields } = require('../middleware/validation');
const { audit } = require('../services/audit');

router.post('/register', requireFields(['name', 'email', 'password']), asyncRoute(async (req, res) => {
  const name = String(req.body.name).trim();
  const email = String(req.body.email).trim().toLowerCase();
  const password = String(req.body.password);
  if (!name || name.length > 120 || !/^\S+@\S+\.\S+$/.test(email) || email.length > 190 || password.length < 8 || password.length > 100) {
    return sendError(res, 400, 'Periksa nama dan alamat email. Kata sandi harus berisi 8–100 karakter.');
  }
  const [existing] = await db.execute('SELECT id FROM users WHERE email = ?', [email]);
  if (existing.length) return sendError(res, 409, 'Akun dengan email ini sudah terdaftar.');
  const passwordHash = await bcrypt.hash(password, 12);
  const [result] = await db.execute('INSERT INTO users (name, email, password_hash) VALUES (?, ?, ?)', [name, email, passwordHash]);
  const user = { id: result.insertId, name, email };
  await new Promise((resolve, reject) => req.session.regenerate((error) => error ? reject(error) : resolve()));
  req.session.user = user;
  await audit(user.id, null, 'register', 'user', user.id, {});
  res.status(201).json({ ok: true, data: { user } });
}));

router.post('/login', requireFields(['email', 'password']), asyncRoute(async (req, res) => {
  const email = String(req.body.email).trim().toLowerCase();
  const [rows] = await db.execute('SELECT id, name, email, password_hash FROM users WHERE email = ?', [email]);
  const valid = rows.length && await bcrypt.compare(String(req.body.password), rows[0].password_hash);
  if (!valid) return sendError(res, 401, 'Email atau kata sandi tidak sesuai.');
  const user = { id: rows[0].id, name: rows[0].name, email: rows[0].email };
  req.session.regenerate(async (error) => {
    if (error) return sendError(res, 500, 'Sesi aman tidak dapat dimulai. Coba masuk kembali.');
    req.session.user = user;
    try {
      await audit(user.id, null, 'login', 'user', user.id, {});
      res.json({ ok: true, data: { user } });
    } catch (auditError) { res.status(500).json({ ok: false, error: { message: 'Aktivitas masuk tidak dapat dicatat.' } }); }
  });
}));

router.post('/logout', asyncRoute(async (req, res) => {
  const user = req.session?.user;
  if (user) await audit(user.id, null, 'logout', 'user', user.id, {});
  req.session.destroy((error) => {
    if (error) return sendError(res, 500, 'Sesi tidak dapat diakhiri. Coba lagi.');
    res.clearCookie('scopeguard.sid', { httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production' });
    res.json({ ok: true, data: { logged_out: true } });
  });
}));

router.get('/me', (req, res) => res.json({ ok: true, data: { user: req.session?.user || null } }));

module.exports = router;
