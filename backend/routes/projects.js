const router = require('express').Router();
const db = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { requireFields, requireIdParam } = require('../middleware/validation');
const { asyncRoute, sendError } = require('../utils/errors');
const { projectForUser } = require('../services/ownership');
const { audit } = require('../services/audit');
const { createScopeVersion } = require('../services/versioning');
const fs = require('fs/promises');
const path = require('path');

router.use(requireAuth);
const statuses = new Set(['planning', 'active', 'on_hold', 'completed', 'cancelled']);

router.get('/', asyncRoute(async (req, res) => {
  const [rows] = await db.execute(
    `SELECT p.*, (SELECT COUNT(*) FROM baseline_scopes s WHERE s.project_id=p.id) AS scope_count,
       (SELECT COUNT(*) FROM client_requests r WHERE r.project_id=p.id) AS request_count,
       (SELECT COUNT(*) FROM client_requests r WHERE r.project_id=p.id AND r.status='pending') AS pending_count
     FROM projects p WHERE p.user_id=? ORDER BY p.updated_at DESC`, [req.user.id]
  );
  res.json({ ok: true, data: { projects: rows } });
}));

router.post('/', requireFields(['name', 'client_name']), asyncRoute(async (req, res) => {
  const data = projectInput(req.body);
  if (data.error) return sendError(res, 400, data.error);
  const connection = await db.getConnection();
  let result;
  try {
    await connection.beginTransaction();
    [result] = await connection.execute(
      `INSERT INTO projects (user_id,name,client_name,description,contract_summary,budget,hourly_rate,start_date,deadline,status)
       VALUES (?,?,?,?,?,?,?,?,?,?)`,
      [req.user.id, data.name, data.client_name, data.description, data.contract_summary, data.budget, data.hourly_rate, data.start_date, data.deadline, data.status]
    );
    const version = await createScopeVersion(connection, { projectId: result.insertId, userId: req.user.id, summary: 'Initial baseline created' });
    await audit(req.user.id, result.insertId, 'baseline_version_created', 'scope_version', version.id, { version: version.version_number }, connection);
    await audit(req.user.id, result.insertId, 'project_created', 'project', result.insertId, { name: data.name }, connection);
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
  const project = await projectForUser(result.insertId, req.user.id);
  res.status(201).json({ ok: true, data: { project } });
}));

router.get('/:id', requireIdParam(), asyncRoute(async (req, res) => {
  const project = await projectForUser(req.params.id, req.user.id);
  const [[counts]] = await db.execute(
    `SELECT (SELECT COUNT(*) FROM baseline_scopes WHERE project_id=?) AS scope_count,
            (SELECT COUNT(*) FROM client_requests WHERE project_id=?) AS request_count,
            (SELECT COUNT(*) FROM contracts WHERE project_id=?) AS contract_count`, [project.id, project.id, project.id]
  );
  res.json({ ok: true, data: { project: { ...project, ...counts } } });
}));

router.put('/:id', requireIdParam(), asyncRoute(async (req, res) => {
  const connection = await db.getConnection();
  let current;
  let data;
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute('SELECT * FROM projects WHERE id=? AND user_id=? FOR UPDATE', [req.params.id, req.user.id]);
    if (!rows.length) { await connection.rollback(); return sendError(res, 404, 'Proyek tidak ditemukan.'); }
    current = rows[0];
    data = projectInput({ ...current, ...req.body });
    if (data.error) { await connection.rollback(); return sendError(res, 400, data.error); }
    await connection.execute(
      `UPDATE projects SET name=?,client_name=?,description=?,contract_summary=?,budget=?,hourly_rate=?,start_date=?,deadline=?,status=? WHERE id=? AND user_id=?`,
      [data.name, data.client_name, data.description, data.contract_summary, data.budget, data.hourly_rate, data.start_date, data.deadline, data.status, current.id, req.user.id]
    );
    await audit(req.user.id, current.id, 'project_updated', 'project', current.id, {}, connection);
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
  const project = await projectForUser(current.id, req.user.id);
  res.json({ ok: true, data: { project } });
}));

router.delete('/:id', requireIdParam(), asyncRoute(async (req, res) => {
  const connection = await db.getConnection();
  let project;
  let contracts;
  try {
    await connection.beginTransaction();
    const [projects] = await connection.execute('SELECT * FROM projects WHERE id=? AND user_id=? FOR UPDATE', [req.params.id, req.user.id]);
    if (!projects.length) { await connection.rollback(); return sendError(res, 404, 'Proyek tidak ditemukan.'); }
    project = projects[0];
    [contracts] = await connection.execute('SELECT stored_name FROM contracts WHERE project_id=? AND stored_name IS NOT NULL', [project.id]);
    await audit(req.user.id, project.id, 'project_deleted', 'project', project.id, { name: project.name }, connection);
    await connection.execute('DELETE FROM client_requests WHERE project_id=?', [project.id]);
    await connection.execute('DELETE FROM scope_versions WHERE project_id=?', [project.id]);
    await connection.execute('DELETE FROM baseline_scopes WHERE project_id=?', [project.id]);
    await connection.execute('DELETE FROM contracts WHERE project_id=?', [project.id]);
    await connection.execute('DELETE FROM projects WHERE id=? AND user_id=?', [project.id, req.user.id]);
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
  const uploadDir = path.resolve(process.env.UPLOAD_DIR || 'uploads/contracts');
  await Promise.all(contracts.map((contract) => fs.unlink(path.join(uploadDir, path.basename(contract.stored_name))).catch(() => {})));
  res.json({ ok: true, data: { deleted: true } });
}));

router.get('/:id/dashboard', requireIdParam(), asyncRoute(async (req, res) => {
  const project = await projectForUser(req.params.id, req.user.id);
  const [scopes] = await db.execute('SELECT * FROM baseline_scopes WHERE project_id=? ORDER BY id', [project.id]);
  const [requests] = await db.execute(
    `SELECT cr.*, a.classification, a.confidence FROM client_requests cr LEFT JOIN request_analyses a ON a.id=(SELECT MAX(a2.id) FROM request_analyses a2 WHERE a2.request_id=cr.id)
     WHERE cr.project_id=? ORDER BY cr.submitted_at DESC LIMIT 8`, [project.id]
  );
  res.json({ ok: true, data: { project, scopes, requests } });
}));

function projectInput(input) {
  const name = String(input.name || '').trim();
  const client_name = String(input.client_name || '').trim();
  const budget = Number(input.budget ?? 0);
  const hourly_rate = Number(input.hourly_rate ?? 0);
  const status = input.status || 'planning';
  if (!name || name.length > 180 || !client_name || client_name.length > 180) return { error: 'Nama proyek dan klien wajib diisi (maksimal 180 karakter).' };
  if (!Number.isFinite(budget) || budget < 0 || budget > 9999999999.99 || !Number.isFinite(hourly_rate) || hourly_rate < 0 || hourly_rate > 99999999.99) return { error: 'Nilai proyek atau tarif per jam di luar batas yang didukung.' };
  if (!statuses.has(status)) return { error: 'Status proyek tidak valid.' };
  for (const date of [input.start_date, input.deadline]) {
    if (date && (!/^\d{4}-\d{2}-\d{2}$/.test(String(date)) || Number(date.slice(0, 4)) < 1000 || Number.isNaN(Date.parse(`${date}T00:00:00Z`)) || new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) !== String(date))) return { error: 'Tanggal harus valid dengan format YYYY-MM-DD.' };
  }
  if (String(input.description || '').length > 30000 || String(input.contract_summary || '').length > 1000000) return { error: 'Deskripsi proyek atau ringkasan kontrak terlalu panjang.' };
  return { name, client_name, description: input.description || null, contract_summary: input.contract_summary || null, budget, hourly_rate,
    start_date: input.start_date || null, deadline: input.deadline || null, status };
}

module.exports = router;
