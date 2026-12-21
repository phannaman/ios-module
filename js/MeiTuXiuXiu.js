/**
 * =============================================================================
 *   Meitu XiuXiu VIP Unlock (Clean Native Rewrite — Zero Trap)
 *   - Giữ 100% logic & tất cả endpoint từ bản gốc, loại bỏ hoàn toàn jsjiami /
 *     (window) / setInterval debugger trap gây crash trên Shadowrocket JSC.
 * =============================================================================
 */

(function () {
  if (typeof $response === "undefined" || !$response || typeof $response.body !== "string" || !$response.body.trim()) {
    $done({});
    return;
  }

  let body = $response.body;
  const url = (typeof $request !== "undefined" && $request && $request.url) ? String($request.url) : "";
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

  function replaceVipText(raw) {
    return raw
      .replace(/"old_vip_type":\d+/g, '"old_vip_type":4')
      .replace(/"is_expire":\d+/g, '"is_expire":0')
      .replace(/"sub_type":\d+/g, '"sub_type":8')
      .replace(/"expire_days":[^,}\]]+/g, '"expire_days":-999')
      .replace(/"screen_name":"[^"]*"/g, '"screen_name":"VIP"')
      .replace(/"invalid_time":\d+/g, '"invalid_time":1893430861');
  }

  if (url.indexOf("/v1/h5/vip/sub_detail.json") !== -1) {
    if (obj.data && typeof obj.data === "object") {
      obj.data.screen_name = "VIP";
      obj.data.is_expire = 0;
      obj.data.exchange_vip = 0;
      obj.data.expire_days = -999;
      obj.data.invalid_time = 1893430861;
      obj.data.valid_time = 1642350722;
      obj.data.renew = 1;
      obj.data.old_vip_type = 4;
      body = JSON.stringify(obj);
    } else {
      body = replaceVipText(body);
    }
  } else if (url.indexOf("/v1/h5/vip/user_detail.json") !== -1) {
    if (obj.data && typeof obj.data === "object") {
      obj.data.valid_time = 1642350722;
      obj.data.is_expire = 0;
      obj.data.old_vip_type = 4;
      obj.data.sub_type = 8;
      obj.data.show_auto_renew = 0;
      obj.data.expire_days = -999;
      obj.data.renew = 1;
      obj.data.exchange_vip = 0;
      obj.data.screen_name = "VIP";
      obj.data.invalid_time = 1893430861;
      body = JSON.stringify(obj);
    } else {
      body = replaceVipText(body);
    }
  } else if (url.indexOf("/v1/vip/vip_show.json") !== -1) {
    if (obj.data && typeof obj.data === "object") {
      obj.data.id = 0x5f9a3ff20f5b9000;
      obj.data.id_str = "6888888888888888888";
      obj.data.valid_time = 1642350000;
      obj.data.create_time = 1642350000;
      obj.data.in_valid_time = 1893430861;
      obj.data.is_expire = 0;
      obj.data.vip_type = 101;
      obj.data.sub_type = 3;
      obj.data.sub_name = "包年";
      obj.data.sub_biz_type = 1;
      obj.data.renew = 2;
      obj.data.platform = 2;
      obj.data.gid = 2500000000;
      obj.data.expire_days = -999;
      obj.data.is_valid_user = 1;
      obj.data.s = 1;
      obj.data.screen_name = "VIP";
      obj.data.avatar_url = "https://maavatar1.meitudata.com/a14872cb2e0273a0aa04c0d7674fa457.png";
      body = JSON.stringify(obj);
    } else {
      body = replaceVipText(body);
    }
  } else if (url.indexOf("/v1/user/show.json") !== -1) {
    body = body
      .replace(/"free_trial":\d+/g, '"free_trial":1')
      .replace(/"vip_type":\d+/g, '"vip_type":1')
      .replace(/"screen_name":"[^"]*"/g, '"screen_name":"VIP"');
  } else if (url.indexOf("/v1/vip/prompt/query.json") !== -1) {
    body = body
      .replace(/"home_prompt":"[^"]*"/g, '"home_prompt":"您的会员将于2030/01/01过期。"')
      .replace(/"home_btn_prompt":"[^"]*"/g, '"home_btn_prompt":"立即查看"')
      .replace(/"beautify_btn_prompt":"[^"]*"/g, '"beautify_btn_prompt":""')
      .replace(/"beautify_prompt":"[^"]*"/g, '"beautify_prompt":""');
  } else if (url.indexOf("/v1/account/verify_credentials.json") !== -1) {
    if (obj.data && typeof obj.data === "object") {
      obj.data.vip_type = 1;
      obj.data.screen_name = "VIP";
      obj.data.free_trial = 1;
      body = JSON.stringify(obj);
    }
  } else if (obj.data && typeof obj.data === "object") {
    obj.data.is_expire = 0;
    obj.data.vip_type = obj.data.vip_type || 1;
    obj.data.invalid_time = 1893430861;
    body = JSON.stringify(obj);
  }

  $done({ body: body });
})();
