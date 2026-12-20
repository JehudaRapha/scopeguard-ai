const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../backend/server');
const db = require('../backend/config/db');
const cookieSignature = require('cookie-signature');

test('editing a negotiation draft audits against its project id, not its request id', async (t) => {
  const originalExecute = db.execute;
  const originalGetConnection = db.getConnection;
  const sid = 'scopeguard-draft-audit-route-test';
  const owner = { id: 19, name: 'Demo Owner', email: 'demo@example.test' };
  const session = {
    user: owner,
    cookie: { expires: new Date(Date.now() + 60_000).toISOString(), originalMaxAge: 60_000, httpOnly: true, path: '/', sameSite: 'lax' }
  };
  const draft = { id: 55, request_id: 12, project_id: 3, body: 'Old draft' };
  let auditValues;
  let committed = false;
  let rolledBack = false;

  db.execute = async (sql, values) => {
    if (sql.startsWith('SELECT session_data')) {
      return [[{ session_data: JSON.stringify(session), expires_at: new Date(Date.now() + 60_000).toISOString().slice(0, 19).replace('T', ' ') }], []];
    }
    if (sql.startsWith('UPDATE sessions')) return [{ affectedRows: 1 }, []];
    throw new Error(`Unexpected query: ${sql} ${JSON.stringify(values)}`);
  };
  db.getConnection = async () => ({
    beginTransaction: async () => {},
    commit: async () => { committed = true; },
    rollback: async () => { rolledBack = true; },
    release: () => {},
    execute: async (sql, values) => {
      if (sql.includes('FROM negotiation_drafts d JOIN client_requests r')) return [[draft], []];
      if (sql.startsWith('UPDATE negotiation_drafts')) return [{ affectedRows: 1 }, []];
      if (sql.startsWith('INSERT INTO audit_logs')) { auditValues = values; return [{ insertId: 91 }, []]; }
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
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/drafts/${draft.id}`, {
    method: 'PUT',
    headers: { Cookie: `scopeguard.sid=${encodeURIComponent(signedSid)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ body: 'Updated draft' })
  });

  assert.equal(response.status, 200);
  assert.equal(auditValues[0], owner.id);
  assert.equal(auditValues[1], draft.project_id);
  assert.notEqual(auditValues[1], draft.request_id);
  assert.equal(auditValues[2], 'negotiation_draft_updated');
  assert.equal(committed, true);
  assert.equal(rolledBack, false);
});
