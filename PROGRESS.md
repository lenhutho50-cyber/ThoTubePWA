# Tho Tube V3.0 — Tiến độ

## Giai đoạn 1 — Kiểm kê và đo mốc

- Máy chủ GitHub có nhánh chính ở `cd12509`. Lịch sử gồm năm commit, trong đó `67535ea` thêm trình phát và Mini Player, `cd12509` thêm nút xoay ngang.
- Clone sạch và tạo worktree cho `codex/thotube-v3-ultra-smooth`. Không thấy checkout Antigravity trong những thư mục đã kiểm tra. Không sửa checkout nguồn.
- Các lỗi chính gồm iframe bị ẩn khi thu nhỏ, khởi tạo YouTube ngay lúc mở trang, nút thoát fullscreen bị khuất, xử lý cập nhật tự reload, API trả kết quả cũ khi hủy và Worker nhận host upstream từ request.
- Baseline Lighthouse trên Chromium, với máy chủ cục bộ và mạng ngoài, cho 93 hiệu năng, 94 trợ năng, 100 best practices, 91 SEO. Bài đo đối chứng ổn định dùng fixture riêng.

## Giai đoạn 2 — Mã nguồn

- [x] Để iframe tồn tại xuyên suốt khi đổi video, thu nhỏ, mở lại hoặc đổi hướng. Chỉ tải IFrame API khi cần. Thêm xử lý autoplay bị chặn, retry và lỗi nhúng.
- [x] Bảo toàn tab, vị trí cuộn và số mục hiển thị. Bổ sung API cache giới hạn kích thước, thời hạn, hủy request, thử nguồn dự phòng và lọc dữ liệu đầu vào.
- [x] Giữ logo, mã QR và thông tin ủng hộ. Cải thiện nút thoát toàn màn hình, safe area, kích thước chạm, theme sáng/tối và reduced motion.
- [x] Cập nhật Service Worker, cache theo phiên bản, giữ shell trước và dữ liệu cục bộ. Reload sau khi người dùng chọn cập nhật.
- [x] Worker chỉ gọi các nguồn HTTPS do quản trị viên cấu hình, kiểm tra method, đường dẫn và tham số, giới hạn dung lượng và thời gian, chỉ trả metadata.
- [x] Giữ luồng âm thanh tệp cục bộ, EQ, giảm giọng stereo, playlist, lời, live chat, hẹn giờ, khóa trẻ em và hai khung chọn bài. Thông báo rõ đổi tông hiện dùng resampling nên đổi tempo.

## Giai đoạn 3 — Xác minh và bàn giao

- [x] Smoke test Chromium/WebKit và kiểm thử Worker thành công. Đã thử cập nhật có chủ đích, không tự tải lại và khởi động offline.
- [x] Đo trước/sau, xem ảnh Mini Player và xoay ngang. Kiểm tra thêm một video thật từ YouTube trong WebKit. Trình phát báo đang phát và không có lỗi CSP.
- Bàn giao trên nhánh `codex/thotube-v3-ultra-smooth`. PR là nơi duyệt mã và theo dõi trạng thái. Main, Pages và Worker production chờ người dùng duyệt.

## Hiệu năng trước và sau

Ba lượt trên mỗi trình duyệt với viewport di động và API fixture cùng độ trễ 250 ms. Giá trị là trung vị, tính bằng ms.

| Trình duyệt | Có video đầu tiên | Danh sách mới từ mạng | Quay lại danh mục đã mở |
|---|---:|---:|---:|
| Chromium | 473 → 215 | 479 → 506 | 297 → 45 |
| WebKit | 463 → 191 | 470 → 492 | 346 → 57 |

Phiên bản mới hiển thị gợi ý sẵn có ngay và chỉ tải YouTube API khi mở video. Danh sách mới đến từ mạng không nhanh hơn trong phép đo này. Lượt đo Lighthouse Chromium của bản cuối cho 93 hiệu năng, 100 trợ năng, 100 best practices, 100 SEO. So với mốc 93/94/100/91, FCP 1,2 → 0,9 s, LCP 3,1 → 2,9 s và CLS 0. Điểm Lighthouse và TBT dao động giữa các lượt.

