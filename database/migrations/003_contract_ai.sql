-- Additive upgrade: retains existing projects, contracts, scopes, and requests.
-- Run once on databases created from an earlier ScopeGuard schema.

CREATE TABLE IF NOT EXISTS contract_extractions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  contract_id BIGINT UNSIGNED NOT NULL,
  status ENUM('local_only','ready','ai_failed','manual_required','confirmed') NOT NULL DEFAULT 'local_only',
  provider_model VARCHAR(80) NULL,
  page_count SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  extracted_text MEDIUMTEXT NULL,
  page_texts JSON NULL,
  contract_summary TEXT NULL,
  limits_json JSON NULL,
  revision_terms_json JSON NULL,
  duration_terms_json JSON NULL,
  exceptions_json JSON NULL,
  error_message VARCHAR(500) NULL,
  confirmed_at TIMESTAMP NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_extractions_contract FOREIGN KEY (contract_id) REFERENCES contracts(id) ON DELETE CASCADE,
  UNIQUE KEY uq_extractions_contract (contract_id),
  INDEX idx_extractions_status (status)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS contract_scope_suggestions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  extraction_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(220) NOT NULL,
  description TEXT NOT NULL,
  category VARCHAR(100) NULL,
  quantity DECIMAL(10,2) NOT NULL DEFAULT 1,
  estimated_hours DECIMAL(10,2) NULL,
  included_revisions INT UNSIGNED NULL,
  evidence_quote VARCHAR(700) NOT NULL,
  page_number SMALLINT UNSIGNED NULL,
  selection_state ENUM('selected','excluded','added') NOT NULL DEFAULT 'selected',
  added_scope_id BIGINT UNSIGNED NULL,
  sort_order SMALLINT UNSIGNED NOT NULL DEFAULT 0,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_suggestions_extraction FOREIGN KEY (extraction_id) REFERENCES contract_extractions(id) ON DELETE CASCADE,
  CONSTRAINT fk_suggestions_scope FOREIGN KEY (added_scope_id) REFERENCES baseline_scopes(id) ON DELETE SET NULL,
  INDEX idx_suggestions_extraction_order (extraction_id, sort_order),
  INDEX idx_suggestions_scope (added_scope_id)
) ENGINE=InnoDB;

ALTER TABLE negotiation_drafts
  ADD COLUMN model_label VARCHAR(80) NOT NULL DEFAULT 'TEMPLATE' AFTER body;
