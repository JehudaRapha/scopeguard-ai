-- One-time upgrade for databases created with the earlier ScopeGuard schema.
-- Back up the database first. Do not run this after importing the current fresh schema.sql.
USE scopecguard_db;

CREATE TABLE IF NOT EXISTS sessions (
  sid VARCHAR(128) NOT NULL PRIMARY KEY,
  expires_at DATETIME NOT NULL,
  session_data MEDIUMTEXT NOT NULL,
  INDEX idx_sessions_expiry (expires_at)
) ENGINE=InnoDB;

ALTER TABLE client_requests
  ADD COLUMN revision INT UNSIGNED NOT NULL DEFAULT 1;

ALTER TABLE request_analyses
  ADD COLUMN request_revision INT UNSIGNED NOT NULL DEFAULT 0,
  ADD COLUMN baseline_version_id BIGINT UNSIGNED NULL;

ALTER TABLE impact_calculations
  ADD COLUMN analysis_id BIGINT UNSIGNED NULL;

-- Earlier releases may have projects without an initial empty baseline version.
INSERT INTO scope_versions (project_id,version_number,change_summary,request_id,changed_by)
SELECT p.id,1,'Baseline snapshot added during policy migration',NULL,p.user_id
FROM projects p
LEFT JOIN scope_versions v ON v.project_id=p.id
WHERE v.id IS NULL;

INSERT INTO scope_version_items (version_id,source_scope_id,title,description,quantity,estimated_hours,included_revisions,category)
SELECT v.id,s.id,s.title,s.description,s.quantity,s.estimated_hours,s.included_revisions,s.category
FROM scope_versions v
JOIN baseline_scopes s ON s.project_id=v.project_id
WHERE v.change_summary='Baseline snapshot added during policy migration';

-- Historical analyses cannot be proven current. request_revision=0 intentionally makes them stale.
UPDATE request_analyses a
JOIN client_requests r ON r.id=a.request_id
JOIN scope_versions v ON v.project_id=r.project_id
JOIN (SELECT project_id,MAX(version_number) AS version_number FROM scope_versions GROUP BY project_id) latest
  ON latest.project_id=v.project_id AND latest.version_number=v.version_number
SET a.request_revision=0,a.baseline_version_id=v.id;

-- Legacy impact rows without any analysis become ambiguous until reviewed and recalculated.
INSERT INTO request_analyses (request_id,classification,confidence,explanation,request_revision,baseline_version_id,matched_scope_id,supporting_evidence,recommendation,model_label)
SELECT r.id,'AMBIGUOUS',0.2500,
  'Legacy impact had no recorded scope analysis. Review and re-analyze before approval.',
  0,v.id,NULL,JSON_ARRAY('Imported legacy impact; no original classification was recorded.'),
  'Clarify and re-analyze this request, then calculate impact again.','MOCK ANALYSIS'
FROM client_requests r
JOIN projects p ON p.id=r.project_id
JOIN scope_versions v ON v.project_id=p.id
JOIN (SELECT project_id,MAX(version_number) AS version_number FROM scope_versions GROUP BY project_id) latest
  ON latest.project_id=v.project_id AND latest.version_number=v.version_number
JOIN impact_calculations i ON i.request_id=r.id
LEFT JOIN request_analyses a ON a.request_id=r.id
WHERE a.id IS NULL
GROUP BY r.id,v.id;

UPDATE impact_calculations i
JOIN (SELECT request_id,MAX(id) AS analysis_id FROM request_analyses GROUP BY request_id) latest
  ON latest.request_id=i.request_id
SET i.analysis_id=latest.analysis_id;

UPDATE client_requests r
JOIN (SELECT request_id,MAX(id) AS analysis_id FROM request_analyses GROUP BY request_id) latest
  ON latest.request_id=r.id
JOIN request_analyses a ON a.id=latest.analysis_id
SET r.status='needs_clarification'
WHERE a.classification='AMBIGUOUS' AND r.status NOT IN ('approved','rejected');

ALTER TABLE scope_versions
  ADD UNIQUE KEY uq_versions_project_number (project_id,version_number);

ALTER TABLE request_analyses
  MODIFY COLUMN baseline_version_id BIGINT UNSIGNED NOT NULL,
  ADD CONSTRAINT fk_analyses_version FOREIGN KEY (baseline_version_id) REFERENCES scope_versions(id) ON DELETE CASCADE;

ALTER TABLE impact_calculations
  MODIFY COLUMN analysis_id BIGINT UNSIGNED NOT NULL,
  ADD CONSTRAINT fk_impacts_analysis FOREIGN KEY (analysis_id) REFERENCES request_analyses(id) ON DELETE CASCADE;
