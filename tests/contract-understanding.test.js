const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeContractResult, splitPages, understandContract } = require('../backend/services/contractUnderstanding');
const { HttpError } = require('../backend/utils/errors');

test('contract understanding keeps only deliverables backed by an exact page quote', () => {
  const pages = [{ page_number: 2, text: 'Website responsif lima halaman termasuk Beranda dan Kontak. Dua putaran revisi.' }];
  const result = normalizeContractResult({
    summary: 'Website responsif dan dua putaran revisi.',
    deliverables: [
      { title: 'Website lima halaman', description: 'Website responsif.', quantity: 5, page_number: 2, evidence_quote: 'Website responsif lima halaman termasuk Beranda dan Kontak.' },
      { title: 'Aplikasi Android', description: 'Aplikasi baru.', quantity: 1, page_number: 2, evidence_quote: 'Aplikasi Android termasuk.' }
    ],
    revision_terms: [{ text: 'Dua putaran revisi.', page_number: 2, evidence_quote: 'Dua putaran revisi.' }]
  }, pages);
  assert.equal(result.deliverables.length, 1);
  assert.equal(result.deliverables[0].page_number, 2);
  assert.equal(result.revision_terms.length, 1);
});

test('contract page chunking preserves all text and keeps request chunks bounded', () => {
  const text = 'Ketentuan kontrak untuk pekerjaan. '.repeat(2_000);
  const chunks = splitPages([{ page_number: 3, text }], 12_000, 4_000);
  assert.ok(chunks.length > 1);
  assert.ok(chunks.every((chunk) => chunk.reduce((sum, page) => sum + page.text.length, 0) <= 12_000));
  assert.equal(chunks.flat().map((page) => page.text).join('').replace(/\s/g, '').length, text.replace(/\s/g, '').length);
  assert.ok(chunks.flat().every((page) => page.page_number === 3));
});

test('contract understanding requires a real provider unless simulation is explicitly selected', async () => {
  await assert.rejects(understandContract([{ page_number: 1, text: 'Website responsif lima halaman.' }], { provider: 'openrouter', apiKey: '' }),
    (error) => error instanceof HttpError && error.status === 503 && /OPENROUTER_API_KEY/.test(error.message));
  const simulation = await understandContract([{ page_number: 1, text: 'Kontrak ini mencakup website lima halaman.' }], { provider: 'mock' });
  assert.equal(simulation.model_label, 'SIMULASI');
  assert.ok(simulation.deliverables.length);
});
