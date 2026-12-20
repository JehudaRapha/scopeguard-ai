const test = require('node:test');
const assert = require('node:assert/strict');
const { extractPdfPages } = require('../backend/services/pdfText');

function samplePdf(text) {
  const stream = `BT /F1 12 Tf 72 720 Td (${text}) Tj ET`;
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    `5 0 obj\n<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}\nendstream\nendobj\n`
  ];
  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const object of objects) {
    offsets.push(Buffer.byteLength(pdf));
    pdf += object;
  }
  const xrefOffset = Buffer.byteLength(pdf);
  pdf += `xref\n0 ${offsets.length}\n0000000000 65535 f \n`;
  for (const offset of offsets.slice(1)) pdf += `${String(offset).padStart(10, '0')} 00000 n \n`;
  pdf += `trailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF`;
  return Buffer.from(pdf);
}

test('PDF extraction returns selectable page text with its page number', async () => {
  const result = await extractPdfPages(samplePdf('Ruang lingkup kontrak website lima halaman'));
  assert.equal(result.page_count, 1);
  assert.equal(result.pages[0].page_number, 1);
  assert.match(result.extracted_text, /Ruang lingkup kontrak website lima halaman/);
});

test('PDF extraction rejects a corrupt file with a user-safe error', async () => {
  await assert.rejects(extractPdfPages(Buffer.from('%PDF-broken')), (error) => error.status === 422 && /tidak dapat dibaca/i.test(error.message));
});
