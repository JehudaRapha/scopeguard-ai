const db = require('../config/db');
const { HttpError } = require('../utils/errors');

async function projectForUser(projectId, userId, connection = db) {
  const [rows] = await connection.execute('SELECT * FROM projects WHERE id = ? AND user_id = ?', [projectId, userId]);
  if (!rows.length) throw new HttpError(404, 'Proyek tidak ditemukan.');
  return rows[0];
}

async function requestForUser(requestId, userId, connection = db) {
  const [rows] = await connection.execute(
    'SELECT cr.*, p.user_id FROM client_requests cr JOIN projects p ON p.id = cr.project_id WHERE cr.id = ? AND p.user_id = ?',
    [requestId, userId]
  );
  if (!rows.length) throw new HttpError(404, 'Permintaan tidak ditemukan.');
  return rows[0];
}

module.exports = { projectForUser, requestForUser };
