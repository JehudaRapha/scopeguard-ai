CREATE DATABASE IF NOT EXISTS scopecguard_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE scopecguard_db;

CREATE TABLE IF NOT EXISTS users (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  email VARCHAR(190) NOT NULL UNIQUE,
  password_hash VARCHAR(255) NOT NULL,
  role VARCHAR(40) NOT NULL DEFAULT 'owner',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS sessions (
  sid VARCHAR(128) NOT NULL PRIMARY KEY,
  expires_at DATETIME NOT NULL,
  session_data MEDIUMTEXT NOT NULL,
  INDEX idx_sessions_expiry (expires_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS projects (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  name VARCHAR(180) NOT NULL,
  client_name VARCHAR(180) NOT NULL,
  description TEXT NULL,
  contract_summary MEDIUMTEXT NULL,
  budget DECIMAL(12,2) NOT NULL DEFAULT 0,
  hourly_rate DECIMAL(10,2) NOT NULL DEFAULT 0,
  start_date DATE NULL,
  deadline DATE NULL,
  status ENUM('planning','active','on_hold','completed','cancelled') NOT NULL DEFAULT 'planning',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_projects_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_projects_user_status (user_id, status),
  INDEX idx_projects_deadline (deadline)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS contracts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  project_id BIGINT UNSIGNED NOT NULL,
  uploaded_by BIGINT UNSIGNED NOT NULL,
  original_name VARCHAR(255) NOT NULL,
  stored_name VARCHAR(255) NULL,
  mime_type VARCHAR(120) NULL,
  file_size BIGINT UNSIGNED NOT NULL DEFAULT 0,
  contract_text MEDIUMTEXT NULL,
  uploaded_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_contracts_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  CONSTRAINT fk_contracts_user FOREIGN KEY (uploaded_by) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_contracts_project (project_id)
) ENGINE=InnoDB;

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

CREATE TABLE IF NOT EXISTS baseline_scopes (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  project_id BIGINT UNSIGNED NOT NULL,
  title VARCHAR(220) NOT NULL,
  description TEXT NULL,
  quantity DECIMAL(10,2) NOT NULL DEFAULT 1,
  estimated_hours DECIMAL(10,2) NOT NULL DEFAULT 0,
  included_revisions INT UNSIGNED NOT NULL DEFAULT 0,
  category VARCHAR(100) NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_scopes_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  INDEX idx_scopes_project (project_id)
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

CREATE TABLE IF NOT EXISTS client_requests (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  project_id BIGINT UNSIGNED NOT NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  title VARCHAR(220) NOT NULL,
  description TEXT NULL,
  client_message TEXT NULL,
  source ENUM('manual','email','whatsapp') NOT NULL DEFAULT 'manual',
  status ENUM('pending','analyzed','needs_clarification','approved','rejected') NOT NULL DEFAULT 'pending',
  revision INT UNSIGNED NOT NULL DEFAULT 1,
  submitted_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_requests_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  CONSTRAINT fk_requests_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_requests_project_status (project_id, status),
  INDEX idx_requests_submitted (submitted_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS scope_versions (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  project_id BIGINT UNSIGNED NOT NULL,
  version_number INT UNSIGNED NOT NULL,
  change_summary VARCHAR(500) NOT NULL,
  request_id BIGINT UNSIGNED NULL,
  changed_by BIGINT UNSIGNED NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_versions_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE CASCADE,
  CONSTRAINT fk_versions_request FOREIGN KEY (request_id) REFERENCES client_requests(id) ON DELETE SET NULL,
  CONSTRAINT fk_versions_user FOREIGN KEY (changed_by) REFERENCES users(id) ON DELETE CASCADE,
  UNIQUE KEY uq_versions_project_number (project_id, version_number),
  INDEX idx_versions_project (project_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS scope_version_items (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  version_id BIGINT UNSIGNED NOT NULL,
  source_scope_id BIGINT UNSIGNED NULL,
  title VARCHAR(220) NOT NULL,
  description TEXT NULL,
  quantity DECIMAL(10,2) NOT NULL DEFAULT 1,
  estimated_hours DECIMAL(10,2) NOT NULL DEFAULT 0,
  included_revisions INT UNSIGNED NOT NULL DEFAULT 0,
  category VARCHAR(100) NULL,
  CONSTRAINT fk_version_items_version FOREIGN KEY (version_id) REFERENCES scope_versions(id) ON DELETE CASCADE,
  CONSTRAINT fk_version_items_scope FOREIGN KEY (source_scope_id) REFERENCES baseline_scopes(id) ON DELETE SET NULL,
  INDEX idx_version_items_version (version_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS request_analyses (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  request_id BIGINT UNSIGNED NOT NULL,
  classification ENUM('IN_SCOPE','OUT_OF_SCOPE','AMBIGUOUS','DUPLICATE') NOT NULL,
  confidence DECIMAL(5,4) NOT NULL,
  explanation TEXT NOT NULL,
  request_revision INT UNSIGNED NOT NULL,
  baseline_version_id BIGINT UNSIGNED NOT NULL,
  matched_scope_id BIGINT UNSIGNED NULL,
  supporting_evidence JSON NULL,
  recommendation TEXT NOT NULL,
  model_label VARCHAR(80) NOT NULL DEFAULT 'SIMULASI',
  suggested_hours DECIMAL(10,2) NULL,
  suggested_days INT UNSIGNED NULL,
  analyzed_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_analyses_request FOREIGN KEY (request_id) REFERENCES client_requests(id) ON DELETE CASCADE,
  CONSTRAINT fk_analyses_version FOREIGN KEY (baseline_version_id) REFERENCES scope_versions(id) ON DELETE CASCADE,
  CONSTRAINT fk_analyses_scope FOREIGN KEY (matched_scope_id) REFERENCES baseline_scopes(id) ON DELETE SET NULL,
  INDEX idx_analyses_request_time (request_id, analyzed_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS impact_calculations (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  request_id BIGINT UNSIGNED NOT NULL,
  analysis_id BIGINT UNSIGNED NOT NULL,
  additional_hours DECIMAL(10,2) NOT NULL,
  hourly_rate DECIMAL(10,2) NOT NULL,
  additional_expenses DECIMAL(12,2) NOT NULL DEFAULT 0,
  additional_days INT UNSIGNED NOT NULL DEFAULT 0,
  available_capacity DECIMAL(10,2) NULL,
  labor_cost DECIMAL(12,2) NOT NULL,
  total_additional_cost DECIMAL(12,2) NOT NULL,
  estimated_new_project_value DECIMAL(12,2) NOT NULL,
  projected_deadline DATE NULL,
  deadline_impact VARCHAR(40) NOT NULL,
  capacity_impact VARCHAR(40) NOT NULL,
  calculated_by BIGINT UNSIGNED NOT NULL,
  calculated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_impacts_request FOREIGN KEY (request_id) REFERENCES client_requests(id) ON DELETE CASCADE,
  CONSTRAINT fk_impacts_analysis FOREIGN KEY (analysis_id) REFERENCES request_analyses(id) ON DELETE CASCADE,
  CONSTRAINT fk_impacts_user FOREIGN KEY (calculated_by) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_impacts_request_time (request_id, calculated_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS negotiation_drafts (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  request_id BIGINT UNSIGNED NOT NULL,
  created_by BIGINT UNSIGNED NOT NULL,
  body MEDIUMTEXT NOT NULL,
  model_label VARCHAR(80) NOT NULL DEFAULT 'TEMPLATE',
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  CONSTRAINT fk_drafts_request FOREIGN KEY (request_id) REFERENCES client_requests(id) ON DELETE CASCADE,
  CONSTRAINT fk_drafts_user FOREIGN KEY (created_by) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_drafts_request (request_id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS approvals (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  request_id BIGINT UNSIGNED NOT NULL,
  user_id BIGINT UNSIGNED NOT NULL,
  decision ENUM('approved','rejected','needs_clarification') NOT NULL,
  reason TEXT NULL,
  decided_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_approvals_request FOREIGN KEY (request_id) REFERENCES client_requests(id) ON DELETE CASCADE,
  CONSTRAINT fk_approvals_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  INDEX idx_approvals_request_time (request_id, decided_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGINT UNSIGNED NOT NULL AUTO_INCREMENT PRIMARY KEY,
  user_id BIGINT UNSIGNED NOT NULL,
  project_id BIGINT UNSIGNED NULL,
  action VARCHAR(100) NOT NULL,
  object_type VARCHAR(80) NULL,
  object_id BIGINT UNSIGNED NULL,
  details JSON NULL,
  created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT fk_audit_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
  CONSTRAINT fk_audit_project FOREIGN KEY (project_id) REFERENCES projects(id) ON DELETE SET NULL,
  INDEX idx_audit_project_time (project_id, created_at),
  INDEX idx_audit_user_time (user_id, created_at)
) ENGINE=InnoDB;