## Giới hạn kiểm thử

- Playwright WebKit chạy ở chế độ mô phỏng viewport di động trên Windows. Cần kiểm tra trên iPhone 16 thật ở chế độ Safari và PWA cài màn hình chính trước khi xác nhận trải nghiệm trên iOS 26.
- YouTube, LRCLIB và nguồn metadata có thể giới hạn tuỳ video, khu vực hoặc trạng thái dịch vụ. Fixture kiểm tra luồng ứng dụng, không thay thế thử nghiệm phát sóng thật.

- Chromium phát tệp cục bộ trong kiểm thử. Windows WebKit từ chối cùng tệp trên một trang tối giản, nên lượt WebKit kiểm tra luồng chọn tệp và trạng thái lỗi. Chưa xác minh giải mã tệp, PiP và 60 FPS trên iPhone thật.
- Service Worker V3 chỉ chủ động reload khi người dùng bấm cập nhật. Một tab còn chạy JavaScript V2 vẫn có thể áp dụng hành vi reload của V2 trong lần chuyển phiên bản đầu tiên.
## iOS PWA 3.4.1

- Cuộn gần cuối danh sách tự hiện tối đa 12 mục tiếp theo. Trang chủ có thêm tối đa ba truy vấn gợi ý theo chủ đề khi hết danh sách. Loại video trùng ID, giữ nút tải thêm và huỷ yêu cầu khi chuyển danh mục.
- Nút xoay dùng CSS, dành khoảng trống cho nút thoát và không yêu cầu khoá hướng hệ thống.
- Playwright Chromium và WebKit Windows qua smoke với nguồn mô phỏng, gồm cuộn, xoay, giữ iframe, cập nhật SW. Bốn kiểm thử Node đạt. Chromium qua kiểm thử ngoại tuyến và MP3. WebKit Windows thiếu AudioContext và từ chối mẫu phát cục bộ. Chưa thử trên iPhone thật.
- Chờ duyệt trước khi hợp nhất và phát hành Worker.

## Tho Tube Premium iOS 4.0.0

- Kế thừa bản sửa 3.4.1, thêm tuỳ chọn OLED, điều hướng, lọc trực tiếp ở Trang chủ và ẩn Shorts được nguồn đánh dấu hoặc có #shorts trong đề xuất. Vuốt tiêu đề xuống để thu nhỏ. Tệp JSON chỉ xuất bảy tùy chọn và chế độ sáng tối.
- Karaoke tìm bản phối theo tên và tone. Hàng chờ nằm trong bộ nhớ phiên, ưu tiên trước danh sách lưu. Khi bài kết thúc, trình phát có thể yêu cầu chạm để phát tiếp. EQ và đổi tông trực tiếp chỉ dùng cho tệp cá nhân.
- Đã đối chiếu cách chia nhóm cài đặt và xử lý cử chỉ trong YTLite.x, Settings.x tại https://github.com/dayanch96/YTLite và các tài nguyên WebView đóng gói trong KaraTool 2.76. Không tích hợp mã bên thứ ba từ hai dự án này.
- Kiểm thử mô phỏng Chromium và WebKit Windows với nguồn video giả lập, kiểm tra phiên HTTPS, cập nhật, xoay, vuốt thu nhỏ, hàng chờ, khôi phục tùy chọn. Bốn bài kiểm thử Node đạt. Chromium qua kiểm tra MP3 và phát ngoại tuyến. WebKit Windows thiếu AudioContext và không giải mã mẫu phát cục bộ. Chưa kiểm tra iPhone thật, PiP và phát nền trên thiết bị.
- Giữ nguyên Worker, D1, cơ chế xác thực, cookie và trang quản trị. Không chạy lại lệnh tạo mã hoặc cập nhật cơ sở dữ liệu.

## Tho Tube iOS 4.1.0 · Công khai

