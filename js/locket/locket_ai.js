/**
 * =============================================================================
 *   Locket AI - TÙY CHỌN (mặc định TẮT)
 *   - Không gửi ảnh hoặc dữ liệu người dùng tới server bên thứ ba khi chưa cấu hình.
 *   - Nếu bạn có server AI riêng do mình kiểm soát, điền URL HTTPS vào AI_SERVER_URL.
 *   - Không dùng server công cộng không rõ nguồn gốc: ảnh Locket là dữ liệu riêng tư.
 *   - Không gửi kèm cookie/Authorization; chỉ nhận ảnh nhị phân thuần image/jpeg|png|webp.
 *   - Nếu server lỗi/timeout hoặc response không hợp lệ, ảnh gốc được giữ nguyên ($done({})).
 * =============================================================================
 */

const AI_SERVER_URL = ''; // Ví dụ: 'https://api.ten-mien-cua-ban.com/ai-filter'
const PROBE_LOCKET_UPLOAD = true; // Tạm bật ở Pha 1 để đo URL/headers upload ảnh Locket 2.78.0 (không log token)

(function () {
  if (PROBE_LOCKET_UPLOAD && typeof $request !== 'undefined' && $request) {
    try {
      const reqUrl = String($request.url || '');
      const h = $request.headers || {};
      const ua = String(h['User-Agent'] || h['user-agent'] || '');
      if (/locket-img|locketcamera\.com/i.test(reqUrl) || /locket/i.test(ua)) {
        const ct = String(h['Content-Type'] || h['content-type'] || '');
        const cl = String(h['Content-Length'] || h['content-length'] || '');
        const uct = String(h['X-Upload-Content-Type'] || h['x-upload-content-type'] || '');
        const ucl = String(h['X-Upload-Content-Length'] || h['x-upload-content-length'] || '');
        const gcmd = String(h['X-Goog-Upload-Command'] || h['x-goog-upload-command'] || '');
        console.log('[LOCKET_UPLOAD_PROBE] ' + ($request.method || 'GET') + ' ' + reqUrl + ' ct=' + ct + ' cl=' + cl + ' uct=' + uct + ' ucl=' + ucl + ' gcmd=' + gcmd + ' ua=' + ua);
      }
    } catch (e) {}
  }

  if (typeof $request === 'undefined' || !$request || !$request.body || !AI_SERVER_URL) {
    $done({});
    return;
  }

  const target = String(AI_SERVER_URL).trim();
  if (!/^https:\/\//i.test(target)) {
    console.log('[locket_ai] Bỏ qua vì AI_SERVER_URL không phải HTTPS.');
    $done({});
    return;
  }

  const headers = $request.headers || {};
  const contentType = String(headers['Content-Type'] || headers['content-type'] || '').split(';')[0].trim().toLowerCase();
  if (!/^image\/(jpeg|jpg|png|webp)$/.test(contentType)) {
    $done({});
    return;
  }

  const bodyLen = typeof $request.body.byteLength === 'number'
    ? $request.body.byteLength
    : ($request.body.length || 0);
  if (bodyLen <= 0 || bodyLen > 15 * 1024 * 1024) {
    $done({});
    return;
  }

  $httpClient.post({
    url: target,
    body: $request.body,
    headers: {
      'Content-Type': contentType
    },
    timeout: 20
  }, function (error, response, data) {
    if (error || !response) {
      console.log('[locket_ai] Lỗi kết nối AI server:', error || 'no response');
      $done({});
      return;
    }
    const status = typeof response.status === 'number' ? response.status : (response.statusCode || 0);
    const respHeaders = response.headers || {};
    const respCt = String(respHeaders['Content-Type'] || respHeaders['content-type'] || '').toLowerCase();
    const outLen = data ? (typeof data.byteLength === 'number' ? data.byteLength : (data.length || 0)) : 0;

    if (status === 200 && outLen > 0 && (!respCt || respCt.startsWith('image/'))) {
      $done({ body: data });
    } else {
      console.log('[locket_ai] Phản hồi AI server không hợp lệ (HTTP ' + status + '), giữ ảnh gốc.');
      $done({});
    }
  });
})();
