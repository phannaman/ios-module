/**
 * =============================================================================
 *   Locket AI & Photobooth - TÙY CHỌN (mặc định TẮT khi chưa cấu hình URL / scrub)
 *   - Hoạt động với Firebase Storage resumable upload của Locket 2.78+ (GTMSUF/1).
 *   - Hỗ trợ xóa EXIF/GPS JPEG thuần byte (`scrub=1`) ngay trên máy khi upload.
 *   - Không gửi ảnh hoặc token ra ngoài khi chưa cấu hình `url` qua `$argument`
 *     hoặc `DEFAULT_AI_SERVER_URL`.
 *   - Không bao giờ gửi kèm cookie/Authorization Firebase của người dùng tới Worker.
 *   - Nếu server AI lỗi, timeout, hết quota (429/503), hoặc `style=off` (204),
 *     ảnh gốc được giữ nguyên ($done({})), không làm gián đoạn gửi ảnh Locket.
 * =============================================================================
 */

const DEFAULT_AI_SERVER_URL = '';
const MAX_UPLOAD_BYTES = 8 * 1024 * 1024;
const SEEN_UPLOADS_STORE_KEY = 'locket_ai_recent_uploads_v1';
const SEEN_UPLOAD_TTL_MS = 90 * 1000;

function extractUploadId(reqUrl) {
  const m = String(reqUrl || '').match(/[?&]upload_id=([^&#]+)/i);
  return m ? m[1] : '';
}

function readSeenUploads() {
  try {
    if (typeof $persistentStore !== 'undefined' && $persistentStore && typeof $persistentStore.read === 'function') {
      const raw = $persistentStore.read(SEEN_UPLOADS_STORE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
      }
    }
  } catch (e) {}
  return {};
}

function wasUploadRecentlyProcessed(uploadId) {
  if (!uploadId) return false;
  const map = readSeenUploads();
  const ts = Number(map[uploadId] || 0);
  return ts > 0 && (Date.now() - ts) < SEEN_UPLOAD_TTL_MS;
}

function markUploadProcessed(uploadId) {
  if (!uploadId) return;
  try {
    if (typeof $persistentStore === 'undefined' || !$persistentStore || typeof $persistentStore.write !== 'function') return;
    const now = Date.now();
    const map = readSeenUploads();
    const next = {};
    const keys = Object.keys(map);
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i];
      if ((now - Number(map[k] || 0)) < SEEN_UPLOAD_TTL_MS) {
        next[k] = map[k];
      }
    }
    next[uploadId] = now;
    const keepKeys = Object.keys(next);
    if (keepKeys.length > 12) {
      keepKeys.sort((a, b) => Number(next[a]) - Number(next[b]));
      for (let i = 0; i < keepKeys.length - 12; i++) {
        delete next[keepKeys[i]];
      }
    }
    $persistentStore.write(JSON.stringify(next), SEEN_UPLOADS_STORE_KEY);
  } catch (e) {}
}

function parseArgument(rawArg) {
  const out = {};
  if (!rawArg) return out;
  if (typeof rawArg === 'object') {
    for (const k of Object.keys(rawArg)) {
      out[k] = String(rawArg[k] ?? '').trim();
    }
    return out;
  }
  const str = String(rawArg).trim();
  if (!str) return out;
  if (str.startsWith('{') && str.endsWith('}')) {
    try {
      const parsed = JSON.parse(str);
      if (parsed && typeof parsed === 'object') {
        for (const k of Object.keys(parsed)) {
          out[k] = String(parsed[k] ?? '').trim();
        }
        return out;
      }
    } catch (e) {}
  }
  for (const part of str.split('&')) {
    if (!part) continue;
    const eqIdx = part.indexOf('=');
    if (eqIdx === -1) continue;
    const key = decodeURIComponent(part.slice(0, eqIdx)).trim();
    const val = decodeURIComponent(part.slice(eqIdx + 1)).trim();
    if (key) out[key] = val;
  }
  return out;
}

function getHeader(headers, name) {
  if (!headers) return '';
  const target = name.toLowerCase();
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === target) {
      return String(headers[key] ?? '');
    }
  }
  return '';
}

