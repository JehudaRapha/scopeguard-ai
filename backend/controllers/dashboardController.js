const db = require('../config/db');

async function getDashboard(req, res) {
  const [projectRows] = await db.execute('SELECT COUNT(*) AS total, SUM(status="active") AS active FROM projects WHERE user_id=?', [req.user.id]);
  const [requestRows] = await db.execute(
    `SELECT COUNT(*) AS total, SUM(cr.status IN ('pending','analyzed','needs_clarification')) AS pending,
      SUM(CASE WHEN a.classification='OUT_OF_SCOPE' AND (
        cr.status IN ('approved','rejected') OR (
          a.request_revision=cr.revision AND
          a.baseline_version_id=(SELECT v.id FROM scope_versions v WHERE v.project_id=cr.project_id ORDER BY v.version_number DESC LIMIT 1)
        )
      ) THEN 1 ELSE 0 END) AS out_of_scope
     FROM client_requests cr
     JOIN projects p ON p.id=cr.project_id
     LEFT JOIN request_analyses a ON a.id=(SELECT MAX(a2.id) FROM request_analyses a2 WHERE a2.request_id=cr.id)
     WHERE p.user_id=?`, [req.user.id]
  );
  const [valueRows] = await db.execute(
    `SELECT COALESCE(SUM(i.total_additional_cost),0) AS estimated_value,
      COALESCE(SUM(CASE WHEN r.status='approved' THEN i.total_additional_cost ELSE 0 END),0) AS approved_value
     FROM client_requests r
     JOIN projects p ON p.id=r.project_id
     JOIN request_analyses a ON a.id=(SELECT MAX(a2.id) FROM request_analyses a2 WHERE a2.request_id=r.id)
     JOIN impact_calculations i ON i.id=(SELECT MAX(i2.id) FROM impact_calculations i2 WHERE i2.request_id=r.id AND i2.analysis_id=a.id)
     WHERE p.user_id=? AND r.status<>'rejected' AND a.classification='OUT_OF_SCOPE'
       AND a.request_revision=r.revision
       AND (r.status='approved' OR a.baseline_version_id=(SELECT v.id FROM scope_versions v WHERE v.project_id=r.project_id ORDER BY v.version_number DESC LIMIT 1))`, [req.user.id]
  );
  const [projects] = await db.execute(
    `SELECT p.*, (SELECT COUNT(*) FROM client_requests r WHERE r.project_id=p.id) AS request_count
     FROM projects p WHERE p.user_id=? ORDER BY p.updated_at DESC LIMIT 5`, [req.user.id]
  );
  const [requests] = await db.execute(
    `SELECT r.id,r.title,r.status,r.submitted_at,p.name AS project_name,a.classification,
       CASE WHEN a.id IS NOT NULL AND r.status NOT IN ('approved','rejected')
         AND (a.request_revision<>r.revision OR a.baseline_version_id<>(SELECT v.id FROM scope_versions v WHERE v.project_id=r.project_id ORDER BY v.version_number DESC LIMIT 1))
         THEN 1 ELSE 0 END AS analysis_stale
     FROM client_requests r JOIN projects p ON p.id=r.project_id
     LEFT JOIN request_analyses a ON a.id=(SELECT MAX(a2.id) FROM request_analyses a2 WHERE a2.request_id=r.id)
     WHERE p.user_id=? ORDER BY r.submitted_at DESC LIMIT 6`, [req.user.id]
  );
  const [activity] = await db.execute(
    `SELECT DATE_FORMAT(r.submitted_at,'%Y-%m') AS month, COUNT(*) AS total FROM client_requests r
     JOIN projects p ON p.id=r.project_id WHERE p.user_id=? AND r.submitted_at>=DATE_SUB(CURDATE(), INTERVAL 5 MONTH)
     GROUP BY DATE_FORMAT(r.submitted_at,'%Y-%m') ORDER BY month`, [req.user.id]
  );
  return res.json({ ok: true, data: {
    metrics: { projects: Number(projectRows[0].total || 0), active_projects: Number(projectRows[0].active || 0), requests: Number(requestRows[0].total || 0), pending: Number(requestRows[0].pending || 0), out_of_scope: Number(requestRows[0].out_of_scope || 0), additional_value: Number(valueRows[0].estimated_value || 0), approved_additional_value: Number(valueRows[0].approved_value || 0) },
    projects, requests, activity
  } });
}

module.exports = { getDashboard };
