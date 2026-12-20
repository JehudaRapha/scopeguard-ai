const test = require('node:test');
const assert = require('node:assert/strict');
const { calculateImpact } = require('../backend/services/impact');
const { classifyRequest } = require('../backend/services/classifier');

test('impact calculation uses deterministic labor, expenses, budget and date rules', () => {
  const result = calculateImpact({
    hours: 12, hourlyRate: 150000, expenses: 250000, days: 3,
    budget: 5000000, deadline: '2027-01-15', capacity: 10
  });
  assert.equal(result.labor_cost, 1800000);
  assert.equal(result.total_additional_cost, 2050000);
  assert.equal(result.estimated_new_project_value, 7050000);
  assert.equal(result.projected_deadline, '2027-01-18');
  assert.equal(result.deadline_impact, '3_day_extension');
  assert.equal(result.capacity_impact, 'over_capacity');
});

test('impact calculation reports absent deadline and capacity without inventing values', () => {
  const result = calculateImpact({ hours: 4, hourlyRate: 100, expenses: 0, days: 0, budget: 200, deadline: null, capacity: null });
  assert.equal(result.total_additional_cost, 400);
  assert.equal(result.estimated_new_project_value, 600);
  assert.equal(result.projected_deadline, null);
  assert.equal(result.deadline_impact, 'none');
  assert.equal(result.capacity_impact, 'capacity_not_provided');
});

test('impact calculation reports a deadline beyond MySQL date range without crashing', () => {
  const result = calculateImpact({ hours: 1, hourlyRate: 100, expenses: 0, days: 1, budget: 0, deadline: '9999-12-31', capacity: 1 });
  assert.equal(result.projected_deadline, null);
  assert.equal(result.deadline_impact, 'deadline_out_of_range');
});

const scopes = [{ id: 1, title: 'Website 5 halaman', description: 'Halaman beranda layanan dan kontak', category: 'Website' }];

test('classifier identifies a lexical baseline match as an in-scope mock', () => {
  const result = classifyRequest({ title: 'Update halaman website', description: 'Perbarui halaman kontak website' }, scopes, []);
  assert.equal(result.classification, 'IN_SCOPE');
  assert.equal(result.matched_scope_id, 1);
  assert.match(result.explanation, /simulasi/i);
});

test('classifier identifies an exact normalized prior request as duplicate', () => {
  const request = { id: 9, title: 'Tambahkan integrasi pembayaran', description: 'Untuk checkout' };
  const result = classifyRequest(request, scopes, [{ id: 4, title: 'Tambahkan integrasi pembayaran', description: 'Untuk checkout' }]);
  assert.equal(result.classification, 'DUPLICATE');
  assert.match(result.explanation, /#4/);
});

test('classifier returns ambiguous when there is no recorded baseline', () => {
  const result = classifyRequest({ title: 'Tambahkan laporan baru' }, [], []);
  assert.equal(result.classification, 'AMBIGUOUS');
  assert.equal(result.confidence, 0.32);
  assert.equal(result.matched_scope_id, null);
});

test('classifier uses recorded baseline comparison for an out-of-scope suggestion', () => {
  const result = classifyRequest({ title: 'Integrasi pembayaran', description: 'Checkout kartu' }, scopes, []);
  assert.equal(result.classification, 'OUT_OF_SCOPE');
  assert.equal(result.matched_scope_id, null);
  assert.match(result.explanation, /periksa kembali kontrak/i);
  assert.ok(result.supporting_evidence.length > 0);
});

test('fictional demo requests reproduce all four scope classifications', () => {
  const demoScopes = [
    { id: 1, title: 'Website 5 halaman', description: 'Desain responsif untuk Beranda, Tentang, Layanan, Portofolio, dan Kontak.', category: 'Website' },
    { id: 2, title: 'Dashboard admin', description: 'Dashboard admin untuk mengelola konten website.', category: 'Development' },
    { id: 3, title: 'Dua putaran revisi', description: 'Dua putaran revisi desain dan implementasi sesuai brief.', category: 'Revision' },
    { id: 4, title: 'Durasi pengerjaan 30 hari', description: 'Target pengerjaan sesuai jadwal kontrak awal.', category: 'Schedule' },
    { id: 5, title: 'Integrasi pembayaran kartu', description: 'Integrasi pembayaran kartu untuk proses checkout yang disetujui sebagai perubahan.', category: 'Approved change' }
  ];
  const duplicateSource = { id: 2, title: 'Integrasi pembayaran', description: 'Pembayaran kartu saat checkout.', client_message: 'Tambahkan integrasi pembayaran kartu untuk checkout.' };
  const scenarios = [
    [{ title: 'Ekspor laporan bulanan', description: 'Buat ekspor spreadsheet berisi performa campaign dan ringkasan analytics.', client_message: 'Bisakah kami mendapatkan ekspor spreadsheet laporan performa setiap bulan?' }, [], 'OUT_OF_SCOPE'],
    [{ title: 'Perbarui halaman kontak', description: 'Perbaiki alamat dan nomor pada halaman kontak.', client_message: 'Mohon perbarui halaman kontak dengan alamat kantor terbaru.' }, [], 'IN_SCOPE'],
    [{ title: 'Halaman baru untuk konten lain', description: 'Permintaan belum menjelaskan isi atau tujuan halaman.', client_message: 'Kami butuh halaman baru untuk konten lain, detail menyusul.' }, [], 'AMBIGUOUS'],
    [{ id: 4, title: duplicateSource.title, description: duplicateSource.description, client_message: duplicateSource.client_message }, [duplicateSource], 'DUPLICATE']
  ];
  for (const [request, priorRequests, expected] of scenarios) {
    assert.equal(classifyRequest(request, demoScopes, priorRequests).classification, expected, request.title);
  }
});

test('approved demo change has a consistent project total, deadline, and capacity warning', () => {
  const result = calculateImpact({
    hours: 10, hourlyRate: 150000, expenses: 300000, days: 4,
    budget: 6800000, deadline: '2027-01-19', capacity: 8
  });
  assert.equal(result.total_additional_cost, 1800000);
  assert.equal(result.estimated_new_project_value, 8600000);
  assert.equal(result.projected_deadline, '2027-01-23');
  assert.equal(result.capacity_impact, 'over_capacity');
});
