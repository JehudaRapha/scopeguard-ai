const { HttpError } = require('../utils/errors');

const MAX_PAGES = 200;
const MAX_TEXT_CHARS = 150_000;

async function extractPdfPages(buffer) {
  let pdfjs;
  try { pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs'); }
  catch (_) { throw new HttpError(500, 'Pembaca PDF belum tersedia. Pasang dependensi project dengan npm install.'); }

  let document;
  try {
    const task = pdfjs.getDocument({ data: new Uint8Array(buffer), useSystemFonts: true, isEvalSupported: false });
    document = await task.promise;
  } catch (_) {
    throw new HttpError(422, 'PDF tidak dapat dibaca. Coba simpan ulang file atau tempel isi kontraknya.');
  }

  try {
    if (document.numPages > MAX_PAGES) throw new HttpError(413, `PDF terlalu panjang. Batasnya ${MAX_PAGES} halaman.`);
    const pages = [];
    let total = 0;
    for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
      const page = await document.getPage(pageNumber);
      const content = await page.getTextContent({ includeMarkedContent: false });
      const text = content.items
        .filter((item) => typeof item.str === 'string')
        .map((item) => item.str)
        .join(' ')
        .replace(/[\t\u00a0 ]+/g, ' ')
        .replace(/\s+([,.;:!?])/g, '$1')
        .trim();
      total += text.length;
      if (total > MAX_TEXT_CHARS) throw new HttpError(413, `Teks kontrak melewati batas ${MAX_TEXT_CHARS.toLocaleString('id-ID')} karakter.`);
      pages.push({ page_number: pageNumber, text });
      page.cleanup();
    }
    return { pages, page_count: document.numPages, extracted_text: pages.map((page) => page.text).filter(Boolean).join('\n\n') };
  } finally {
    await document.destroy();
  }
}

module.exports = { extractPdfPages, MAX_PAGES, MAX_TEXT_CHARS };
