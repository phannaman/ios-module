/**
 * =============================================================================
 *   LOCKET GOLD VIP - REVENUECAT SUBSCRIPTION MODIFIER
 *   Tác giả gốc: HexDen (Văn Nguyên)
 *   Bản tối ưu: chống lỗi JSON rỗng/hỏng, giữ nguyên hành vi với Locket & bỏ qua VSCO.
 * =============================================================================
 */

(function () {
  const req = (typeof $request !== 'undefined' && $request) ? $request : {};
  const headers = (req && req.headers) ? req.headers : {};
  const ua = String(headers['User-Agent'] || headers['user-agent'] || '');
  if (ua.toLowerCase().includes('vsco')) {
    $done({});
    return;
  }

  const resp = (typeof $response !== 'undefined' && $response) ? $response : null;
  if (!resp || typeof resp.body !== 'string' || !resp.body.trim()) {
    $done({});
    return;
  }
  const respStatus = typeof resp.status === 'number' ? resp.status : (typeof resp.statusCode === 'number' ? resp.statusCode : 200);
  if (respStatus >= 500) {
    $done({});
    return;
  }

  let obj;
  try {
    obj = JSON.parse(resp.body);
  } catch (e) {
    $done({});
    return;
  }
  if (!obj || typeof obj !== 'object' || Array.isArray(obj)) {
    $done({});
    return;
  }

  const nowDate = new Date();
  const purchaseDate = '2024-05-18T08:30:00Z';
  const expiresDate = '2099-12-31T23:59:59Z';
  obj.request_date = nowDate.toISOString().replace(/\.\d{3}Z$/, 'Z');
  obj.request_date_ms = nowDate.getTime();

  const subInfo = {
    'auto_resume_date': null,
    'display_name': 'locket_1600_1y',
    'is_sandbox': false,
    'ownership_type': 'PURCHASED',
    'billing_issues_detected_at': null,
    'management_url': 'https://apps.apple.com/account/subscriptions',
    'period_type': 'normal',
    'price': {
      'amount': 399000,
      'currency': 'VND'
    },
    'expires_date': expiresDate,
    'grace_period_expires_date': null,
    'refunded_at': null,
    'unsubscribe_detected_at': null,
    'original_purchase_date': purchaseDate,
    'purchase_date': purchaseDate,
    'store': 'app_store',
    'store_transaction_id': '2000001108724193'
  };

  const entitlementInfo = {
    'grace_period_expires_date': null,
    'purchase_date': purchaseDate,
    'original_purchase_date': purchaseDate,
    'product_identifier': 'locket_1600_1y',
    'expires_date': expiresDate,
    'ownership_type': 'PURCHASED',
    'store': 'app_store'
  };

  if (!obj.subscriber || typeof obj.subscriber !== 'object' || Array.isArray(obj.subscriber)) {
    obj.subscriber = {};
  }
  const sub = obj.subscriber;

  obj.Attention = 'Locket Gold VIP - Kích hoạt thành công';
  if (!sub.original_app_user_id) {
    sub.original_app_user_id = sub.app_user_id || '';
  }
  obj.subscriber.first_seen = sub.first_seen || purchaseDate;
  obj.subscriber.original_purchase_date = sub.original_purchase_date || purchaseDate;
  obj.subscriber.management_url = 'https://apps.apple.com/account/subscriptions';
  if (!sub.subscriptions || typeof sub.subscriptions !== 'object' || Array.isArray(sub.subscriptions)) {
    sub.subscriptions = {};
  }
  if (!sub.entitlements || typeof sub.entitlements !== 'object' || Array.isArray(sub.entitlements)) {
    sub.entitlements = {};
  }

  // Mở khóa toàn bộ các mã gói sản phẩm của Locket
  const products = [
    'locket_1600_1y',
    'locket_399_1m_only',
    'locket_gold_yearly',
    'locket_gold_monthly',
    'locket_gold',
    'locket_3600_1y',
    'locket_4900_1m',
    'gold_yearly',
    'gold_monthly',
    'locket_ai_yearly',
    'locket_ai_monthly'
  ];
  products.forEach(function (p) {
    sub.subscriptions[p] = subInfo;
  });

  // Mở khóa toàn bộ Entitlements để không bị dính Paywall "Mở khóa bằng Locket Gold"
  const entitlements = [
    'Gold', 'gold', 'Locket Gold', 'locket_gold',
    'pro', 'Pro', 'vip', 'VIP', 'premium', 'Premium',
    'camera_filter', 'camera_filters', 'camera_theme', 'camera_themes',
    'app_icon', 'app_icons', 'app_icon_picker', 'profile_badge',
    'custom_widget_frames', 'widget_frames', 'camera_roll', 'longer_video',
    'locket_views', 'remove_ads', 'streak_recovery',
    'Holiday', 'holidays', 'holiday_filters', 'camera_filters_holiday',
    'easter', 'christmas', 'filters', 'all', 'custom_filters', 'camera_effects',
    // Mở khóa bộ lọc AI & xem ảnh mờ / paywall AI moments
    'ai', 'AI', 'ai_filters', 'ai_filter', 'ai_moments', 'ai_moment',
    'ai_camera', 'ai_camera_filter', 'ai_styles', 'ai_style',
    'ai_generation', 'ai_generations', 'locket_ai', 'locket_ai_generation',
    'locket_ai_filters', 'unlimited_ai', 'unlimited_generations',
    'unblur', 'unblur_photos', 'unblur_moments',
    'view_gold_photos', 'view_ai_photos', 'view_exclusive_moments',
    'exclusive_moments', 'exclusive_filters', 'photo_styles',
    'lens', 'lenses', 'gold_moments', 'gold_filters', 'show_gold_photos'
  ];
  entitlements.forEach(function (e) {
    sub.entitlements[e] = entitlementInfo;
  });

  $done({ body: JSON.stringify(obj) });
})();
