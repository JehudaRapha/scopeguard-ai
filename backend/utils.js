class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function text(value, label, max, required = true) {
  const result = String(value ?? '').trim();
  if (required && !result) throw new HttpError(400, `${label} wajib diisi.`);
  if (result.length > max) throw new HttpError(400, `${label} terlalu panjang (maksimal ${max} karakter).`);
  return result;
}

function number(value, label, max = 1e12) {
  const result = Number(value || 0);
  if (!Number.isFinite(result) || result < 0 || result > max) {
    throw new HttpError(400, `${label} harus berupa angka 0 sampai ${max}.`);
  }
  return result;
}

module.exports = { HttpError, text, number };
