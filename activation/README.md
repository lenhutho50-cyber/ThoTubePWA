# Tho Tube 4.4.1 · Truy cập công khai

Bản hiện tại dùng PUBLIC_ACCESS=true. /activate chuyển về trang chủ, /session thông báo phiên bản cho cả ứng dụng đã cài. Worker công khai chỉ có binding FEEDS cho thotube-feed-v41. Trang quản trị và dữ liệu 20 mã được giữ riêng, không tham gia cấp quyền cho 4.1.

Cloudflare chạy checkFeeds mỗi 30 phút UTC. /api/health hiển thị lần chạy gần nhất, kết quả kiểm tra Trang chủ, tìm kiếm, chi tiết video và số kênh RSS hoạt động. Trường scheduler có các giá trị sau.

- unverified khi chưa có dấu thời gian của Cron Trigger. Lần nạp tay không chứng minh lịch chạy tự động.
- on-time khi lần tự chạy gần nhất cách hiện tại tối đa 40 phút.
- late khi trễ quá 10 phút so với lịch 30 phút. Kiểm tra mục Triggers và nhật ký Worker.

lastScheduledAt và checkedAt dùng mili giây Unix. recordedRuns và missedIntervals tính trên tối đa 48 lần chạy gần đây. recent cho biết bốn lần gần nhất. Đánh giá tình trạng từng nguồn qua home, searches (tối đa 3), video, channels (tối đa 5), failures và số video dự phòng khác nhau available. Lịch chạy đúng giờ vẫn có thể gặp lỗi ở từng nguồn. Dữ liệu cũ của riêng nhóm gặp lỗi chỉ được giữ tới 7 ngày từ lần lấy thành công.

Mỗi yêu cầu tự kiểm tra dữ liệu nhận được, thử lần lượt các nguồn HTTPS trong INVIDIOUS_ORIGINS rồi tra danh mục dự phòng tối đa bảy ngày. Không lưu truy vấn người dùng vào D1. Kho này chỉ có thông tin video công khai, không bảo đảm đủ kết quả hay phát được video. Không dùng bản ghi cũ cho livestream.

Khi cài mới, tạo bảng feed_state theo feed-schema.sql trong DB riêng. Chạy node activation/prepare.mjs rồi triển khai với activation/wrangler.toml. Giữ nguyên URL. Có thể khôi phục phiên bản Worker trước trong Cloudflare khi gặp lỗi, lưu ý bản 3.4.0 yêu cầu mã cũ.

## Khi RSS bị giới hạn

