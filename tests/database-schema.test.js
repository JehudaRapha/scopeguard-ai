const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');

const schema = fs.readFileSync('database/schema.sql', 'utf8');
const seed = fs.readFileSync('database/seed.sql', 'utf8');
const migration = fs.readFileSync('database/migrations/001_request_policy.sql', 'utf8');
const aiMigration = fs.readFileSync('database/migrations/002_ai_estimates.sql', 'utf8');
const contractAiMigration = fs.readFileSync('database/migrations/003_contract_ai.sql', 'utf8');

test('schema declares all application tables in foreign-key-safe creation order', () => {
  const declarations = [...schema.matchAll(/CREATE TABLE IF NOT EXISTS (\w+) \(([\s\S]*?)\) ENGINE=InnoDB;/g)];
  const required = ['users','sessions','projects','contracts','contract_extractions','baseline_scopes','contract_scope_suggestions','client_requests','scope_versions','scope_version_items','request_analyses','impact_calculations','negotiation_drafts','approvals','audit_logs'];
  assert.deepEqual(declarations.map(([,name]) => name), required);
  const known = new Map();
  for (const [, name, body] of declarations) {
    for (const [, referencedTable, referencedColumn] of body.matchAll(/REFERENCES (\w+)\((\w+)\)/g)) {
      assert.ok(known.has(referencedTable), `${name} references ${referencedTable} before it is created`);
      assert.ok(known.get(referencedTable).has(referencedColumn), `${name} references missing ${referencedTable}.${referencedColumn}`);
    }
    const columns = new Set([...body.matchAll(/^\s{2}([a-z][a-z0-9_]*)\s+(?:BIGINT|INT|VARCHAR|TEXT|MEDIUMTEXT|DECIMAL|DATE|ENUM|TIMESTAMP|DATETIME|JSON)/gm)].map(([,column]) => column));
    known.set(name, columns);
  }
  assert.doesNotMatch(schema, /DROP\s+TABLE/i);
  assert.match(schema, /baseline_version_id BIGINT UNSIGNED NOT NULL/);
  assert.match(schema, /request_revision INT UNSIGNED NOT NULL/);
  assert.match(schema, /analysis_id BIGINT UNSIGNED NOT NULL/);
  assert.match(schema, /suggested_hours DECIMAL\(10,2\) NULL/);
  assert.match(schema, /suggested_days INT UNSIGNED NULL/);
  assert.match(schema, /UNIQUE KEY uq_versions_project_number/);
  assert.match(schema, /evidence_quote VARCHAR\(700\) NOT NULL/);
  assert.match(schema, /model_label VARCHAR\(80\) NOT NULL DEFAULT 'TEMPLATE'/);
});

test('demo seed includes two projects, contracts, five requests, analysis classes and change history', () => {
  const valuesBlock = (table) => {
    const start = seed.indexOf(`INSERT INTO ${table}`);
    if (start < 0) return '';
    const next = seed.indexOf('\nINSERT INTO ', start + 1);
    return seed.slice(start, next < 0 ? seed.length : next);
  };
  const countRows = (table) => (valuesBlock(table).match(/^\(/gm) || []).length;
  assert.equal(countRows('projects'), 2);
  assert.equal(countRows('contracts'), 2);
  assert.ok(countRows('baseline_scopes') >= 5);
  assert.ok(countRows('scope_versions') >= 3);
  assert.ok(countRows('scope_version_items') >= 5);
  assert.ok(countRows('client_requests') >= 5);
  assert.ok(countRows('request_analyses') >= 5);
  assert.ok(countRows('impact_calculations') >= 2);
  assert.ok(countRows('negotiation_drafts') >= 1);
  assert.ok(countRows('approvals') >= 2);
  assert.ok(countRows('audit_logs') >= 8);
  for (const classification of ['IN_SCOPE','OUT_OF_SCOPE','AMBIGUOUS','DUPLICATE']) assert.match(seed, new RegExp(`'${classification}'`));
  assert.match(seed, /'Approved request added to baseline: Integrasi pembayaran',2,1/);
  assert.match(seed, /1800000,8600000/);
  assert.match(seed, /\(1,1,'Website Company Profile'.*?,8600000,150000,'2026-11-20','2027-01-19','active'\)/);
  assert.match(seed, /1800000,8600000,'2027-01-23','4_day_extension'/);
  assert.match(seed, /demo@scopeguard\.ai/);
});

test('upgrade migration preserves legacy data and forces historical analyses to be reviewed', () => {
  assert.match(migration, /request_revision=0/);
  assert.match(migration, /Baseline snapshot added during policy migration/);
  assert.match(migration, /Legacy impact had no recorded scope analysis/);
  assert.doesNotMatch(migration, /DROP\s+TABLE/i);
});

test('AI estimate migration adds nullable suggestions without changing prior analyses', () => {
  assert.match(aiMigration, /ADD COLUMN suggested_hours DECIMAL\(10,2\) NULL/);
  assert.match(aiMigration, /ADD COLUMN suggested_days INT UNSIGNED NULL/);
  assert.doesNotMatch(aiMigration, /DROP\s+TABLE|DELETE\s+FROM/i);
});

test('contract AI migration adds evidence and review tables without deleting existing data', () => {
  assert.match(contractAiMigration, /CREATE TABLE IF NOT EXISTS contract_extractions/);
  assert.match(contractAiMigration, /CREATE TABLE IF NOT EXISTS contract_scope_suggestions/);
  assert.match(contractAiMigration, /ADD COLUMN model_label/);
  assert.doesNotMatch(contractAiMigration, /DROP\s+TABLE|DELETE\s+FROM/i);
});
