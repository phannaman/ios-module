/**
 * =============================================================================
 *   NhacCuaTui VIP Unlock — Fixed & Hardened
 *   - Sửa bug ngược logic is_vip_expired (không gán thành true/date tương lai).
 *   - Hỗ trợ chính xác timestamp số (s/ms), string date, boolean trên obj & obj.data.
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

  const futureDateStr = "2099-12-31 23:59:59";
  const futureEpochSec = 4102444799;
  const futureEpochMs = 4102444799000;

  const expireFields = ["vipExpire", "vip_expire", "vip_expire_time", "vipExpireTime"];
  const activeBoolFields = ["isVIP", "is_vip", "isVip", "vip", "vip_status", "vipStatus", "vip_type", "vipType"];
  const expiredFlagFields = ["is_vip_expired", "isVipExpired"];

  function patchTarget(target) {
    if (!target || typeof target !== "object" || Array.isArray(target)) return;

    for (const field of expireFields) {
      if (Object.prototype.hasOwnProperty.call(target, field)) {
        const cur = target[field];
        if (typeof cur === "number") {
          target[field] = cur > 1e12 ? futureEpochMs : futureEpochSec;
        } else if (typeof cur === "string" || cur === null) {
          target[field] = /^\d+$/.test(String(cur || ""))
            ? (String(cur).length >= 13 ? String(futureEpochMs) : String(futureEpochSec))
            : futureDateStr;
        }
      }
    }

    for (const field of activeBoolFields) {
      if (Object.prototype.hasOwnProperty.call(target, field)) {
        const cur = target[field];
        if (typeof cur === "boolean") {
          target[field] = true;
        } else if (typeof cur === "number") {
          target[field] = 1;
        } else if (typeof cur === "string") {
          target[field] = (field === "vip_type" || field === "vipType") ? "VIP" : "true";
        }
      }
    }

    for (const field of expiredFlagFields) {
      if (Object.prototype.hasOwnProperty.call(target, field)) {
        const cur = target[field];
        if (typeof cur === "number") {
          target[field] = 0;
        } else if (typeof cur === "string") {
          target[field] = "false";
        } else {
          target[field] = false;
        }
      }
    }
  }

  patchTarget(obj);
  if (obj.data && typeof obj.data === "object") {
    patchTarget(obj.data);
    if (obj.data.user && typeof obj.data.user === "object") {
      patchTarget(obj.data.user);
    }
  }

  $done({ body: JSON.stringify(obj) });
})();