- Bao gồm 4.0 và 3.4.1. Bỏ bước nhập mã và chuyển /activate về /. Worker công khai không có binding tới DB mã cũ. Không thay đổi trang quản trị, tên miền, đường dẫn, IndexedDB hay bộ nhớ cục bộ.
- Tự kiểm tra mỗi 30 phút và khi có yêu cầu. Kho dự phòng thotube-feed-v41 chỉ chứa dữ liệu công khai. Thử nguồn kế tiếp khi lỗi, tạm ngừng gọi nguồn lỗi 30 giây trong tiến trình, chỉ dùng bản dự phòng tối đa 7 ngày. /api/health báo trạng thái kiểm tra định kỳ. Không thay thế trình phát YouTube.
- Kiểm thử định kỳ hàng tuần trên GitHub. Trước phát hành, 6 bài Node, Chromium và WebKit Windows qua kiểm thử truy cập không mã, tìm kiếm và smoke. Bài ngoại tuyến và MP3 qua Chromium, WebKit Windows không có đủ khả năng giải mã. Chưa thử thiết bị iOS thật.

### 4.1.1

- Khi máy chủ chỉ có danh mục dự phòng, thử lấy dữ liệu trực tuyến từ trình duyệt trước khi hiển thị danh mục. Ghi nhớ đường kết nối trực tiếp hoạt động trong 5 phút. Kiểm thử Chromium và WebKit mô phỏng hai trường hợp nguồn trực tiếp hoạt động và mất cả hai kết nối.
- Gỡ thông báo kích hoạt khỏi liên kết GitHub Pages và cài đặt.

### 4.1.2 · Theo dõi API

- Tái hiện lỗi tùy chọn chuyển hướng bị từ chối trong Worker chạy bằng Wrangler. Dùng manual và loại mọi phản hồi ngoài 2xx trước khi đọc JSON hoặc RSS. Thử lại trên môi trường Worker cục bộ có D1 riêng, kiểm tra thành công Trang chủ, ba truy vấn tìm kiếm, chi tiết video và năm kênh RSS.
- Tách lịch sử tự chạy với dữ liệu khởi tạo, lưu tối đa 48 mốc. Giữ độc lập dữ liệu của nhóm nguồn lỗi và ngày hết hạn. Khi đường trực tiếp trả rỗng vẫn thử kho dự phòng.
- Kiểm thử tự động gồm trễ lịch, mất nguồn một phần, chuyển nguồn, phục hồi sau 30 giây và hết hạn dữ liệu. Không tạo lại kho và không thay đổi quyền truy cập.

### 4.1.3 · Thông tin video

Cloudflare đã tự chạy lúc 22:30 ngày 29/12/2026 giờ Việt Nam trên 4.1.2, cập nhật 150 video. Nguồn chi tiết báo HTTP 403 dù các nhóm tìm kiếm và năm kênh RSS cập nhật thành công. Bổ sung thử nguồn trực tiếp khi Worker chỉ trả thông tin lưu sẵn. Bảo lưu thêm lượt xem, ảnh kênh và tên định danh khi có dữ liệu. Trang trạng thái tiếp tục báo riêng lỗi của nguồn chi tiết trên Worker.

### 4.1.4 · Giao diện iPhone

- Bỏ hẳn lời nhắc cài đặt ở đầu trang và xử lý đóng lời nhắc. Giữ nguyên thông báo cập nhật và ngoại tuyến.
- Ô tìm kiếm chỉ có một nút xóa khi có nội dung. Kiểm thử tự động việc xóa và giữ tiêu điểm.
- Chromium và WebKit qua kiểm thử giao diện và cập nhật. WebKit mô phỏng iPhone 17 với giao diện cục bộ và API đang chạy đã tải từ 12 lên 24 video, tìm kiếm, xoay ngang và dọc rồi thu nhỏ cùng iframe. Chưa thử iPhone thật. WebKit Windows không phát được tệp mẫu cục bộ, đã kiểm tra giao diện báo lỗi.

### 4.1.5 · Mini Player trên điện thoại nằm ngang

