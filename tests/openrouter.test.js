const test = require('node:test');
const assert = require('node:assert/strict');
const { ENDPOINT, publicAIStatus, testAIConnection, chatCompletion } = require('../backend/services/openrouter');

function withAIEnv(values, run) {
  const keys = ['AI_PROVIDER', 'OPENROUTER_API_KEY', 'OPENROUTER_MODEL'];
  const before = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
  for (const key of keys) {
    if (Object.hasOwn(values, key)) process.env[key] = values[key];
    else delete process.env[key];
  }
  return Promise.resolve().then(run).finally(() => {
    for (const key of keys) {
      if (before[key] === undefined) delete process.env[key];
      else process.env[key] = before[key];
    }
  });
}

test('AI status never exposes the configured API key', async () => {
  await withAIEnv({ AI_PROVIDER: 'openrouter', OPENROUTER_API_KEY: 'secret-test-value', OPENROUTER_MODEL: 'test/model' }, () => {
    const status = publicAIStatus();
    assert.deepEqual(status, { provider: 'openrouter', model: 'test/model', configured: true, mode: 'ai', connection: 'not_tested' });
    assert.equal(JSON.stringify(status).includes('secret-test-value'), false);
  });
});

test('AI connection test sends a minimal ping and does not include project data', async () => {
  await withAIEnv({ AI_PROVIDER: 'openrouter', OPENROUTER_API_KEY: 'secret-test-value', OPENROUTER_MODEL: 'test/model' }, async () => {
    let sent;
    const result = await testAIConnection({ fetchImpl: async (url, options) => {
      sent = { url, options, body: JSON.parse(options.body) };
      return { ok: true, json: async () => ({ model: 'test/model', choices: [{ message: { content: 'OK' } }] }) };
    } });
    assert.equal(sent.url, ENDPOINT);
    assert.equal(sent.options.headers.Authorization, 'Bearer secret-test-value');
    assert.deepEqual(sent.body.messages.map((message) => message.content), ['Balas hanya kata OK. Jangan gunakan alat.', 'Tes koneksi ScopeGuard.']);
    assert.equal(JSON.stringify(sent.body).includes('project'), false);
    assert.deepEqual(result, { connected: true, mode: 'ai', model: 'test/model' });
  });
});

test('missing keys and provider failures return clear errors without simulation fallback', async () => {
  await withAIEnv({ AI_PROVIDER: 'openrouter', OPENROUTER_API_KEY: '', OPENROUTER_MODEL: 'test/model' }, async () => {
    await assert.rejects(testAIConnection({ fetchImpl: async () => { throw new Error('must not call'); } }), /OPENROUTER_API_KEY/);
  });
  await withAIEnv({ AI_PROVIDER: 'openrouter', OPENROUTER_API_KEY: 'secret-test-value', OPENROUTER_MODEL: 'test/model' }, async () => {
    await assert.rejects(chatCompletion([], { fetchImpl: async () => ({ ok: false, status: 401 }) }), /OpenRouter menolak API key/);
    await assert.rejects(chatCompletion([], { fetchImpl: async () => ({ ok: false, status: 429 }) }), /Batas permintaan AI/);
  });
});

test('simulation mode is explicit and never reported as a live AI connection', async () => {
  await withAIEnv({ AI_PROVIDER: 'mock', OPENROUTER_API_KEY: '', OPENROUTER_MODEL: 'unused' }, async () => {
    assert.equal(publicAIStatus().mode, 'simulation');
    assert.deepEqual(await testAIConnection(), { connected: false, mode: 'simulation', model: 'SIMULASI' });
  });
});
