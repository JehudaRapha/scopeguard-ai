const router = require('express').Router();
const db = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { requireIdParam } = require('../middleware/validation');
const { asyncRoute, sendError } = require('../utils/errors');
const { projectForUser } = require('../services/ownership');
const { createScopeVersion } = require('../services/versioning');
const { audit } = require('../services/audit');

router.use(requireAuth);

router.get('/projects/:id/scopes', requireIdParam(), asyncRoute(async (req, res) => {
  const project = await projectForUser(req.params.id, req.user.id);
  const [scopes] = await db.execute('SELECT * FROM baseline_scopes WHERE project_id=? ORDER BY id', [project.id]);
  res.json({ ok: true, data: { scopes } });
}));

router.post('/projects/:id/scopes', requireIdParam(), asyncRoute(async (req, res) => {
  const project = await projectForUser(req.params.id, req.user.id);
  const data = scopeInput(req.body);
  if (data.error) return sendError(res, 400, data.error);
  const connection = await db.getConnection();
  let result;
  let version;
  try {
    await connection.beginTransaction();
    const [lockedProject] = await connection.execute('SELECT id FROM projects WHERE id=? AND user_id=? FOR UPDATE', [project.id, req.user.id]);
    if (!lockedProject.length) { await connection.rollback(); return sendError(res, 404, 'Proyek tidak ditemukan.'); }
    [result] = await connection.execute(
      'INSERT INTO baseline_scopes (project_id,title,description,quantity,estimated_hours,included_revisions,category) VALUES (?,?,?,?,?,?,?)',
      [project.id, ...Object.values(data.value)]
    );
    version = await createScopeVersion(connection, { projectId: project.id, userId: req.user.id, summary: `Added baseline item: ${data.value.title}` });
    await audit(req.user.id, project.id, 'scope_created', 'scope', result.insertId, { title: data.value.title, version: version.version_number }, connection);
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
  res.status(201).json({ ok: true, data: { scope: { id: result.insertId, project_id: project.id, ...data.value }, version } });
}));

router.put('/scopes/:id', requireIdParam(), asyncRoute(async (req, res) => {
  const [rows] = await db.execute('SELECT s.* FROM baseline_scopes s JOIN projects p ON p.id=s.project_id WHERE s.id=? AND p.user_id=?', [req.params.id, req.user.id]);
  if (!rows.length) return sendError(res, 404, 'Pekerjaan tidak ditemukan.');
  let scope;
  let data;
  const connection = await db.getConnection();
  let version;
  try {
    await connection.beginTransaction();
    const [lockedProject] = await connection.execute('SELECT id FROM projects WHERE id=? AND user_id=? FOR UPDATE', [rows[0].project_id, req.user.id]);
    if (!lockedProject.length) { await connection.rollback(); return sendError(res, 404, 'Proyek tidak ditemukan.'); }
    const [currentRows] = await connection.execute('SELECT * FROM baseline_scopes WHERE id=? AND project_id=? FOR UPDATE', [req.params.id, rows[0].project_id]);
    if (!currentRows.length) { await connection.rollback(); return sendError(res, 404, 'Pekerjaan tidak ditemukan.'); }
    scope = currentRows[0];
    data = scopeInput({ ...scope, ...req.body });
    if (data.error) { await connection.rollback(); return sendError(res, 400, data.error); }
    await connection.execute('UPDATE baseline_scopes SET title=?,description=?,quantity=?,estimated_hours=?,included_revisions=?,category=? WHERE id=?', [...Object.values(data.value), scope.id]);
    version = await createScopeVersion(connection, { projectId: scope.project_id, userId: req.user.id, summary: `Updated baseline item: ${data.value.title}` });
    await audit(req.user.id, scope.project_id, 'scope_updated', 'scope', scope.id, { title: data.value.title, version: version.version_number }, connection);
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
  res.json({ ok: true, data: { scope: { ...scope, ...data.value }, version } });
}));

router.delete('/scopes/:id', requireIdParam(), asyncRoute(async (req, res) => {
  const [rows] = await db.execute('SELECT s.* FROM baseline_scopes s JOIN projects p ON p.id=s.project_id WHERE s.id=? AND p.user_id=?', [req.params.id, req.user.id]);
  if (!rows.length) return sendError(res, 404, 'Pekerjaan tidak ditemukan.');
  let scope;
  const connection = await db.getConnection();
  let version;
  try {
    await connection.beginTransaction();
    const [lockedProject] = await connection.execute('SELECT id FROM projects WHERE id=? AND user_id=? FOR UPDATE', [rows[0].project_id, req.user.id]);
    if (!lockedProject.length) { await connection.rollback(); return sendError(res, 404, 'Proyek tidak ditemukan.'); }
    const [currentRows] = await connection.execute('SELECT * FROM baseline_scopes WHERE id=? AND project_id=? FOR UPDATE', [req.params.id, rows[0].project_id]);
    if (!currentRows.length) { await connection.rollback(); return sendError(res, 404, 'Pekerjaan tidak ditemukan.'); }
    scope = currentRows[0];
    await connection.execute('DELETE FROM baseline_scopes WHERE id=?', [scope.id]);
    version = await createScopeVersion(connection, { projectId: scope.project_id, userId: req.user.id, summary: `Removed baseline item: ${scope.title}` });
    await audit(req.user.id, scope.project_id, 'scope_deleted', 'scope', scope.id, { title: scope.title, version: version.version_number }, connection);
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
  res.json({ ok: true, data: { deleted: true, version } });
}));

function scopeInput(input) {
  const value = {
    title: String(input.title || '').trim(), description: input.description || null,
    quantity: Number(input.quantity ?? 1), estimated_hours: Number(input.estimated_hours ?? 0),
    included_revisions: Number(input.included_revisions ?? 0), category: input.category || null
  };
  if (!value.title || value.title.length > 220) return { error: 'Nama pekerjaan wajib diisi (maksimal 220 karakter).' };
  if (String(value.description || '').length > 30000 || String(value.category || '').length > 100) return { error: 'Penjelasan pekerjaan atau kategori terlalu panjang.' };
  if (!Number.isFinite(value.quantity) || value.quantity <= 0 || value.quantity > 99999999.99 || !Number.isFinite(value.estimated_hours) || value.estimated_hours < 0 || value.estimated_hours > 99999999.99 || !Number.isInteger(value.included_revisions) || value.included_revisions < 0 || value.included_revisions > 4294967295) return { error: 'Periksa jumlah, perkiraan jam, dan jatah revisi.' };
  return { value };
}

module.exports = router;
