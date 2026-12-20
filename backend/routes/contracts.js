const router = require('express').Router();
const multer = require('multer');
const rateLimit = require('express-rate-limit');
const path = require('path');
const fs = require('fs/promises');
const crypto = require('crypto');
const db = require('../config/db');
const { requireAuth } = require('../middleware/auth');
const { requireIdParam } = require('../middleware/validation');
const { asyncRoute, sendError } = require('../utils/errors');
const { projectForUser } = require('../services/ownership');
const { audit } = require('../services/audit');
const { createScopeVersion } = require('../services/versioning');
const { extractPdfPages, MAX_TEXT_CHARS } = require('../services/pdfText');
const { understandContract } = require('../services/contractUnderstanding');

router.use(requireAuth);
const contractAILimiter = rateLimit({ windowMs: 60 * 60 * 1000, limit: 20, standardHeaders: 'draft-7', legacyHeaders: false,
  message: { ok: false, error: { message: 'Batas pembacaan AI kontrak sementara tercapai. Coba lagi nanti.' } }
});
const uploadDir = path.resolve(process.env.UPLOAD_DIR || 'uploads/contracts');
const configuredLimit = Number(process.env.MAX_UPLOAD_MB || 10);
const maxUploadBytes = (Number.isFinite(configuredLimit) && configuredLimit > 0 ? Math.min(configuredLimit, 50) : 10) * 1024 * 1024;
const upload = multer({
  storage: multer.diskStorage({ destination: uploadDir, filename: (req, file, done) => done(null, `${crypto.randomUUID()}.pdf`) }),
  limits: { fileSize: maxUploadBytes, files: 1, fields: 5, fieldSize: MAX_TEXT_CHARS },
  fileFilter: (req, file, done) => {
    if (file.mimetype !== 'application/pdf' || path.extname(file.originalname).toLowerCase() !== '.pdf') return done(new Error('Hanya file PDF yang dapat diunggah.'));
    done(null, true);
  }
});

const verifyProject = asyncRoute(async (req, res, next) => {
  await projectForUser(req.params.id, req.user.id);
  next();
});

router.get('/projects/:id/contracts', requireIdParam(), asyncRoute(async (req, res) => {
  const project = await projectForUser(req.params.id, req.user.id);
  const [contracts] = await db.execute(
    `SELECT c.id,c.project_id,c.original_name,c.mime_type,c.file_size,c.uploaded_at,
       e.status AS extraction_status,e.provider_model,e.page_count,e.contract_summary,e.error_message,
       (SELECT COUNT(*) FROM contract_scope_suggestions s WHERE s.extraction_id=e.id AND s.selection_state<>'added') AS suggestion_count
     FROM contracts c LEFT JOIN contract_extractions e ON e.contract_id=c.id
     WHERE c.project_id=? ORDER BY c.uploaded_at DESC`, [project.id]
  );
  res.json({ ok: true, data: { contracts } });
}));

