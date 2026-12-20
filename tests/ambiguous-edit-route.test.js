const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../backend/server');
const db = require('../backend/config/db');
const cookieSignature = require('cookie-signature');

test('analyzed ambiguous requests can be edited directly and reset for re-analysis', async (t) => {
  const originalExecute = db.execute;
  const originalGetConnection = db.getConnection;
  const sid = 'scopeguard-ambiguous-edit-test';
  const owner = { id: 19, name: 'Demo Owner', email: 'demo@example.test' };
  const session = {
    user: owner,
    cookie: { expires: new Date(Date.now() + 60_000).toISOString(), originalMaxAge: 60_000, httpOnly: true, path: '/', sameSite: 'lax' }
  };
  const request = {
    id: 81, project_id: 31, created_by: owner.id, user_id: owner.id, status: 'analyzed', revision: 1,
    title: 'Add monitoring device', description: 'Original details', client_message: 'Please add a device.'
  };
  let updatedValues;
  let auditValues;
  let committed = false;

  db.execute = async (sql, values) => {
    if (sql.startsWith('SELECT session_data')) {
      return [[{ session_data: JSON.stringify(session), expires_at: new Date(Date.now() + 60_000).toISOString().slice(0, 19).replace('T', ' ') }], []];
    }
    if (sql.startsWith('UPDATE sessions')) return [{ affectedRows: 1 }, []];
    if (sql.startsWith('SELECT cr.*, p.user_id FROM client_requests')) return [[request], []];
    throw new Error(`Unexpected pool query: ${sql} ${JSON.stringify(values)}`);
  };
  db.getConnection = async () => ({
    beginTransaction: async () => {},
    commit: async () => { committed = true; },
    rollback: async () => {},
    release: () => {},
    execute: async (sql, values) => {
      if (sql.startsWith('SELECT id FROM projects')) return [[{ id: request.project_id }], []];
      if (sql.startsWith('SELECT * FROM client_requests')) return [[request], []];
      if (sql.startsWith('SELECT classification FROM request_analyses')) return [[{ classification: 'AMBIGUOUS' }], []];
      if (sql.startsWith('UPDATE client_requests')) { updatedValues = values; return [{ affectedRows: 1 }, []]; }
      if (sql.startsWith('INSERT INTO audit_logs')) { auditValues = values; return [{ insertId: 901 }, []]; }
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
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/requests/${request.id}`, {
    method: 'PUT',
    headers: { Cookie: `scopeguard.sid=${encodeURIComponent(signedSid)}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ title: request.title, description: 'One device in the energy dashboard; show the required measurements.', client_message: 'Add one device and show its readings in the dashboard.', source: 'manual' })
  });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(body.data.request.status, 'pending');
  assert.equal(body.data.request.revision, 2);
  assert.equal(updatedValues[1], 'One device in the energy dashboard; show the required measurements.');
  assert.equal(auditValues[1], request.project_id);
  assert.equal(committed, true);
});
