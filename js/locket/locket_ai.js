/**
 * =============================================================================
 *   Locket AI & Photobooth - TÙY CHỌN (mặc định TẮT khi chưa cấu hình URL)
 *   - Hoạt động với Firebase Storage resumable upload của Locket 2.78+ (GTMSUF/1).
 *   - Không gửi ảnh hoặc token ra ngoài khi chưa cấu hình `url` qua `$argument`
 *     hoặc `DEFAULT_AI_SERVER_URL`.
 *   - Không bao giờ gửi kèm cookie/Authorization Firebase của người dùng tới Worker.
 *   - Nếu server AI lỗi, timeout, hết quota (429/503), hoặc `style=off` (204),
 *     ảnh gốc được giữ nguyên ($done({})), không làm gián đoạn gửi ảnh Locket.
 * =============================================================================
 */

const DEFAULT_AI_SERVER_URL = '';
const MAX_UPLOAD_BYTES = 10 * 1024 * 1024;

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

function toByteView(body) {
  if (!body) return null;
  if (typeof Uint8Array !== 'undefined' && body instanceof Uint8Array) {
    return body;
  }
  if (typeof ArrayBuffer !== 'undefined' && body instanceof ArrayBuffer) {
    return new Uint8Array(body);
  }
  if (typeof ArrayBuffer !== 'undefined' && ArrayBuffer.isView && ArrayBuffer.isView(body)) {
    return new Uint8Array(body.buffer, body.byteOffset, body.byteLength);
  }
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
  if (!target || !/^https:\/\//i.test(target)) {
    $done({});
    return;
  }

  const style = String(args.style || '').trim().toLowerCase();
  if (style === 'off' || style === 'none' || style === 'original') {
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

  if (contentType.startsWith('video/') || /\.(mp4|mov|m4v)(\?|$)/i.test(reqUrl)) {
    $done({});
    return;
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

  const reqHeaders = {
    'Content-Type': sendMime,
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
    const sep = postUrl.indexOf('?') === -1 ? '?' : '&';
    postUrl += sep + 'style=' + encodeURIComponent(style);
  }

  $httpClient.post({
    url: postUrl,
    body: $request.body,
    headers: reqHeaders,
    'binary-mode': true,
    timeout: 25,
  }, function (error, response, data) {
    if (error || !response) {
      $done({});
      return;
    }
    const status = typeof response.status === 'number' ? response.status : (response.statusCode || 0);
    if (status !== 200 || !data) {
      $done({});
      return;
    }
    const outLen = typeof data.byteLength === 'number' ? data.byteLength : (data.length || 0);
    const respCt = getHeader(response.headers || {}, 'Content-Type').split(';')[0].trim().toLowerCase();
    const outMime = detectImageMime(data);
    if (outLen > 64 && (!respCt || respCt.startsWith('image/')) && outMime) {
      $done({
        body: data,
        headers: buildUpdatedHeaders(headers, outLen),
      });
      return;
    }
    $done({});
  });
})();
