# Locket AI Gateway (Cloudflare Worker)

Gateway xử lý ảnh AI miễn phí cho **Locket AI & Photobooth** với cơ chế tự động xoay vòng model (`Auto-Failover Pool`) và ngắt mạch (`Circuit Breaker`) khi một model hoặc tài khoản hết quota/Neurons.

## Chuỗi model miễn phí tự động xoay vòng
1. **Cloudflare Workers AI (Binding `AI`)**:
   - `@cf/black-forest-labs/flux-2-klein-4b` (nhanh, img2img qua multipart)
   - `@cf/black-forest-labs/flux-2-klein-9b` (chi tiết cao hơn)
   - `@cf/black-forest-labs/flux-2-dev` (dự phòng chất lượng)
   - `@cf/runwayml/stable-diffusion-v1-5-img2img` (tiết kiệm Neurons khi dòng FLUX.2 quá tải)
2. **Extra Cloudflare Accounts Pool (`CF_AI_ACCOUNTS_POOL`)**: xoay vòng thêm tài khoản Cloudflare Free (+10,000 Neurons/ngày mỗi tài khoản).
3. **Pollinations Img2Img (`kontext` -> `flux`)**: hoạt động khi đã gắn `LOCKET_KV` để tạo URL ảnh tạm tự hủy 60 giây.
4. **External Providers Pool (`AI_PROVIDERS_POOL`)**: hỗ trợ thêm endpoint REST multipart / OpenAI-compatible image edit miễn phí.
5. **Fail-safe an toàn**: nếu toàn bộ pool hết quota, trả `503` kèm `X-AI-Fallback: original` để `locket_ai.js` giữ nguyên ảnh gốc gửi lên Locket không bao giờ bị lỗi treo.

## Triển khai nhanh
```bash
cd workers/locket-ai
npx wrangler login
npx wrangler deploy
npx wrangler secret put AI_SHARED_TOKEN
npx wrangler secret put AI_ADMIN_TOKEN
```
Tùy chọn bật KV để dùng Pollinations img2img & đồng bộ style giữa Web Studio và Shadowrocket:
```bash
npx wrangler kv namespace create LOCKET_KV
```
Gắn `id` KV vừa tạo vào `wrangler.toml` rồi chạy lại `npx wrangler deploy`.