router.post('/projects/:id/contracts', requireIdParam(), contractAILimiter, verifyProject, upload.single('file'), asyncRoute(async (req, res) => {
  const project = await projectForUser(req.params.id, req.user.id);
  const manualText = String(req.body.contract_text || '').trim();
  const aiConsent = req.body.ai_consent === 'true' || req.body.ai_consent === '1';
  if (manualText.length > MAX_TEXT_CHARS) {
    if (req.file) await fs.unlink(req.file.path).catch(() => {});
    return sendError(res, 413, `Isi kontrak melewati batas ${MAX_TEXT_CHARS.toLocaleString('id-ID')} karakter.`);
  }
  if (!req.file && !manualText) return sendError(res, 400, 'Pilih PDF atau tempel isi kontrak.');
  if (req.file && req.file.originalname.length > 250) {
    await fs.unlink(req.file.path).catch(() => {});
    return sendError(res, 400, 'Nama file kontrak terlalu panjang.');
  }

  let pages = [];
  let extractedText = manualText;
  if (req.file) {
    let header;
    let fileBuffer;
    try {
      fileBuffer = await fs.readFile(req.file.path);
      header = fileBuffer.subarray(0, 5).toString();
    } catch (error) {
      await fs.unlink(req.file.path).catch(() => {});
      throw error;
    }
    if (header !== '%PDF-') {
      await fs.unlink(req.file.path).catch(() => {});
      return sendError(res, 400, 'File ini tidak memiliki format PDF yang valid.');
    }
    if (manualText) pages = [{ page_number: null, text: manualText }];
    else {
      const parsed = await extractPdfPages(fileBuffer);
      pages = parsed.pages;
      extractedText = parsed.extracted_text;
    }
  } else if (manualText) {
    pages = [{ page_number: null, text: manualText }];
  }

  let understanding = null;
  let aiError = null;
  if (extractedText && aiConsent) {
    try { understanding = await understandContract(pages); }
    catch (error) { aiError = String(error.message || 'Analisis AI gagal.').slice(0, 500); }
  }
  const status = !extractedText
    ? 'manual_required'
    : understanding
      ? 'ready'
      : aiError
        ? 'ai_failed'
        : 'local_only';
  const originalName = req.file?.originalname || 'Kontrak teks';
  const connection = await db.getConnection();
  let contractId;
  let extractionId;
  try {
    await connection.beginTransaction();
    const [lockedProjects] = await connection.execute('SELECT id,contract_summary FROM projects WHERE id=? AND user_id=? FOR UPDATE', [project.id, req.user.id]);
    if (!lockedProjects.length) {
      await connection.rollback();
      if (req.file) await fs.unlink(req.file.path).catch(() => {});
      return sendError(res, 404, 'Project not found.');
    }
    const [contractResult] = await connection.execute(
      'INSERT INTO contracts (project_id,uploaded_by,original_name,stored_name,mime_type,file_size,contract_text) VALUES (?,?,?,?,?,?,?)',
      [project.id, req.user.id, originalName, req.file?.filename || null, req.file?.mimetype || 'text/plain', req.file?.size || Buffer.byteLength(manualText), extractedText || null]
    );
    contractId = contractResult.insertId;
    const [extractionResult] = await connection.execute(
      `INSERT INTO contract_extractions
       (contract_id,status,provider_model,page_count,extracted_text,page_texts,contract_summary,limits_json,revision_terms_json,duration_terms_json,exceptions_json,error_message)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
      [contractId, status, understanding?.model_label || null,
        req.file && !manualText ? pages.length : 0,
        extractedText || null, JSON.stringify(pages), understanding?.summary || null,
        JSON.stringify(understanding?.limits || []), JSON.stringify(understanding?.revision_terms || []),
        JSON.stringify(understanding?.duration_terms || []), JSON.stringify(understanding?.exceptions || []), aiError]
    );
    extractionId = extractionResult.insertId;
    for (const [index, item] of (understanding?.deliverables || []).entries()) {
      await connection.execute(
        `INSERT INTO contract_scope_suggestions
         (extraction_id,title,description,category,quantity,estimated_hours,included_revisions,evidence_quote,page_number,sort_order)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [extractionId, item.title, item.description, item.category, item.quantity, item.estimated_hours, item.included_revisions, item.evidence_quote, item.page_number, index]
      );
    }
    if (manualText) {
      await connection.execute('UPDATE projects SET contract_summary=? WHERE id=?', [manualText.slice(0, 30000), project.id]);
    } else if (understanding?.summary && !lockedProjects[0].contract_summary) {
      await connection.execute('UPDATE projects SET contract_summary=? WHERE id=?', [understanding.summary, project.id]);
    }
    await audit(req.user.id, project.id, 'contract_uploaded', 'contract', contractId,
      { original_name: originalName, has_file: Boolean(req.file), extraction_status: status }, connection);
    if (understanding) await audit(req.user.id, project.id, 'contract_ai_understood', 'contract', contractId,
      { provider_model: understanding.model_label, suggestions: understanding.deliverables.length }, connection);
    await connection.commit();
  } catch (error) {
    await connection.rollback();
    if (req.file) await fs.unlink(req.file.path).catch(() => {});
    throw error;
  } finally { connection.release(); }

  res.status(201).json({ ok: true, data: {
    contract: { id: contractId, project_id: project.id, original_name: originalName, mime_type: req.file?.mimetype || 'text/plain' },
    extraction: { id: extractionId, status, provider_model: understanding?.model_label || null, page_count: req.file && !manualText ? pages.length : 0,
      summary: understanding?.summary || null, error_message: aiError,
      suggestions: understanding?.deliverables || [], limits: understanding?.limits || [], revision_terms: understanding?.revision_terms || [],
      duration_terms: understanding?.duration_terms || [], exceptions: understanding?.exceptions || [] }
  } });
}));

