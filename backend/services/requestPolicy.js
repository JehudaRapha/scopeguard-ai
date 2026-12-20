function impactPolicyError({ requestStatus, requestRevision, analysis, currentBaselineVersionId }) {
  if (!analysis) return 'Analisis permintaan ini terlebih dahulu sebelum menghitung dampak.';
  if (requestStatus !== 'analyzed') return 'Perbarui dan analisis permintaan terbaru sebelum menghitung dampak.';
  if (Number(analysis.request_revision) !== Number(requestRevision)) return 'Pesan berubah setelah dianalisis. Analisis ulang sebelum menghitung dampak.';
  if (Number(analysis.baseline_version_id) !== Number(currentBaselineVersionId)) return 'Daftar pekerjaan berubah setelah dianalisis. Analisis ulang permintaan ini.';
  if (analysis.classification === 'AMBIGUOUS') return 'Minta jawaban klien dan analisis ulang sebelum menghitung dampak.';
  if (analysis.classification === 'DUPLICATE') return 'Permintaan duplikat tidak dapat memiliki perhitungan dampak terpisah.';
  if (analysis.classification === 'IN_SCOPE') return 'Permintaan ini termasuk kesepakatan. Tidak perlu menghitung biaya tambahan.';
  if (analysis.classification !== 'OUT_OF_SCOPE') return 'Periksa klasifikasi permintaan sebelum menghitung dampak.';
  return null;
}

function analysisPolicyError({ requestStatus, requestRevision, previousAnalysis }) {
  if (['approved', 'rejected'].includes(requestStatus)) return 'Permintaan yang sudah diputuskan tidak dapat dianalisis ulang.';
  if (requestStatus === 'needs_clarification') return 'Catat jawaban klien dengan mengedit permintaan sebelum menganalisis ulang.';
  if (previousAnalysis?.classification === 'AMBIGUOUS' && Number(previousAnalysis.request_revision) === Number(requestRevision)) {
    return 'Minta penjelasan dari klien, catat jawabannya, lalu perbarui pesan sebelum menganalisis ulang.';
  }
  return null;
}

function approvalPolicyError({ classification, requestStatus, requestRevision, analysis, currentBaselineVersionId, impact }) {
  if (!analysis) return 'Analisis permintaan ini sebelum menyetujuinya.';
  if (requestStatus !== 'analyzed') return 'Analisis permintaan terbaru sebelum menyetujuinya.';
  if (Number(analysis.baseline_version_id) !== Number(currentBaselineVersionId)) return 'Daftar pekerjaan berubah setelah dianalisis. Analisis ulang sebelum menyetujui.';
  if (Number(analysis.request_revision) !== Number(requestRevision)) return 'Pesan berubah setelah dianalisis. Analisis ulang sebelum menyetujui.';
  if (classification === 'AMBIGUOUS') return 'Minta penjelasan dari klien dan analisis ulang sebelum menyetujui.';
  if (classification === 'DUPLICATE') return 'Permintaan duplikat tidak dapat disetujui sebagai perubahan baru.';
  if (classification === 'OUT_OF_SCOPE' && (!impact || Number(impact.analysis_id) !== Number(analysis.id))) return 'Hitung dampak terbaru sebelum menyetujui pekerjaan di luar kesepakatan.';
  if (!['OUT_OF_SCOPE', 'IN_SCOPE'].includes(classification)) return 'Periksa klasifikasi permintaan sebelum menyetujuinya.';
  return null;
}

function approvalEffects(classification) {
  return {
    updateBaseline: classification === 'OUT_OF_SCOPE',
    applyAdditionalCost: classification === 'OUT_OF_SCOPE'
  };
}

module.exports = { analysisPolicyError, impactPolicyError, approvalPolicyError, approvalEffects };
