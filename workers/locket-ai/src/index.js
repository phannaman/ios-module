/**
 * Locket AI Gateway — Cloudflare Worker (Zero External Runtime Dependencies)
 * Multi-Model Free Auto-Failover Pool + Circuit Breaker + Ephemeral Temp Store
 */

export const STYLE_PRESETS = Object.freeze({
  off: {
    id: 'off',
    label: 'Gốc (Tắt AI)',
    prompt: '',
  },
  anime_ghibli: {
    id: 'anime_ghibli',
    label: 'Anime Ghibli',
    prompt:
      'Transform this photo into soft hand-painted Studio Ghibli anime art style, preserve exact person identity, pose, facial expression, and composition, warm pastel sunlight, clean cel-shaded linework, high detail.',
  },
  y2k_photobooth: {
    id: 'y2k_photobooth',
    label: 'Y2K Photobooth',
    prompt:
      'Transform this photo into a 2000s Y2K flash photobooth portrait, preserve exact face and pose, subtle halation glow, nostalgic warm disposable camera color grading, crisp studio backdrop, playful sticker-ready aesthetic.',
  },
  holiday_winter: {
    id: 'holiday_winter',
    label: 'Holiday Winter',
    prompt:
      'Reimagine this photo in a cozy winter holiday portrait setting, preserve exact person identity and expression, warm golden fairy lights bokeh in background, gentle falling snowflakes, cozy seasonal color palette.',
  },
  claymation: {
    id: 'claymation',
    label: '3D Claymation',
    prompt:
      'Convert this photo into adorable handcrafted 3D claymation stop-motion style, preserve exact facial features, hair, clothing, and framing, soft studio lighting, tactile matte clay texture.',
  },
  cyberpunk: {
    id: 'cyberpunk',
    label: 'Cyberpunk Neon',
    prompt:
      'Stylize this photo in cinematic cyberpunk neon portrait aesthetic, preserve exact face identity and pose, vibrant cyan and magenta rim lighting, clean atmospheric night reflections, high contrast.',
  },
  vintage_film: {
    id: 'vintage_film',
    label: 'Vintage Film 35mm',
    prompt:
      'Apply authentic Kodak Portra 400 35mm analog film photography aesthetic to this photo, preserve exact subject and framing, natural skin tones, soft film grain, rich warm highlights.',
  },
  watercolor: {
    id: 'watercolor',
    label: 'Watercolor Art',
    prompt:
      'Transform this photo into a refined editorial watercolor and ink illustration, preserve exact person likeness and composition, delicate paper texture, luminous soft pigment washes.',
  },
});

export const CF_IMAGE_MODELS = Object.freeze([
  { id: '@cf/black-forest-labs/flux-2-klein-4b', kind: 'flux2', label: 'FLUX.2 Klein 4B' },
  { id: '@cf/black-forest-labs/flux-2-klein-9b', kind: 'flux2', label: 'FLUX.2 Klein 9B' },
  { id: '@cf/black-forest-labs/flux-2-dev', kind: 'flux2', label: 'FLUX.2 Dev' },
  { id: '@cf/runwayml/stable-diffusion-v1-5-img2img', kind: 'sd15', label: 'SD 1.5 Img2Img' },
]);

const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const DEFAULT_RATE_COOLDOWN_MS = 5 * 60 * 1000;
const DEFAULT_QUOTA_COOLDOWN_MS = 15 * 60 * 1000;

// In-isolate fallback state when LOCKET_KV is not bound
const memoryCooldowns = new Map();
const memoryRates = new Map();
const memoryStyles = new Map();
const memoryTempImages = new Map();

export function detectImageMime(bytes) {
  if (!(bytes instanceof Uint8Array) || bytes.length < 12) return null;
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return 'image/png';
  }
  // WebP: RIFF....WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

