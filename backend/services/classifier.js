const STOP = new Set('the and for with this that from into your you are was were will can could should would have has had want need please client request add added additional to of in on a an it is be as by or dan untuk dari dengan yang ini itu kami mereka kita anda kamu nya ke di dalam pada sebagai oleh ada tidak belum bisa dapat akan agar mohon tolong apakah ingin mau sudah lebih setiap saat setelah sebelum'.split(' '));

function terms(value) {
  return String(value || '').toLowerCase().match(/[a-z0-9]+/g)?.filter((word) => word.length > 2 && !STOP.has(word)) || [];
}

function classifyRequest(request, scopes, priorRequests) {
  const requestText = `${request.title} ${request.description || ''} ${request.client_message || ''}`.trim();
  const normalized = terms(requestText).join(' ');
  const duplicate = priorRequests.find((item) => {
    const prior = terms(`${item.title} ${item.description || ''} ${item.client_message || ''}`).join(' ');
    return normalized && prior === normalized;
  });
  if (duplicate) {
    return {
      classification: 'DUPLICATE', confidence: 0.98,
      explanation: `Isi permintaan ini sama dengan permintaan #${duplicate.id} (“${duplicate.title}”).`,
      matched_scope_id: null, supporting_evidence: [`Existing request #${duplicate.id}: ${duplicate.title}`],
      recommendation: 'Lanjutkan pembahasan pada permintaan sebelumnya agar tidak dihitung dua kali.'
    };
  }
  if (!requestText || scopes.length === 0) {
    return {
      classification: 'AMBIGUOUS', confidence: 0.32,
      explanation: scopes.length ? 'Isi permintaan belum cukup rinci untuk dibandingkan.' : 'Daftar pekerjaan yang disepakati belum dicatat, jadi belum ada dasar pembanding.',
      matched_scope_id: null, supporting_evidence: [],
      recommendation: 'Catat pekerjaan yang disepakati dan minta penjelasan yang lebih rinci sebelum mengambil keputusan.'
    };
  }

  const requestTerms = new Set(terms(requestText));
  let best = null;
  for (const scope of scopes) {
    const scopeTerms = new Set(terms(`${scope.title} ${scope.description || ''} ${scope.category || ''}`));
    const common = [...requestTerms].filter((word) => scopeTerms.has(word));
    const score = common.length / Math.max(1, Math.min(requestTerms.size, 5));
    if (!best || score > best.score) best = { scope, score, common };
  }
  if (best && best.score >= 0.4) {
    return {
      classification: 'IN_SCOPE', confidence: Math.min(0.94, 0.65 + best.score * 0.28),
      explanation: `Permintaan ini tampak terkait dengan pekerjaan “${best.scope.title}”. Hasil simulasi ini perlu diperiksa kembali.`,
      matched_scope_id: best.scope.id,
      supporting_evidence: [`Kata yang cocok: ${best.common.join(', ')}`, `Pekerjaan disepakati: ${best.scope.title}`],
      recommendation: 'Pastikan jumlah pekerjaan dan jatah revisi masih sesuai dengan kesepakatan.'
    };
  }
  const baselineEvidence = scopes.slice(0, 5).map((scope) => `Compared with baseline item: ${scope.title}`);
  if (best && best.score <= 0.1) {
    return {
      classification: 'OUT_OF_SCOPE', confidence: 0.68,
      explanation: 'Simulasi tidak menemukan kecocokan yang cukup pada daftar pekerjaan. Periksa kembali kontrak sebelum memutuskan.',
      matched_scope_id: null,
      supporting_evidence: [`Istilah yang diperiksa: ${[...requestTerms].slice(0, 8).join(', ') || 'tidak ada'}`, ...baselineEvidence],
      recommendation: 'Bandingkan permintaan dengan kontrak, lalu sepakati biaya dan jadwal sebelum mulai bekerja.'
    };
  }
  return {
    classification: 'AMBIGUOUS', confidence: 0.48,
    explanation: 'Sebagian isi permintaan tampak berkaitan dengan pekerjaan yang disepakati, tetapi batas cakupannya belum jelas.',
    matched_scope_id: best?.scope.id || null,
    supporting_evidence: best?.common?.length ? [`Partial overlap: ${best.common.join(', ')}`, `Closest baseline item: ${best.scope.title}`] : baselineEvidence,
    recommendation: 'Minta penjelasan lebih rinci dan periksa kontrak sebelum menyetujui.'
  };
}

module.exports = { classifyRequest };
