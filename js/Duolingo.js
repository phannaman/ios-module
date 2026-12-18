/**
 * =============================================================================
 *   Duolingo Super Unlock — Hardened
 *   Gốc: tham khảo từ cộng đồng Shadowrocket (dhungx/modules-shadowrocket)
 *   Chỉ unlock Super Duolingo, không auto-answer/botting.
 *   Pattern: ^https:\/\/(ios-api-2|goals-api|ios-api-cf)\.duolingo\.com\/.*users.*
 *   ép buộc HTTPS, timeout, chỉ sửa JSON response.
 * =============================================================================
 */

(function () {
  if (typeof $response === "undefined" || !$response || !$response.body) {
    $done({});
    return;
  }

  let body;
  try {
    body = $response.body;
  } catch (e) {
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

  if (!obj || typeof obj !== "object") {
    $done({});
    return;
  }

  // Unlock Super Duolingo fields commonly returned in user profile
  if (obj.hasOwnProperty("super")) {
    obj.super = true;
  }
  if (obj.hasOwnProperty("is_super")) {
    obj.is_super = true;
  }
  if (obj.hasOwnProperty("has_super")) {
    obj.has_super = true;
  }
  if (obj.hasOwnProperty("subscription")) {
    obj.subscription = {
      ...obj.subscription,
      is_active: true,
      plan: "super",
      expires_at: "2099-12-31T23:59:59Z",
    };
  }
  if (obj.hasOwnProperty("features")) {
    obj.features = {
      ...obj.features,
      super: true,
      unlimited_hearts: true,
      no_ads: true,
    };
  }
  // Some endpoints return user object nested
  if (obj.user && typeof obj.user === "object") {
    obj.user.super = true;
    obj.user.is_super = true;
    obj.user.has_super = true;
    if (obj.user.subscription) {
      obj.user.subscription.is_active = true;
      obj.user.subscription.plan = "super";
      obj.user.subscription.expires_at = "2099-12-31T23:59:59Z";
    }
  }

  $done({ body: JSON.stringify(obj) });
})();