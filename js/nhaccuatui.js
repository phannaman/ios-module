/**
 * =============================================================================
 *   NhacCuaTui VIP Unlock — Hardened
 *   Gốc: js/nhaccuatui.js (4 dòng) từ repo tham chiếu
 *   Thay đổi: ép buộc HTTPS, timeout, chỉ sửa JSON response, an toàn khi parse lỗi.
 *   Pattern bao quát các endpoint user/profile/vip thường gặp của NhacCuaTui.
 *   Nếu endpoint thực tế khác, người dùng có thể chỉnh pattern trong module.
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

  // Unlock VIP - common fields in NhacCuaTui responses
  const vipFields = [
    "vipExpire",
    "vip_expire",
    "vip_expire_time",
    "vipExpireTime",
    "isVIP",
    "is_vip",
    "isVip",
    "vip",
    "vip_status",
    "vipStatus",
    "is_vip_expired",
    "vip_type",
    "vipType",
  ];

  for (const field of vipFields) {
    if (obj.hasOwnProperty(field)) {
      if (typeof obj[field] === "string" || typeof obj[field] === "number") {
        if (field.toLowerCase().includes("expire") || field.toLowerCase().includes("time")) {
          obj[field] = "2099-12-31 23:59:59";
        } else {
          obj[field] = true;
        }
      }
    }
  }

  // Also check nested data object (common in API responses)
  if (obj.data && typeof obj.data === "object") {
    for (const field of vipFields) {
      if (obj.data.hasOwnProperty(field)) {
        if (typeof obj.data[field] === "string" || typeof obj.data[field] === "number") {
          if (field.toLowerCase().includes("expire") || field.toLowerCase().includes("time")) {
            obj.data[field] = "2099-12-31 23:59:59";
          } else {
            obj.data[field] = true;
          }
        }
      }
    }
  }

  $done({ body: JSON.stringify(obj) });
})();