- Tách video và nút điều khiển sang bên phải, giữ khoảng trống cho vùng an toàn. Mở lại khi đang nằm ngang sẽ vào toàn màn hình ngay, giữ iframe hiện tại.
- Chromium và WebKit đã qua bốn cấu hình ngang, gồm hai cấu hình 756 × 352 với vùng an toàn khác nhau, 667 × 320 và 874 × 402. Kiểm tra kích thước, vị trí, xoay về dọc và số lần tải video. Đã xem ảnh WebKit với dữ liệu thật. Chưa kiểm tra iPhone thật.
- 8 kiểm thử tự động và Worker dry-run thành công. WebKit Windows từ chối tệp mẫu, kiểm tra được giao diện báo lỗi. Luồng tệp cục bộ chạy trên Chromium.

### 4.1.6 · Điều khiển tệp khi phát nền

- Tái hiện trên 4.1.5 bằng Media Session mô phỏng. Khi seekbackward bị từ chối, các nút tiếp theo không được đăng ký hoặc xóa. Tách xử lý từng lệnh, chặn lệnh cũ sau đổi tệp, xóa vị trí cũ và đồng bộ khi tua.
- Hoãn khởi tạo Web Audio cho đến khi cần EQ hoặc giảm giọng. Sau khi gắn vào phần tử phát, bộ xử lý được dùng lại. Khi gián đoạn, thử phục hồi và tạm dừng lưu vị trí nếu sau 2 giây bộ xử lý vẫn chưa chạy. Bộ hẹn giờ có thể trễ khi hệ điều hành đóng băng trang.
- 8 kiểm thử tự động, Chromium, WebKit và Wrangler dry-run đạt. Chromium thử tệp WAV im lặng và giả lập gián đoạn. WebKit Windows thử lệnh và trạng thái lỗi tệp vì không giải mã được mẫu. Không thay đổi YouTube IFrame.
- Cần thử trên iPhone iOS 26 bằng tệp của người dùng trong Safari và PWA. Chuyển ứng dụng, khóa 60 giây, dùng nút tai nghe, thử ngắt/kết nối ở âm lượng thấp, xác nhận đường ra âm thanh, mở khóa kiểm tra vị trí và lặp lại với EQ. Chưa xác minh thiết bị thật.

### 4.1.6 · Dự phòng API

- Tách lỗi từng truy vấn tìm kiếm. Ưu tiên đường trực tiếp cho mục Live. Khi bộ lọc Live của nguồn lỗi, Worker chỉ dùng kết quả có cờ đang phát. Không lấy video cũ trong D1 thay cho Live.
- Tra chi tiết bằng ID chính xác rồi dùng YouTube oEmbed khi cần. Giữ chẩn đoán nguồn chính và công bố nguồn được dùng trong lần quét mới. Trình duyệt thử Worker trước trong 30 giây khi đường trực tiếp lỗi.
- 10 bài kiểm thử đạt, gồm lỗi 403, 502, ID không khớp, lọc Live. Chromium và WebKit qua luồng trang chủ, tìm kiếm, thu nhỏ, xoay, ngoại tuyến và cập nhật. Chưa thử iPhone thật.

### 4.1.7 · Giảm phụ thuộc vào nguồn trả 403

- Cấu hình SEARCH_SOURCE=rss dùng 14 kênh RSS và D1 cho tìm kiếm dự phòng. Ưu tiên dữ liệu đã lưu cho chi tiết, dùng YouTube oEmbed nếu chưa có. Trình duyệt tiếp tục tìm kiếm diện rộng với nhà cung cấp hiện tại, tạm tránh nguồn này 60 giây khi thấy HTTP 403 hoặc 429. Xu hướng và Live vẫn cần dữ liệu trực tuyến.
- Trạng thái searchSource=rss-index đo số nhóm có kết quả mới trong lần quét. Không chứng minh nguồn tìm kiếm diện rộng hoạt động. Kho dự phòng có giới hạn. Không lưu truy vấn người dùng vào D1.
- Chặn mục có cờ quảng cáo hoặc tiêu đề bán hàng ở các luồng đề xuất và tìm kiếm, không đưa lại khi danh sách ngắn. Không can thiệp quảng cáo trong YouTube IFrame.
- Kiểm thử 11 bài, Chromium và WebKit, Wrangler dry-run. D1 mô phỏng cục bộ và dữ liệu thật trả 225 mục, 26 karaoke, 30 nhạc trẻ, 17 bolero. Truy vấn phim tài liệu không có trong kho dự phòng. Chưa thử iPhone thật.

