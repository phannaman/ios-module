# Shadowrocket Modules — All In One (Locket Gold)

Bộ cấu hình & module Shadowrocket gọn gàng, hạn chế xung đột, dành cho **sử dụng cá nhân**.
Không có yêu cầu follow / like TikTok hay mạng xã hội.

## Link cài đặt

CDN chính (Cloudflare Pages — cập nhật tức thì sau push, chạy 24/7):
- **Config đầy đủ (`All_In_One.conf`):**
  `https://ios-module.pages.dev/All_In_One.conf`
- **Module đầy đủ (`All_In_One.sgmodule`):**
  `https://ios-module.pages.dev/All_In_One.sgmodule`
- **Module Locket Gold (`modules/LocketGold.sgmodule`):**
  `https://ios-module.pages.dev/modules/LocketGold.sgmodule`

Dự phòng (jsDelivr / GitHub Raw):
- `https://cdn.jsdelivr.net/gh/phannaman/ios-module@main/All_In_One.conf`
- `https://cdn.jsdelivr.net/gh/phannaman/ios-module@main/All_In_One.sgmodule`
- `https://cdn.jsdelivr.net/gh/phannaman/ios-module@main/modules/LocketGold.sgmodule`
- `https://raw.githubusercontent.com/phannaman/ios-module/main/All_In_One.conf`

> **Lưu ý triển khai:** các link trên trỏ về bản chính thức trên Cloudflare Pages / GitHub. Nếu bạn đang thử bản local chưa push, hãy dùng `module.php` trên web PHP hoặc tự host file.

## Cài đặt trên Shadowrocket

### Cách A — Module (khuyên dùng, nhanh)
1. Bấm link cài module (Shadowrocket sẽ tự mở):
   - Locket Gold: `shadowrocket://install?module=https%3A%2F%2Fios-module.pages.dev%2Fmodules%2FLocketGold.sgmodule`
   - All In One: `shadowrocket://install?module=https%3A%2F%2Fios-module.pages.dev%2FAll_In_One.sgmodule`
2. Hoặc mở **Shadowrocket → tab Config/Module → `+`** rồi dán link `.sgmodule`.
3. Vào **Settings → HTTPS Decryption** → bật → **Generate New CA Certificate** → cài đặt profile và bật tin cậy trong **Cài đặt iPhone → Cài đặt chung → Giới thiệu → Cài đặt tin cậy chứng nhận**.
4. Bật VPN ở màn hình chính Shadowrocket, sau đó tắt hẳn và mở lại ứng dụng cần dùng.

### Cách B — Config đầy đủ (`All_In_One.conf`)
1. Mở link `All_In_One.conf` bằng Safari hoặc copy link.
2. Trong Shadowrocket: **Config → `+`** → dán link → tải về → chọn làm config đang dùng.
3. Bật HTTPS Decryption + cài CA certificate như trên, rồi bật VPN.

> **Quan trọng:** Không bật đồng thời DNS profile (NextDNS) và Shadowrocket VPN/MITM.
> Nếu đang dùng module Shadowrocket thì tắt DNS profile để tránh xung đột.

## Module riêng từng ứng dụng

Link dùng mẫu `https://cdn.jsdelivr.net/gh/phannaman/ios-module@main/modules/<tên-file>.sgmodule` (thay bằng GitHub Raw nếu cần).

| Ứng dụng | Module | Ghi chú |
|---|---|---|
| Locket Gold | `modules/LocketGold.sgmodule` | Gold, badge, AI moments, Remote Config |
| YouTube | `modules/YouTube.sgmodule` | Chặn quảng cáo, PiP, phát nền, lyrics vi (`engine=jsc`) |
| Spotify | `modules/Spotify.sgmodule` | Premium |
| Meitu XiuXiu | `modules/Meitu.sgmodule` | VIP |
| BeautyPlus | `modules/BeautyPlus.sgmodule` | VIP |
| SNOW / Epik | `modules/Snow.sgmodule` | VIP |
| Camera360 | `modules/Camera360.sgmodule` | VIP, ẩn quảng cáo |
| SODA | `modules/SODA.sgmodule` | VIP |
| iTunes | `modules/iTunes.sgmodule` | **Tùy chọn**, có thể gây lỗi đăng nhập App Store |
| Duolingo | `modules/Duolingo.sgmodule` | Super Unlock (có thể không hoạt động nếu Duolingo đã fix TLS Pinning) |
| NhacCuaTui | `modules/NhacCuaTui.sgmodule` | VIP Unlock (pattern bao quát, có thể cần điều chỉnh) |
| iOS Location Spoofer | `modules/ios-location-spoofer.sgmodule` | **Tùy chọn** — giả định vị GPS hệ thống (module standalone, không trong All_In_One mặc định) |

