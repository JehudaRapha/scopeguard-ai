const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../backend/server');
const db = require('../backend/config/db');
const cookieSignature = require('cookie-signature');

test('a client request can be saved using only the selected project and pasted message', async (t) => {
  const originalExecute = db.execute;
  const originalGetConnection = db.getConnection;
  const sid = 'scopeguard-message-only-test';
  const owner = { id: 19, name: 'Demo Owner', email: 'demo@example.test' };
  const session = { user: owner, cookie: { expires: new Date(Date.now() + 60_000).toISOString(), originalMaxAge: 60_000, httpOnly: true, path: '/', sameSite: 'lax' } };
  let savedValues;
  let committed = false;
  db.execute = async (sql, values) => {
    if (sql.startsWith('SELECT session_data')) return [[{ session_data: JSON.stringify(session), expires_at: new Date(Date.now() + 60_000).toISOString().slice(0, 19).replace('T', ' ') }], []];
    if (sql.startsWith('UPDATE sessions')) return [{ affectedRows: 1 }, []];
    if (sql === 'SELECT * FROM projects WHERE id = ? AND user_id = ?') return [[{ id: 31, user_id: owner.id }], []];
    throw new Error(`Unexpected pool query: ${sql} ${JSON.stringify(values)}`);
  };
  db.getConnection = async () => ({
    beginTransaction: async () => {},
    commit: async () => { committed = true; },
    rollback: async () => {},
    release: () => {},
    execute: async (sql, values) => {
      if (sql.startsWith('SELECT id FROM projects')) return [[{ id: 31 }], []];
      if (sql.startsWith('INSERT INTO client_requests')) { savedValues = values; return [{ insertId: 55 }, []]; }
      if (sql.startsWith('INSERT INTO audit_logs')) return [{ insertId: 89 }, []];
      throw new Error(`Unexpected transaction query: ${sql} ${JSON.stringify(values)}`);
    }
  });

  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.execute = originalExecute;
    db.getConnection = originalGetConnection;
  });
  const signedSid = `s:${cookieSignature.sign(sid, process.env.SESSION_SECRET || 'development-secret-change-this')}`;
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/projects/31/requests`, {
    method: 'POST',
    headers: { Cookie: `scopeguard.sid=${encodeURIComponent(signedSid)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ client_message: 'Tolong tambahkan unduhan invoice PDF untuk transaksi lama.' })
  });
  const body = await response.json();
  assert.equal(response.status, 201);
  assert.equal(body.data.request.title, 'Tolong tambahkan unduhan invoice PDF untuk transaksi lama.');
  assert.equal(body.data.request.client_message, 'Tolong tambahkan unduhan invoice PDF untuk transaksi lama.');
  assert.equal(savedValues[3], null);
  assert.equal(committed, true);
});
