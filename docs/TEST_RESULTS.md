# Kết quả kiểm thử bàn giao

Ngày kiểm tra: **09/11/2026**. Các dữ liệu live có thể đổi theo thời gian.

## Kiểm thử tự động

Chạy `node --test` hoặc `npm test` tại thư mục dự án.
Kết quả: **107 test, 107 pass, 0 fail, 0 skipped**. Kết quả thô trong `test-output.txt`.

| File | Số ca | Phạm vi |
| --- | ---: | --- |
| model.test.js | 20 | Kiểu dữ liệu, null, °C/°F, tọa độ, ranh giới AQI, WMO, 24 mốc giờ, timezone/DST, giờ AQI, trường theo giờ (cảm giác, mưa, gió giật), AQI theo giờ, khung giờ `data-time` (mốc mặc định, mặt trời mọc/lặn, múi giờ, cache cũ, dữ liệu hỏng), dải màu nhiệt |
| api.test.js | 16 | 429/Retry-After, 403, 503, JSON lỗi, network, timeout, abort, invalid city, gọi đồng thời, AQI lỗi riêng, geolocation giả lập, tham số hourly mới, `airHourly` |
| storage.test.js | 7 | Cache hợp lệ/hết hạn/hỏng; localStorage bị chặn; lịch sử ngày (1 bản/ngày, cắt tỉa, hỏng/bị chặn), công tắc tự đổi màu (mặc định bật, lưu, hỏng/bị chặn) |
| notifications.test.js | 8 | Ưu tiên thông báo, âm báo, chống lặp, rung, cài đặt |
| view.test.js | 3 | Cập nhật DOM, nhãn bản đã lưu, xóa trạng thái |
| briefing.test.js | 35 | Cài đặt giọng đọc (tự đọc mặc định tắt), mốc tuổi 11/12 và 59/60, 4 trục đánh giá, null không báo an toàn oan, ngưỡng đóng, °C/°F, thứ tự câu đọc, cache cũ, fallback vị trí, khung giờ vàng, so với hôm qua, chia câu, lời dặn, bộ đọc Web Speech giả, nhắc đọc |
| theme.test.js | 8 | Đọc thẳng `style.css`: tương phản WCAG AA của chữ/màu nhấn trên mọi bề mặt ở 6 trạng thái theme, bảng màu tham chiếu, thẻ trung tính ngoài ban đêm, quy tắc đêm nằm sau công tắc, đồ họa ≥3:1, giảm chuyển động, `applyTheme` với DOM giả |
| sonify.test.js | 10 | Ánh xạ thang ngũ cung, mưa/gió/AQI, null, 3 khung mẫu, bộ phát với AudioContext giả (dừng, khóa, lỗi, tiến độ) |

Một kiểm thử HTTP bổ sung đã chạy máy chủ `server.mjs` bằng tiến trình con và
xác nhận 4 điều kiện: HTML trả 200; JavaScript đúng MIME; đường dẫn vượt thư mục
bị trả 403; đường dẫn ẩn bị trả 403. Tiến trình kiểm tra được dừng sau khi hoàn tất.

## Kiểm tra trình duyệt với API thật

- Hà Nội tải được weather, AQI, 7 ngày forecast và 24 giờ biểu đồ.
- Weather và Air Quality API trả JSON đúng cấu trúc dự kiến; normalize thành 24 mốc và 7 ngày.
- Đổi °C sang °F và quay lại °C: chỉ số hiện tại, cảm giác như, forecast và chú giải chart đồng bộ.
- Chuyển biểu đồ sang Độ ẩm rồi Cả hai: trạng thái nút đúng, đường biểu đồ xuất hiện.
- Tìm `zzzz-no-city-12345`: thông báo không tìm thấy, giữ dữ liệu Hà Nội.
- Biểu đồ đã được quan sát trực tiếp, có hai đường, hai đơn vị và trục giờ địa phương.

## Kiểm tra giả lập trong trình duyệt

Trang `tests/browser.html` có nhãn dữ liệu giả lập; không phải phép đo live.

| Kịch bản | Quan sát |
| --- | --- |
| Chiều rộng 1440 / 1024 / 768 / 390 / 320 px | Không tràn ngang toàn trang; có 7 thẻ forecast và 24 dòng bảng |
| Ban đêm | Class/theme night và nền tối trên thẻ thời tiết |
| Tuyết | Class/theme snowy, mô tả tuyết và icon tuyết |
| AQI trả HTTP 503 | Thời tiết và forecast vẫn có; AQI ghi Chưa có dữ liệu; có thông báo và retry |
| HTTP 429 và bấm retry trước hạn | Thông báo số giây phải chờ, không tải dồn dập |
| Offline không có cache | Thông báo ngoại tuyến và nút Thử lại; không bịa số liệu |
| Chọn TP. Hồ Chí Minh rồi chọn ngay Đà Nẵng | Yêu cầu chậm bị hủy; kết quả cuối là Đà Nẵng với 7 ngày / 24 giờ |

## Kiểm tra giả lập giao diện giọng đọc

Chạy `script.js` thật trên `index.html` trong jsdom với API, Web Speech và localStorage giả: tự đọc mặc định tắt và không đọc khi tải trang; nút **Đọc dự báo**, phím 1-2 và Esc hoạt động; phím tắt bị chặn khi đang gõ trong ô tìm kiếm; hồ sơ, nhạy cảm, rút gọn được lưu; giờ nhắc trống bị từ chối; chép lời dặn qua Clipboard; quét âm thanh báo lỗi nhẹ nhàng khi không có Web Audio. Trang `tests/browser.html` có thêm kịch bản 16-20 (ngày nắng, ngày mưa, hoàng hôn, đêm, công tắc tắt) và nút **Kiểm tra theme & tương phản** (data-time, data-weather, mặt thẻ, tương phản, công tắc, bảng màu Chart.js). Trang cũng có kịch bản 13-15 và nút **Kiểm tra UI/a11y giọng đọc** để chạy lại trên trình duyệt thật.

## Phạm vi chưa chứng nhận

- Giọng đọc thật (chất lượng giọng vi-VN, độ trễ) và âm thanh thật trên từng trình duyệt/thiết bị; mới kiểm tra bằng đối tượng giả.
- Tương tác với trình đọc màn hình thật (NVDA, VoiceOver, TalkBack).

- Tọa độ GPS thật, quyền vị trí và cài đặt dịch vụ vị trí trên từng máy của nhóm.
- Safari và các thiết bị cảm ứng vật lý; khả năng vuốt sử dụng native overflow của trình duyệt.
- Mọi tổ hợp API ngoài các trường và cấu trúc đã mô tả; tính sẵn sàng của nhà cung cấp trong tương lai.
- Bộ checker thiết kế cục bộ: **GATE: ERROR**, vì không có Chrome/Chromium cục bộ;
  không xem là PASS. Kiểm tra browser nói trên được thực hiện riêng trong trình duyệt cloud.

Các kiểm thử logic có sử dụng fetch và geolocation giả lập. Không được trình bày
những kết quả này thành kiểm chứng cảm biến thật hoặc thành cam kết điểm số.