function toFullBytes(body) {
  if (!body || typeof Uint8Array === 'undefined') return null;
  if (body instanceof Uint8Array) return body;
  if (typeof ArrayBuffer !== 'undefined' && body instanceof ArrayBuffer) {
    return new Uint8Array(body);
  }
  if (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView && ArrayBuffer.isView(body)) {
    return new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
  }
  return null;
}

function toByteView(body) {
  const full = toFullBytes(body);
  if (full) return full;
  if (typeof body === 'string') {
    const len = Math.min(body.length, 32);
    const view = new Array(len);
    for (let i = 0; i < len; i++) {
      view[i] = body.charCodeAt(i) & 0xff;
    }
    return view;
  }
  return null;
}

function detectImageMime(body) {
  const bytes = toByteView(body);
  if (!bytes || bytes.length < 12) return null;
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) {
    return 'image/jpeg';
  }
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

function extractExifOrientation(segBytes) {
  // segBytes starts with payload after length: "Exif\0\0" + TIFF header
  if (!segBytes || segBytes.length < 16) return 1;
  if (
    segBytes[0] !== 0x45 || segBytes[1] !== 0x78 ||
    segBytes[2] !== 0x69 || segBytes[3] !== 0x66 ||
    segBytes[4] !== 0x00 || segBytes[5] !== 0x00
  ) {
    return 1;
  }
  const tiff = 6;
  const le = segBytes[tiff] === 0x49 && segBytes[tiff + 1] === 0x49;
  const be = segBytes[tiff] === 0x4d && segBytes[tiff + 1] === 0x4d;
  if (!le && !be) return 1;

  const u16 = (off) => le ? (segBytes[off] | (segBytes[off + 1] << 8)) : ((segBytes[off] << 8) | segBytes[off + 1]);
  const u32 = (off) => le
    ? (segBytes[off] | (segBytes[off + 1] << 8) | (segBytes[off + 2] << 16) | (segBytes[off + 3] << 24)) >>> 0
    : (((segBytes[off] << 24) | (segBytes[off + 1] << 16) | (segBytes[off + 2] << 8) | segBytes[off + 3]) >>> 0);

  if (u16(tiff + 2) !== 42) return 1;
  const ifd0Off = tiff + u32(tiff + 4);
  if (ifd0Off + 2 > segBytes.length) return 1;
  const count = u16(ifd0Off);
  for (let i = 0; i < count; i++) {
    const ent = ifd0Off + 2 + i * 12;
    if (ent + 12 > segBytes.length) break;
    if (u16(ent) === 0x0112 && u16(ent + 2) === 3) {
      const val = u16(ent + 8);
      return (val >= 1 && val <= 8) ? val : 1;
    }
  }
  return 1;
}

function buildMinimalOrientationApp1(orientation) {
  if (!(orientation >= 2 && orientation <= 8)) return null;
  // 36-byte APP1 (segLen=0x0022=34): FF E1 00 22 "Exif\0\0" "MM" 00 2A 00 00 00 08 [00 01] [tag 0112] [next 00000000]
  return new Uint8Array([
    0xff, 0xe1, 0x00, 0x22,
    0x45, 0x78, 0x69, 0x66, 0x00, 0x00,
    0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08,
    0x00, 0x01,
    0x01, 0x12, 0x00, 0x03, 0x00, 0x00, 0x00, 0x01, 0x00, orientation & 0xff, 0x00, 0x00,
    0x00, 0x00, 0x00, 0x00,
  ]);
}