Tất cả script dùng chung trong `js/`; module nào cũng có thể cài độc lập hoặc dùng chung qua `All_In_One`.

## Tương thích iOS / thiết bị / Shadowrocket

Không có môi trường giả lập hay thiết bị iOS thật trong quá trình phát triển, nên **không thể khẳng định đã kiểm thử trên mọi phiên bản iOS hay mọi model**. Ma trận dưới đây là mức hỗ trợ kỹ thuật thực tế dựa trên yêu cầu của Shadowrocket và cú pháp script:

| Thành phần | Yêu cầu / giới hạn thực tế |
|---|---|
| `All_In_One` + các module `.sgmodule` | Cần app **Shadowrocket** trên iOS (ứng dụng chỉ phát hành cho iOS, không có bản Android/Windows). Các module dùng cú pháp `[Script]`, `[MITM]`, `argument=` và `%APPEND%` của Shadowrocket hiện đại. |
| Bộ Locket (`LocketGold`, `locketgold.js`, `locket_profile.js`, `locket_remote.js`, `deleteHeader.js`) | Script viết bằng ES6 cơ bản (`let/const`, arrow, template literal), không dùng optional chaining/nullish coalescing/`TextDecoder`; phụ thuộc runtime JavaScriptCore và phiên bản Shadowrocket đang cài. Khuyến nghị iOS 13.4+ để đồng bộ với bộ All In One. |
| YouTube (`youtube.response.js`) | Bắt buộc `engine=jsc`; script dùng optional chaining `?.`, nullish coalescing `??` và `TextDecoder`, nên cần JavaScriptCore **iOS 13.4+**. Trên iOS/Shadowrocket cũ hơn script có thể lỗi cú pháp hoặc bị bỏ qua. |
| DNS profile NextDNS | Tương thích iOS hiện đại; không bật đồng thời với Shadowrocket/VPN. |
| Mức tiêu thụ bộ nhớ | `All_In_One` gắn nhiều script + MITM + nhiều rule; iOS cũ và máy RAM thấp có giới hạn bộ nhớ Network Extension thấp hơn, dễ bị Shadowrocket tự tắt/tải lại VPN khi mở nhiều app cùng lúc. **Khuyến nghị dùng module riêng từng app** (đặc biệt chỉ cần Locket Gold thì chỉ cài `LocketGold.sgmodule`) thay vì All In One trên máy yếu. |
| Kiểm thử thực tế | Chưa test trên thiết bị thật. Sau khi cài, nên kiểm tra lần lượt: mở app cần dùng → xem log/script Shadowrocket → xác nhận Gold/tính năng hoạt động → thử tắt/bật VPN khi gặp lỗi. Không có bảo đảm tuyệt đối cho mọi model/phiên bản iOS hay mọi bản Shadowrocket. |

## Bảo mật & quyền riêng tư

