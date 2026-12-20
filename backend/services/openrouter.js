const { HttpError } = require('../utils/errors');

const ENDPOINT = 'https://openrouter.ai/api/v1/chat/completions';

function getAIConfig(overrides = {}) {
  return {
    provider: overrides.provider ?? process.env.AI_PROVIDER ?? 'openrouter',
    apiKey: overrides.apiKey ?? process.env.OPENROUTER_API_KEY ?? '',
    model: overrides.model ?? process.env.OPENROUTER_MODEL ?? 'openrouter/free'
  };
}

function publicAIStatus() {
  const { provider, apiKey, model } = getAIConfig();
  return {
    provider,
    model: provider === 'mock' ? 'SIMULASI' : model,
    configured: provider === 'mock' || (provider === 'openrouter' && Boolean(apiKey.trim())),
    mode: provider === 'mock' ? 'simulation' : 'ai',
    connection: 'not_tested'
  };
}

async function chatCompletion(messages, options = {}) {
  const { provider, apiKey, model } = getAIConfig(options);
  if (provider !== 'openrouter') {
    throw new HttpError(503, 'Mode AI sungguhan belum dipilih. Atur AI_PROVIDER=openrouter di file .env.');
  }
  if (!apiKey.trim()) {
    throw new HttpError(503, 'AI belum dikonfigurasi. Isi OPENROUTER_API_KEY di file .env, simpan, lalu mulai ulang backend.');
  }

  const fetchImpl = options.fetchImpl ?? fetch;
  let response;
  try {
    response = await fetchImpl(ENDPOINT, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        'X-Title': 'ScopeGuard AI'
      },
      body: JSON.stringify({
        model,
        temperature: options.temperature ?? 0.1,
        max_tokens: options.maxTokens ?? 1400,
        messages
      }),
      signal: options.signal ?? AbortSignal.timeout(options.timeoutMs ?? 45_000)
    });
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      throw new HttpError(504, 'Analisis AI terlalu lama. Coba lagi beberapa saat.');
    }
    throw new HttpError(503, 'Tidak dapat menghubungi OpenRouter. Periksa koneksi internet lalu coba lagi.');
  }

  if (!response.ok) {
    if (response.status === 429) throw new HttpError(503, 'Batas permintaan AI tercapai. Coba lagi nanti.');
    if (response.status === 402) throw new HttpError(503, 'OpenRouter tidak menemukan model gratis yang tersedia untuk permintaan ini. Coba lagi nanti atau pilih model lain.');
    if (response.status === 401 || response.status === 403) throw new HttpError(503, 'OpenRouter menolak API key atau akses model. Periksa key di file .env.');
    if (response.status === 404) throw new HttpError(503, 'Model AI tidak ditemukan. Periksa OPENROUTER_MODEL di file .env.');
    throw new HttpError(502, `Layanan AI gagal memproses permintaan (kode ${response.status}). Coba lagi.`);
  }

  let payload;
  try { payload = await response.json(); }
  catch (_) { throw new HttpError(502, 'Layanan AI mengirim jawaban yang tidak dapat dibaca.'); }
  const rawContent = payload?.choices?.[0]?.message?.content;
  const content = typeof rawContent === 'string'
    ? rawContent
    : Array.isArray(rawContent)
      ? rawContent.map((part) => part?.text || '').join('\n')
      : '';
  if (!content.trim()) throw new HttpError(502, 'Layanan AI tidak mengirim hasil teks.');
  return { content, model: String(payload.model || model).slice(0, 80), usage: payload.usage || null };
}

async function testAIConnection(options = {}) {
  const { provider, model } = getAIConfig(options);
  if (provider === 'mock') return { connected: false, mode: 'simulation', model: 'SIMULASI' };
  const result = await chatCompletion([
    { role: 'system', content: 'Balas hanya kata OK. Jangan gunakan alat.' },
    { role: 'user', content: 'Tes koneksi ScopeGuard.' }
  ], { ...options, maxTokens: 10, temperature: 0 });
  return { connected: true, mode: 'ai', model: result.model || model };
}

function extractJson(content) {
  const text = String(content || '').trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const start = text.indexOf('{');
  const end = text.lastIndexOf('}');
  if (start < 0 || end < start) throw new HttpError(502, 'Jawaban AI bukan JSON yang dapat dibaca.');
  try { return JSON.parse(text.slice(start, end + 1)); }
  catch (_) { throw new HttpError(502, 'Jawaban AI berisi JSON yang tidak valid.'); }
}

module.exports = { ENDPOINT, getAIConfig, publicAIStatus, chatCompletion, testAIConnection, extractJson };
