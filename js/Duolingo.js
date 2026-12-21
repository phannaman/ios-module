/**
 * =============================================================================
 *   Duolingo Super Unlock — Hardened
 *   - Chỉ unlock Super Duolingo, giữ nguyên mọi field khác của response.
 *   - Bảo vệ hasOwnProperty.call + guard object/null trước spread.
 * =============================================================================
 */

(function () {
  if (typeof $response === "undefined" || !$response || typeof $response.body !== "string" || !$response.body.trim()) {
    $done({});
    return;
  }

  let obj;
  try {
    obj = JSON.parse($response.body);
  } catch (e) {
    $done({});
    return;
  }

  if (!obj || typeof obj !== "object" || Array.isArray(obj)) {
    $done({});
    return;
  }

  const hasOwn = Object.prototype.hasOwnProperty;

  if (hasOwn.call(obj, "super")) obj.super = true;
  if (hasOwn.call(obj, "is_super")) obj.is_super = true;
  if (hasOwn.call(obj, "has_super")) obj.has_super = true;

  if (hasOwn.call(obj, "subscription")) {
    const baseSub = (obj.subscription && typeof obj.subscription === "object" && !Array.isArray(obj.subscription))
      ? obj.subscription
      : {};
    obj.subscription = Object.assign({}, baseSub, {
      is_active: true,
      plan: "super",
      expires_at: "2099-12-31T23:59:59Z"
    });
  }

  if (hasOwn.call(obj, "features")) {
    const baseFeat = (obj.features && typeof obj.features === "object" && !Array.isArray(obj.features))
      ? obj.features
      : {};
    obj.features = Object.assign({}, baseFeat, {
      super: true,
      unlimited_hearts: true,
      no_ads: true
    });
  }

  if (obj.user && typeof obj.user === "object" && !Array.isArray(obj.user)) {
    obj.user.super = true;
    obj.user.is_super = true;
    obj.user.has_super = true;
    if (obj.user.subscription && typeof obj.user.subscription === "object") {
      obj.user.subscription.is_active = true;
      obj.user.subscription.plan = "super";
      obj.user.subscription.expires_at = "2099-12-31T23:59:59Z";
    }
  }

  $done({ body: JSON.stringify(obj) });
})();