- **Không gửi ảnh/dữ liệu Locket ra server lạ.** Bản gốc tham khảo dùng một server Render công cộng để "làm đẹp ảnh AI"; dự án này đã bỏ mặc định. `js/locket/locket_ai.js` chỉ hoạt động khi bạn tự điền `AI_SERVER_URL` HTTPS do bạn kiểm soát, chỉ nhận ảnh nhị phân thuần (`image/jpeg`, `image/png`, `image/webp`) và không gửi kèm cookie/Authorization. Khi chưa cấu hình, script là no-op (`$done({})`).
- **Không có nơi lưu ảnh bên thứ ba trong dự án này.** Ảnh đại diện/tài khoản Locket vẫn được app Locket tải từ hạ tầng Locket như bình thường; script chỉ sửa phản hồi tại chỗ trên thiết bị. `locket_remote.js` đổi ảnh widget quảng bá sang URL Google Play CDN chính thức của Locket, không upload ảnh người dùng.
- **CDN tin cậy:** script/config tĩnh tải từ jsDelivr (Fastly/Cloudflare) hoặc GitHub Raw dự phòng; CDN chỉ thấy IP khi tải file tĩnh, không nhận ảnh/dữ liệu Locket. Module động trên website riêng (`module.php`) dùng chính domain HTTPS của bạn. Sub-Store dùng script phát hành chính thức từ `sub-store-org/Sub-Store` (xử lý cấu hình proxy, không liên quan ảnh người dùng).
- **DNS tin cậy:** `All_In_One.conf` dùng Cloudflare (`1.1.1.1`, `1.0.0.1`) và Google (`8.8.8.8`, `8.8.4.4`), fallback DNS hệ thống. Không dùng DNS công cộng không rõ nguồn gốc; đã loại `api.p12.vn` khỏi mobileconfig. Profile NextDNS `a7e2fe` (nếu bạn chủ động bật) do chủ dự án quản lý: truy vấn DNS sẽ đi qua NextDNS và có thể được ghi log nếu bật logging — hãy tắt logging, dùng profile NextDNS riêng, hoặc bỏ qua DNS profile nếu không cần.
- **Chặn quảng cáo & tracker:** `All_In_One.conf` và `All_In_One.sgmodule` có 59 rule `DOMAIN-SUFFIX,...,REJECT` trùng khớp nhau cho mạng quảng cáo, quảng cáo video (VAST/VMAP) và link rút gọn/redirect. Chặn ở tầng domain nên không cần mở rộng MITM; không dùng rule URL Rewrite chung kiểu `/redirect?url=` để tránh chặn nhầm.
- **Giảm thiểu MITM:** chỉ giải mã các hostname thực sự có script/URL Rewrite/argument cần thiết; không bật MITM cho CDN ảnh hay host quảng cáo nếu không cần. Đã bỏ token hostname lỗi `-redirector*.googlevideo.com` (đã nằm trong `*.googlevideo.com`).
- **YouTube dịch lyrics/phụ đề:** script YouTube gọi Google Translate (`translate.google.com`) khi bật dịch tự động; đây là hạ tầng Google tin cậy và chỉ gửi **văn bản** lyrics/phụ đề, không gửi ảnh. Nếu không muốn gửi nội dung này, hãy bỏ module YouTube hoặc tự sửa phần script trong module.
- **Xử lý JSON/body:** các script Locket tự viết (`locketgold.js`, `locket_profile.js`, `locket_ai.js`) kiểm tra JSON/body và cho qua bằng `$done({})` khi body rỗng/hỏng. `locket_remote.js` luôn trả payload Remote Config đã kiểm soát (kể cả khi body gốc không phải JSON để app không rơi về cấu hình chặn Gold). Một số script ứng dụng khác giữ nguyên hành vi gốc từ repo tham chiếu (có script luôn trả payload mở khóa theo thiết kế, không phụ thuộc JSON gốc).
- **Không có follow/like:** không có nhiệm vụ mạng xã hội, không nhúng iframe TikTok theo dõi. Chuỗi "TikTok" còn xuất hiện trong `locket_remote.js` chỉ là tên bộ lọc AI/nhãn giao diện có sẵn của Locket (`settings_tiktok_url` trỏ về `https://locket.com`), không có domain TikTok, không yêu cầu follow/like và không nhúng mạng xã hội.
- **Lưu ý kỹ thuật:** `js/spotify-proto.js` là bundle `protobufjs` đi kèm repo tham chiếu; bên trong có `eval`/`Function` nội bộ của thư viện để sinh codec từ schema tĩnh (không gọi mạng, không nhận code từ xa). Nếu muốn bề mặt tấn công tối thiểu tuyệt đối, hãy bỏ module Spotify.
- **Personal use:** bạn tự chịu trách nhiệm khi dùng các script can thiệp phản hồi ứng dụng; không phải tính năng chính thức của Locket/Spotify/YouTube...

## Đối chiếu repo tham chiếu (`gitlab.com/ndtai1527/ios-module`)