function scrubJpegExif(body) {
  const bytes = toFullBytes(body);
  if (!bytes || bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) {
    return { changed: false, bytes: null };
  }
  const chunks = [bytes.subarray(0, 2)];
  let pos = 2;
  let orientation = 1;
  let strippedAny = false;
  let sawSosOrEoi = false;

  while (pos < bytes.length) {
    if (bytes[pos] !== 0xff) {
      return { changed: false, bytes: null };
    }
    while (pos < bytes.length && bytes[pos] === 0xff) {
      pos++;
    }
    if (pos >= bytes.length) {
      return { changed: false, bytes: null };
    }
    const marker = bytes[pos++];

    if (marker === 0xd9) {
      const minApp1 = buildMinimalOrientationApp1(orientation);
      if (minApp1) {
        chunks.push(minApp1);
        orientation = 1;
      }
      chunks.push(new Uint8Array([0xff, 0xd9]));
      sawSosOrEoi = true;
      break;
    }

    if (marker === 0xda) {
      const minApp1 = buildMinimalOrientationApp1(orientation);
      if (minApp1) {
        chunks.push(minApp1);
        orientation = 1;
      }
      chunks.push(new Uint8Array([0xff, 0xda]));
      chunks.push(bytes.subarray(pos));
      sawSosOrEoi = true;
      break;
    }

    if ((marker >= 0xd0 && marker <= 0xd7) || marker === 0x01 || marker === 0x00) {
      chunks.push(new Uint8Array([0xff, marker]));
      continue;
    }

    if (pos + 2 > bytes.length) {
      return { changed: false, bytes: null };
    }
    const segLen = (bytes[pos] << 8) | bytes[pos + 1];
    if (segLen < 2 || pos + segLen > bytes.length) {
      return { changed: false, bytes: null };
    }

    const isMetadata = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    if (isMetadata) {
      if (marker === 0xe1 && orientation === 1) {
        orientation = extractExifOrientation(bytes.subarray(pos + 2, pos + segLen));
      }
      strippedAny = true;
    } else {
      chunks.push(new Uint8Array([0xff, marker]));
      chunks.push(bytes.subarray(pos, pos + segLen));
    }
    pos += segLen;
  }

  if (!sawSosOrEoi || !strippedAny) {
    return { changed: false, bytes: null };
  }

  let total = 0;
  for (let i = 0; i < chunks.length; i++) {
    total += chunks[i].length;
  }
  const out = new Uint8Array(total);
  let offset = 0;
  for (let i = 0; i < chunks.length; i++) {
    out.set(chunks[i], offset);
    offset += chunks[i].length;
  }
  return { changed: true, bytes: out };
}

function buildUpdatedHeaders(origHeaders, newByteLength) {
  const next = {};
  if (origHeaders) {
    for (const key of Object.keys(origHeaders)) {
      const lower = key.toLowerCase();
      if (
        lower === 'content-length' ||
        lower === 'x-goog-upload-content-length' ||
        lower === 'x-upload-content-length'
      ) {
        continue;
      }
      next[key] = origHeaders[key];
    }
  }
  if (typeof newByteLength === 'number' && newByteLength > 0) {
    next['Content-Length'] = String(newByteLength);
  }
  return next;
}

