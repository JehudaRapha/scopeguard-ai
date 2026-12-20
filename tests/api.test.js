const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../backend/server');
const db = require('../backend/config/db');
const cookieSignature = require('cookie-signature');

let server;
let baseUrl;

test('API health, static frontend, validation and route protection work without a database connection', async (t) => {
  server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  baseUrl = `http://127.0.0.1:${server.address().port}`;
  t.after(() => new Promise((resolve) => server.close(resolve)));

  const healthResponse = await fetch(`${baseUrl}/api/health`);
  assert.equal(healthResponse.status, 200);
  assert.equal((await healthResponse.json()).data.status, 'ready');

  const pageResponse = await fetch(baseUrl);
  assert.equal(pageResponse.status, 200);
  assert.match(await pageResponse.text(), /ScopeGuard AI/);

  const meResponse = await fetch(`${baseUrl}/api/auth/me`);
  assert.equal(meResponse.status, 200);
  assert.equal((await meResponse.json()).data.user, null);

  const protectedResponse = await fetch(`${baseUrl}/api/projects`);
  assert.equal(protectedResponse.status, 401);
  assert.equal((await protectedResponse.json()).ok, false);

  const validationResponse = await fetch(`${baseUrl}/api/auth/register`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: 'not-an-account' })
  });
  assert.equal(validationResponse.status, 400);
  assert.equal((await validationResponse.json()).ok, false);

  const crossOriginResponse = await fetch(`${baseUrl}/api/auth/logout`, {
    method: 'POST', headers: { Origin: 'https://attacker.example', 'Content-Type': 'application/json' }, body: '{}'
  });
  assert.equal(crossOriginResponse.status, 403);

  const originalExecute = db.execute;
  const sid = 'scopeguard-api-owner-test';
  const expiresAt = new Date(Date.now() + 60_000).toISOString().slice(0, 19).replace('T', ' ');
  const storedSession = { user: { id: 7, name: 'Owner', email: 'owner@example.test' }, cookie: { expires: new Date(Date.now() + 60_000).toISOString(), originalMaxAge: 60_000, httpOnly: true, path: '/', sameSite: 'lax' } };
  let ownerQuery;
  db.execute = async (sql, values) => {
    if (sql.startsWith('SELECT session_data')) return [[{ session_data: JSON.stringify(storedSession), expires_at: expiresAt }], []];
    if (sql.startsWith('UPDATE sessions')) return [{ affectedRows: 1 }, []];
    if (sql === 'SELECT * FROM projects WHERE id = ? AND user_id = ?') {
      ownerQuery = values;
      return [[], []];
    }
    throw new Error(`Unexpected query during ownership test: ${sql}`);
  };
  try {
    const signedSid = `s:${cookieSignature.sign(sid, process.env.SESSION_SECRET || 'development-secret-change-this')}`;
    const ownershipResponse = await fetch(`${baseUrl}/api/projects/42`, { headers: { Cookie: `scopeguard.sid=${encodeURIComponent(signedSid)}` } });
    assert.equal(ownershipResponse.status, 404);
    assert.deepEqual(ownerQuery, ['42', 7]);
  } finally { db.execute = originalExecute; }
});