Đã clone và đối chiếu repo tham chiếu ở commit `51054fd` (59 file được theo dõi). Bản này kế thừa toàn bộ phần lõi an toàn và nâng cấp thêm: Locket Gold riêng, YouTube `engine=jsc` + `argument`, RevenueCat Unified, DNS tin cậy, MITM tối thiểu, chặn quảng cáo/tracker theo domain, mobileconfig NextDNS và website PHP động. Các script Locket trong `js/locketLib/` của bản gốc được đưa sang `js/locket/` (và `locket_ai.js` được viết lại an toàn, mặc định tắt). **Đây không phải bản sao byte-for-byte** vì các file không an toàn/xung đột bên dưới được cố ý lược bỏ hoặc thay thế.

Các file từ repo tham chiếu **đã được khôi phục & hardening** (thay vì bỏ hoàn toàn):

| File trong repo tham chiếu | Xử lý trong bản này |
|---|---|
| `js/location-spoofer.js`, `modules/ios-location-spoofer.sgmodule` | **Đã khôi phục** (hardened): ép HTTPS cho mọi gọi mạng (open-meteo, nominatim), timeout chặt, không cho phép configUrl tùy ý, giữ nguyên logic spoof gốc. Mặc định argument tọa độ cố định → **không gọi mạng**. Module standalone (comment trong All_In_One). |
| `custom-sni.js` | **Đã thay bằng bản sạch nội bộ** (`js/custom-sni.js` & `js/custom-sni.original.js`): bỏ bước tải/chạy `eval` từ xa; chuyển `http://ip-api.com` → `https://ip-api.com` và `new Function("return this")()` → `globalThis`, chỉ chạy trong môi trường Sub-Store (`$substore` có sẵn). |
| `js/Duolingo.js` | **Đã khôi phục & tạo module** (`modules/Duolingo.sgmodule`): pattern `ios-api-2|goals-api|ios-api-cf.duolingo.com`, script unlock Super (không auto-answer), ép HTTPS/timeout. |
| `js/nhaccuatui.js` | **Đã khôi phục & tạo module** (`modules/NhacCuaTui.sgmodule`): pattern bao quát `api|api-beta.nhaccuatui.com` user/profile/vip, script unlock VIP các trường phổ biến, ép HTTPS/timeout. |

Các file **vẫn không sao chép** (không liên quan Locket/Shadowrocket core hoặc trùng lặp):

| File | Lý do |
|---|---|
| `js/Crack.js`, `js/revenuecat.js`, `js/Locket_DuyVinh09.js`, `modules/Locket_duyvinh09.sgmodule`, `js/VSCO.js` | Trùng/xung đột; đã gộp thành `revenuecat_request.js` + `locketgold.js` (RevenueCat Unified + Locket Gold, có kiểm tra JSON/UA). |
| `Egern_LockGold.yaml`, `quantumultx-yuki-repo.conf`, `shadowrocket_basic.conf`, `index.html`, `All_In_One copy.conf` | Config cho app khác/full proxy chứa proxy node ngoài hoặc CDN ngoài; website PHP hiện tại đã thay thế `index.html` an toàn hơn; `All_In_One copy.conf` chỉ là bản sao dự phòng trùng lặp. |

Các URL Rewrite chặn popup dạng `/(click\|redirect\|track\|go\|out\|visit\|landing)?url=` cùng MITM cho host quảng cáo của repo gốc cũng không được sao chép vì cần MITM mở rộng và dễ chặn nhầm; thay bằng block domain ở trên.

## Kiểm tra & cập nhật / cache

- Chạy `node scripts/verify.mjs` trước khi push để kiểm tra cú pháp toàn bộ `.js`, lint `.conf`/`.sgmodule` (Header Rewrite, MITM, `requires-body=true`), và chạy unit test trên Node VM.
- Khi sửa script, tăng `?v=YYYYMMDD` trong `script-path` và `#!url` để Shadowrocket tải bản mới.
- Cloudflare Pages (`ios-module.pages.dev`) cập nhật ngay sau khi deploy; với jsDelivr có thể purge tại `https://purge.jsdelivr.net/gh/phannaman/ios-module@main/`.
- Nếu module không nhận script mới: xóa module cũ và cài lại từ link trên.

## Ghi công

- Locket RevenueCat/Profile scripts dựa trên nền tảng của **HexDen (Văn Nguyên)** và **duyvinh09**, đã được tối ưu lại.
- Một số script ứng dụng khác lấy cảm hứng từ cộng đồng Shadowrocket; xem header từng file trong `js/`.
- Sub-Store dùng script phát hành chính thức từ `sub-store-org/Sub-Store`.
