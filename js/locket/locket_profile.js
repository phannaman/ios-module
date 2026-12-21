/**
 * =============================================================================
 *   Locket Gold - Profile / Badge / Moment Unlocker (Hardened & Scoped)
 *   1. Bật huy hiệu Locket Gold trên trang cá nhân (chỉ self/profile, không lây bạn bè)
 *   2. Mở khóa ảnh AI / Moment có bộ lọc Gold
 *   3. Gỡ thông báo "Bắt phải mở khóa gold để được xem ảnh"
 *   4. Chuyển ảnh bị làm mờ (blurred) sang ảnh gốc HD khi có URL gốc
 *   5. changeProfileInfo: giữ nguyên đổi tên/avatar thật đi qua server, chỉ mock 200
 *      khi payload thuần badge/gold.
 * =============================================================================
 */

(function () {
  const req = (typeof $request !== 'undefined' && $request) ? $request : {};
  const url = req.url ? String(req.url) : '';
  const hasResponse = (typeof $response !== 'undefined' && $response && typeof $response.body === 'string');
  const isRequest = !hasResponse;

  const BADGE_KEYS = new Set(['badge', 'badge_tier', 'is_gold', 'has_gold', 'show_badge', 'is_subscriber']);
  const PROFILE_EDIT_KEYS = new Set([
    'first_name', 'firstName', 'last_name', 'lastName',
    'username', 'user_name', 'bio', 'profile_picture_url', 'photo_url', 'avatar', 'phone_number'
  ]);

  function isSelfProfileEndpoint(targetUrl) {
    return /(getAccountInfo|fetchUser|getUser(?!ByUsername)|getProfile|changeProfileInfo|accountInfo|userProfile|updateProfile)/i.test(targetUrl);
  }

  function isFriendListEndpoint(targetUrl) {
    return /(fetchFriends|getFriends|friendSuggestions|blockedUsers|contacts|getUserByUsername)/i.test(targetUrl);
  }

  function looksLikeMomentObject(target) {
    return (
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
    );
  }

  function looksLikeSelfUserObject(target) {
    return (
      !Array.isArray(target) &&
      !looksLikeMomentObject(target) &&
      (
        'first_name' in target || 'last_name' in target ||
        'phone_number' in target || 'email' in target ||
        'username' in target || 'badge' in target
      )
    );
  }

  function injectBadge(target, seen) {
    if (!target || typeof target !== 'object') return;
    if (seen.has(target)) return;
    seen.add(target);

    if (looksLikeSelfUserObject(target)) {
      target.badge = 'locket_gold';
      target.badge_tier = 'gold';
      target.is_gold = true;
      target.show_badge = true;
      target.has_gold = true;
      target.is_subscriber = true;
    }

    for (const key in target) {
      if (Object.prototype.hasOwnProperty.call(target, key) && typeof target[key] === 'object' && target[key] !== null) {
        if (key === 'friends' || key === 'friend_list' || key === 'suggestions') continue;
        injectBadge(target[key], seen);
      }
    }
  }

  function unlockMoments(target, seen) {
    if (!target || typeof target !== 'object') return;
    if (seen.has(target)) return;
    seen.add(target);

    if (!Array.isArray(target) && looksLikeMomentObject(target)) {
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
        unlockMoments(target[key], seen);
      }
    }
  }

  function inspectChangeProfilePayload(parsed) {
    let hasBadgeIntent = false;
    let hasRealProfileEdit = false;
    const seen = new WeakSet();
    const stack = [parsed];

    while (stack.length) {
      const cur = stack.pop();
      if (!cur || typeof cur !== 'object' || seen.has(cur)) continue;
      seen.add(cur);

      if (Array.isArray(cur)) {
        for (let i = 0; i < cur.length; i++) {
          if (cur[i] && typeof cur[i] === 'object') stack.push(cur[i]);
        }
        continue;
      }

      for (const key of Object.keys(cur)) {
        const lower = key.toLowerCase();
        const val = cur[key];
        if (BADGE_KEYS.has(lower) || (typeof val === 'string' && val.toLowerCase() === 'locket_gold')) {
          hasBadgeIntent = true;
        } else if (PROFILE_EDIT_KEYS.has(key) || PROFILE_EDIT_KEYS.has(lower)) {
          hasRealProfileEdit = true;
        }
        if (val && typeof val === 'object') {
          stack.push(val);
        }
      }
    }

    return { hasBadgeIntent, hasRealProfileEdit };
  }

  if (isRequest) {
    if (url.includes('changeProfileInfo')) {
      const reqBody = (typeof req.body === 'string') ? req.body : '';
      if (reqBody) {
        let hasBadgeIntent = false;
        let hasRealProfileEdit = false;

        try {
          const parsed = JSON.parse(reqBody);
          const info = inspectChangeProfilePayload(parsed);
          hasBadgeIntent = info.hasBadgeIntent;
          hasRealProfileEdit = info.hasRealProfileEdit;
        } catch (e) {
          hasBadgeIntent = /(^|[^a-z])(badge|badge_tier|is_gold|has_gold|show_badge|locket_gold)([^a-z]|$)/i.test(reqBody);
          hasRealProfileEdit = /(first_name|last_name|username|profile_picture_url|photo_url|bio)/i.test(reqBody);
        }

        // Chỉ mock 200 nếu request thuần đổi badge/gold. Nếu user đổi tên/avatar thật -> cho đi qua lên server!
        if (hasBadgeIntent && !hasRealProfileEdit) {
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
    }
    $done({});
    return;
  }

  const respStatus = typeof $response.status === 'number'
    ? $response.status
    : (typeof $response.statusCode === 'number' ? $response.statusCode : 200);
  const rawBody = ($response && typeof $response.body === 'string') ? $response.body : '';

  if (/generateFilteredImage|generateFilter|holiday|photobooth/i.test(url)) {
    try {
      console.log('[GEN_FILTER_DBG] url=' + url + ' status=' + respStatus + ' body=' + rawBody.slice(0, 1800));
    } catch (e) {}
  }

  if (respStatus >= 400) {
    $done({});
    return;
  }

  const body = rawBody;
  if (!body || !body.trim()) {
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
  if (!obj || typeof obj !== 'object' || obj.error) {
    $done({});
    return;
  }

  const allowBadge = !isFriendListEndpoint(url) && (isSelfProfileEndpoint(url) || !url);
  if (allowBadge) {
    injectBadge(obj, new WeakSet());
    if (!Array.isArray(obj)) {
      const container = (obj.result && typeof obj.result === 'object' && !Array.isArray(obj.result))
        ? obj.result
        : ((obj.data && typeof obj.data === 'object' && !Array.isArray(obj.data)) ? obj.data : obj);
      if (container && typeof container === 'object' && !container.error) {
        container.badge = 'locket_gold';
        container.badge_tier = 'gold';
        container.is_gold = true;
        container.has_gold = true;
        container.is_subscriber = true;
        container.show_badge = true;
      }
    }
  }

  unlockMoments(obj, new WeakSet());

  $done({ body: JSON.stringify(obj) });
})();
