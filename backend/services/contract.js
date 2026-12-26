const path = require('path');
const mammoth = require('mammoth');
const { HttpError } = require('../utils');

// Mengambil teks dari file kontrak (PDF, DOCX, TXT). File tidak disimpan ke disk.
async function extractText(file) {
  const ext = path.extname(file.originalname).toLowerCase();
  let result;
  try {
    if (ext === '.pdf') {
      const { extractText: readPdf, getDocumentProxy } = await import('unpdf');
      const pdf = await getDocumentProxy(new Uint8Array(file.buffer));
      result = (await readPdf(pdf, { mergePages: true })).text;
    } else if (ext === '.docx') {
      result = (await mammoth.extractRawText({ buffer: file.buffer })).value;
    } else if (ext === '.txt') {
      result = file.buffer.toString('utf8');
    } else {
      throw new HttpError(400, 'Format kontrak harus PDF, DOCX, atau TXT.');
    }
  } catch (error) {
    if (error instanceof HttpError) throw error;
    throw new HttpError(400, 'Berkas kontrak tidak dapat dibaca. Pastikan berkas tidak rusak atau terkunci.');
  }
  result = String(result).replace(/\0/g, '').trim();
  if (!result) throw new HttpError(400, 'Tidak ada teks dalam berkas (mungkin hasil pindaian). Tempel isi kontrak secara manual.');
  return result;
}

module.exports = { extractText };
