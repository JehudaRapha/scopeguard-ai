const test = require('node:test');
const assert = require('node:assert/strict');
const { analysisPolicyError, impactPolicyError, approvalPolicyError, approvalEffects } = require('../backend/services/requestPolicy');

const base = { requestStatus: 'analyzed', requestRevision: 2, currentBaselineVersionId: 8 };
const currentAnalysis = { id: 11, request_revision: 2, baseline_version_id: 8 };

test('ambiguous requests require clarification before impact or approval', () => {
  const analysis = { ...currentAnalysis, classification: 'AMBIGUOUS' };
  assert.match(impactPolicyError({ ...base, analysis }), /Minta jawaban klien/);
  assert.match(approvalPolicyError({ ...base, analysis, classification: 'AMBIGUOUS' }), /Minta penjelasan dari klien/);
});

test('duplicate requests cannot produce extra impact or separate approval', () => {
  const analysis = { ...currentAnalysis, classification: 'DUPLICATE' };
  assert.match(impactPolicyError({ ...base, analysis }), /duplikat/i);
  assert.match(approvalPolicyError({ ...base, analysis, classification: 'DUPLICATE' }), /duplikat/i);
});

test('in-scope requests do not produce additional impact or baseline changes', () => {
  const analysis = { ...currentAnalysis, classification: 'IN_SCOPE' };
  assert.match(impactPolicyError({ ...base, analysis }), /biaya tambahan/);
  assert.equal(approvalPolicyError({ ...base, analysis, classification: 'IN_SCOPE' }), null);
  assert.deepEqual(approvalEffects('IN_SCOPE'), { updateBaseline: false, applyAdditionalCost: false });
});

test('out-of-scope impact and approval require a current analysis and linked calculation', () => {
  const analysis = { ...currentAnalysis, classification: 'OUT_OF_SCOPE' };
  assert.equal(impactPolicyError({ ...base, analysis }), null);
  assert.match(approvalPolicyError({ ...base, analysis, classification: 'OUT_OF_SCOPE' }), /Hitung dampak terbaru/);
  assert.equal(approvalPolicyError({ ...base, analysis, classification: 'OUT_OF_SCOPE', impact: { analysis_id: 11 } }), null);
  assert.deepEqual(approvalEffects('OUT_OF_SCOPE'), { updateBaseline: true, applyAdditionalCost: true });
});

test('stale request or baseline analyses must be refreshed before impact and approval', () => {
  const stale = { ...currentAnalysis, classification: 'OUT_OF_SCOPE', baseline_version_id: 7 };
  assert.match(impactPolicyError({ ...base, analysis: stale }), /daftar pekerjaan berubah/i);
  assert.match(approvalPolicyError({ ...base, analysis: stale, classification: 'OUT_OF_SCOPE', impact: { analysis_id: 11 } }), /daftar pekerjaan berubah/i);
  const edited = { ...currentAnalysis, classification: 'OUT_OF_SCOPE', request_revision: 1 };
  assert.match(impactPolicyError({ ...base, analysis: edited }), /pesan berubah/i);
  assert.match(approvalPolicyError({ ...base, analysis: edited, classification: 'OUT_OF_SCOPE', impact: { analysis_id: 11 } }), /pesan berubah/i);
});

test('only analyzed requests can enter impact and approval decisions', () => {
  const analysis = { ...currentAnalysis, classification: 'OUT_OF_SCOPE' };
  assert.match(impactPolicyError({ ...base, requestStatus: 'pending', analysis }), /analisis permintaan terbaru/i);
  assert.match(approvalPolicyError({ ...base, requestStatus: 'needs_clarification', analysis, classification: 'OUT_OF_SCOPE', impact: { analysis_id: 11 } }), /Analisis permintaan terbaru/i);
  assert.match(impactPolicyError({ ...base, analysis: null }), /Analisis permintaan ini terlebih dahulu/i);
});

test('ambiguous analysis cannot be repeated until client clarification changes the request revision', () => {
  const ambiguous = { classification: 'AMBIGUOUS', request_revision: 2 };
  assert.match(analysisPolicyError({ requestStatus: 'needs_clarification', requestRevision: 2, previousAnalysis: ambiguous }), /catat jawaban klien dengan mengedit permintaan/i);
  assert.match(analysisPolicyError({ requestStatus: 'needs_clarification', requestRevision: 3, previousAnalysis: ambiguous }), /catat jawaban klien dengan mengedit permintaan/i);
  assert.equal(analysisPolicyError({ requestStatus: 'pending', requestRevision: 3, previousAnalysis: ambiguous }), null);
  assert.equal(analysisPolicyError({ requestStatus: 'pending', requestRevision: 1, previousAnalysis: null }), null);
  assert.match(analysisPolicyError({ requestStatus: 'approved', requestRevision: 2, previousAnalysis: ambiguous }), /sudah diputuskan/i);
});
