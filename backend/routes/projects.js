const router = require('express').Router();
const multer = require('multer');
const db = require('../db');
const { extractText } = require('../services/contract');
const { analyze } = require('../services/ai');
const { HttpError, text, number } = require('../utils');

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 5 * 1024 * 1024, files: 1 } });
const MAX_CONTRACT = 200000;

const log = (conn, projectId, userId, message) =>
  conn.query('INSERT INTO activity_logs (project_id,user_id,message) VALUES (?,?,?)', [projectId, userId, message.slice(0, 500)]);

// Setiap data selalu dicek kepemilikannya.
async function getProject(id, userId) {
  const [rows] = await db.query('SELECT * FROM projects WHERE id=? AND user_id=?', [id, userId]);
  if (!rows[0]) throw new HttpError(404, 'Proyek tidak ditemukan.');
  return rows[0];
}

async function getRequest(id, userId) {
  const [rows] = await db.query(
    'SELECT r.* FROM change_requests r JOIN projects p ON p.id=r.project_id WHERE r.id=? AND p.user_id=?', [id, userId]
  );
  if (!rows[0]) throw new HttpError(404, 'Permintaan tidak ditemukan.');
  return rows[0];
}

function assertOpen(request) {
  if (['approved', 'rejected'].includes(request.status)) throw new HttpError(409, 'Permintaan ini sudah diputuskan dan tidak dapat diubah.');
}

async function readContract(req) {
  let content = '';
  let filename = null;
  if (req.file) {
    content = await extractText(req.file);
    filename = Buffer.from(req.file.originalname, 'latin1').toString('utf8').slice(0, 255);
  } else {
    content = String(req.body.contract_text || '').trim();
  }
  if (!content) throw new HttpError(400, 'Unggah berkas kontrak atau tulis isinya.');
  if (content.length > MAX_CONTRACT) throw new HttpError(400, 'Isi kontrak terlalu panjang.');
  return { content, filename };
}

router.get('/projects', async (req, res) => {
  const [projects] = await db.query(
    `SELECT p.id,p.name,p.client_name,p.created_at,
       COUNT(r.id) AS total_requests,
       COALESCE(SUM(r.status IN ('new','analyzed')),0) AS open_requests
     FROM projects p LEFT JOIN change_requests r ON r.project_id=p.id
     WHERE p.user_id=? GROUP BY p.id ORDER BY p.id DESC`, [req.user.id]
  );
  res.json({ projects });
});

router.post('/projects', upload.single('contract'), async (req, res) => {
  const name = text(req.body.name, 'Nama proyek', 180);
  const client = text(req.body.client_name, 'Nama klien', 160);
  const value = number(req.body.contract_value, 'Nilai kontrak');
  const rate = number(req.body.hourly_rate, 'Tarif per jam', 1e9);
  const duration = Math.round(number(req.body.duration_days, 'Durasi', 3650));
  const contract = await readContract(req);
  const [result] = await db.query(
    `INSERT INTO projects (user_id,name,client_name,contract_value,hourly_rate,duration_days,contract_filename,contract_text)
     VALUES (?,?,?,?,?,?,?,?)`,
    [req.user.id, name, client, value, rate, duration, contract.filename, contract.content]
  );
  await log(db, result.insertId, req.user.id, 'Proyek dibuat dan kontrak disimpan.');
  res.status(201).json({ id: result.insertId });
});

router.get('/projects/:id', async (req, res) => {
  const project = await getProject(req.params.id, req.user.id);
  const [requests] = await db.query('SELECT * FROM change_requests WHERE project_id=? ORDER BY id DESC', [project.id]);
  const [logs] = await db.query('SELECT message,created_at FROM activity_logs WHERE project_id=? ORDER BY id DESC LIMIT 50', [project.id]);
  const approved = requests.filter((item) => item.status === 'approved');
  const sum = (key) => approved.reduce((total, item) => total + Number(item[key]), 0);
  res.json({
    project,
    requests,
    logs,
    totals: {
      extra_cost: sum('extra_cost'),
      extra_days: sum('extra_days'),
      extra_hours: sum('extra_hours'),
      value: Number(project.contract_value) + sum('extra_cost'),
      duration: project.duration_days + sum('extra_days')
    }
  });
});

