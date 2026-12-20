-- One-time upgrade for databases that already use the current request-policy schema.
-- Apply after 001_request_policy.sql when upgrading an older installation.
-- Do not run this migration after importing the current fresh schema.sql.
USE scopecguard_db;

ALTER TABLE request_analyses
  ADD COLUMN suggested_hours DECIMAL(10,2) NULL,
  ADD COLUMN suggested_days INT UNSIGNED NULL;
