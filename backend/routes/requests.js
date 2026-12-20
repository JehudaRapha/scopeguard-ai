const router = require('express').Router();
const rateLimit = require('express-rate-limit');
const db = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { requireIdParam, requireFields } = require('../middleware/validation');
const { asyncRoute, sendError } = require('../utils/errors');
const { projectForUser, requestForUser } = require('../services/ownership');
const { analyzeRequest } = require('../services/aiClassifier');
const { getAIConfig } = require('../services/openrouter');
const { createNegotiationDraft } = require('../services/negotiationDraft');
const { calculateImpact } = require('../services/impact');
const { createScopeVersion } = require('../services/versioning');
const { audit } = require('../services/audit');
const { analysisPolicyError, impactPolicyError, approvalPolicyError, approvalEffects } = require('../services/requestPolicy');

router.use(requireAuth);
const sources = new Set(['manual', 'email', 'whatsapp']);
const aiLimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 40, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { ok: false, error: { message: 'Batas analisis AI sementara tercapai. Coba lagi nanti.' } }
});

router.get('/projects/:id/requests', requireIdParam(), asyncRoute(async (req, res) => {
  const project = await projectForUser(req.params.id, req.user.id);
  const [requests] = await db.execute(
    `SELECT r.*, a.classification, a.confidence, a.model_label,
       CASE WHEN a.id IS NOT NULL AND r.status NOT IN ('approved','rejected')
         AND (a.request_revision<>r.revision OR a.baseline_version_id<>(SELECT v.id FROM scope_versions v WHERE v.project_id=r.project_id ORDER BY v.version_number DESC LIMIT 1))
         THEN 1 ELSE 0 END AS analysis_stale
     FROM client_requests r
     LEFT JOIN request_analyses a ON a.id=(SELECT MAX(a2.id) FROM request_analyses a2 WHERE a2.request_id=r.id)
     WHERE r.project_id=? ORDER BY r.submitted_at DESC`, [project.id]
  );
  res.json({ ok: true, data: { requests } });
}));