### 4.1.7 · Kiểm tra spam và popup

- Bản công khai trước khi sửa lọt 5 mẫu quảng cáo và ẩn nhầm một tiêu đề hòa nhạc. Đã sửa nhận dạng nhãn, ký tự ẩn, một số cụm không dấu, khoảng trắng ở cờ tài trợ và cách xử lý nút mở liên kết ngoài. Giữ phiên bản 4.1.7.
- Chạy node tests/ad-audit.cjs từ gốc dự án với Playwright. Thêm --live để kiểm tra link công khai bằng phiên trình duyệt mới. Bài thử mặc định dùng dữ liệu giả lập, không phát video. Tích hợp vào workflow kiểm tra hằng tuần.
- Bản sửa qua 14 mẫu spam và 4 mẫu hợp lệ trên cả hai trình duyệt, giữ hai thao tác chủ động, chặn cú nhấp tự tạo. Không chặn quảng cáo của trình phát YouTube. Chưa kiểm thử iPhone thật.

## ThoTube Premium 4.2.0

- Nhạc của tôi mở tệp cá nhân, tìm không dấu, xếp Hát tiếp, lưu ngoại tuyến và luyện đoạn A–B. Tách hàng chờ cá nhân khỏi YouTube.
- Hiển thị nguồn phát, thêm lối mở YouTube chính thức. Không chèn quảng cáo vào tệp cá nhân. Quảng cáo trong iframe do YouTube quản lý.
- Kiểm thử trước phát hành đạt 11/11 bài Node, kiểm tra truy cập công khai, lọc spam, hồi quy Chromium và WebKit, cập nhật SW. Chromium chạy WAV im lặng, đổi bài thu nhỏ, lặp đoạn, đổi tốc độ và tông, lưu rồi mở lại, bố cục 320 px và xoay ngang.
- WebKit Windows từ chối mẫu đa phương tiện trong bài hồi quy. Đã kiểm tra thông báo lỗi. Cần thử trên iPhone iOS 26 thật với loa Bluetooth và khóa màn hình. Đổi tông làm thay đổi tốc độ, chọn tốc độ đặt lại tông. Giảm giọng phụ thuộc bản phối stereo.

### Rà soát sau phát hành 4.2.0

- Tái hiện và sửa thông báo mời cài phiên bản cũ khi các máy chủ trả phiên bản khác nhau. Chỉ mời cập nhật lên phiên bản cao hơn cả bản đang dùng và bản đã thông báo.
- Tái hiện và sửa dấu phát trong hàng chờ khi tự chuyển bài lúc thư viện đang mở. Gỡ lắng nghe khi đóng thư viện.
- Thêm kiểm thử một nguồn RSS trả 429, dữ liệu còn hạn của nguồn đó vẫn được giữ. Quan sát production có 13/14 kênh phản hồi và 276 video.
- 11 bài Node đạt, kiểm tra Chromium, WebKit, bộ lọc cục bộ và công khai đạt. WAV im lặng chạy trên Chromium, WebKit Windows chỉ kiểm tra giao diện báo lỗi tệp. Chưa xác minh iPhone thật. Chưa phát hành bản sửa.

## 4.2.1

- Tích hợp sửa nhắc cập nhật và hàng chờ từ PR #18. Điều tiết RSS theo cặp, giãn 250 ms giữa các cặp trên nguồn RSS. Khi nhận 429, giữ dữ liệu còn hạn, tạm dừng riêng kênh đó qua D1, chờ ít nhất 1 giờ và tôn trọng Retry-After lâu hơn. Tăng dần tới 8 giờ nếu liên tiếp bị giới hạn. Lịch tổng vẫn 30 phút.
- Kiểm thử phản hồi 429 yêu cầu chờ 90 phút, lượt sau chỉ gọi 13 nguồn, khi hết hạn khôi phục 14. Đạt 11/11 bài Node, Chromium, WebKit giao diện và kiểm thử WAV Chromium. WebKit Windows không phát được tệp mẫu. Chưa kiểm tra iPhone thật.

## 4.2.2

