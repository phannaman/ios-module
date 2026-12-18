/**
 * =============================================================================
 *   Locket AI - TÙY CHỌN (mặc định TẮT)
 *   - Không gửi ảnh hoặc dữ liệu người dùng tới server bên thứ ba khi chưa cấu hình.
 *   - Nếu bạn có server AI riêng do mình kiểm soát, điền URL HTTPS vào AI_SERVER_URL.
 *   - Không dùng server công cộng không rõ nguồn gốc: ảnh Locket là dữ liệu riêng tư.
 *   - Không gửi kèm cookie/Authorization; chỉ nhận ảnh nhị phân thuần image/jpeg|png|webp.
 *   - Nếu server lỗi/timeout, ảnh gốc được giữ nguyên ($done({})).
 * =============================================================================
 */

const AI_SERVER_URL = ''; // Ví dụ: 'https://api.ten-mien-cua-ban.com/ai-filter'

(function () {
  if (typeof $request === 'undefined' || !$request || !$request.body || !AI_SERVER_URL) {
    $done({});
    return;
  }

  const target = String(AI_SERVER_URL);
  if (!/^https:\/\//i.test(target)) {
    $done({});
    return;
  }

  const headers = $request.headers || {};
  const contentType = String(headers['Content-Type'] || headers['content-type'] || '').toLowerCase();
  if (!/^image\/(jpeg|jpg|png|webp)$/.test(contentType)) {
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
    if (!error && response && response.status === 200 && data) {
      $done({ body: data });
    } else {
      $done({});
    }
  });
})();