export function timingSafeEqual(a, b) {
  const sa = String(a || '');
  const sb = String(b || '');
  const enc = new TextEncoder();
  const ba = enc.encode(sa);
  const bb = enc.encode(sb);
  const maxLen = Math.max(ba.length, bb.length);
  let diff = ba.length ^ bb.length;
  for (let i = 0; i < maxLen; i++) {
    diff |= (ba[i] || 0) ^ (bb[i] || 0);
  }
  return diff === 0 && ba.length > 0;
}

async function hmacSha256Hex(secret, message) {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function createVisitorToken(secret, visitorId, ttlSeconds = 86400) {
  const cleanVid = sanitizeVisitorId(visitorId);
  const exp = Math.floor(Date.now() / 1000) + Math.max(60, ttlSeconds);
  const payload = `${cleanVid}.${exp}`;
  const sig = await hmacSha256Hex(secret, payload);
  return `${payload}.${sig}`;
}

export async function verifyVisitorToken(secret, token) {
  if (!secret || !token || typeof token !== 'string') return null;
  const parts = token.trim().split('.');
  if (parts.length !== 3) return null;
  const [vid, expStr, sig] = parts;
  if (!/^[a-zA-Z0-9_-]{4,64}$/.test(vid) || !/^\d+$/.test(expStr) || !/^[a-f0-9]{64}$/i.test(sig)) {
    return null;
  }
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Math.floor(Date.now() / 1000)) {
    return null;
  }
  const expected = await hmacSha256Hex(secret, `${vid}.${expStr}`);
  if (!timingSafeEqual(sig.toLowerCase(), expected.toLowerCase())) {
    return null;
  }
  return vid;
}

export function sanitizeVisitorId(raw) {
  const cleaned = String(raw || '').replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
  return cleaned.length >= 4 ? cleaned : 'public';
}

export function resolveStyleSelection(styleInput, customPrompt, defaultStyle = 'anime_ghibli') {
  const rawStyle = String(styleInput || defaultStyle || 'anime_ghibli').trim().toLowerCase();
  if (rawStyle === 'off' || rawStyle === 'none' || rawStyle === 'original') {
    return { id: 'off', label: STYLE_PRESETS.off.label, prompt: '' };
  }
  if (rawStyle === 'custom') {
    const cleanPrompt = String(customPrompt || '')
      .replace(/[\r\n\t]+/g, ' ')
      .trim()
      .slice(0, 300);
    if (cleanPrompt.length >= 3) {
      return {
        id: 'custom',
        label: 'Custom Prompt',
        prompt: `${cleanPrompt}, preserve exact person identity and composition`,
      };
    }
  }
  if (Object.prototype.hasOwnProperty.call(STYLE_PRESETS, rawStyle)) {
    return STYLE_PRESETS[rawStyle];
  }
  const fallbackKey = Object.prototype.hasOwnProperty.call(STYLE_PRESETS, defaultStyle)
    ? defaultStyle
    : 'anime_ghibli';
  return STYLE_PRESETS[fallbackKey];
}

