const test = require('node:test');
const assert = require('node:assert/strict');
const { requestTitleFromMessage } = require('../backend/routes/requests');

test('a request pasted without a title receives a short automatic title', () => {
  assert.equal(requestTitleFromMessage('Mohon tambahkan unduh laporan Excel. Bisa untuk semua cabang?'), 'Mohon tambahkan unduh laporan Excel.');
  assert.equal(requestTitleFromMessage('   '), 'Permintaan klien');
  assert.ok(requestTitleFromMessage('A'.repeat(500)).length <= 120);
});
