import test from 'node:test';
import assert from 'node:assert/strict';
import worker, {
  detectImageMime,
  createVisitorToken,
  verifyVisitorToken,
  resolveStyleSelection,
} from '../src/index.js';

function makeFakeJpeg(len = 128) {
  const bytes = new Uint8Array(len);
  bytes[0] = 0xff;
  bytes[1] = 0xd8;
  bytes[2] = 0xff;
  bytes[3] = 0xe0;
  return bytes;
}

function makeFakePng(len = 128) {
  const bytes = new Uint8Array(len);
  bytes.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
  return bytes;
}

function makeMockKv() {
  const store = new Map();
  return {
    async get(key, type) {
      const val = store.get(key);
      if (val === undefined) return null;
      return type === 'json' ? JSON.parse(val) : val;
    },
    async put(key, val) {
      store.set(key, String(val));
    },
    async delete(key) {
      store.delete(key);
    },
    _store: store,
  };
}

test('detectImageMime distinguishes JPEG/PNG/WebP from invalid text', () => {
  assert.equal(detectImageMime(makeFakeJpeg()), 'image/jpeg');
  assert.equal(detectImageMime(makeFakePng()), 'image/png');
  assert.equal(detectImageMime(new TextEncoder().encode('<html>hello</html>')), null);
});

test('createVisitorToken and verifyVisitorToken reject tampered tokens', async () => {
  const secret = 'test-secret-key';
  const tok = await createVisitorToken(secret, 'user_abc123', 600);
  assert.equal(await verifyVisitorToken(secret, tok), 'user_abc123');
  assert.equal(await verifyVisitorToken(secret, `${tok}a`), null);
  assert.equal(await verifyVisitorToken('wrong-secret', tok), null);
});

test('resolveStyleSelection validates presets and custom prompt', () => {
  assert.equal(resolveStyleSelection('off').id, 'off');
  assert.equal(resolveStyleSelection('y2k_photobooth').id, 'y2k_photobooth');
  const custom = resolveStyleSelection('custom', 'retro pixel art portrait\n');
  assert.equal(custom.id, 'custom');
  assert.ok(custom.prompt.includes('retro pixel art portrait'));
});

test('/process requires auth and validates image magic bytes', async () => {
  const env = { AI_SHARED_TOKEN: 'secret-123', ALLOW_PUBLIC_DIRECT: 'false' };
  const unauth = await worker.fetch(
    new Request('https://ai.example.workers.dev/process', { method: 'POST', body: makeFakeJpeg() }),
    env
  );
  assert.equal(unauth.status, 401);

  const badBody = await worker.fetch(
    new Request('https://ai.example.workers.dev/process', {
      method: 'POST',
      headers: { 'X-AI-Token': 'secret-123' },
      body: new TextEncoder().encode('<html>not-an-image</html>'),
    }),
    env
  );
  assert.equal(badBody.status, 415);
});

test('/process rotates automatically to next free Cloudflare model on 429 and opens circuit breaker', async () => {
  const calls = [];
  const kv = makeMockKv();
  const env = {
    AI_SHARED_TOKEN: 'secret-123',
    AI_ADMIN_TOKEN: 'admin-999',
    LOCKET_KV: kv,
    AI: {
      async run(model) {
        calls.push(model);
        if (model === '@cf/black-forest-labs/flux-2-klein-4b') {
          const err = new Error('Neurons daily quota exceeded');
          err.status = 429;
          throw err;
        }
        return makeFakePng(256);
      },
    },
  };

  // Request 1: tries klein-4b (429), rotates seamlessly to klein-9b (200)
  const res1 = await worker.fetch(
    new Request('https://ai.example.workers.dev/process?style=anime_ghibli', {
      method: 'POST',
      headers: { 'X-AI-Token': 'secret-123', 'X-Visitor-Id': 'tester1' },
      body: makeFakeJpeg(),
    }),
    env
  );
  assert.equal(res1.status, 200);
  assert.equal(res1.headers.get('X-AI-Model'), '@cf/black-forest-labs/flux-2-klein-9b');
  assert.equal(res1.headers.get('Content-Type'), 'image/png');
  assert.deepEqual(calls, [
    '@cf/black-forest-labs/flux-2-klein-4b',
    '@cf/black-forest-labs/flux-2-klein-9b',
  ]);

  // Request 2: circuit breaker skips klein-4b in 0ms and calls klein-9b directly
  calls.length = 0;
  const visTok = await createVisitorToken('secret-123', 'tester2', 300);
  const res2 = await worker.fetch(
    new Request('https://ai.example.workers.dev/process?style=y2k_photobooth', {
      method: 'POST',
      headers: { 'X-Visitor-Token': visTok },
      body: makeFakeJpeg(),
    }),
    env
  );
  assert.equal(res2.status, 200);
  assert.deepEqual(calls, ['@cf/black-forest-labs/flux-2-klein-9b']);

  // Reset cooldown via admin /config
  const cfg = await worker.fetch(
    new Request('https://ai.example.workers.dev/config', {
      method: 'POST',
      headers: { 'X-Admin-Token': 'admin-999', 'Content-Type': 'application/json' },
      body: JSON.stringify({ clearCooldowns: true }),
    }),
    env
  );
  assert.equal(cfg.status, 200);
});

test('/process returns 503 X-AI-Fallback=original when all providers fail, and 204 when style=off', async () => {
  const env = {
    AI_SHARED_TOKEN: 'secret-123',
    AI: {
      async run() {
        const err = new Error('Overloaded');
        err.status = 503;
        throw err;
      },
    },
  };

  const offRes = await worker.fetch(
    new Request('https://ai.example.workers.dev/process?style=off', {
      method: 'POST',
      headers: { 'X-AI-Token': 'secret-123', 'X-Visitor-Id': 'vis_off' },
      body: makeFakeJpeg(),
    }),
    env
  );
  assert.equal(offRes.status, 204);

  const failRes = await worker.fetch(
    new Request('https://ai.example.workers.dev/process?style=claymation', {
      method: 'POST',
      headers: { 'X-AI-Token': 'secret-123', 'X-Visitor-Id': 'vis_fail' },
      body: makeFakeJpeg(),
    }),
    env
  );
  assert.equal(failRes.status, 503);
  assert.equal(failRes.headers.get('X-AI-Fallback'), 'original');
});

test('/process fast=1 uses compact 512x680 mobile dimensions for FLUX.2 models', async () => {
  let seenWidth = null;
  let seenHeight = null;
  const env = {
    AI_SHARED_TOKEN: 'secret-123',
    LOCKET_KV: makeMockKv(),
    AI: {
      async run(_model, input) {
        const bodyText = await new Response(input.multipart.body, {
          headers: { 'content-type': input.multipart.contentType },
        }).text();
        const wm = bodyText.match(/name="width"\r\n\r\n(\d+)/);
        const hm = bodyText.match(/name="height"\r\n\r\n(\d+)/);
        seenWidth = wm ? wm[1] : null;
        seenHeight = hm ? hm[1] : null;
        return makeFakePng(200);
      },
    },
  };
  const res = await worker.fetch(
    new Request('https://ai.example.workers.dev/process?style=anime_ghibli&fast=1', {
      method: 'POST',
      headers: { 'X-AI-Token': 'secret-123', 'X-Visitor-Id': 'fast_mob' },
      body: makeFakeJpeg(),
    }),
    env
  );
  assert.equal(res.status, 200);
  assert.equal(seenWidth, '512');
  assert.equal(seenHeight, '680');
});