function parseJsonPool(rawJson) {
  if (!rawJson || typeof rawJson !== 'string') return [];
  try {
    const parsed = JSON.parse(rawJson);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function isQuotaOrRateError(status, message) {
  if (status === 429 || status === 402 || status === 503 || status === 529) return true;
  const text = String(message || '').toLowerCase();
  return /quota|rate.?limit|neuron|exceeded|insufficient|credit|overloaded|too many requests|capacity/.test(text);
}

async function kvGetJson(env, key, memoryMap) {
  if (env.LOCKET_KV) {
    try {
      return await env.LOCKET_KV.get(key, 'json');
    } catch {}
  }
  const mem = memoryMap.get(key);
  if (!mem) return null;
  if (mem.exp && mem.exp < Date.now()) {
    memoryMap.delete(key);
    return null;
  }
  return mem.value;
}

async function kvPutJson(env, key, value, ttlSeconds, memoryMap) {
  memoryMap.set(key, { value, exp: ttlSeconds ? Date.now() + ttlSeconds * 1000 : 0 });
  if (env.LOCKET_KV) {
    try {
      await env.LOCKET_KV.put(key, JSON.stringify(value), {
        expirationTtl: Math.max(60, ttlSeconds || 300),
      });
    } catch {}
  }
}

async function isInCooldown(env, providerId) {
  const data = await kvGetJson(env, `cd:${providerId}`, memoryCooldowns);
  return Boolean(data && data.until && data.until > Date.now());
}

async function markCooldown(env, providerId, reason, isQuota) {
  const ms = isQuota ? DEFAULT_QUOTA_COOLDOWN_MS : DEFAULT_RATE_COOLDOWN_MS;
  const ttlSec = Math.ceil(ms / 1000);
  await kvPutJson(
    env,
    `cd:${providerId}`,
    { until: Date.now() + ms, reason: String(reason || 'error').slice(0, 160) },
    ttlSec,
    memoryCooldowns
  );
}

async function checkAndIncrementQuota(env, actorKey) {
  const perMin = Math.max(1, parseInt(env.PUBLIC_RATE_PER_MINUTE || '6', 10) || 6);
  const perDay = Math.max(1, parseInt(env.PUBLIC_DAILY_LIMIT || '20', 10) || 20);
  const now = new Date();
  const minBucket = Math.floor(now.getTime() / 60000);
  const dayBucket = now.toISOString().slice(0, 10);

  const minKey = `rl:m:${actorKey}:${minBucket}`;
  const dayKey = `rl:d:${actorKey}:${dayBucket}`;

  const minData = (await kvGetJson(env, minKey, memoryRates)) || { count: 0 };
  if (minData.count >= perMin) {
    return { allowed: false, reason: 'Quá nhiều yêu cầu trong 1 phút. Vui lòng thử lại sau ít giây.' };
  }
  const dayData = (await kvGetJson(env, dayKey, memoryRates)) || { count: 0 };
  if (dayData.count >= perDay) {
    return { allowed: false, reason: 'Bạn đã dùng hết lượt miễn phí trong ngày.' };
  }

  await kvPutJson(env, minKey, { count: minData.count + 1 }, 90, memoryRates);
  await kvPutJson(env, dayKey, { count: dayData.count + 1 }, 86400, memoryRates);
  return {
    allowed: true,
    remainingToday: Math.max(0, perDay - (dayData.count + 1)),
  };
}

function base64ToBytes(b64) {
  const clean = String(b64 || '').replace(/^data:image\/[a-z+]+;base64,/i, '').trim();
  const bin = atob(clean);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

export async function normalizeAiBinaryResult(res) {
  if (!res) return null;
  let bytes = null;
  if (res instanceof Uint8Array) {
    bytes = res;
  } else if (res instanceof ArrayBuffer) {
    bytes = new Uint8Array(res);
  } else if (typeof Response !== 'undefined' && res instanceof Response) {
    bytes = new Uint8Array(await res.arrayBuffer());
  } else if (typeof ReadableStream !== 'undefined' && res instanceof ReadableStream) {
    bytes = new Uint8Array(await new Response(res).arrayBuffer());
  } else if (typeof res === 'object') {
    const b64 = res.image || res.result?.image || res.data?.[0]?.b64_json;
    if (typeof b64 === 'string' && b64.length > 32) {
      bytes = base64ToBytes(b64);
    }
  }
  if (!bytes || bytes.length < 64) return null;
  const mime = detectImageMime(bytes);
  if (!mime) return null;
  return { bytes, mime };
}

function buildFluxMultipartPayload(bytes, mime, prompt, dims) {
  const width = String(dims?.width || 768);
  const height = String(dims?.height || 1024);
  const steps = String(dims?.steps || 4);
  const form = new FormData();
  form.append('prompt', prompt);
  form.append('input_image_0', new Blob([bytes], { type: mime }), mime === 'image/png' ? 'input.png' : 'input.jpg');
  form.append('width', width);
  form.append('height', height);
  form.append('steps', steps);
  const tempResp = new Response(form);
  return {
    body: tempResp.body,
    contentType: tempResp.headers.get('content-type') || 'multipart/form-data',
    form,
  };
}

function withTimeout(promise, ms, label) {
  let timerId = null;
  const timeoutPromise = new Promise((_, reject) => {
    timerId = setTimeout(() => {
      const err = new Error(`${label || 'provider'} timeout after ${ms}ms`);
      err.status = 504;
      reject(err);
    }, ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => {
    if (timerId !== null) clearTimeout(timerId);
  });
}

async function runCloudflareBindingModel(env, modelSpec, bytes, mime, prompt, opts) {
  if (!env.AI || typeof env.AI.run !== 'function') {
    throw new Error('Workers AI binding missing');
  }
  const timeoutMs = opts?.timeoutMs || 12000;
  if (modelSpec.kind === 'flux2') {
    const mp = buildFluxMultipartPayload(bytes, mime, prompt, opts);
    const out = await withTimeout(
      env.AI.run(modelSpec.id, {
        multipart: { body: mp.body, contentType: mp.contentType },
      }),
      timeoutMs,
      modelSpec.id
    );
    return normalizeAiBinaryResult(out);
  }
  const out = await withTimeout(
    env.AI.run(modelSpec.id, {
      prompt,
      image: Array.from(bytes),
      strength: 0.48,
      guidance: 7.5,
      num_steps: opts?.fast ? 12 : 20,
    }),
    timeoutMs,
    modelSpec.id
  );
  return normalizeAiBinaryResult(out);
}

async function runCloudflareRestAccount(acct, modelSpec, bytes, mime, prompt, opts) {
  const url = `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(acct.accountId)}/ai/run/${modelSpec.id}`;
  const headers = {
    Authorization: `Bearer ${acct.apiToken}`,
  };
  let body;
  if (modelSpec.kind === 'flux2') {
    const mp = buildFluxMultipartPayload(bytes, mime, prompt, opts);
    body = mp.form;
  } else {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify({
      prompt,
      image: Array.from(bytes),
      strength: 0.48,
      guidance: 7.5,
      num_steps: opts?.fast ? 12 : 20,
    });
  }
  const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(opts?.timeoutMs || 12000)
    : undefined;
  const resp = await fetch(url, { method: 'POST', headers, body, signal });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    const err = new Error(`CF REST ${resp.status}: ${errText.slice(0, 120)}`);
    err.status = resp.status;
    throw err;
  }
  const ct = String(resp.headers.get('content-type') || '');
  if (ct.includes('application/json')) {
    const json = await resp.json();
    if (!json.success && json.errors?.length) {
      const err = new Error(json.errors[0].message || 'CF API error');
      err.status = 429;
      throw err;
    }
    return normalizeAiBinaryResult(json.result || json);
  }
  return normalizeAiBinaryResult(resp);
}

function uint8ToBase64(bytes) {
  let bin = '';
  const chunk = 8192;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

async function createEphemeralImageUrl(env, reqUrl, bytes, mime) {
  if (!env.LOCKET_KV) return null;
  const ttl = Math.max(30, parseInt(env.TEMP_IMAGE_TTL_SECONDS || '60', 10) || 60);
  const id = crypto.randomUUID();
  const exp = Math.floor(Date.now() / 1000) + ttl;
  const secret = env.AI_SHARED_TOKEN || env.AI_ADMIN_TOKEN || 'locket-ephemeral-secret';
  const sig = await hmacSha256Hex(secret, `${id}.${exp}`);
  await kvPutJson(env, `tmpimg:${id}`, { b64: uint8ToBase64(bytes), mime }, ttl, memoryTempImages);
  const origin = new URL(reqUrl).origin;
  return {
    id,
    url: `${origin}/tmp-img/${id}?exp=${exp}&sig=${sig}`,
  };
}

async function runPollinationsModel(env, reqUrl, modelName, bytes, mime, prompt, opts) {
  const temp = await createEphemeralImageUrl(env, reqUrl, bytes, mime);
  if (!temp) {
    throw new Error('Pollinations img2img requires LOCKET_KV');
  }
  try {
    const encodedPrompt = encodeURIComponent(prompt);
    const encodedImg = encodeURIComponent(temp.url);
    const w = opts?.width || 768;
    const h = opts?.height || 1024;
    const headers = {};
    let endpoint;
    if (env.POLLINATIONS_API_KEY) {
      endpoint = `https://gen.pollinations.ai/image/${encodedPrompt}?model=${encodeURIComponent(modelName)}&image=${encodedImg}&width=${w}&height=${h}&nologo=true`;
      headers.Authorization = `Bearer ${env.POLLINATIONS_API_KEY}`;
    } else {
      endpoint = `https://image.pollinations.ai/prompt/${encodedPrompt}?model=${encodeURIComponent(modelName)}&image=${encodedImg}&width=${w}&height=${h}&nologo=true`;
    }
    const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
      ? AbortSignal.timeout(opts?.timeoutMs || 12000)
      : undefined;
    const resp = await fetch(endpoint, { method: 'GET', headers, signal });
    if (!resp.ok) {
      const errText = await resp.text().catch(() => '');
      const err = new Error(`Pollinations ${resp.status}: ${errText.slice(0, 120)}`);
      err.status = resp.status;
      throw err;
    }
    return await normalizeAiBinaryResult(resp);
  } finally {
    if (env.LOCKET_KV) {
      try { await env.LOCKET_KV.delete(`tmpimg:${temp.id}`); } catch {}
    }
  }
}

async function runCustomProvider(provider, bytes, mime, prompt, opts) {
  const form = new FormData();
  form.append('prompt', prompt);
  form.append('image', new Blob([bytes], { type: mime }), mime === 'image/png' ? 'input.png' : 'input.jpg');
  if (provider.model) {
    form.append('model', String(provider.model));
  }
  const headers = {};
  if (provider.apiKey) {
    headers.Authorization = `Bearer ${provider.apiKey}`;
  }
  const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
    ? AbortSignal.timeout(opts?.timeoutMs || 12000)
    : undefined;
  const resp = await fetch(provider.url, { method: 'POST', headers, body: form, signal });
  if (!resp.ok) {
    const errText = await resp.text().catch(() => '');
    const err = new Error(`${provider.name || 'custom'} ${resp.status}: ${errText.slice(0, 120)}`);
    err.status = resp.status;
    throw err;
  }
  const ct = String(resp.headers.get('content-type') || '');
  if (ct.includes('application/json')) {
    return normalizeAiBinaryResult(await resp.json());
  }
  return normalizeAiBinaryResult(resp);
}

export function buildProviderChain(env) {
  const chain = [];
  if (env.AI && typeof env.AI.run === 'function') {
    for (const modelSpec of CF_IMAGE_MODELS) {
      chain.push({
        id: `cf-binding:${modelSpec.id}`,
        provider: 'cloudflare-ai',
        model: modelSpec.id,
        heavy: modelSpec.id.includes('flux-2-dev') || modelSpec.kind === 'sd15',
        execute: (bytes, mime, prompt, _reqUrl, opts) => runCloudflareBindingModel(env, modelSpec, bytes, mime, prompt, opts),
      });
    }
  }
  const cfPool = parseJsonPool(env.CF_AI_ACCOUNTS_POOL);
  cfPool.forEach((acct, idx) => {
    if (!acct || !acct.accountId || !acct.apiToken) return;
    for (const modelSpec of CF_IMAGE_MODELS) {
      chain.push({
        id: `cf-acct-${idx + 1}:${modelSpec.id}`,
        provider: `cloudflare-pool-${idx + 1}`,
        model: modelSpec.id,
        heavy: modelSpec.id.includes('flux-2-dev') || modelSpec.kind === 'sd15',
        execute: (bytes, mime, prompt, _reqUrl, opts) => runCloudflareRestAccount(acct, modelSpec, bytes, mime, prompt, opts),
      });
    }
  });
  if (env.LOCKET_KV) {
    for (const pModel of ['kontext', 'flux']) {
      chain.push({
        id: `pollinations:${pModel}`,
        provider: 'pollinations',
        model: pModel,
        heavy: false,
        execute: (bytes, mime, prompt, reqUrl, opts) => runPollinationsModel(env, reqUrl, pModel, bytes, mime, prompt, opts),
      });
    }
  }
  const extPool = parseJsonPool(env.AI_PROVIDERS_POOL);
  extPool.forEach((prov, idx) => {
    if (!prov || !prov.url || !/^https:\/\//i.test(String(prov.url))) return;
    const pname = String(prov.name || `ext-${idx + 1}`);
    chain.push({
      id: `ext:${pname}`,
      provider: pname,
      model: String(prov.model || 'default'),
      heavy: false,
      execute: (bytes, mime, prompt, _reqUrl, opts) => runCustomProvider(prov, bytes, mime, prompt, opts),
    });
  });
  return chain;
}

function corsHeaders(env) {
  return {
    'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || '*',
    'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, X-AI-Token, X-Visitor-Token, X-Admin-Token, X-AI-Style, X-AI-Prompt, X-Visitor-Id, X-AI-Fast',
  };
}

function jsonResponse(env, payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders(env),
      ...extraHeaders,
    },
  });
}

async function authorizeRequest(request, env) {
  const shared = String(env.AI_SHARED_TOKEN || '').trim();
  const providedShared = request.headers.get('X-AI-Token') || '';
  if (shared && timingSafeEqual(providedShared, shared)) {
    const vid = sanitizeVisitorId(request.headers.get('X-Visitor-Id') || 'owner');
    return { ok: true, mode: 'shared', actor: `shared:${vid}`, visitorId: vid };
  }
  const visitorTok = request.headers.get('X-Visitor-Token') || '';
  if (shared && visitorTok) {
    const vid = await verifyVisitorToken(shared, visitorTok);
    if (vid) {
      return { ok: true, mode: 'visitor-token', actor: `vis:${vid}`, visitorId: vid };
    }
  }
  if (String(env.ALLOW_PUBLIC_DIRECT || 'false').toLowerCase() === 'true') {
    const ip = request.headers.get('CF-Connecting-IP') || 'unknown';
    const vid = sanitizeVisitorId(request.headers.get('X-Visitor-Id') || 'public');
    return { ok: true, mode: 'public', actor: `ip:${ip}:${vid}`, visitorId: vid };
  }
  return { ok: false };
}

function isAdminAuthorized(request, env) {
  const adminTok = String(env.AI_ADMIN_TOKEN || '').trim();
  if (!adminTok) return false;
  return timingSafeEqual(request.headers.get('X-Admin-Token') || '', adminTok);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;

    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders(env) });
    }

    if (request.method === 'GET' && path === '/health') {
      const chain = buildProviderChain(env);
      const providers = await Promise.all(
        chain.map(async (item) => ({
          id: item.id,
          provider: item.provider,
          model: item.model,
          coolingDown: await isInCooldown(env, item.id),
        }))
      );
      return jsonResponse(env, {
        ok: true,
        service: 'locket-ai-gateway',
        kvBound: Boolean(env.LOCKET_KV),
        aiBound: Boolean(env.AI && typeof env.AI.run === 'function'),
        defaultStyle: env.DEFAULT_STYLE || 'anime_ghibli',
        styles: Object.values(STYLE_PRESETS).map(({ id, label }) => ({ id, label })),
        poolCount: providers.length,
        providers,
      });
    }

    if (request.method === 'GET' && path.startsWith('/tmp-img/')) {
      const id = path.slice('/tmp-img/'.length).trim();
      const expStr = url.searchParams.get('exp') || '';
      const sig = url.searchParams.get('sig') || '';
      if (!/^[a-f0-9-]{8,64}$/i.test(id) || !/^\d+$/.test(expStr) || !/^[a-f0-9]{64}$/i.test(sig)) {
        return jsonResponse(env, { ok: false, error: 'Invalid token' }, 403);
      }
      if (Number(expStr) < Math.floor(Date.now() / 1000)) {
        return jsonResponse(env, { ok: false, error: 'Expired' }, 410);
      }
      const secret = env.AI_SHARED_TOKEN || env.AI_ADMIN_TOKEN || 'locket-ephemeral-secret';
      const expected = await hmacSha256Hex(secret, `${id}.${expStr}`);
      if (!timingSafeEqual(sig.toLowerCase(), expected.toLowerCase())) {
        return jsonResponse(env, { ok: false, error: 'Forbidden' }, 403);
      }
      const item = await kvGetJson(env, `tmpimg:${id}`, memoryTempImages);
      if (!item || !item.b64) {
        return jsonResponse(env, { ok: false, error: 'Not found' }, 404);
      }
      if (env.LOCKET_KV) {
        try { await env.LOCKET_KV.delete(`tmpimg:${id}`); } catch {}
      }
      memoryTempImages.delete(`tmpimg:${id}`);
      const bytes = base64ToBytes(item.b64);
      return new Response(bytes, {
        status: 200,
        headers: {
          'Content-Type': item.mime || 'image/jpeg',
          'Cache-Control': 'no-store',
        },
      });
    }

    if (request.method === 'GET' && path === '/style') {
      const vid = sanitizeVisitorId(url.searchParams.get('visitor') || 'public');
      const saved = await kvGetJson(env, `style:${vid}`, memoryStyles);
      const selected = resolveStyleSelection(
        saved?.style || env.DEFAULT_STYLE || 'anime_ghibli',
        saved?.prompt || '',
        env.DEFAULT_STYLE || 'anime_ghibli'
      );
      return jsonResponse(env, {
        ok: true,
        visitor: vid,
        style: selected.id,
        label: selected.label,
        styles: Object.values(STYLE_PRESETS).map(({ id, label }) => ({ id, label })),
      });
    }

    if (request.method === 'POST' && path === '/style') {
      const auth = await authorizeRequest(request, env);
      if (!auth.ok && !isAdminAuthorized(request, env)) {
        return jsonResponse(env, { ok: false, error: 'Unauthorized' }, 401);
      }
      let payload = {};
      try {
        payload = await request.json();
      } catch {
        return jsonResponse(env, { ok: false, error: 'Invalid JSON body' }, 400);
      }
      const vid = sanitizeVisitorId(payload.visitor || auth.visitorId || 'public');
      const resolved = resolveStyleSelection(payload.style, payload.prompt, env.DEFAULT_STYLE || 'anime_ghibli');
      await kvPutJson(
        env,
        `style:${vid}`,
        { style: resolved.id, prompt: payload.style === 'custom' ? String(payload.prompt || '').slice(0, 300) : '' },
        86400 * 30,
        memoryStyles
      );
      return jsonResponse(env, { ok: true, visitor: vid, style: resolved.id, label: resolved.label });
    }

    if (request.method === 'POST' && path === '/config') {
      if (!isAdminAuthorized(request, env)) {
        return jsonResponse(env, { ok: false, error: 'Forbidden' }, 403);
      }
      let payload = {};
      try {
        payload = await request.json();
      } catch {
        return jsonResponse(env, { ok: false, error: 'Invalid JSON' }, 400);
      }
      if (payload.clearCooldowns) {
        memoryCooldowns.clear();
        for (const m of CF_IMAGE_MODELS) {
          if (env.LOCKET_KV) {
            try { await env.LOCKET_KV.delete(`cd:cf-binding:${m.id}`); } catch {}
          }
        }
      }
      return jsonResponse(env, { ok: true, cleared: Boolean(payload.clearCooldowns) });
    }

    if (request.method === 'POST' && path === '/process') {
      const startedAt = Date.now();
      const auth = await authorizeRequest(request, env);
      if (!auth.ok) {
        return jsonResponse(env, { ok: false, error: 'Unauthorized' }, 401);
      }

      const rawBuf = await request.arrayBuffer();
      const bytes = new Uint8Array(rawBuf);
      if (bytes.length === 0 || bytes.length > MAX_IMAGE_BYTES) {
        return jsonResponse(env, { ok: false, error: 'Invalid image size' }, 400);
      }
      const mime = detectImageMime(bytes);
      if (!mime) {
        return jsonResponse(env, { ok: false, error: 'Unsupported image magic bytes' }, 415);
      }

      const savedStyle = await kvGetJson(env, `style:${auth.visitorId}`, memoryStyles);
      const reqStyle = url.searchParams.get('style') || request.headers.get('X-AI-Style') || savedStyle?.style;
      const reqPrompt = url.searchParams.get('prompt') || request.headers.get('X-AI-Prompt') || savedStyle?.prompt;
      const selectedStyle = resolveStyleSelection(reqStyle, reqPrompt, env.DEFAULT_STYLE || 'anime_ghibli');

      if (selectedStyle.id === 'off') {
        return new Response(null, {
          status: 204,
          headers: {
            ...corsHeaders(env),
            'X-AI-Bypass': 'off',
          },
        });
      }

      const quota = await checkAndIncrementQuota(env, auth.actor);
      if (!quota.allowed) {
        return jsonResponse(
          env,
          { ok: false, fallback: true, error: quota.reason },
          429,
          { 'X-AI-Fallback': 'original' }
        );
      }

      const isFastMode = (url.searchParams.get('fast') === '1') || (request.headers.get('X-AI-Fast') === '1');
      const totalBudgetMs = isFastMode ? 15000 : 22000;
      const execOpts = {
        fast: isFastMode,
        width: isFastMode ? 512 : 768,
        height: isFastMode ? 680 : 1024,
        steps: 4,
        timeoutMs: isFastMode ? 9500 : 14000,
      };

      const chain = buildProviderChain(env);
      const failures = [];
      for (const node of chain) {
        const elapsed = Date.now() - startedAt;
        const remainingBudget = totalBudgetMs - elapsed;
        if (remainingBudget < 2500) {
          failures.push({ id: node.id, skipped: 'budget-exhausted' });
          break;
        }
        if (isFastMode && node.heavy && elapsed > 4000) {
          failures.push({ id: node.id, skipped: 'fast-skip-heavy' });
          continue;
        }
        if (await isInCooldown(env, node.id)) {
          failures.push({ id: node.id, skipped: 'cooldown' });
          continue;
        }
        try {
          const perNodeOpts = {
            ...execOpts,
            timeoutMs: Math.min(execOpts.timeoutMs, remainingBudget - 500),
          };
          const result = await node.execute(bytes, mime, selectedStyle.prompt, request.url, perNodeOpts);
          if (result && result.bytes && result.mime) {
            return new Response(result.bytes, {
              status: 200,
              headers: {
                ...corsHeaders(env),
                'Content-Type': result.mime,
                'Cache-Control': 'no-store',
                'X-AI-Provider': node.provider,
                'X-AI-Model': node.model,
                'X-AI-Style': selectedStyle.id,
                'X-AI-Latency-Ms': String(Date.now() - startedAt),
                'X-AI-Quota-Remaining': String(quota.remainingToday),
              },
            });
          }
          failures.push({ id: node.id, error: 'empty-output' });
        } catch (err) {
          const msg = err?.message || 'provider-error';
          const status = err?.status || 500;
          if (isQuotaOrRateError(status, msg)) {
            await markCooldown(env, node.id, msg, true);
          } else {
            await markCooldown(env, node.id, msg, false);
          }
          failures.push({ id: node.id, error: msg.slice(0, 120) });
        }
      }

      return jsonResponse(
        env,
        {
          ok: false,
          fallback: true,
          error: 'Tất cả model AI miễn phí hiện đang quá tải hoặc hết quota.',
          attempts: failures,
        },
        503,
        { 'X-AI-Fallback': 'original' }
      );
    }

    return jsonResponse(env, { ok: false, error: 'Not found' }, 404);
  },
};