router.delete('/projects/:id', async (req, res) => {
  const project = await getProject(req.params.id, req.user.id);
  await db.query('DELETE FROM projects WHERE id=?', [project.id]);
  res.json({ ok: true });
});

router.post('/projects/:id/requests', async (req, res) => {
  const project = await getProject(req.params.id, req.user.id);
  const requestText = text(req.body.request_text, 'Permintaan klien', 5000);
  const [result] = await db.query('INSERT INTO change_requests (project_id,request_text) VALUES (?,?)', [project.id, requestText]);
  await log(db, project.id, req.user.id, `Permintaan #${result.insertId} dicatat.`);
  res.status(201).json({ id: result.insertId });
});

router.post('/requests/:id/analyze', async (req, res) => {
  const request = await getRequest(req.params.id, req.user.id);
  assertOpen(request);
  const project = await getProject(request.project_id, req.user.id);
  const [approved] = await db.query("SELECT request_text FROM change_requests WHERE project_id=? AND status='approved'", [project.id]);
  const a = await analyze(project, approved, request.request_text);
  const cost = Math.round(a.extra_hours * project.hourly_rate);
  const [result] = await db.query(
    `UPDATE change_requests SET status='analyzed',verdict=?,reason=?,contract_evidence=?,extra_hours=?,extra_days=?,extra_cost=?,
       recommendation=?,draft_message=?,ai_source=?,estimate_detail=? WHERE id=? AND status IN ('new','analyzed')`,
    [a.verdict, a.reason, a.contract_evidence, a.extra_hours, a.extra_days, cost, a.recommendation, a.draft_message, a.ai_source, a.estimate_detail, request.id]
  );
  if (!result.affectedRows) throw new HttpError(409, 'Permintaan sudah diputuskan.');
  await log(db, project.id, req.user.id, `Permintaan #${request.id} dianalisis (${a.ai_source}).`);
  res.json({ ok: true });
});

// Keputusan manusia: simpan koreksi, setujui, atau tolak.
router.post('/requests/:id/decision', async (req, res) => {
  const request = await getRequest(req.params.id, req.user.id);
  assertOpen(request);
  if (request.status !== 'analyzed') throw new HttpError(409, 'Jalankan analisis terlebih dahulu.');
  const action = req.body.action;
  if (!['save', 'approve', 'reject'].includes(action)) throw new HttpError(400, 'Aksi tidak dikenal.');
  const verdict = req.body.verdict;
  if (!['in_scope', 'out_of_scope', 'unclear'].includes(verdict)) throw new HttpError(400, 'Kesimpulan tidak valid.');
  if (action === 'approve' && verdict === 'unclear') throw new HttpError(400, 'Kesimpulan masih "Perlu diperjelas". Tentukan dulu sebelum menyetujui.');

  const extra = verdict === 'out_of_scope';
  const hours = extra ? number(req.body.extra_hours, 'Jam tambahan', 10000) : 0;
  const days = extra ? Math.round(number(req.body.extra_days, 'Hari tambahan', 3650)) : 0;
  const cost = extra ? Math.round(number(req.body.extra_cost, 'Biaya tambahan')) : 0;
  const draft = text(req.body.draft_message, 'Draf pesan', 6000, false);
  const note = text(req.body.decision_note, 'Catatan', 500, false);
  const status = { save: 'analyzed', approve: 'approved', reject: 'rejected' }[action];

  const conn = await db.getConnection();
  try {
    await conn.beginTransaction();
    const [result] = await conn.query(
      `UPDATE change_requests SET status=?,verdict=?,extra_hours=?,extra_days=?,extra_cost=?,draft_message=?,decision_note=?,
         decided_at=IF(?='save',NULL,NOW()) WHERE id=? AND status='analyzed'`,
      [status, verdict, hours, days, cost, draft, note, action, request.id]
    );
    if (!result.affectedRows) throw new HttpError(409, 'Permintaan sudah diputuskan.');
    const label = { save: 'dikoreksi', approve: 'DISETUJUI', reject: 'DITOLAK' }[action];
    await log(conn, request.project_id, req.user.id,
      `Permintaan #${request.id} ${label} oleh ${req.user.name} (${hours} jam, ${days} hari, Rp${cost.toLocaleString('id-ID')}).`);
    await conn.commit();
  } catch (error) {
    await conn.rollback();
    throw error;
  } finally {
    conn.release();
  }
  res.json({ ok: true });
});

module.exports = router;