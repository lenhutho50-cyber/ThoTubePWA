# Tho Tube PWA (Cài trực tiếp bằng Safari trên iPhone)

Phiên bản **PWA (Progressive Web App)** của **Tho Tube**:
- Cài trực tiếp bằng trình duyệt **Safari** trên iPhone (nút **Chia sẻ → Thêm vào Màn hình chính**).
- Có icon **THO TUBE** trên màn hình chính, mở **toàn màn hình không thanh địa chỉ** (`standalone`).
- **Không cần chứng chỉ, không cần máy tính cắm cáp, không mất phí Apple Developer, không hết hạn sau 7 ngày.**

## Tính năng
- Giao diện tối giản giống KaraTool & Tho Tube Android: vào thẳng **Trang chủ**, danh mục **Tất cả / Âm nhạc / Trực tiếp / Karaoke / Nhạc trẻ / Bolero**, tìm kiếm hoặc dán thẳng link YouTube.
- Hỗ trợ **Thanh chat trực tiếp** khi xem Livestream.
- Bảng điều khiển kính mờ (logo **THO TUBE** nổi góc phải dưới): Đổi tốc độ phát, Lời bài hát (`lrclib.net`), Sáng/Tối, Danh sách phát, Hai màn hình chọn bài, Hẹn giờ tắt, Khóa trẻ em, **Nhạc Tệp iPhone** (WebAudio EQ 6 băng tần + Tắt giọng hát + Đổi tone + Phát nền), và mục **Ủng hộ tác giả** VietQR (`0329280879 · Timo Digital Bank by BVBank`).

## Cách đưa lên mạng để cài vào iPhone (miễn phí 100%)
1. Tạo 1 repository **Public** mới trên GitHub (ví dụ `ThoTubePWA`) bằng **GitHub Desktop** (Add Existing Repository -> `ThoTubePWA` -> Publish Repository ở chế độ **Public**).
2. Trên GitHub, vào **Settings → Pages → Source: GitHub Actions** (hoặc chọn Branch `main` / `/ (root)`).
3. Đợi ~30 giây sẽ có đường link dạng:
   `https://lenhutho50-cyber.github.io/ThoTubePWA/`
4. Gửi link đó qua **Zalo** cho người dùng iPhone:
   - Bấm mở link bằng **Safari**.
   - Bấm nút **Chia sẻ** (hình ô vuông mũi tên lên) → chọn **Thêm vào Màn hình chính (Add to Home Screen)** → bấm **Thêm**.
   - Mở icon **Tho Tube** trên màn hình chính để dùng trọn đời!


## Cloudflare Worker (tùy chọn)

Worker chỉ phục vụ metadata cho tìm kiếm, danh mục và thông tin bài. Ở production, mặc định Worker chấp nhận origin `https://lenhutho50-cyber.github.io`. Nếu dùng origin khác, cấu hình `CLIENT_ORIGINS` bằng danh sách origin phân tách bằng dấu phẩy. Có thể đặt `INVIDIOUS_ORIGINS` bằng danh sách URL gốc HTTPS do quản trị viên tin cậy. Dán URL gốc của Worker vào Cài đặt trong app.

## Kiểm thử V3

Sau khi có Node.js và Playwright cục bộ, chạy `npx playwright install chromium webkit`, `node tests/smoke.cjs` và `node --test tests/worker.test.cjs`. Xem [PROGRESS.md](PROGRESS.md) để biết kết quả, mốc hiệu năng và phạm vi kiểm thử trên thiết bị.
