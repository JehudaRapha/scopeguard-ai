const session = require('express-session');

class MySQLSessionStore extends session.Store {
  constructor(pool) {
    super();
    this.pool = pool;
    this.cleanupTimer = setInterval(() => {
      this.pool.execute('DELETE FROM sessions WHERE expires_at < UTC_TIMESTAMP()').catch(() => {});
    }, 15 * 60 * 1000);
    this.cleanupTimer.unref();
  }

  get(sid, callback) {
    this.pool.execute('SELECT session_data, expires_at FROM sessions WHERE sid=? LIMIT 1', [sid])
      .then(async ([rows]) => {
        if (!rows.length) return callback(null, null);
        const expires = new Date(`${String(rows[0].expires_at).replace(' ', 'T')}Z`).getTime();
        if (expires <= Date.now()) {
          await this.destroy(sid, () => {});
          return callback(null, null);
        }
        callback(null, JSON.parse(rows[0].session_data));
      }).catch(callback);
  }

  set(sid, sess, callback = () => {}) {
    const expiresAt = sess.cookie?.expires ? new Date(sess.cookie.expires) : new Date(Date.now() + Number(sess.cookie?.maxAge || 12 * 60 * 60 * 1000));
    this.pool.execute(
      `INSERT INTO sessions (sid,expires_at,session_data) VALUES (?,?,?)
       ON DUPLICATE KEY UPDATE expires_at=VALUES(expires_at),session_data=VALUES(session_data)`,
      [sid, expiresAt, JSON.stringify(sess)]
    ).then(() => callback(null)).catch(callback);
  }

  touch(sid, sess, callback = () => {}) {
    const expiresAt = sess.cookie?.expires ? new Date(sess.cookie.expires) : new Date(Date.now() + Number(sess.cookie?.maxAge || 12 * 60 * 60 * 1000));
    this.pool.execute('UPDATE sessions SET expires_at=? WHERE sid=?', [expiresAt, sid])
      .then(() => callback(null)).catch(callback);
  }

  destroy(sid, callback = () => {}) {
    this.pool.execute('DELETE FROM sessions WHERE sid=?', [sid]).then(() => callback(null)).catch(callback);
  }
}

module.exports = MySQLSessionStore;
