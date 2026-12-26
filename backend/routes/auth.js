const router = require('express').Router();
const crypto = require('crypto');
const { promisify } = require('util');
const db = require('../db');
const { HttpError, text } = require('../utils');

const scrypt = promisify(crypto.scrypt);
const sha256 = (value) => crypto.createHash('sha256').update(value).digest('hex');
const COOKIE = 'ss_token';
const cookieOptions = { httpOnly: true, sameSite: 'strict', secure: process.env.NODE_ENV === 'production', path: '/' };

function readToken(req) {
  const match = String(req.headers.cookie || '').match(/(?:^|;\s*)ss_token=([a-f0-9]{64})/);
  return match ? match[1] : null;
}

async function startSession(res, userId) {
  const token = crypto.randomBytes(32).toString('hex');
  await db.query('DELETE FROM sessions WHERE expires_at < NOW()');
  await db.query('INSERT INTO sessions (token_hash,user_id,expires_at) VALUES (?,?,DATE_ADD(NOW(), INTERVAL 12 HOUR))', [sha256(token), userId]);
  res.cookie(COOKIE, token, { ...cookieOptions, maxAge: 12 * 60 * 60 * 1000 });
}

async function findUser(req) {
  const token = readToken(req);
  if (!token) return null;
  const [rows] = await db.query(
    'SELECT u.id,u.name,u.email FROM sessions s JOIN users u ON u.id=s.user_id WHERE s.token_hash=? AND s.expires_at > NOW()',
    [sha256(token)]
  );
  return rows[0] || null;
}

async function requireAuth(req, res, next) {
  req.user = await findUser(req);
  if (!req.user) throw new HttpError(401, 'Silakan masuk terlebih dahulu.');
  next();
}

// Pembatas sederhana percobaan masuk/daftar per IP.
const attempts = new Map();
function limit(req, res, next) {
  const now = Date.now();
  const entry = attempts.get(req.ip);
  if (!entry || now > entry.until) attempts.set(req.ip, { count: 1, until: now + 15 * 60 * 1000 });
  else if (++entry.count > 30) throw new HttpError(429, 'Terlalu banyak percobaan. Silakan coba kembali setelah 15 menit.');
  next();
}

router.post('/register', limit, async (req, res) => {
  const name = text(req.body.name, 'Nama', 120);
  const email = text(req.body.email, '*Email*', 190).toLowerCase();
  const password = String(req.body.password || '');
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new HttpError(400, 'Format *email* tidak valid.');
  if (password.length < 8 || password.length > 100) throw new HttpError(400, 'Kata sandi harus 8-100 karakter.');
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = `${salt}:${(await scrypt(password, salt, 64)).toString('hex')}`;
  let userId;
  try {
    const [result] = await db.query('INSERT INTO users (name,email,password_hash) VALUES (?,?,?)', [name, email, hash]);
    userId = result.insertId;
  } catch (error) {
    if (error.code === 'ER_DUP_ENTRY') throw new HttpError(409, '*Email* sudah terdaftar.');
    throw error;
  }
  await startSession(res, userId);
  res.status(201).json({ user: { id: userId, name, email } });
});

router.post('/login', limit, async (req, res) => {
  const email = text(req.body.email, '*Email*', 190).toLowerCase();
  const password = String(req.body.password || '').slice(0, 100);
  const [rows] = await db.query('SELECT * FROM users WHERE email=?', [email]);
  const user = rows[0];
  let valid = false;
  if (user) {
    const [salt, stored] = user.password_hash.split(':');
    valid = crypto.timingSafeEqual(await scrypt(password, salt, 64), Buffer.from(stored, 'hex'));
  }
  if (!valid) throw new HttpError(401, '*Email* atau kata sandi salah.');
  await startSession(res, user.id);
  res.json({ user: { id: user.id, name: user.name, email: user.email } });
});

router.post('/logout', async (req, res) => {
  const token = readToken(req);
  if (token) await db.query('DELETE FROM sessions WHERE token_hash=?', [sha256(token)]);
  res.clearCookie(COOKIE, cookieOptions);
  res.json({ ok: true });
});

router.get('/me', async (req, res) => res.json({ user: await findUser(req) }));

module.exports = { router, requireAuth };
