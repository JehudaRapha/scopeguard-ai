const db = require('../config/db');

async function audit(userId, projectId, action, objectType = null, objectId = null, details = {}, connection = db) {
  await connection.execute(
    'INSERT INTO audit_logs (user_id, project_id, action, object_type, object_id, details) VALUES (?, ?, ?, ?, ?, ?)',
    [userId, projectId || null, action, objectType, objectId || null, JSON.stringify(details)]
  );
}

module.exports = { audit };