(function () {
  if (typeof $request === 'undefined' || !$request || !$request.body) {
    $done({});
    return;
  }

  const args = parseArgument(typeof $argument !== 'undefined' ? $argument : '');
  const rawTarget = args.url || args.server || DEFAULT_AI_SERVER_URL;
  const target = String(rawTarget || '').trim();
  const hasWorkerTarget = Boolean(target && /^https:\/\//i.test(target));
  const scrubEnabled = args.scrub === '1' || args.scrub === 'true';

  if (!hasWorkerTarget && !scrubEnabled) {
    $done({});
    return;
  }

  const reqUrl = String($request.url || '');
  const method = String($request.method || 'POST').toUpperCase();
  if (method !== 'PUT' && method !== 'POST') {
    $done({});
    return;
  }

  const headers = $request.headers || {};
  const contentType = getHeader(headers, 'Content-Type').split(';')[0].trim().toLowerCase();
  if (contentType.startsWith('video/') || /\.(mp4|mov|m4v)(\?|$)/i.test(reqUrl)) {
    $done({});
    return;
  }

  const uploadCmd = getHeader(headers, 'X-Goog-Upload-Command').trim().toLowerCase();

  // Nếu là Firebase Storage của Google, chỉ xử lý đúng bucket ảnh Locket khi đang finalize PUT
  if (/firebasestorage\.googleapis\.com/i.test(reqUrl)) {
    if (!/\/v0\/b\/(?:locket-img|locket-filters)\/o\//i.test(reqUrl)) {
      $done({});
      return;
    }
    if (uploadCmd === 'start' || contentType === 'application/json') {
      $done({});
      return;
    }
    if (uploadCmd && uploadCmd.indexOf('finalize') === -1) {
      $done({});
      return;
    }
  }

  const bodyLen = typeof $request.body.byteLength === 'number'
    ? $request.body.byteLength
    : ($request.body.length || 0);
  if (bodyLen <= 12 || bodyLen > MAX_UPLOAD_BYTES) {
    $done({});
    return;
  }

  // Kiểm tra magic bytes (hỗ trợ cả application/octet-stream từ Firebase GTMSUF/1)
  const detectedMime = detectImageMime($request.body);
  const sendMime = detectedMime || (/^image\/(jpeg|jpg|png|webp)$/.test(contentType) ? contentType : null);
  if (!sendMime) {
    $done({});
    return;
  }

  function finishWithOptionalScrub() {
    if (scrubEnabled && sendMime === 'image/jpeg') {
      const scrubbed = scrubJpegExif($request.body);
      if (scrubbed.changed && scrubbed.bytes) {
        $done({
          body: scrubbed.bytes,
          headers: buildUpdatedHeaders(headers, scrubbed.bytes.byteLength),
        });
        return;
      }
    }
    $done({});
  }

  const style = String(args.style || '').trim().toLowerCase();
  const uploadId = extractUploadId(reqUrl);
  const isRetryUpload = wasUploadRecentlyProcessed(uploadId);
  const aiOff = !hasWorkerTarget || style === 'off' || style === 'none' || style === 'original' || isRetryUpload;

  if (aiOff) {
    finishWithOptionalScrub();
    return;
  }

  // Đánh dấu upload_id trước khi gọi AI để nếu iOS NSURLSession retry giữa chừng không bị lặp 5 phút
  if (uploadId) {
    markUploadProcessed(uploadId);
  }

  const reqHeaders = {
    'Content-Type': sendMime,
    'X-AI-Fast': '1',
  };
  if (args.token) {
    if (args.token.split('.').length === 3) {
      reqHeaders['X-Visitor-Token'] = args.token;
    } else {
      reqHeaders['X-AI-Token'] = args.token;
    }
  }
  if (args.visitor) {
    reqHeaders['X-Visitor-Id'] = args.visitor;
  }
  if (style) {
    reqHeaders['X-AI-Style'] = style;
  }
  if (args.prompt) {
    reqHeaders['X-AI-Prompt'] = args.prompt;
  }

  let postUrl = target;
  if (style) {
    postUrl += (postUrl.indexOf('?') === -1 ? '?' : '&') + 'style=' + encodeURIComponent(style);
  }
  if (postUrl.indexOf('fast=') === -1) {
    postUrl += (postUrl.indexOf('?') === -1 ? '?' : '&') + 'fast=1';
  }

  $httpClient.post({
    url: postUrl,
    body: $request.body,
    headers: reqHeaders,
    'binary-mode': true,
    timeout: 17,
  }, function (error, response, data) {
    if (!error && response) {
      const status = typeof response.status === 'number' ? response.status : (response.statusCode || 0);
      const outLen = data ? (typeof data.byteLength === 'number' ? data.byteLength : (data.length || 0)) : 0;
      const respCt = getHeader(response.headers || {}, 'Content-Type').split(';')[0].trim().toLowerCase();
      const outMime = data ? detectImageMime(data) : null;
      if (status === 200 && outLen > 64 && (!respCt || respCt.startsWith('image/')) && outMime) {
        $done({
          body: data,
          headers: buildUpdatedHeaders(headers, outLen),
        });
        return;
      }
    }
    finishWithOptionalScrub();
  });
})();
