const test = require('node:test');
const assert = require('node:assert/strict');
const MySQLSessionStore = require('../backend/config/mysqlSessionStore');

class FakePool {
  constructor() { this.sessions = new Map(); }
  async execute(sql, values) {
    if (sql.startsWith('INSERT INTO sessions')) {
      this.sessions.set(values[0], { expires_at: values[1], session_data: values[2] });
      return [{ affectedRows: 1 }];
    }
    if (sql.startsWith('SELECT session_data')) {
      const row = this.sessions.get(values[0]);
      if (!row) return [[]];
      const expires_at = row.expires_at.toISOString().slice(0, 19).replace('T', ' ');
      return [[{ expires_at, session_data: row.session_data }]];
    }
    if (sql.startsWith('UPDATE sessions')) {
      const row = this.sessions.get(values[1]);
      if (row) row.expires_at = values[0];
      return [{ affectedRows: row ? 1 : 0 }];
    }
    if (sql.startsWith('DELETE FROM sessions WHERE sid')) {
      this.sessions.delete(values[0]);
      return [{ affectedRows: 1 }];
    }
    throw new Error(`Unexpected SQL: ${sql}`);
  }
}

function callStore(store, method, ...args) {
  return new Promise((resolve, reject) => store[method](...args, (error, value) => error ? reject(error) : resolve(value)));
}

test('MySQL session store saves, reads, touches and destroys session data', async () => {
  const pool = new FakePool();
  const store = new MySQLSessionStore(pool);
  const sessionData = { user: { id: 7, name: 'Owner' }, cookie: { expires: new Date(Date.now() + 60_000), maxAge: 60_000 } };
  try {
    await callStore(store, 'set', 'session-1', sessionData);
    assert.deepEqual(await callStore(store, 'get', 'session-1'), JSON.parse(JSON.stringify(sessionData)));
    await callStore(store, 'touch', 'session-1', sessionData);
    await callStore(store, 'destroy', 'session-1');
    assert.equal(await callStore(store, 'get', 'session-1'), null);
  } finally { clearInterval(store.cleanupTimer); }
});