router.get('/contracts/:id/extraction', requireIdParam(), asyncRoute(async (req, res) => {
  const [[contract]] = await db.execute(
    'SELECT c.id,c.project_id,c.original_name,c.mime_type,e.id AS extraction_id,e.status,e.provider_model,e.page_count,e.contract_summary,e.limits_json,e.revision_terms_json,e.duration_terms_json,e.exceptions_json,e.error_message FROM contracts c JOIN projects p ON p.id=c.project_id LEFT JOIN contract_extractions e ON e.contract_id=c.id WHERE c.id=? AND p.user_id=?',
    [req.params.id, req.user.id]
  );
  if (!contract) return sendError(res, 404, 'Kontrak tidak ditemukan.');
  const [suggestions] = contract.extraction_id
    ? await db.execute('SELECT * FROM contract_scope_suggestions WHERE extraction_id=? ORDER BY sort_order,id', [contract.extraction_id])
    : [[]];
  res.json({ ok: true, data: { contract: { id: contract.id, project_id: contract.project_id, original_name: contract.original_name, mime_type: contract.mime_type }, extraction: presentExtraction(contract), suggestions } });
}));

router.post('/contracts/:id/analyze', requireIdParam(), contractAILimiter, asyncRoute(async (req, res) => {
  if (req.body.ai_consent !== true) return sendError(res, 400, 'Centang persetujuan pemrosesan AI sebelum teks kontrak dikirim ke OpenRouter.');
  const manualText = String(req.body.manual_text || '').trim();
  if (manualText.length > MAX_TEXT_CHARS) return sendError(res, 413, `Isi kontrak melewati batas ${MAX_TEXT_CHARS.toLocaleString('id-ID')} karakter.`);
  const [[contract]] = await db.execute(
    'SELECT c.*, p.user_id, e.id AS extraction_id,e.status,e.extracted_text,e.page_texts,e.page_count FROM contracts c JOIN projects p ON p.id=c.project_id LEFT JOIN contract_extractions e ON e.contract_id=c.id WHERE c.id=? AND p.user_id=?',
    [req.params.id, req.user.id]
  );
  if (!contract) return sendError(res, 404, 'Kontrak tidak ditemukan.');
  let pages = manualText ? [{ page_number: null, text: manualText }] : (parseJson(contract.page_texts) || []);
  if (!manualText && !pages.length && contract.stored_name) {
    const filePath = path.join(uploadDir, path.basename(contract.stored_name));
    const parsed = await extractPdfPages(await fs.readFile(filePath));
    pages = parsed.pages;
  }
  if (!manualText && !pages.length && contract.contract_text) pages = [{ page_number: null, text: contract.contract_text }];
  if (!pages.some((page) => String(page.text || '').trim())) {
    return sendError(res, 422, 'Teks PDF tidak terbaca. Jika ini PDF hasil scan, tempel isi kontrak secara manual.');
  }
  const understanding = await understandContract(pages);
  const connection = await db.getConnection();
  let extractionId;
  try {
    await connection.beginTransaction();
    const [projects] = await connection.execute('SELECT id FROM projects WHERE id=? AND user_id=? FOR UPDATE', [contract.project_id, req.user.id]);
    if (!projects.length) { await connection.rollback(); return sendError(res, 404, 'Kontrak tidak ditemukan.'); }
    const [rows] = await connection.execute('SELECT * FROM contract_extractions WHERE contract_id=? FOR UPDATE', [contract.id]);
    const [added] = rows.length
      ? await connection.execute("SELECT id FROM contract_scope_suggestions WHERE extraction_id=? AND selection_state='added' LIMIT 1", [rows[0].id])
      : [[]];
    if (added.length) { await connection.rollback(); return sendError(res, 409, 'Daftar pekerjaan ini sudah dikonfirmasi. Unggah versi kontrak baru untuk menjalankan ekstraksi baru.'); }
    if (manualText) await connection.execute('UPDATE contracts SET contract_text=? WHERE id=?', [manualText, contract.id]);
    if (rows.length) {
      extractionId = rows[0].id;
      await connection.execute(
        `UPDATE contract_extractions SET status='ready',provider_model=?,page_count=?,extracted_text=?,page_texts=?,contract_summary=?,limits_json=?,revision_terms_json=?,duration_terms_json=?,exceptions_json=?,error_message=NULL WHERE id=?`,
        [understanding.model_label, pages.filter((page) => page.page_number).length, pages.map((p) => p.text).join('\n\n').slice(0, MAX_TEXT_CHARS), JSON.stringify(pages), understanding.summary,
          JSON.stringify(understanding.limits), JSON.stringify(understanding.revision_terms), JSON.stringify(understanding.duration_terms), JSON.stringify(understanding.exceptions), extractionId]
      );
      await connection.execute('DELETE FROM contract_scope_suggestions WHERE extraction_id=?', [extractionId]);
    } else {
      const [inserted] = await connection.execute(
        `INSERT INTO contract_extractions (contract_id,status,provider_model,page_count,extracted_text,page_texts,contract_summary,limits_json,revision_terms_json,duration_terms_json,exceptions_json)
         VALUES (?,'ready',?,?,?,?,?,?,?,?,?)`,
        [contract.id, understanding.model_label, pages.filter((page) => page.page_number).length, pages.map((p) => p.text).join('\n\n').slice(0, MAX_TEXT_CHARS), JSON.stringify(pages), understanding.summary,
          JSON.stringify(understanding.limits), JSON.stringify(understanding.revision_terms), JSON.stringify(understanding.duration_terms), JSON.stringify(understanding.exceptions)]
      );
      extractionId = inserted.insertId;
    }
    for (const [index, item] of understanding.deliverables.entries()) {
      await connection.execute(
        `INSERT INTO contract_scope_suggestions (extraction_id,title,description,category,quantity,estimated_hours,included_revisions,evidence_quote,page_number,sort_order)
         VALUES (?,?,?,?,?,?,?,?,?,?)`,
        [extractionId, item.title, item.description, item.category, item.quantity, item.estimated_hours, item.included_revisions, item.evidence_quote, item.page_number, index]
      );
    }
    await audit(req.user.id, contract.project_id, 'contract_ai_understood', 'contract', contract.id,
      { provider_model: understanding.model_label, suggestions: understanding.deliverables.length }, connection);
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
  res.json({ ok: true, data: { extraction: { id: extractionId, status: 'ready', provider_model: understanding.model_label, page_count: pages.filter((page) => page.page_number).length,
    summary: understanding.summary, suggestions: understanding.deliverables, limits: understanding.limits, revision_terms: understanding.revision_terms,
    duration_terms: understanding.duration_terms, exceptions: understanding.exceptions } } });
}));

router.post('/contracts/:id/confirm-scopes', requireIdParam(), asyncRoute(async (req, res) => {
  const items = req.body.items;
  if (!Array.isArray(items) || items.length > 60) return sendError(res, 400, 'Pilih butir pekerjaan yang ingin disimpan.');
  const [[initial]] = await db.execute(
    'SELECT c.project_id,e.id AS extraction_id FROM contracts c JOIN projects p ON p.id=c.project_id JOIN contract_extractions e ON e.contract_id=c.id WHERE c.id=? AND p.user_id=?',
    [req.params.id, req.user.id]
  );
  if (!initial) return sendError(res, 404, 'Hasil pembacaan kontrak tidak ditemukan.');
  const connection = await db.getConnection();
  const addedScopeIds = [];
  let version = null;
  try {
    await connection.beginTransaction();
    const [projects] = await connection.execute('SELECT id FROM projects WHERE id=? AND user_id=? FOR UPDATE', [initial.project_id, req.user.id]);
    if (!projects.length) { await connection.rollback(); return sendError(res, 404, 'Kontrak tidak ditemukan.'); }
    const [extractions] = await connection.execute('SELECT * FROM contract_extractions WHERE id=? FOR UPDATE', [initial.extraction_id]);
    if (!extractions.length) { await connection.rollback(); return sendError(res, 404, 'Hasil pembacaan kontrak tidak ditemukan.'); }
    const [suggestions] = await connection.execute('SELECT * FROM contract_scope_suggestions WHERE extraction_id=? ORDER BY sort_order,id FOR UPDATE', [initial.extraction_id]);
    const submitted = new Map(items.map((item) => [Number(item.id), item]));
    let insertedCount = 0;
    for (const suggestion of suggestions) {
      if (suggestion.selection_state === 'added') continue;
      const value = submitted.get(Number(suggestion.id));
      if (!value || value.selected !== true) {
        await connection.execute("UPDATE contract_scope_suggestions SET selection_state='excluded' WHERE id=?", [suggestion.id]);
        continue;
      }
      const title = String(value.title || '').trim();
      const description = String(value.description || '').trim();
      const category = String(value.category || '').trim().slice(0, 100) || null;
      const quantity = Number(value.quantity ?? suggestion.quantity);
      const hours = value.estimated_hours === '' || value.estimated_hours === null ? 0 : Number(value.estimated_hours ?? suggestion.estimated_hours ?? 0);
      const revisions = value.included_revisions === '' || value.included_revisions === null ? 0 : Number(value.included_revisions ?? suggestion.included_revisions ?? 0);
      if (!title || title.length > 220 || !description || description.length > 6000 || !Number.isFinite(quantity) || quantity <= 0 || quantity > 100000
          || !Number.isFinite(hours) || hours < 0 || hours > 100000 || !Number.isInteger(revisions) || revisions < 0 || revisions > 1000) {
        await connection.rollback();
        return sendError(res, 400, 'Periksa judul, uraian, jumlah, jam, dan jatah revisi pada daftar pekerjaan.');
      }
      await connection.execute(
        `UPDATE contract_scope_suggestions SET title=?,description=?,category=?,quantity=?,estimated_hours=?,included_revisions=?,selection_state='selected' WHERE id=?`,
        [title, description, category, quantity, hours, revisions, suggestion.id]
      );
      const [scope] = await connection.execute(
        'INSERT INTO baseline_scopes (project_id,title,description,quantity,estimated_hours,included_revisions,category) VALUES (?,?,?,?,?,?,?)',
        [initial.project_id, title, description, quantity, hours, revisions, category]
      );
      await connection.execute("UPDATE contract_scope_suggestions SET selection_state='added',added_scope_id=? WHERE id=?", [scope.insertId, suggestion.id]);
      addedScopeIds.push(scope.insertId);
      insertedCount += 1;
    }
    if (insertedCount) {
      version = await createScopeVersion(connection, { projectId: initial.project_id, userId: req.user.id, summary: `Daftar pekerjaan dikonfirmasi dari kontrak (${insertedCount} item)` });
      await audit(req.user.id, initial.project_id, 'contract_scope_confirmed', 'contract', Number(req.params.id), { items_added: insertedCount, version: version.version_number }, connection);
      await audit(req.user.id, initial.project_id, 'baseline_version_created', 'scope_version', version.id, { version: version.version_number, source: 'contract_extraction' }, connection);
    }
    await connection.execute('UPDATE contract_extractions SET status=?,confirmed_at=IF(?=1,CURRENT_TIMESTAMP,confirmed_at) WHERE id=?', [insertedCount ? 'confirmed' : 'ready', insertedCount, initial.extraction_id]);
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
  res.json({ ok: true, data: { added_scope_ids: addedScopeIds, added_count: addedScopeIds.length, version_number: version?.version_number || null } });
}));

router.get('/contracts/:id/download', requireIdParam(), asyncRoute(async (req, res) => {
  const [rows] = await db.execute('SELECT c.* FROM contracts c JOIN projects p ON p.id=c.project_id WHERE c.id=? AND p.user_id=?', [req.params.id, req.user.id]);
  if (!rows.length) return sendError(res, 404, 'Kontrak tidak ditemukan.');
  if (!rows[0].stored_name) return sendError(res, 404, 'Kontrak teks tidak memiliki file untuk diunduh.');
  const filePath = path.join(uploadDir, path.basename(rows[0].stored_name));
  res.download(filePath, rows[0].original_name, (error) => { if (error && !res.headersSent) sendError(res, 404, 'File kontrak tidak ditemukan.'); });
}));

router.delete('/contracts/:id', requireIdParam(), asyncRoute(async (req, res) => {
  const [initialRows] = await db.execute('SELECT c.project_id FROM contracts c JOIN projects p ON p.id=c.project_id WHERE c.id=? AND p.user_id=?', [req.params.id, req.user.id]);
  if (!initialRows.length) return sendError(res, 404, 'Kontrak tidak ditemukan.');
  const connection = await db.getConnection();
  let contract;
  try {
    await connection.beginTransaction();
    const [projects] = await connection.execute('SELECT id FROM projects WHERE id=? AND user_id=? FOR UPDATE', [initialRows[0].project_id, req.user.id]);
    const [rows] = projects.length ? await connection.execute('SELECT * FROM contracts WHERE id=? AND project_id=? FOR UPDATE', [req.params.id, initialRows[0].project_id]) : [[]];
    if (!rows.length) { await connection.rollback(); return sendError(res, 404, 'Kontrak tidak ditemukan.'); }
    contract = rows[0];
    await audit(req.user.id, contract.project_id, 'contract_deleted', 'contract', contract.id, { original_name: contract.original_name }, connection);
    await connection.execute('DELETE FROM contracts WHERE id=?', [contract.id]);
    await connection.commit();
  } catch (error) { await connection.rollback(); throw error; }
  finally { connection.release(); }
  if (contract.stored_name) await fs.unlink(path.join(uploadDir, path.basename(contract.stored_name))).catch(() => {});
  res.json({ ok: true, data: { deleted: true } });
}));

function presentExtraction(row) {
  if (!row?.extraction_id) return null;
  return {
    id: row.extraction_id, status: row.status, provider_model: row.provider_model, page_count: Number(row.page_count || 0),
    summary: row.contract_summary, limits: parseJson(row.limits_json) || [], revision_terms: parseJson(row.revision_terms_json) || [],
    duration_terms: parseJson(row.duration_terms_json) || [], exceptions: parseJson(row.exceptions_json) || [], error_message: row.error_message
  };
}

function parseJson(value) {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string') return value;
  try { return JSON.parse(value); } catch (_) { return null; }
}

module.exports = router;
