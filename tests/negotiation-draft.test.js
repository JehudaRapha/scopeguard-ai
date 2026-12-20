const test = require('node:test');
const assert = require('node:assert/strict');
const { createNegotiationDraft } = require('../backend/services/negotiationDraft');
const { HttpError } = require('../backend/utils/errors');

const request = { title: 'Ekspor laporan', client_message: 'Mohon tambah unduh Excel.' };
const analysis = { classification: 'OUT_OF_SCOPE', explanation: 'Ekspor belum disebut.', recommendation: 'Tinjau angka.', supporting_evidence: [] };
const impact = { additional_hours: 4, additional_days: 2, hourly_rate: 100000, labor_cost: 400000, additional_expenses: 0, total_additional_cost: 400000 };

test('negotiation draft uses an explicit simulation template when simulation mode is selected', async () => {
  const result = await createNegotiationDraft(request, analysis, impact, [], { provider: 'mock' });
  assert.equal(result.model_label, 'SIMULASI');
  assert.match(result.body, /Rp400\.000/);
  assert.match(result.body, /tidak dikirim otomatis|ditinjau sebelum dikirim/i);
});

test('negotiation draft calls the configured provider and rejects missing keys', async () => {
  let call;
  const result = await createNegotiationDraft(request, analysis, impact, [], {
    provider: 'openrouter', apiKey: 'test-key', model: 'openrouter/free',
    fetchImpl: async (url, options) => {
      call = { url, options, body: JSON.parse(options.body) };
      return { ok: true, status: 200, json: async () => ({ model: 'free/model', choices: [{ message: { content: 'Halo, terima kasih. Kami perkirakan 4 jam dan biaya Rp400.000.' } }] }) };
    }
  });
  assert.equal(result.model_label, 'free/model');
  assert.equal(call.url, 'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(call.options.headers.Authorization, 'Bearer test-key');
  assert.match(call.body.messages[0].content, /jangan mengarang biaya/i);
  await assert.rejects(createNegotiationDraft(request, analysis, impact, [], { provider: 'openrouter', apiKey: '' }),
    (error) => error instanceof HttpError && error.status === 503);
});
