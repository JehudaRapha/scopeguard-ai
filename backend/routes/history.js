const router = require('express').Router();
const db = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { requireIdParam } = require('../middleware/validation');
const { asyncRoute, sendError } = require('../utils/errors');
const { projectForUser } = require('../services/ownership');

router.use(requireAuth);

router.get('/projects/:id/versions', requireIdParam(), asyncRoute(async (req, res) => {
  const project = await projectForUser(req.params.id, req.user.id);
  const [versions] = await db.execute(
    `SELECT v.*,u.name AS changed_by_name FROM scope_versions v JOIN users u ON u.id=v.changed_by
     WHERE v.project_id=? ORDER BY v.version_number DESC`, [project.id]
  );
  res.json({ ok: true, data: { versions } });
}));

router.get('/versions/:id', requireIdParam(), asyncRoute(async (req, res) => {
  const [rows] = await db.execute('SELECT v.*,p.name AS project_name FROM scope_versions v JOIN projects p ON p.id=v.project_id WHERE v.id=? AND p.user_id=?', [req.params.id, req.user.id]);
  if (!rows.length) return sendError(res, 404, 'Riwayat perubahan tidak ditemukan.');
  const [items] = await db.execute('SELECT * FROM scope_version_items WHERE version_id=? ORDER BY id', [rows[0].id]);
  res.json({ ok: true, data: { version: rows[0], items } });
}));

router.get('/projects/:id/audit-logs', requireIdParam(), asyncRoute(async (req, res) => {
  const project = await projectForUser(req.params.id, req.user.id);
  const [logs] = await db.execute('SELECT id,action,object_type,object_id,details,created_at FROM audit_logs WHERE project_id=? ORDER BY created_at DESC LIMIT 200', [project.id]);
  res.json({ ok: true, data: { logs } });
}));

router.get('/audit-logs', asyncRoute(async (req, res) => {
  const [logs] = await db.execute(
    `SELECT a.id,a.action,a.object_type,a.object_id,a.details,a.created_at,p.name AS project_name
     FROM audit_logs a LEFT JOIN projects p ON p.id=a.project_id WHERE a.user_id=? ORDER BY a.created_at DESC LIMIT 200`, [req.user.id]
  );
  res.json({ ok: true, data: { logs } });
}));

module.exports = router;