- Đọc bình luận, tải thêm và thu gọn phản hồi trong ứng dụng. Chỉ dùng văn bản, không dựng HTML của bên thứ ba. Người dùng chủ động chuyển sang YouTube để đăng. Chạm ảnh kênh mở danh sách video. Giữ mã kênh trong dữ liệu dự phòng, kiểm tra URL ảnh đã lưu và thử lại khi lỗi.
- Hộp cập nhật có ghi chú, nút hoãn và cập nhật thủ công. Bản cũ vẫn dùng giao diện của chính nó cho lần nâng cấp này.
- Ưu tiên giữ nguyên iframe. Nếu video đang phát bị kẹt khi đổi mạng, thử tiếp tục một lần khi màn hình hoạt động. Không phát lại bài đã tạm dừng.
- Kiểm thử trên Chromium và WebKit với trình phát mô phỏng, dữ liệu bình luận thật ở bản thử, bố cục sáng tối 320 px và ngang, 11 bài Node, WAV ngoại tuyến trên Chromium. Đã sửa nút hàng chờ bị che. WebKit Windows từ chối WAV. Chưa thử thiết bị iOS 26, 27.2 hay mạng di động thật.

### Rà soát 4.2.2 trên cấu hình iPhone 16 Pro

- Sửa mất tiêu điểm của khung bình luận khi xoay ngang. Thử lại trang bình luận bị ngắt sau khi kết nối lại, giữ các bình luận đã xem, không tự gọi lại khi nhận 429 hoặc đã đóng khung.
- Giữ thời hạn kiểm tra video bị kẹt khi nhận nhiều sự kiện BUFFERING. Dừng bộ hẹn giờ lúc rời trang, kiểm tra lại khi khôi phục trang từ bộ nhớ trình duyệt.
- Đặt THOTUBE_PHONE=iPhone 16 Pro để chạy tests/smoke.cjs và tests/iphone.cjs. Đạt 11/11 bài Node, Chromium và WebKit mô phỏng, danh sách thật 20 lên 40 bình luận, 10 phản hồi và 60 video của kênh. WAV im lặng tiến khi mô phỏng chuyển nền trên Chromium. WebKit Windows từ chối WAV. Chưa chạy iOS Simulator, khóa màn hình, cuộc gọi, chuyển mạng di động hoặc Bluetooth thật.
- Giữ nguyên phiên bản cho nhánh kiểm thử. Chưa phát hành thay đổi này.

## 4.2.3

- Phát hành các bản sửa bình luận, xoay màn hình, theo dõi trạng thái video và khôi phục kết nối của PR #20. Đồng bộ số phiên bản ứng dụng, tài nguyên, Worker và ghi chú trong hộp cập nhật.
- Kiểm thử trước phát hành đạt 11/11 bài Node. Chromium và WebKit qua kiểm thử giao diện với cấu hình iPhone 16 Pro, trình phát YouTube mô phỏng. Đạt kiểm tra bộ lọc, truy cập công khai và nâng cấp. WAV im lặng đã chạy trên Chromium khi mô phỏng chuyển nền. WebKit Windows từ chối mẫu WAV, chưa xác minh máy iOS thật.

## 4.2.4

- Công cụ → Chẩn đoán lỗi. Mặc định tắt. Khách bật ghi, tái hiện lỗi, dừng, xem và tự chia sẻ, tải TXT hoặc sao chép. Không tự gửi hay bổ sung dịch vụ. Giới hạn 15 phút và 120 sự kiện trong sessionStorage. Hết hạn sau 24 giờ hoặc khi thay phiên bản.
- Chỉ ghi nhãn đã định nghĩa, số giây tương đối và mã số. Không đưa URL, tên tệp, mã video, nội dung hay stack trace vào báo cáo. Ghi nhận trạng thái ứng dụng và trình phát, không đo trực tiếp âm thanh hoặc đường Bluetooth.
- Kiểm thử Chromium và WebKit, cấu hình iPhone 16 Pro. So sánh TXT với bản xem trước, mô phỏng chia sẻ tệp và văn bản, hủy, đứng hình, lỗi 429 và 150, thay đổi mạng, ẩn trang, xóa và hết hạn. Chưa xác minh chia sẻ trên iPhone thật. WebKit Windows từ chối WAV, đã kiểm tra giao diện lỗi. Chromium phát được WAV im lặng.

