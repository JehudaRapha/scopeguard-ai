// Migrasi otomatis: menjalankan file database/migrations/*.sql yang belum pernah dijalankan.
// Dipanggil saat server menyala, atau manual: npm run migrate | npm run seed
const fs = require('fs');
const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '..', '.env'), quiet: true });
const mysql = require('mysql2/promise');

const dir = path.join(__dirname, '..', 'database');

async function migrate({ seed = false } = {}) {
  const name = process.env.DB_NAME || 'scopesentinel_db';
  if (!/^\w+$/.test(name)) throw new Error('DB_NAME hanya boleh huruf, angka, dan garis bawah.');
  const conn = await mysql.createConnection({
    host: process.env.DB_HOST || '127.0.0.1',
    port: Number(process.env.DB_PORT || 3306),
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    charset: 'utf8mb4',
    ssl: process.env.DB_SSL === 'true' ? { minVersion: 'TLSv1.2' } : undefined,
    multipleStatements: true
  });
  try {
    await conn.query(`CREATE DATABASE IF NOT EXISTS \`${name}\` CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci`);
    await conn.query(`USE \`${name}\``);
    // Kunci agar dua proses tidak bermigrasi bersamaan.
    const [[lock]] = await conn.query('SELECT GET_LOCK(?, 30) AS ok', [`migrate_${name}`]);
    if (!lock.ok) throw new Error('Migrasi lain sedang berjalan.');
    await conn.query('CREATE TABLE IF NOT EXISTS schema_migrations (filename VARCHAR(190) PRIMARY KEY, applied_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP)');
    const [rows] = await conn.query('SELECT filename FROM schema_migrations');
    const done = new Set(rows.map((row) => row.filename));
    const files = fs.readdirSync(path.join(dir, 'migrations')).filter((file) => file.endsWith('.sql')).sort();
    for (const file of files) {
      if (done.has(file)) continue;
      await conn.query(fs.readFileSync(path.join(dir, 'migrations', file), 'utf8'));
      await conn.query('INSERT INTO schema_migrations (filename) VALUES (?)', [file]);
      console.log(`Migrasi diterapkan: ${file}`);
    }
    if (seed) {
      const [[{ total }]] = await conn.query('SELECT COUNT(*) AS total FROM users');
      if (total) console.log('Data contoh dilewati: database sudah berisi akun.');
      else {
        await conn.beginTransaction();
        await conn.query(fs.readFileSync(path.join(dir, 'seed.sql'), 'utf8'));
        await conn.commit();
        console.log('Data contoh dipasang.');
      }
    }
  } finally {
    await conn.end();
  }
}

module.exports = migrate;

if (require.main === module) {
  migrate({ seed: process.argv.includes('--seed') })
    .then(() => console.log('Database sudah terbaru.'))
    .catch((error) => { console.error(`Migrasi gagal: ${error.message}`); process.exit(1); });
}