router.post('/projects/:id/requests', requireIdParam(), asyncRoute(async (req, res) => {
  const project = await projectForUser(req.params.id, req.user.id);
  const clientMessage = String(req.body.client_message || '').trim();
  const description = String(req.body.description || '').trim();
  const titleInput = String(req.body.title || '').trim();
  const title = (titleInput || requestTitleFromMessage(clientMessage || description)).slice(0, 220);
  const source = req.body.source || 'manual';
  if (!title || !sources.has(source) || (!clientMessage && !description)) return sendError(res, 400, 'Pilih proyek dan tempel pesan atau isi permintaan klien.');
  if (description.length > 30000 || clientMessage.length > 30000) return sendError(res, 400, 'Pesan permintaan maksimal 30.000 karakter.');
  const connection = await db.getConnection();
  let result;
  try {
    await connection.beginTransaction();
    const [lockedProjects] = await connection.execute('SELECT id FROM projects WHERE id=? AND user_id=? FOR UPDATE', [project.id, req.user.id]);
    if (!lockedProjects.length) { await connection.rollback(); return sendError(res, 404, 'Proyek tidak ditemukan.'); }
    [result] = await connection.execute(
      'INSERT INTO client_requests (project_id,created_by,title,description,client_message,source) VALUES (?,?,?,?,?,?)',
      [project.id, req.user.id, title, description || null, clientMessage || null, source]
    );
    await audit(req.user.id, project.id, 'request_submitted', 'request', result.insertId, { title, source }, connection);
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
  res.status(201).json({ ok: true, data: { request: { id: result.insertId, project_id: project.id, title, description: description || null, client_message: clientMessage || null, source, status: 'pending' } } });
}));

function requestTitleFromMessage(text) {
  const normalized = String(text || '').replace(/\s+/g, ' ').trim();
  if (!normalized) return 'Permintaan klien';
  const firstSentence = normalized.split(/(?<=[.!?])\s+/)[0];
  return firstSentence.slice(0, 120) || 'Permintaan klien';
}

router.get('/requests/:id', requireIdParam(), asyncRoute(async (req, res) => {
  const request = await requestForUser(req.params.id, req.user.id);
  const [[analysis]] = await db.execute('SELECT * FROM request_analyses WHERE request_id=? ORDER BY id DESC LIMIT 1', [request.id]);
  const [[currentVersion]] = await db.execute('SELECT id FROM scope_versions WHERE project_id=? ORDER BY version_number DESC LIMIT 1', [request.project_id]);
  const [[analyzedBaseline]] = analysis
    ? await db.execute('SELECT COUNT(*) AS scope_count FROM scope_version_items WHERE version_id=?', [analysis.baseline_version_id])
    : [[{ scope_count: 0 }]];
  const [[impact]] = analysis ? await db.execute('SELECT * FROM impact_calculations WHERE request_id=? AND analysis_id=? ORDER BY id DESC LIMIT 1', [request.id, analysis.id]) : [[null]];
  const finalized = ['approved', 'rejected'].includes(request.status);
  const analysisStale = Boolean(analysis && !finalized && (Number(analysis.baseline_version_id) !== Number(currentVersion?.id) || Number(analysis.request_revision) !== Number(request.revision)));
  const [drafts] = await db.execute('SELECT * FROM negotiation_drafts WHERE request_id=? ORDER BY id DESC', [request.id]);
  const [approvals] = await db.execute('SELECT * FROM approvals WHERE request_id=? ORDER BY id DESC', [request.id]);
  const [scopes] = await db.execute('SELECT * FROM baseline_scopes WHERE project_id=? ORDER BY id', [request.project_id]);
  res.json({ ok: true, data: { request, analysis: analysis || null, analysis_stale: analysisStale, analysis_scope_count: Number(analyzedBaseline.scope_count || 0), impact: analysisStale ? null : impact || null, drafts, approvals, scopes } });
}));

router.put('/requests/:id', requireIdParam(), asyncRoute(async (req, res) => {
  const initial = await requestForUser(req.params.id, req.user.id);
  const connection = await db.getConnection();
  let request;
  let updated;
  try {
    await connection.beginTransaction();
    const [projectRows] = await connection.execute('SELECT id FROM projects WHERE id=? AND user_id=? FOR UPDATE', [initial.project_id, req.user.id]);
    if (!projectRows.length) { await connection.rollback(); return sendError(res, 404, 'Permintaan tidak ditemukan.'); }
    const [requestRows] = await connection.execute('SELECT * FROM client_requests WHERE id=? AND project_id=? FOR UPDATE', [req.params.id, initial.project_id]);
    if (!requestRows.length) { await connection.rollback(); return sendError(res, 404, 'Permintaan tidak ditemukan.'); }
    request = requestRows[0];
    const [[latestAnalysis]] = await connection.execute('SELECT classification FROM request_analyses WHERE request_id=? ORDER BY id DESC LIMIT 1 FOR UPDATE', [request.id]);
    const ambiguousRequestCanBeUpdated = request.status === 'analyzed' && latestAnalysis?.classification === 'AMBIGUOUS';
    if (!['pending', 'needs_clarification'].includes(request.status) && !ambiguousRequestCanBeUpdated) { await connection.rollback(); return sendError(res, 409, 'Hanya permintaan yang menunggu tinjauan atau jawaban klien yang dapat diedit.'); }
    const title = String(req.body.title ?? request.title).trim();
    const source = req.body.source || request.source;
    if (!title || title.length > 220 || !sources.has(source)) { await connection.rollback(); return sendError(res, 400, 'Masukkan judul dan sumber permintaan yang valid.'); }
    const description = req.body.description ?? request.description;
    const clientMessage = req.body.client_message ?? request.client_message;
    if (String(description || '').length > 30000 || String(clientMessage || '').length > 30000) { await connection.rollback(); return sendError(res, 400, 'Pesan permintaan maksimal 30.000 karakter.'); }
    await connection.execute('UPDATE client_requests SET title=?,description=?,client_message=?,source=?,status="pending",revision=revision+1 WHERE id=?',
      [title, description, clientMessage, source, request.id]);
    await audit(req.user.id, request.project_id, 'request_updated', 'request', request.id, { title, revision: Number(request.revision) + 1 }, connection);
    await connection.commit();
    updated = { ...request, title, description, client_message: clientMessage, source, status: 'pending', revision: Number(request.revision) + 1 };
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
  res.json({ ok: true, data: { request: updated } });
}));

router.delete('/requests/:id', requireIdParam(), asyncRoute(async (req, res) => {
  const initial = await requestForUser(req.params.id, req.user.id);
  const connection = await db.getConnection();
  let request;
  try {
    await connection.beginTransaction();
    const [projectRows] = await connection.execute('SELECT id FROM projects WHERE id=? AND user_id=? FOR UPDATE', [initial.project_id, req.user.id]);
    if (!projectRows.length) { await connection.rollback(); return sendError(res, 404, 'Permintaan tidak ditemukan.'); }
    const [requestRows] = await connection.execute('SELECT * FROM client_requests WHERE id=? AND project_id=? FOR UPDATE', [req.params.id, initial.project_id]);
    if (!requestRows.length) { await connection.rollback(); return sendError(res, 404, 'Permintaan tidak ditemukan.'); }
    request = requestRows[0];
    if (['approved', 'rejected'].includes(request.status)) { await connection.rollback(); return sendError(res, 409, 'Permintaan yang sudah diputuskan tidak dapat dihapus.'); }
    await audit(req.user.id, request.project_id, 'request_deleted', 'request', request.id, { title: request.title }, connection);
    await connection.execute('DELETE FROM client_requests WHERE id=?', [request.id]);
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
  res.json({ ok: true, data: { deleted: true } });
}));

router.post('/requests/:id/analyze', requireIdParam(), aiLimiter, asyncRoute(async (req, res) => {
  if (getAIConfig().provider === 'openrouter' && req.body.ai_consent !== true) {
    return sendError(res, 400, 'Konfirmasi dulu bahwa pesan klien dan bukti terkait boleh diproses OpenRouter.');
  }
  const initial = await requestForUser(req.params.id, req.user.id);
  const [[previousAnalysis]] = await db.execute('SELECT * FROM request_analyses WHERE request_id=? ORDER BY id DESC LIMIT 1', [initial.id]);
  const earlyPolicyError = analysisPolicyError({ requestStatus: initial.status, requestRevision: initial.revision, previousAnalysis });
  if (earlyPolicyError) return sendError(res, 409, earlyPolicyError);
  const [[versionBeforeAnalysis]] = await db.execute('SELECT id FROM scope_versions WHERE project_id=? ORDER BY version_number DESC LIMIT 1', [initial.project_id]);
  if (!versionBeforeAnalysis) return sendError(res, 409, 'Buat versi awal daftar pekerjaan sebelum menganalisis permintaan.');
  const [scopesBeforeAnalysis] = await db.execute('SELECT * FROM baseline_scopes WHERE project_id=? ORDER BY id', [initial.project_id]);
  const [priorRequestsBeforeAnalysis] = await db.execute('SELECT id,title,description,client_message FROM client_requests WHERE project_id=? AND id<>? ORDER BY id', [initial.project_id, initial.id]);
  const priorSignature = requestSetSignature(priorRequestsBeforeAnalysis);
  const [[contractRow]] = await db.execute(
    `SELECT e.page_texts FROM contracts c JOIN contract_extractions e ON e.contract_id=c.id
     WHERE c.project_id=? AND e.status IN ('ready','confirmed') ORDER BY c.uploaded_at DESC LIMIT 1`, [initial.project_id]
  );
  let contractPages = parseJsonColumn(contractRow?.page_texts) || [];
  if (!contractPages.length) {
    const [[projectContract]] = await db.execute('SELECT contract_summary FROM projects WHERE id=?', [initial.project_id]);
    if (projectContract?.contract_summary) contractPages = [{ page_number: null, text: projectContract.contract_summary }];
  }
  const result = await analyzeRequest(initial, scopesBeforeAnalysis, priorRequestsBeforeAnalysis, { contractPages });
  const connection = await db.getConnection();
  let request;
  let inserted;
  const baselineVersion = versionBeforeAnalysis.id;
  try {
    await connection.beginTransaction();
    const [projectRows] = await connection.execute('SELECT id FROM projects WHERE id=? AND user_id=? FOR UPDATE', [initial.project_id, req.user.id]);
    if (!projectRows.length) { await connection.rollback(); return sendError(res, 404, 'Proyek tidak ditemukan.'); }
    const [requestRows] = await connection.execute('SELECT * FROM client_requests WHERE id=? AND project_id=? FOR UPDATE', [initial.id, initial.project_id]);
    if (!requestRows.length) { await connection.rollback(); return sendError(res, 404, 'Permintaan tidak ditemukan.'); }
    request = requestRows[0];
    const [[latestAnalysis]] = await connection.execute('SELECT * FROM request_analyses WHERE request_id=? ORDER BY id DESC LIMIT 1', [request.id]);
    const analysisError = analysisPolicyError({ requestStatus: request.status, requestRevision: request.revision, previousAnalysis: latestAnalysis });
    if (analysisError) { await connection.rollback(); return sendError(res, 409, analysisError); }
    const [[version]] = await connection.execute('SELECT id FROM scope_versions WHERE project_id=? ORDER BY version_number DESC LIMIT 1', [request.project_id]);
    if (!version) { await connection.rollback(); return sendError(res, 409, 'Buat versi awal daftar pekerjaan sebelum menganalisis permintaan.'); }
    if (Number(version.id) !== Number(versionBeforeAnalysis.id)
      || Number(request.revision) !== Number(initial.revision)
      || Number(latestAnalysis?.id || 0) !== Number(previousAnalysis?.id || 0)) {
      await connection.rollback();
      return sendError(res, 409, 'Pesan atau daftar pekerjaan berubah saat analisis berjalan. Muat ulang lalu analisis kembali.');
    }
    const [currentPriorRequests] = await connection.execute('SELECT id,title,description,client_message FROM client_requests WHERE project_id=? AND id<>? ORDER BY id', [request.project_id, request.id]);
    if (requestSetSignature(currentPriorRequests) !== priorSignature) {
      await connection.rollback();
      return sendError(res, 409, 'Permintaan lain berubah saat analisis berjalan. Muat ulang lalu analisis kembali.');
    }
    [inserted] = await connection.execute(
      `INSERT INTO request_analyses (request_id,classification,confidence,explanation,request_revision,baseline_version_id,matched_scope_id,supporting_evidence,recommendation,model_label,suggested_hours,suggested_days)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [request.id, result.classification, result.confidence, result.explanation, request.revision, baselineVersion, result.matched_scope_id, JSON.stringify(result.supporting_evidence), result.recommendation, result.model_label, result.suggested_hours, result.suggested_days]
    );
    await connection.execute('UPDATE client_requests SET status="analyzed" WHERE id=?', [request.id]);
    await audit(req.user.id, request.project_id, 'request_classified', 'request', request.id, { classification: result.classification, model_label: result.model_label, baseline_version_id: baselineVersion }, connection);
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
  res.json({ ok: true, data: { analysis: { id: inserted.insertId, ...result, request_revision: request.revision, baseline_version_id: baselineVersion } } });
}));

function requestSetSignature(requests) {
  return JSON.stringify(requests.map((request) => [request.id, request.title, request.description, request.client_message]));
}

function parseJsonColumn(value) {
  if (value == null) return null;
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch (_) { return null; }
}

router.post('/requests/:id/calculate-impact', requireIdParam(), asyncRoute(async (req, res) => {
  const initial = await requestForUser(req.params.id, req.user.id);
  const connection = await db.getConnection();
  let request;
  let project;
  let analysis;
  let result;
  let calculated;
  let hours;
  let rate;
  let expenses;
  let days;
  let capacity;
  try {
    await connection.beginTransaction();
    const [projectRows] = await connection.execute('SELECT * FROM projects WHERE id=? AND user_id=? FOR UPDATE', [initial.project_id, req.user.id]);
    if (!projectRows.length) { await connection.rollback(); return sendError(res, 404, 'Proyek tidak ditemukan.'); }
    project = projectRows[0];
    const [requestRows] = await connection.execute('SELECT * FROM client_requests WHERE id=? AND project_id=? FOR UPDATE', [initial.id, project.id]);
    if (!requestRows.length) { await connection.rollback(); return sendError(res, 404, 'Permintaan tidak ditemukan.'); }
    request = requestRows[0];
    if (['approved', 'rejected'].includes(request.status)) { await connection.rollback(); return sendError(res, 409, 'Permintaan yang sudah diputuskan tidak dapat dihitung ulang.'); }
    [[analysis]] = await connection.execute('SELECT * FROM request_analyses WHERE request_id=? ORDER BY id DESC LIMIT 1', [request.id]);
    const [[currentVersion]] = await connection.execute('SELECT id FROM scope_versions WHERE project_id=? ORDER BY version_number DESC LIMIT 1', [project.id]);
    const policyError = impactPolicyError({ requestStatus: request.status, requestRevision: request.revision, analysis, currentBaselineVersionId: currentVersion?.id });
    if (policyError) { await connection.rollback(); return sendError(res, 409, policyError); }
    hours = Number(req.body.additional_hours);
    rate = Number(req.body.hourly_rate ?? project.hourly_rate);
    expenses = Number(req.body.additional_expenses ?? 0);
    days = Number(req.body.additional_days ?? 0);
    capacity = req.body.available_capacity === '' || req.body.available_capacity === undefined || req.body.available_capacity === null ? null : Number(req.body.available_capacity);
    if (!Number.isFinite(hours) || hours < 0 || hours > 100000 || !Number.isFinite(rate) || rate < 0 || rate > 99999999.99 || !Number.isFinite(expenses) || expenses < 0 || !Number.isInteger(days) || days < 0 || days > 36500 || (capacity !== null && (!Number.isFinite(capacity) || capacity < 0 || capacity > 99999999.99))) {
      await connection.rollback();
      return sendError(res, 400, 'Masukkan jam, tarif, biaya tambahan, hari, dan kapasitas dengan nilai nol atau lebih.');
  }
    calculated = calculateImpact({ hours, hourlyRate: rate, expenses, days, budget: Number(project.budget), deadline: project.deadline, capacity });
    if (expenses > 9999999999.99 || calculated.total_additional_cost > 9999999999.99 || calculated.estimated_new_project_value > 9999999999.99) {
      await connection.rollback();
      return sendError(res, 400, 'Jumlah perhitungan melebihi batas nilai yang didukung.');
    }
    [result] = await connection.execute(
      `INSERT INTO impact_calculations (request_id,analysis_id,additional_hours,hourly_rate,additional_expenses,additional_days,available_capacity,labor_cost,total_additional_cost,estimated_new_project_value,projected_deadline,deadline_impact,capacity_impact,calculated_by)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [request.id, analysis.id, hours, rate, expenses, days, capacity, calculated.labor_cost, calculated.total_additional_cost, calculated.estimated_new_project_value, calculated.projected_deadline, calculated.deadline_impact, calculated.capacity_impact, req.user.id]
    );
    await audit(req.user.id, request.project_id, 'impact_calculated', 'request', request.id, { analysis_id: analysis.id, additional_hours: hours, total_additional_cost: calculated.total_additional_cost }, connection);
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
  res.json({ ok: true, data: { impact: { id: result.insertId, analysis_id: analysis.id, additional_hours: hours, hourly_rate: rate, additional_expenses: expenses, additional_days: days, available_capacity: capacity, ...calculated } } });
}));

router.post('/requests/:id/generate-draft', requireIdParam(), aiLimiter, asyncRoute(async (req, res) => {
  if (getAIConfig().provider === 'openrouter' && req.body.ai_consent !== true) {
    return sendError(res, 400, 'Konfirmasi dulu bahwa isi permintaan dan hasil analisis boleh diproses OpenRouter.');
  }
  const initial = await requestForUser(req.params.id, req.user.id);
  if (initial.status !== 'analyzed') return sendError(res, 409, 'Analisis permintaan terbaru sebelum membuat draft.');
  const [[analysis]] = await db.execute('SELECT * FROM request_analyses WHERE request_id=? ORDER BY id DESC LIMIT 1', [initial.id]);
  if (!analysis) return sendError(res, 409, 'Analisis permintaan terlebih dahulu.');
  if (analysis.classification === 'DUPLICATE') return sendError(res, 409, 'Permintaan yang sama tidak memerlukan draft terpisah.');
  const [[currentVersion]] = await db.execute('SELECT id FROM scope_versions WHERE project_id=? ORDER BY version_number DESC LIMIT 1', [initial.project_id]);
  if (Number(analysis.baseline_version_id) !== Number(currentVersion?.id) || Number(analysis.request_revision) !== Number(initial.revision)) {
    return sendError(res, 409, 'Permintaan atau daftar pekerjaan berubah setelah analisis. Analisis ulang sebelum membuat draft.');
  }
  const [[impact]] = await db.execute('SELECT * FROM impact_calculations WHERE request_id=? AND analysis_id=? ORDER BY id DESC LIMIT 1', [initial.id, analysis.id]);
  if (analysis.classification === 'OUT_OF_SCOPE' && !impact) return sendError(res, 409, 'Hitung perkiraan dampak sebelum membuat draft untuk pekerjaan tambahan.');
  const [scopes] = await db.execute('SELECT title,description FROM baseline_scopes WHERE project_id=? ORDER BY id', [initial.project_id]);
  const generated = await createNegotiationDraft(initial, analysis, impact, scopes);
  const connection = await db.getConnection();
  let result;
  try {
    await connection.beginTransaction();
    const [projects] = await connection.execute('SELECT id FROM projects WHERE id=? AND user_id=? FOR UPDATE', [initial.project_id, req.user.id]);
    if (!projects.length) { await connection.rollback(); return sendError(res, 404, 'Permintaan tidak ditemukan.'); }
    const [requestRows] = await connection.execute('SELECT * FROM client_requests WHERE id=? AND project_id=? FOR UPDATE', [req.params.id, initial.project_id]);
    if (!requestRows.length) { await connection.rollback(); return sendError(res, 404, 'Permintaan tidak ditemukan.'); }
    const request = requestRows[0];
    const [[latestAnalysis]] = await connection.execute('SELECT * FROM request_analyses WHERE request_id=? ORDER BY id DESC LIMIT 1 FOR UPDATE', [request.id]);
    const [[latestVersion]] = await connection.execute('SELECT id FROM scope_versions WHERE project_id=? ORDER BY version_number DESC LIMIT 1', [request.project_id]);
    if (request.status !== 'analyzed' || Number(request.revision) !== Number(initial.revision)
        || Number(latestAnalysis?.id) !== Number(analysis.id) || Number(latestVersion?.id) !== Number(currentVersion?.id)) {
      await connection.rollback();
      return sendError(res, 409, 'Permintaan atau daftar pekerjaan berubah saat draft dibuat. Muat ulang lalu coba lagi.');
    }
    const [[latestImpact]] = await connection.execute('SELECT id FROM impact_calculations WHERE request_id=? AND analysis_id=? ORDER BY id DESC LIMIT 1', [request.id, analysis.id]);
    if (Number(latestImpact?.id || 0) !== Number(impact?.id || 0)) {
      await connection.rollback();
      return sendError(res, 409, 'Perkiraan dampak berubah saat draft dibuat. Muat ulang lalu coba lagi.');
    }
    [result] = await connection.execute('INSERT INTO negotiation_drafts (request_id,created_by,body,model_label) VALUES (?,?,?,?)', [request.id, req.user.id, generated.body, generated.model_label]);
    await audit(req.user.id, request.project_id, 'negotiation_draft_created', 'request', request.id, { draft_id: result.insertId, model_label: generated.model_label }, connection);
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
  res.status(201).json({ ok: true, data: { draft: { id: result.insertId, request_id: initial.id, body: generated.body, model_label: generated.model_label } } });
}));

router.put('/drafts/:id', requireIdParam(), requireFields(['body']), asyncRoute(async (req, res) => {
  const body = String(req.body.body).trim();
  if (!body || body.length > 20000) return sendError(res, 400, 'Draft harus berisi 1–20.000 karakter.');
  const connection = await db.getConnection();
  let draft;
  try {
    await connection.beginTransaction();
    const [rows] = await connection.execute(
      'SELECT d.*, r.project_id FROM negotiation_drafts d JOIN client_requests r ON r.id=d.request_id JOIN projects p ON p.id=r.project_id WHERE d.id=? AND p.user_id=? FOR UPDATE',
      [req.params.id, req.user.id]
    );
    if (!rows.length) { await connection.rollback(); return sendError(res, 404, 'Draft tidak ditemukan.'); }
    draft = rows[0];
    await connection.execute('UPDATE negotiation_drafts SET body=? WHERE id=?', [body, draft.id]);
    await audit(req.user.id, draft.project_id, 'negotiation_draft_updated', 'draft', draft.id, {}, connection);
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
  res.json({ ok: true, data: { draft: { ...draft, body } } });
}));

router.post('/requests/:id/approve', requireIdParam(), asyncRoute(async (req, res) => doDecision(req, res, 'approved')));
router.post('/requests/:id/reject', requireIdParam(), asyncRoute(async (req, res) => doDecision(req, res, 'rejected')));
router.post('/requests/:id/clarify', requireIdParam(), asyncRoute(async (req, res) => doDecision(req, res, 'needs_clarification')));

async function doDecision(req, res, decision) {
  const initial = await requestForUser(req.params.id, req.user.id);
  const rawReason = String(req.body.reason || '').trim();
  if (decision === 'needs_clarification' && rawReason.length < 3) return sendError(res, 400, 'Tuliskan penjelasan yang perlu diminta dari klien.');
  const reason = rawReason ? rawReason.slice(0, 5000) : null;
  const connection = await db.getConnection();
  let request;
  let version = null;
  let approvalId;
  let baselineUpdated = false;
  try {
    await connection.beginTransaction();
    const [projectRows] = await connection.execute('SELECT id,budget FROM projects WHERE id=? AND user_id=? FOR UPDATE', [initial.project_id, req.user.id]);
    if (!projectRows.length) { await connection.rollback(); return sendError(res, 404, 'Permintaan tidak ditemukan.'); }
    const [rows] = await connection.execute('SELECT * FROM client_requests WHERE id=? AND project_id=? FOR UPDATE', [req.params.id, initial.project_id]);
    if (!rows.length) { await connection.rollback(); return sendError(res, 404, 'Permintaan tidak ditemukan.'); }
    request = rows[0];
    if (['approved', 'rejected'].includes(request.status)) { await connection.rollback(); return sendError(res, 409, 'Permintaan ini sudah diputuskan.'); }
    let analysis = null;
    let impact = null;
    let currentVersion = null;
    if (decision === 'approved') {
      [[analysis]] = await connection.execute('SELECT * FROM request_analyses WHERE request_id=? ORDER BY id DESC LIMIT 1', [request.id]);
      [[currentVersion]] = await connection.execute('SELECT id FROM scope_versions WHERE project_id=? ORDER BY version_number DESC LIMIT 1', [request.project_id]);
      if (analysis) [[impact]] = await connection.execute('SELECT * FROM impact_calculations WHERE request_id=? AND analysis_id=? ORDER BY id DESC LIMIT 1', [request.id, analysis.id]);
      const policyError = approvalPolicyError({
        classification: analysis?.classification,
        requestStatus: request.status,
        requestRevision: request.revision,
        analysis,
        currentBaselineVersionId: currentVersion?.id,
        impact
      });
      if (policyError) { await connection.rollback(); return sendError(res, 409, policyError); }
    }
    const [approval] = await connection.execute('INSERT INTO approvals (request_id,user_id,decision,reason) VALUES (?,?,?,?)', [request.id, req.user.id, decision, reason]);
    approvalId = approval.insertId;
    await connection.execute('UPDATE client_requests SET status=? WHERE id=?', [decision, request.id]);
    if (decision === 'approved') {
      const effects = approvalEffects(analysis.classification);
      if (effects.updateBaseline) {
        const estimatedHours = Number(impact.additional_hours);
        const calculationBaseBudget = Number(impact.estimated_new_project_value) - Number(impact.total_additional_cost);
        if (Math.abs(calculationBaseBudget - Number(projectRows[0].budget)) > 0.01) {
          await connection.rollback();
          return sendError(res, 409, 'Nilai proyek berubah setelah kalkulasi. Hitung ulang sebelum menyetujui.');
        }
        if (Number(impact.total_additional_cost) > 0) {
          await connection.execute('UPDATE projects SET budget=budget+? WHERE id=?', [impact.total_additional_cost, request.project_id]);
        }
        await connection.execute(
          `INSERT INTO baseline_scopes (project_id,title,description,quantity,estimated_hours,included_revisions,category)
           VALUES (?,?,?,1,?,0,'Approved change')`,
          [request.project_id, request.title, request.description || request.client_message || null, estimatedHours]
        );
        version = await createScopeVersion(connection, { projectId: request.project_id, userId: req.user.id, summary: `Approved request added to baseline: ${request.title}`, requestId: request.id });
        baselineUpdated = true;
      }
    }
    await audit(req.user.id, request.project_id, decision === 'needs_clarification' ? 'clarification_requested' : `request_${decision}`, 'request', request.id, { approval_id: approvalId, reason, version: version?.version_number || null, classification: analysis?.classification || null }, connection);
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
  res.json({ ok: true, data: { decision, approval_id: approvalId, version, baseline_updated: baselineUpdated } });
}

module.exports = router;
module.exports.requestTitleFromMessage = requestTitleFromMessage;