## 4.3.0

- Nhạc của tôi và thư viện ngoại tuyến dùng audio riêng cho nhạc, chọn Audio Session playback khi có hỗ trợ. Dùng lại điều khiển Media Session và một đồ thị EQ cho các nguồn cá nhân. Không tự phát lại sau khi người dùng dừng.
- Mini Player dọc có vùng riêng phía dưới danh sách, chỉ hiện thanh điều khiển với tệp nhạc. Video ngang cân giữa hai lề và dành chỗ cho nút thoát bên cạnh. Ẩn chat của video thường, đưa danh mục đã chọn vào tầm nhìn.
- Node 11/11, kiểm tra mở công khai và bộ lọc với dữ liệu mô phỏng đạt. Chromium phát WAV im lặng khi giả lập chuyển nền, kiểm tra hàng đợi, EQ, ngoại tuyến, chuyển phiên bản và thu nhỏ. WebKit Windows thiếu AudioContext để chuyển MP3 và không phát được WAV mẫu.
- Cần iPhone thật để xác minh âm thanh, khóa máy, đổi bài khi khóa, Bluetooth và xoay khi mở từ màn hình chính. Không bổ sung phát nền YouTube. Không cần IPA hoặc gia hạn.

## 4.4.0

- Nhạc online cho sáu bản cổ điển thuộc phạm vi công cộng do các ban nhạc Không quân Hoa Kỳ trình diễn. Nguồn và tác giả ghi ở activation/README.md và app.js. Sau khi gặp 429 khi thử phát trực tiếp từ Wikimedia, chuyển sang tệp tĩnh cùng miền. Wrangler xác minh tệp theo activation/music.json trước khi phát hành. Không chuyển tiếp URL tùy ý.
- Worker hỗ trợ yêu cầu một vùng byte, gồm cả yêu cầu đầu tiên 0–1 của Safari. Chromium thử mở cả 6 MP3 và tua tới giây 80 qua Wrangler cục bộ, kiểm tra 206 và lỗi 416. Có thử lại khi mất nguồn. Phát nền tùy thiết bị. Mở YouTube tạm dừng khung nhúng, chuyển kèm thời điểm với video thường. Không phát nền YouTube nhúng.
- Cache 24 giờ tại trình duyệt cho tài nguyên tĩnh công khai đúng phiên bản. Trang HTML, phiên và tài nguyên riêng vẫn không lưu. Chromium mô phỏng iPhone 16 Pro, máy chủ cục bộ thêm độ trễ 85 ms, trung vị 4 lần mở lại tới thẻ đầu tiên giảm từ 251,5 ms xuống 140,5 ms. Đây không phải số đo iPhone thật.
- Kiểm tra 13/13 Node, Chromium và WebKit mô phỏng với YouTube giả lập. WebKit Windows không giải mã WAV mẫu. Cần xác minh phát nền, khóa màn hình, Bluetooth trên iPhone thật trước khi cam kết với khách.

## 4.4.1

- RSS gặp 429 và 503. Thêm thời gian nghỉ từng kênh, dừng sớm khi cùng nguồn lỗi, luân phiên đọc metadata từ Invidious latest và nhận thông báo YouTube WebSub có xác thực. Tìm kiếm trong kho D1 chạy song song với nguồn trực tiếp. Hủy kết quả cũ khi đổi truy vấn.
- Wrangler cục bộ với D1 riêng và không đăng ký WebSub thật. Khi RSS lỗi, lượt đầu thử 2 lần, lượt sau 0. Mỗi lượt lấy được 5 kênh dự phòng. Ba truy vấn mẫu có kết quả trong danh mục sau hai lượt. Thử chữ ký bằng dữ liệu giả lập. Cần xem số lượt xác nhận WebSub và số kênh thực trên production sau khi phát hành.
- Node 15/15, Chromium và WebKit Windows qua kiểm thử tìm kiếm chậm, mất nguồn, cập nhật, trình phát và giao diện. Chromium qua bài ngoại tuyến. Chưa thử iPhone thật.