- Cứ 30 phút kiểm tra kênh. Sau hai yêu cầu đầu cùng trả 429 hoặc 503, dừng cả đợt. Tôn trọng Retry-After, tăng dần thời gian nghỉ và thử lại sau đó. Không gọi RSS từ trình duyệt.
- Với CHANNEL_BACKUP=latest, mỗi lượt đọc tối đa 5 kênh thiếu qua API latest của Invidious, kiểm tra đúng mã kênh và loại livestream. Invidious công cộng không cam kết thời gian hoạt động. Không trả dữ liệu cũ quá bảy ngày.
- Với PUSH_ORIGIN, đăng ký thông báo YouTube qua Google WebSub theo nhóm tối đa 3 kênh mỗi lượt. Mỗi kênh có mã xác nhận và khóa riêng trong D1. Không chia sẻ nội dung hàng lease hoặc đường dẫn gọi lại. Chỉ nhận nội dung đã xác thực và đúng kênh. Không cần API key. Kiểm thử cục bộ dùng --var PUSH_ORIGIN: để không gửi đăng ký.
- Trong /api/health, rssRequests đếm số lần gọi RSS, rssChannels và latestChannels đếm kênh có dữ liệu lần này. subscriptions.requested chỉ là số yêu cầu được nhận, subscriptions.active là số đã xác nhận vào đầu lần chạy. pushItems đếm bản ghi thông báo gần đây. search và searches đo kết quả mới của ba truy vấn mẫu, cachedSearches đo trên kho còn hạn. Các số này không đo toàn bộ truy vấn người dùng.
- Tài liệu [YouTube Push Notifications](https://developers.google.com/youtube/data/guides/push_notifications), [WebSub](https://www.w3.org/TR/websub/), [Invidious Channels](https://docs.invidious.io/api/channels_endpoint/).

## Tài liệu lưu trữ cho chế độ kích hoạt trước 4.1

Các bước tạo và đặt lại mã bên dưới chỉ dành cho hệ thống cũ. Không áp dụng với cấu hình Worker 4.1.

# Tho Tube — Quản lý kích hoạt

Cloudflare Worker kiểm tra cookie phiên trước khi cung cấp nội dung ứng dụng. D1 lưu mã và mã thông báo phiên dưới dạng SHA-256. Một mã chỉ cấp một phiên kích hoạt. Quyền dựa vào cookie của phiên PWA/trình duyệt. Safari không cung cấp mã nhận diện phần cứng cho PWA. Nếu người dùng xóa dữ liệu hoặc đổi máy, đặt lại ô của họ rồi gửi mã thay thế. App yêu cầu kết nối mạng để xác minh phiên.

## Dùng trang quản lý trên điện thoại

Mở [Quản lý mã Tho Tube](https://thotube-admin.lenhutho50.workers.dev/admin) và nhập khóa quản trị được cấp riêng. Danh sách 20 ô hiển thị **Chưa dùng**, **Đã dùng** hoặc **Đã thu hồi**. Chọn **Thu hồi** hoặc **Đặt lại** rồi xác nhận. Mã thay thế được hiển thị một lần, có nút sao chép. Phiên quản trị tự hết hạn sau 12 giờ.

Trang quản trị dùng Worker riêng cùng một cơ sở dữ liệu D1. Cookie quản trị chỉ gửi về tên miền quản trị. Khóa quản trị được giao riêng và chỉ bản băm nằm trong secret của Worker này. Không dùng 20 mã kích hoạt để đăng nhập quản trị.

## Vận hành Worker quản trị

    npx wrangler d1 execute thotube-activation-v1 --remote --config activation/wrangler-admin.toml --file activation/admin-schema.sql
    npx wrangler deploy --config activation/wrangler-admin.toml

Secret `ADMIN_KEY_HASH` chứa SHA-256 dạng hex của khóa quản trị ngẫu nhiên, entropy tối thiểu 256 bit. Đổi secret này làm các cookie quản trị cũ hết hiệu lực. Không đưa khóa hoặc bản băm vào Git. Có thể kiểm tra hồi quy bằng `node --test tests/activation-admin.test.mjs` với Node.js hỗ trợ SQLite.

## Xem trạng thái 20 ô

Từ thư mục repo, chạy Wrangler đã đăng nhập:

    npx wrangler d1 execute thotube-activation-v1 --remote --config activation/wrangler.toml --command "SELECT slot, revoked, session_hash IS NOT NULL AS active, datetime(activated_at, 'unixepoch') AS activated_utc FROM activation_codes ORDER BY slot"

## Thu hồi hoặc chuyển máy

1. Xác định số ô, ví dụ 7.
2. Thu hồi và vô hiệu hóa phiên hiện tại hoặc đặt lại để sinh mã thay thế.

       node activation/codes.mjs revoke 7 ../revoke-07.sql
       node activation/codes.mjs reset 7 ../new-code-07.txt ../reset-07.sql

3. Chạy **một** tệp SQL tương ứng với thao tác đã chọn.

       npx wrangler d1 execute thotube-activation-v1 --remote --config activation/wrangler.toml --file ../reset-07.sql

4. Nếu đặt lại, gửi riêng nội dung tệp mã mới cho người dùng. Mã cũ và phiên cũ mất hiệu lực. Nếu thu hồi, không gửi mã mới.

Giữ tệp mã riêng và để bên ngoài repository. Chỉ chạy lệnh trên máy đã đăng nhập Cloudflare được phân quyền.

## Cập nhật Worker

    node activation/prepare.mjs
    npx wrangler deploy --config activation/wrangler.toml

Các bản phát hành cửa vào GitHub Pages chỉ đóng gói trang chuyển tiếp và Service Worker thay thế. Khi mở link cũ, người dùng tới tên miền Worker. Nếu đã thêm icon từ bản công khai, nên thêm lại từ tên miền Worker trước khi dùng mã. Danh sách phát và thiết lập đã lưu trên tên miền cũ thuộc vùng lưu trữ riêng của trình duyệt.

## Kiểm tra

Chạy từ thư mục gốc với Node.js 24, OpenSSL, Playwright, Chromium và WebKit. Nếu dùng Chromium cài sẵn, đặt biến CHROMIUM_PATH trỏ đến tệp thực thi.

    node activation/prepare.mjs
    node --test tests/*.test.*
    node tests/activation-browser.cjs
    node tests/iphone.cjs
    node tests/smoke.cjs
    npx wrangler deploy --config activation/wrangler.toml --dry-run

Bản dựng kích hoạt dùng mạng để lấy giao diện và xác minh phiên. Khi mạng lỗi, Service Worker chỉ cung cấp trình phát tệp cá nhân đã lưu trong IndexedDB trên máy. Trình phát này không lưu trang đã xác thực, API hay cookie vào Cache Storage. Thư viện tạo danh mục khi mở kho lần đầu sau cập nhật, giữ nguyên các bản ghi media cũ. Nếu cần quay lui, giữ mã đọc IndexedDB v2 vì bản v3.3 chưa mở được kho đã nâng cấp.

Giữ nguyên tên miền và đường dẫn khi phát hành. Mở lại từ biểu tượng với kết nối mạng để lấy bản mới. Từ v3.4, thay đổi phiên bản trong phản hồi /session sẽ hiện thông báo cập nhật trong phiên đang chạy. Không xóa biểu tượng hay dữ liệu trang web để cập nhật.

Trước mỗi lần phát hành, kiểm tra Safari và ứng dụng cài trên iPhone thật, gồm xoay ngang, phát nền, chuyển Wi-Fi sang mạng di động, mở lại ngoại tuyến và đổi bài trong thư viện cũ.

## Nhạc online 4.4.0

Các bản thu của Không quân Hoa Kỳ được Wikimedia Commons ghi nhận thuộc phạm vi công cộng. Khi chạy Wrangler trong thư mục activation, bước dựng kiểm tra SHA-256 và kích thước ở music.json. Lần đầu cần tải khoảng 47 MB vào .app/music. Tệp đã xác minh được dùng lại. Không ghi tệp nhạc vào Git. Các bản thu được phục vụ theo yêu cầu, không tải trước khi mở ứng dụng.

- [track1.mp3](https://commons.wikimedia.org/wiki/File:Air_-_Air_Force_Strings_-_United_States_Air_Force_Band.mp3)
- [track2.mp3](https://commons.wikimedia.org/wiki/File:Vivaldi_-_Four_Seasons_4_Winter_Air_Force_Strings_-_United_States_Air_Force_Band.mp3)
- [track3.mp3](https://commons.wikimedia.org/wiki/File:Danse_Bacchanale_-_Concert_Band_-_United_States_Air_Force_Band.mp3)
- [track4.mp3](https://commons.wikimedia.org/wiki/File:First_Suite_in_E-flat_for_Military_Band_-_I._Chaconne_-_Concert_Band_-_United_States_Air_Force_Heritage_of_America_Band.mp3)
- [track5.mp3](https://commons.wikimedia.org/wiki/File:First_Suite_in_E-flat_for_Military_Band_-_II._Intermezzo_-_Concert_Band_-_United_States_Air_Force_Heritage_of_America_Band.mp3)
- [track6.mp3](https://commons.wikimedia.org/wiki/File:First_Suite_in_E-flat_for_Military_Band_-_III._March_-_Concert_Band_-_United_States_Air_Force_Heritage_of_America_Band.mp3)
