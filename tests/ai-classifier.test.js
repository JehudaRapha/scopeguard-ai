const test = require('node:test');
const assert = require('node:assert/strict');
const { analyzeRequest, normalizeResult } = require('../backend/services/aiClassifier');
const { HttpError } = require('../backend/utils/errors');

const request = { id: 17, title: 'Ekspor analitik', description: 'Buat spreadsheet laporan campaign.', client_message: 'Mohon kirim laporan campaign bulanan.' };
const scopes = [{ id: 2, title: 'Website 5 halaman', description: 'Halaman profil dan kontak.' }];

function responseFor(result, model = 'provider/free-model') {
  return {
    ok: true,
    status: 200,
    json: async () => ({ model, choices: [{ message: { content: JSON.stringify(result) } }] })
  };
}

test('AI classifier does not silently switch to simulation when the provider key is missing', async () => {
  await assert.rejects(
    analyzeRequest(request, scopes, [], { provider: 'openrouter', apiKey: '' }),
    (error) => error instanceof HttpError && error.status === 503 && /OPENROUTER_API_KEY/.test(error.message)
  );
  const simulation = await analyzeRequest(request, scopes, [], { provider: 'mock' });
  assert.equal(simulation.model_label, 'SIMULASI');
  assert.equal(simulation.suggested_hours, null);
});

test('AI classifier sends compact baseline context and validates estimates', async () => {
  let call;
  const result = await analyzeRequest(request, scopes, [], {
    provider: 'openrouter', apiKey: 'test-key', model: 'openrouter/free',
    fetchImpl: async (url, options) => {
      call = { url, options, body: JSON.parse(options.body) };
      return responseFor({
        classification: 'OUT_OF_SCOPE', confidence: 0.88,
        explanation: 'Request meminta ekspor yang tidak tercatat.', matched_scope_id: null,
        supporting_evidence: ['Baseline hanya mencatat halaman profil dan kontak.'],
        recommendation: 'Konfirmasi estimasi dan jadwal dengan klien.',
        suggested_hours: 6.5, suggested_days: 2
      });
    }
  });
  assert.equal(call.url, 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(call.options.headers.Authorization, 'Bearer test-key');
  assert.deepEqual(Object.keys(call.body.messages[1]).sort(), ['content', 'role']);
  assert.equal(result.classification, 'OUT_OF_SCOPE');
  assert.equal(result.model_label, 'provider/free-model');
  assert.equal(result.suggested_hours, 6.5);
  assert.equal(result.suggested_days, 2);
});

test('low confidence becomes ambiguous and cannot retain chargeable estimates', () => {
  const result = normalizeResult({
    classification: 'OUT_OF_SCOPE', confidence: 0.41,
    explanation: 'Informasi belum cukup.', matched_scope_id: null,
    supporting_evidence: [], recommendation: 'Belum dapat dipastikan.',
    suggested_hours: 12, suggested_days: 4
  }, scopes);
  assert.equal(result.classification, 'AMBIGUOUS');
  assert.equal(result.suggested_hours, null);
  assert.equal(result.suggested_days, null);
  assert.match(result.recommendation, /Tanyakan kepada klien/i);
});

test('ambiguous analyses provide a concrete clarification question instead of a vague retry instruction', () => {
  const result = normalizeResult({
    classification: 'AMBIGUOUS', confidence: 0.88,
    explanation: 'Pesan belum menyebut jumlah halaman yang diminta.', matched_scope_id: null,
    supporting_evidence: [], recommendation: 'Minta detail lebih lanjut.',
    clarification_question: 'Berapa halaman baru yang dibutuhkan dan konten apa yang harus dimuat?'
  }, scopes);
  assert.equal(result.recommendation, 'Tanyakan kepada klien: Berapa halaman baru yang dibutuhkan dan konten apa yang harus dimuat?');
  assert.equal(result.suggested_hours, null);
});

test('non-out-of-scope classifications discard any provider cost or time suggestions', () => {
  for (const classification of ['IN_SCOPE', 'AMBIGUOUS', 'DUPLICATE']) {
    const result = normalizeResult({
      classification, confidence: 0.9, explanation: 'Hasil peninjauan.',
      matched_scope_id: null, supporting_evidence: [], recommendation: 'Tinjau sesuai hasil.',
      suggested_hours: 10, suggested_days: 3
    }, scopes);
    assert.equal(result.suggested_hours, null, classification);
    assert.equal(result.suggested_days, null, classification);
  }
});

test('exact duplicate detection stays local and does not call the AI provider', async () => {
  const duplicate = { id: 3, title: 'Sama persis', description: 'Detail sama', client_message: 'Pesan sama' };
  const result = await analyzeRequest(duplicate, scopes, [duplicate], {
    provider: 'openrouter', apiKey: 'test-key',
    fetchImpl: async () => { throw new Error('provider should not be called'); }
  });
  assert.equal(result.classification, 'DUPLICATE');
  assert.equal(result.model_label, 'ATURAN LOKAL');
});

test('AI provider errors and invalid scope references are rejected safely', async () => {
  await assert.rejects(
    analyzeRequest(request, scopes, [], { provider: 'openrouter', apiKey: 'test-key', fetchImpl: async () => ({ ok: false, status: 429 }) }),
    (error) => error instanceof HttpError && error.status === 503 && /Batas permintaan AI/i.test(error.message)
  );
  assert.throws(() => normalizeResult({
    classification: 'IN_SCOPE', confidence: 0.9, explanation: 'Cocok.', matched_scope_id: 999,
    supporting_evidence: [], recommendation: 'Lanjutkan sesuai baseline.'
  }, scopes), (error) => error instanceof HttpError && /pekerjaan kesepakatan yang tidak ditemukan/i.test(error.message));
});

test('contract evidence is retained only when its quote exists on the referenced page', () => {
  const result = normalizeResult({
    classification: 'OUT_OF_SCOPE', confidence: 0.91, explanation: 'Permintaan berbeda dari daftar pekerjaan.',
    matched_scope_id: null, recommendation: 'Periksa biaya dan jadwal.', suggested_hours: 5, suggested_days: 2,
    supporting_evidence: [
      'AI made up this quote without a source reference.',
      { source: 'contract', page_number: 1, quote: 'Kontrak mencakup lima halaman profil.' },
      { source: 'contract', page_number: 88, quote: 'Kutipan rekaan yang tidak ada.' },
      { source: 'baseline', scope_id: 2, quote: 'Website 5 halaman' }
    ]
  }, scopes, { request, contractPages: [{ page_number: 1, text: 'Kontrak mencakup lima halaman profil.' }] });
  assert.deepEqual(result.supporting_evidence, [
    { source: 'contract', page_number: 1, quote: 'Kontrak mencakup lima halaman profil.' },
    { source: 'baseline', scope_id: 2, quote: 'Website 5 halaman' }
  ]);
});
