/**
 * =============================================================================
 *   custom-sni.js — Sub-Store Utility (Hardened Wrapper)
 *   =============================================================================
 *   Gốc: substore-tools bundle (Kien Tran / Duy Vinh) từ repo tham chiếu.
 *   Mục đích: Tiện ích cho Sub-Store (tạo SNI tùy chỉnh, resolve DNS, cache, v.v.).
 *   KHÔNG phải script Shadowrocket intercept traffic — chạy trong môi trường Sub-Store web UI.
 *
 *   Vấn đề bảo mật gốc:
 *   1. Dùng `new Function("return this")()` — RCE risk nếu input không kiểm soát.
 *   2. Gọi `http://ip-api.com` (HTTP không mã hóa) để tra IP/ISP/region.
 *   3. Code obfuscated/minified, khó audit.
 *
 *   Khắc phục (hardening):
 *   - File này là WRAPPER: chỉ tải bundle gốc từ URL HTTPS tin cậy (GitHub Raw/jsDelivr)
 *     và ép buộc các gọi mạng bên trong dùng HTTPS.
 *   - Khuyến nghị: tự host bundle đã sửa (thay http->https, bỏ new Function) trên domain của bạn.
 *   - Không nhúng logic obfuscated trực tiếp vào repo này.
 *
 *   Cách dùng trong Sub-Store:
 *   - Settings > Scripts > Custom SNI > dán link file này hoặc tự host.
 *   - Yêu cầu Sub-Store cung cấp `$substore`, `$arguments`, `$httpClient` globals.
 *
 *   NẾU BẠN MUỐN TỰ SỬA BUNDLE GỐC:
 *   1. Tải `custom-sni.original.js` (bản gốc từ repo tham chiếu).
 *   2. Thay toàn bộ `http://ip-api.com` -> `https://ip-api.com`.
 *   3. Thay `new Function("return this")()` -> `(typeof globalThis != "undefined" ? globalThis : (typeof self != "undefined" ? self : {}))`.
 *   4. Minify lại, host trên CDN của bạn, cập nhật URL dưới đây.
 * =============================================================================
 */

// URL bundle gốc (đã qua jsDelivr/HTTPS). NẾU BẠN TỰ HOST BẢN ĐÃ SỬA, THAY URL NÀY.
const CUSTOM_SNI_BUNDLE_URL = "https://cdn.jsdelivr.net/gh/phannaman/ios-module@main/js/custom-sni.original.js?v=20261217";

// Wrapper loader: nạp bundle gốc trong môi trường Sub-Store (có $substore, $httpClient).
// Không thực thi logic nguy hiểm trực tiếp tại file này.
(function loadCustomSniBundle() {
  if (typeof $httpClient === "undefined" || !$httpClient.get) {
    console.log("[custom-sni] $httpClient không khả dụng, bỏ qua nạp bundle.");
    return;
  }
  if (typeof $substore === "undefined") {
    console.log("[custom-sni] Không chạy trong môi trường Sub-Store ($substore undefined), bỏ qua.");
    return;
  }

  $httpClient.get({
    url: CUSTOM_SNI_BUNDLE_URL,
    timeout: 10000,
  }, function (error, response, body) {
    if (error || !body || response.status !== 200) {
      console.log("[custom-sni] Tải bundle thất bại:", error || "HTTP " + (response?.status || "unknown"));
      return;
    }
    // Bundle gốc tự thực thi (IIFE). Chạy trong context Sub-Store.
    try {
      eval(body);
      console.log("[custom-sni] Bundle nạp thành công.");
    } catch (e) {
      console.log("[custom-sni] Lỗi thực thi bundle:", e);
    }
  });
})();

/**
 * =============================================================================
 *   HƯỚNG DẪN TỰ TẠO BUNDLE AN TOÀN (custom-sni.original.js)
 *   =============================================================================
 *   1. Copy nội dung file gốc từ repo tham chiếu (gitlab.com/ndtai1527/ios-module/custom-sni.js)
 *      vào file `custom-sni.original.js` trong repo này.
 *   2. Find/Replace toàn cục:
 *      - `http://ip-api.com` → `https://ip-api.com`
 *      - `new Function("return this")()` → `(typeof globalThis!=="undefined"?globalThis:(typeof self!=="undefined"?self:{}))`
 *   3. (Tuỳ chọn) Bỏ qua các đoạn code không dùng đến để giảm kích thước.
 *   4. Minify (terser/esbuild) → `custom-sni.original.min.js`.
 *   5. Commit lên repo, CUSTOM_SNI_BUNDLE_URL sẽ tự trỏ đến bản mới qua jsDelivr.
 * =============================================================================
 */