/**
 * =============================================================================
 *   Locket Gold - Profile / Badge / Moment Unlocker
 *   1. Bật huy hiệu Locket Gold trên trang cá nhân
 *   2. Mở khóa ảnh AI / Moment có bộ lọc Gold
 *   3. Gỡ thông báo "Bắt phải mở khóa gold để được xem ảnh"
 *   4. Chuyển ảnh bị làm mờ (blurred) sang ảnh gốc HD khi có URL gốc
 *   Lưu ý: request đổi tên/avatar (changeProfileInfo) được cho đi qua bình thường
 *   trừ khi body thực sự chứa badge/gold.
 * =============================================================================
 */

(function () {
  const url = (typeof $request !== 'undefined' && $request && $request.url) ? String($request.url) : '';
  const hasResponseBody = (typeof $response !== 'undefined' && $response && typeof $response.body === 'string');
  const isRequest = !hasResponseBody;

  function injectBadge(target) {
    if (!target || typeof target !== 'object') return;

    if (
      !Array.isArray(target) &&
      (
        'user' in target || 'profile' in target || 'data' in target ||
        'first_name' in target || 'phone_number' in target ||
        'username' in target || 'uid' in target || 'id' in target
      )
    ) {
      target.badge = 'locket_gold';
      target.badge_tier = 'gold';
      target.is_gold = true;
      target.show_badge = true;
      target.has_gold = true;
      target.is_subscriber = true;
    }

    for (const key in target) {
      if (Object.prototype.hasOwnProperty.call(target, key) && typeof target[key] === 'object' && target[key] !== null) {
        injectBadge(target[key]);
      }
    }
  }

  function unlockMoments(target) {
    if (!target || typeof target !== 'object') return;

    if (
      'requires_gold' in target ||
      'requires_subscription' in target ||
      'requires_purchase' in target ||
      'gold_only' in target ||
      'is_locked' in target ||
      'locked' in target ||
      'is_gold_moment' in target ||
      'is_ai_moment' in target ||
      'show_paywall' in target ||
      'can_view' in target ||
      'blurred_url' in target ||
      'blur_url' in target ||
      'ai_filter' in target ||
      'ai_style' in target ||
      'filter_id' in target
    ) {
      target.requires_gold = false;
      target.requires_subscription = false;
      target.requires_purchase = false;
      target.gold_only = false;
      target.is_locked = false;
      target.locked = false;
      target.can_view = true;
      target.unlocked = true;
      target.is_unlocked = true;
      target.show_paywall = false;
      target.is_gold_moment = false;
      target.is_blurred = false;
      target.allow_view = true;
      target.ai_locked = false;

      const clearUrl = target.original_url || target.original_image_url || target.full_url ||
        target.full_image_url || target.high_res_url || target.raw_url || target.source_url ||
        target.hd_url || target.image_url || target.photo_url || target.media_url;

      if (clearUrl) {
        const blurKeys = ['blurred_url', 'blur_url', 'preview_url', 'thumbnail_url', 'low_res_url', 'placeholder_url'];
        blurKeys.forEach(function (key) {
          if (typeof target[key] === 'string' && (key === 'blurred_url' || key === 'blur_url' || target[key].toLowerCase().includes('blur'))) {
            target[key] = clearUrl;
          }
        });
        if (typeof target.image_url === 'string' && target.image_url.toLowerCase().includes('blur')) {
          target.image_url = clearUrl;
        }
      }
    }

    for (const key in target) {
      if (Object.prototype.hasOwnProperty.call(target, key) && typeof target[key] === 'object' && target[key] !== null) {
        unlockMoments(target[key]);
      }
    }
  }

  if (isRequest) {
    // Chỉ giả lập phản hồi thành công khi request thực sự có trường badge/gold.
    // Không chặn các cập nhật tên/avatar bình thường (tránh false-positive với tên chứa chữ "gold").
    if (url.includes('changeProfileInfo')) {
      const reqBody = (typeof $request.body === 'string') ? $request.body : '';
      let wantsBadge = false;
      if (reqBody) {
        try {
          const parsed = JSON.parse(reqBody);
          const stack = [parsed];
          while (stack.length && !wantsBadge) {
            const cur = stack.pop();
            if (!cur || typeof cur !== 'object') continue;
            for (const key of Object.keys(cur)) {
              if (/^(badge|badge_tier|is_gold|has_gold|show_badge|is_subscriber)$/i.test(key)) {
                wantsBadge = true;
                break;
              }
              const val = cur[key];
              if (typeof val === 'string' && val.toLowerCase() === 'locket_gold') {
                wantsBadge = true;
                break;
              }
              if (val && typeof val === 'object') stack.push(val);
            }
          }
        } catch (e) {
          wantsBadge = /(^|[^a-z])(badge|badge_tier|is_gold|has_gold|show_badge|locket_gold)([^a-z]|$)/i.test(reqBody);
        }
      }
      if (wantsBadge) {
        $done({
          response: {
            status: 200,
            headers: {
              'Content-Type': 'application/json; charset=utf-8'
            },
            body: JSON.stringify({
              data: {
                badge: 'locket_gold',
                badge_tier: 'gold',
                is_gold: true,
                has_gold: true,
                success: true
              },
              result: {
                badge: 'locket_gold',
                badge_tier: 'gold',
                is_gold: true,
                has_gold: true,
                success: true
              }
            })
          }
        });
        return;
      }
    }
    $done({});
    return;
  }

  const body = ($response && typeof $response.body === 'string') ? $response.body : '';
  if (!body) {
    $done({});
    return;
  }

  let obj;
  try {
    obj = JSON.parse(body);
  } catch (e) {
    $done({});
    return;
  }
  if (!obj || typeof obj !== 'object') {
    $done({});
    return;
  }

  injectBadge(obj);
  unlockMoments(obj);

  if (!Array.isArray(obj)) {
    obj.badge = 'locket_gold';
    obj.badge_tier = 'gold';
    obj.is_gold = true;
    obj.has_gold = true;
    obj.is_subscriber = true;
    obj.show_badge = true;
  }

  $done({ body: JSON.stringify(obj) });
})();
