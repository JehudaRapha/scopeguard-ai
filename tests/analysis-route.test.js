const test = require('node:test');
const assert = require('node:assert/strict');
const app = require('../backend/server');
const db = require('../backend/config/db');
const cookieSignature = require('cookie-signature');

test('request analysis persists classifier output and audit atomically without holding locks for provider calls', async (t) => {
  const originalExecute = db.execute;
  const originalGetConnection = db.getConnection;
  const originalProvider = process.env.AI_PROVIDER;
  const originalKey = process.env.OPENROUTER_API_KEY;
  process.env.AI_PROVIDER = 'mock';
  delete process.env.OPENROUTER_API_KEY;

  const sid = 'scopeguard-analysis-route-test';
  const owner = { id: 19, name: 'Demo Owner', email: 'demo@example.test' };
  const session = { user: owner, cookie: { expires: new Date(Date.now() + 60_000).toISOString(), originalMaxAge: 60_000, httpOnly: true, path: '/', sameSite: 'lax' } };
  const request = {
    id: 81, project_id: 31, created_by: owner.id, user_id: owner.id, status: 'pending', revision: 1,
    title: 'Monthly newsletter export', description: 'Export campaign metrics', client_message: 'Please add newsletter analytics export.'
  };
  const baseline = [{ id: 12, title: 'Website 5 pages', description: 'Home, services, and contact pages.', category: 'Website' }];
  let insertedAnalysis;
  let committed = false;
  let rolledBack = false;

  db.execute = async (sql, values) => {
    if (sql.startsWith('SELECT session_data')) return [[{ session_data: JSON.stringify(session), expires_at: new Date(Date.now() + 60_000).toISOString().slice(0, 19).replace('T', ' ') }], []];
    if (sql.startsWith('UPDATE sessions')) return [{ affectedRows: 1 }, []];
    if (sql.includes('SELECT cr.*, p.user_id FROM client_requests')) return [[request], []];
    if (sql.startsWith('SELECT * FROM request_analyses')) return [[], []];
    if (sql.startsWith('SELECT id FROM scope_versions')) return [[{ id: 44 }], []];
    if (sql.startsWith('SELECT * FROM baseline_scopes')) return [baseline, []];
    if (sql.startsWith('SELECT e.page_texts')) return [[], []];
    if (sql.startsWith('SELECT contract_summary')) return [[{ contract_summary: 'Kontrak fiktif untuk pengujian.' }], []];
    if (sql.startsWith('SELECT id,title,description,client_message FROM client_requests')) return [[], []];
    throw new Error(`Unexpected pool query: ${sql} ${JSON.stringify(values)}`);
  };
  db.getConnection = async () => ({
    beginTransaction: async () => {},
    commit: async () => { committed = true; },
    rollback: async () => { rolledBack = true; },
    release: () => {},
    execute: async (sql, values) => {
      if (sql.startsWith('SELECT id FROM projects')) return [[{ id: request.project_id }], []];
      if (sql.startsWith('SELECT * FROM client_requests')) return [[request], []];
      if (sql.startsWith('SELECT * FROM request_analyses')) return [[], []];
      if (sql.startsWith('SELECT id FROM scope_versions')) return [[{ id: 44 }], []];
      if (sql.startsWith('SELECT id,title,description,client_message FROM client_requests')) return [[], []];
      if (sql.startsWith('INSERT INTO request_analyses')) { insertedAnalysis = { sql, values }; return [{ insertId: 120 }, []]; }
      if (sql.startsWith('UPDATE client_requests')) return [{ affectedRows: 1 }, []];
      if (sql.startsWith('INSERT INTO audit_logs')) return [{ insertId: 900 }, []];
      throw new Error(`Unexpected transaction query: ${sql} ${JSON.stringify(values)}`);
    }
  });

  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(async () => {
    await new Promise((resolve) => server.close(resolve));
    db.execute = originalExecute;
    db.getConnection = originalGetConnection;
    if (originalProvider === undefined) delete process.env.AI_PROVIDER; else process.env.AI_PROVIDER = originalProvider;
    if (originalKey === undefined) delete process.env.OPENROUTER_API_KEY; else process.env.OPENROUTER_API_KEY = originalKey;
  });

  const signedSid = `s:${cookieSignature.sign(sid, process.env.SESSION_SECRET || 'development-secret-change-this')}`;
  const response = await fetch(`http://127.0.0.1:${server.address().port}/api/requests/${request.id}/analyze`, {
    method: 'POST', headers: { Cookie: `scopeguard.sid=${encodeURIComponent(signedSid)}`, 'Content-Type': 'application/json' }, body: '{}'
  });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.data.analysis.classification, 'OUT_OF_SCOPE');
  assert.equal(body.data.analysis.model_label, 'SIMULASI');
  assert.equal(body.data.analysis.baseline_version_id, 44);
  assert.match(insertedAnalysis.sql, /suggested_hours,suggested_days/);
  assert.equal(insertedAnalysis.values[9], 'SIMULASI');
  assert.equal(insertedAnalysis.values[10], null);
  assert.equal(insertedAnalysis.values[11], null);
  assert.equal(committed, true);
  assert.equal(rolledBack, false);

  process.env.AI_PROVIDER = 'openrouter';
  const noConsentResponse = await fetch(`http://127.0.0.1:${server.address().port}/api/requests/${request.id}/analyze`, {
    method: 'POST', headers: { Cookie: `scopeguard.sid=${encodeURIComponent(signedSid)}`, 'Content-Type': 'application/json' }, body: '{}'
  });
  assert.equal(noConsentResponse.status, 400);
  assert.match((await noConsentResponse.json()).error.message, /Konfirmasi dulu/);
});
