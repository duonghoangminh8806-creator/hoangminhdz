# Weather & Air

Bài tập lớn đề tài 2 — **Real-Time Weather & Air Quality Dashboard**.
HTML, CSS và JavaScript ES Modules thuần; Chart.js 4.4.8 đã được lưu trong `vendor/`.
Không cần npm install, tài khoản API, API key hay cơ sở dữ liệu.

## Chạy trên Windows

1. Giải nén toàn bộ ZIP, mở thư mục `weather-air-dashboard`.
2. Mở CMD tại thư mục đó. Chạy một trong hai cách:

```bat
node server.mjs
```

Hoặc nếu đã có Python:

```bat
py -m http.server 8080 --bind 127.0.0.1
```

3. Mở **http://localhost:8080** bằng Chrome, Edge hoặc Firefox.
4. Dừng máy chủ bằng **Ctrl+C**. Lần sau chạy lại cùng lệnh.

Với XAMPP có thể đặt thư mục trong `C:\xampp\htdocs\weather-air-dashboard`, bật Apache,
rồi mở `http://localhost/weather-air-dashboard/`.

**Không mở `index.html` bằng cách nhấp đúp:** ES Modules cần HTTP/HTTPS.
Định vị cần HTTPS hoặc localhost và sự đồng ý của người dùng. Bật dịch vụ vị trí
trên thiết bị nếu cần. Tìm thành phố luôn là lựa chọn thay thế.

## Deploy lên Render

Tạo **Web Service**, kết nối repo GitHub và chọn nhánh `main`:

- **Build Command:** `npm install`
- **Start Command:** `npm start`

Máy chủ dùng cổng từ biến `PORT` và lắng nghe trên `0.0.0.0` khi Render tự đặt
`RENDER=true`. Khi chạy trên máy cá nhân, máy chủ chỉ lắng nghe trên `127.0.0.1`.
Sau khi đẩy thay đổi lên GitHub, chọn **Manual Deploy → Deploy latest commit**
nếu dịch vụ chưa tự deploy.

## Sử dụng

- Nhập tên thành phố, bấm **Tìm thành phố**, rồi chọn đúng địa điểm/quốc gia.
- Bấm **Dùng vị trí của tôi** để lấy tọa độ qua Geolocation API.
- Xem nhiệt độ, cảm giác như, độ ẩm, gió, áp suất mặt đất, US AQI, PM2.5 và PM10.
- Chuyển °C/°F; đơn vị được đổi đồng bộ ở thời tiết, forecast, biểu đồ và bảng.
- Chọn **Cả hai / Nhiệt độ / Độ ẩm**; chạm/di chuột lên biểu đồ để xem từng giờ.
- Mở **Xem bảng số liệu 24 giờ** để đọc số liệu bằng bàn phím hoặc trình đọc màn hình.
- Vuốt ngang, dùng thanh cuộn hoặc hai nút mũi tên để xem 7 ngày dự báo.
- **Làm mới dữ liệu** tải lại thủ công; trang tự tải lại mỗi 10 phút khi đang hiển thị.
- Trong **Cài đặt thông báo**, dùng công tắc **Bật âm thanh cảnh báo** (hỗ trợ phím `Tab`/`Space`) và nút **Kiểm tra âm thanh** để bật hoặc thử âm báo ngắn.

## Màu nền thích ứng

Nền ngoài, dải hero và màu nhấn đổi nhẹ theo hai trục **tách bạch** trên thẻ `<html>`:

- `data-time` = `day` / `dusk` / `night`, tính theo **giờ địa phương của thành phố** (`timeOfDay` trong `js/model.js`): có mặt trời mọc/lặn thì hoàng hôn là ±1 giờ quanh hai mốc đó; thiếu thì dùng mốc mặc định (ban ngày 07:00-16:59, hoàng hôn 05:00-06:59 và 17:00-18:59, còn lại là đêm). Trang tự chuyển mỗi phút, không cần tải lại dữ liệu.
- `data-weather` = 5 theme thời tiết sẵn có (`sunny`, `rainy`, `snowy`, `cloudy`, `night`), tinh chỉnh nhẹ tông hero và màu nhấn.
- Mặt thẻ và `#briefing-text` luôn trung tính, tương phản cao (ban đêm dùng thẻ `#1e293b`, viền `#334155`). Màu nhiệt độ **không** nhuộm nền: chỉ là gạch chân số nhiệt độ và đường nhiệt độ trên biểu đồ (xanh lam, xanh ngọc, hổ phách, cam).
- Công tắc **Tự đổi màu theo thời tiết** (lưu ở `weather-air:theme:v1`, mặc định bật); tắt thì về nền sáng trung tính. Hiệu ứng chuyển màu tắt khi hệ thống chọn giảm chuyển động. Biểu đồ Chart.js chỉ đổi bảng màu khi theme thực sự đổi. Cảnh báo AQI, lỗi và thời tiết xấu luôn kèm biểu tượng và chữ.
- Toàn bộ màu cứng của bề mặt/chữ trong `style.css` đã chuyển thành biến (`--panel`, `--muted`, `--surface-muted`, `--hover-bg`...), và `tests/theme.test.js` đọc thẳng file CSS để chặn mọi bảng màu tụt dưới 4.5:1.

## Giọng đọc dự báo và quét âm thanh

Cụm **Đọc dự báo thành tiếng** (`#voice-briefing`) giúp người khiếm thị, người lớn tuổi và phụ huynh nghe nhanh thời tiết, không khí:

- **Câu đọc theo kiểu kết luận trước**: dữ liệu cũ hoặc vị trí tạm lên đầu, rồi ngày và nơi, kết luận *có nên ra ngoài*, tối đa 2 lý do, số liệu then chốt, diễn biến 12 giờ, **khung giờ đẹp nhất** (2 giờ trong 06:00-21:00), một lời nhắc và câu **so với hôm qua** (khi đã có lịch sử). Câu đọc bỏ năm; văn bản hiển thị có đủ ngày/tháng/năm. Không đọc từ viết tắt "AQI"; PM2.5 được đọc kèm đơn vị microgam trên mét khối.
- **Hồ sơ lời khuyên**: Trẻ nhỏ (dưới 12 tuổi), Người lớn (12-59), Người cao tuổi (từ 60) và tùy chọn **Nhạy cảm**. Các ngưỡng nằm trong `PROFILES`/`THRESHOLDS` ở `js/config.js` và chỉ là quy ước tham khảo, **không phải tiêu chuẩn y tế**.
- **Thiếu dữ liệu không bị coi là an toàn**: thiếu AQI hoặc PM2.5 sẽ được đọc rõ; thiếu AQI cho mức *chưa đủ số liệu*. Mọi phép so ngưỡng chạy trên °C gốc, chỉ đổi °F khi đọc.
- **Tự đọc khi mở app mặc định TẮT** để không đè lên trình đọc màn hình; nếu bật, app chỉ đọc sau lần chạm hoặc nhấn phím đầu tiên. Làm mới nền không bao giờ ngắt giọng đang đọc.
- **Nhắc đọc khi đang mở trang** (không phải báo thức): chỉ hoạt động khi tab còn mở; đóng tab hoặc tab chạy nền quá lâu sẽ không nhắc được. Chrome/Edge chặn tự phát tiếng nếu chưa có tương tác, khi đó app chỉ hiện lời nhắc để bấm **Đọc dự báo**.
- **Quét âm thanh 24 giờ** (`js/sonify.js`, Web Audio API): nhiệt độ thành cao độ nốt (thang ngũ cung 2 quãng tám), xác suất mưa thành tiếng giọt, gió thành tiếng gió, AQI càng cao âm càng đục và có tiếng ù trầm khi trên 100; con trỏ chạy trên biểu đồ. Có nút **Nghe chú giải mẫu** (3 giây).
- **Phím tắt** (tắt khi đang gõ): `1` nhiệt độ và độ ẩm, `2` không khí và bụi mịn, `3` diễn biến 12 giờ, `4` khung giờ đẹp, `5` quét âm thanh; `Space` hoặc `Esc` dừng ngay.
- **Chép lời dặn gửi người thân**: 2-4 dòng ngắn theo hồ sơ, qua Clipboard API hoặc `navigator.share`.
- Cài đặt lưu ở `weather-air:voice-settings:v1`; lịch sử ngày (tối đa 8 bản gọn) ở `weather-air:history:v1`. Nếu máy thiếu giọng vi-VN, app báo nhẹ và vẫn hiển thị câu đọc dạng chữ. Mốc thời gian hiển thị là giờ gốc của API, không phải giờ máy.

## Hệ thống thông báo đa phương thức & hỗ trợ tiếp cận

Ứng dụng hỗ trợ người khiếm thị, người khiếm thính, người dùng trình đọc màn hình và thiết bị có hỗ trợ rung:

- **Cấu hình ưu tiên tập trung (`NOTICE_CONFIG` trong `js/notifications.js`):**
  - `info` (`priority: "low"`): `role="status"`, `aria-live="polite"`, `soundEnabled: false` — thông tin tải dữ liệu và thông báo kết nối lại.
  - `warning` (`priority: "medium"`): `role="status"`, `aria-live="polite"`, `soundEnabled: false` — cảnh báo AQI lỗi/thiếu hoặc giới hạn lượt gọi khi đang chờ.
  - `error` (`priority: "high"`): `role="alert"`, `aria-live="assertive"`, `soundEnabled: true` — mất mạng và lỗi API nghiêm trọng (banner đỏ nổi bật, giữ đến khi được xử lý).
- **Trạng thái trực quan không chỉ dựa vào màu sắc:** Mỗi thông báo có `data-type`, `data-priority`, `aria-atomic="true"`, biểu tượng SVG phân biệt (`info`, `warning`, `alert`, `wifi-off`), nhãn mức độ chữ (`Thông tin`, `Cảnh báo`, `Lỗi nghiêm trọng`), cùng nhãn trạng thái kết nối (`Trực tuyến`, `Ngoại tuyến`, `Đang cập nhật…`, `Lỗi kết nối`) và nhãn **Bản đã lưu** khi hiển thị dữ liệu cache.
- **Âm thanh ngắn bằng Web Audio API (`js/notifications.js`):** Không tải file âm thanh ngoài. Tạo 3 mẫu âm khác biệt cho *mất mạng* (2 nốt giảm dần), *có mạng trở lại* (2 nốt tăng dần) và *lỗi API nghiêm trọng* (3 nốt ngắn). Có chống phát lặp (chỉ phát khi đổi trạng thái + cooldown 3 giây) và không phát khi làm mới bình thường.
- **Cài đặt âm thanh:** Mặc định **tắt** và được lưu riêng tại `localStorage` khóa `weather-air:notification-settings:v1` (không ảnh hưởng `weather-air:cache:v1` và `weather-air:unit:v1`). Do chính sách autoplay của trình duyệt, `AudioContext` chỉ được kích hoạt sau thao tác người dùng (bật công tắc, nhấn **Kiểm tra âm thanh**, hoặc tương tác đầu tiên nếu đã bật ở phiên trước).
- **Rung tùy chọn:** Gọi `navigator.vibrate()` khi thiết bị hỗ trợ và bỏ qua an toàn nếu trình duyệt không hỗ trợ.
- **Giới hạn trình duyệt/AT:** iOS Safari và đa số trình duyệt máy tính không hỗ trợ `navigator.vibrate()`; trình đọc màn hình có thể đọc khác nhau khi một vùng live đổi `role` từ `status` sang `alert`; nếu trình duyệt chặn bộ nhớ cục bộ hoặc không có `AudioContext`, cảnh báo trực quan và ARIA vẫn hoạt động bình thường.

## Dữ liệu và kiến trúc

| File | Trách nhiệm |
| --- | --- |
| `index.html` | HTML ngữ nghĩa, nhãn, các vùng dữ liệu và trạng thái |
| `style.css` | Bố cục responsive, focus, giảm chuyển động, 5 theme |
| `script.js` | Điều phối trạng thái, sự kiện, hủy yêu cầu cũ, cache và timer |
| `js/config.js` | Endpoint, timeout và địa điểm mặc định |
| `js/api.js` | fetch, async/await, Promise.all, geocoding, weather, AQI, định vị |
| `js/model.js` | Chuẩn hóa JSON, WMO, AQI, múi giờ và chuyển đơn vị |
| `js/view.js` | Cập nhật DOM bằng textContent/createElement |
| `js/charts.js` | Chart.js, hai trục, tooltip và cập nhật một instance |
| `js/storage.js` | Cache dữ liệu gần nhất, kiểm tra dữ liệu lưu, đơn vị và lịch sử ngày |
| `js/briefing.js` | Logic thuần: đánh giá 4 trục, câu đọc, khung giờ vàng, so với hôm qua, bộ đọc Web Speech, nhắc đọc |
| `js/sonify.js` | Ánh xạ dữ liệu 24 giờ sang âm thanh và bộ phát Web Audio |
| `js/notifications.js` | `NOTICE_CONFIG`, âm thanh Web Audio API, chống lặp, rung và lưu cài đặt thông báo |
| `server.mjs` | Máy chủ localhost tùy chọn, dùng thư viện chuẩn Node |
| `tests/` | Kiểm thử logic và trang giả lập lỗi để kiểm tra giao diện |
| `vendor/` | Chart.js 4.4.8 và giấy phép MIT |
| `assets/` | SVG nội bộ, font Be Vietnam Pro và giấy phép OFL |

Luồng chính: tên thành phố → geocoding → tọa độ → weather + AQI đồng thời
→ chuẩn hóa JSON → cập nhật DOM, theme và biểu đồ.
Định vị cung cấp tọa độ trực tiếp, không cần geocoding theo tên.

Thời gian dùng Unix seconds + IANA timezone từ API; không ghép chuỗi ngày giờ
rồi mặc định múi giờ thiết bị. Forecast giờ là **24 mốc tiếp theo**, kể từ giờ
tròn đầu tiên không sớm hơn thời điểm dữ liệu hiện tại. Ngày dự báo gồm hôm nay.

## Xử lý lỗi

| Tình huống | Hành vi |
| --- | --- |
| Tên trống/ngắn hoặc không có thành phố | Hiện lỗi dưới ô tìm kiếm, giữ dữ liệu đang xem |
| Người dùng từ chối định vị | Giải thích cách cấp quyền hoặc tìm theo tên |
| HTTP 429 | Đọc Retry-After, báo lỗi HTTP 429 và chặn gọi tiếp trong thời gian chờ |
| HTTP 401/403/5xx, JSON lỗi, mất mạng hoặc quá 12 giây | Phân biệt rõ loại lỗi, hiện banner mức cao, nút thử lại, giữ dữ liệu trước đó với nhãn **Bản đã lưu** |
| Mất mạng khi có/chưa có cache | Banner đỏ `role="alert"` / `aria-live="assertive"`, nút thử lại, nhãn **Ngoại tuyến**; giữ nguyên thành phố cũ nếu có cache |
| Có mạng trở lại | Hiện *"Đã kết nối Internet. Đang cập nhật dữ liệu..."*, tự tải lại địa điểm gần nhất; chỉ xóa thông báo khi thành công |
| AQI lỗi nhưng thời tiết thành công | Hiển thị thời tiết và forecast, AQI đánh dấu thiếu |
| Một giá trị null | Hiển thị “—”, không coi null là 0; biểu đồ để khoảng trống |
| Đổi địa điểm liên tiếp | AbortController và requestId bảo vệ khỏi phản hồi cũ |
| localStorage hỏng, đầy hoặc bị chặn | Bỏ qua dữ liệu lỗi; ứng dụng vẫn hoạt động |
| Chart.js thiếu hoặc lỗi | Bảng 24 giờ vẫn đọc được, thông báo thay thế biểu đồ |

Cache chỉ giữ **bộ dữ liệu thành công gần nhất**, tối đa 24 giờ, gồm địa điểm/tọa độ
và thời điểm tải. Dữ liệu cũ luôn có nhãn “Bản đã lưu”; không gán dữ liệu cũ cho
thành phố mới khi tải thất bại. Có thể xóa dữ liệu trang trong cài đặt trình duyệt.
Không có Service Worker: xem lại khi mất mạng cần trang đã được mở hoặc đang được
phục vụ từ máy chủ cục bộ. Ứng dụng không cam kết khởi động từ máy chủ web từ xa
khi thiết bị hoàn toàn mất kết nối.

## Kiểm thử

Cần Node.js 20 trở lên (khuyến nghị bản LTS đang được hỗ trợ):

```bat
node --test
```

Hoặc `npm test`. Bộ kiểm thử không gọi API thật và không cài dependency.
Kết quả sau nâng cấp: **107/107 kiểm thử đạt** (gồm `model`, `api`, `storage`, `notifications`, `view`, `briefing`, `sonify` và `theme`). Chi tiết ban đầu ở `docs/TEST_RESULTS.md`.

Sau khi chạy máy chủ, mở **http://localhost:8080/tests/browser.html** để kiểm tra
responsive và đủ 20 kịch bản thông báo/lỗi/giọng đọc/theme bằng dữ liệu giả lập (có giả lập
`localStorage`, `navigator.onLine`, `AudioContext`, `navigator.vibrate`, mất mạng/có mạng lại
và đổi thành phố nhanh để kiểm tra `AbortError`). Trang này có nhãn riêng,
cache riêng trong bộ nhớ và không được ứng dụng chính nhập vào. Chọn kịch bản,
chiều rộng, bấm **Chạy kịch bản**, chờ dữ liệu rồi **Kiểm tra bố cục & thông báo**
(hoặc **Kiểm tra UI/a11y giọng đọc** với kịch bản 13-15).

## Giới hạn và nguồn

“Real-time” ở đây là tải dữ liệu mô hình mới nhất nhà cung cấp trả về; không phải
luồng đo trực tiếp từng giây. Thời tiết và AQI có thể có giờ dữ liệu khác nhau.
US AQI không phải VN AQI; giao diện ghi rõ hệ chỉ số và giờ dữ liệu không khí.
Định vị hiển thị “Vị trí của bạn”, không suy đoán tên thành phố qua reverse geocoding.
API miễn phí dành cho sử dụng phi thương mại theo điều khoản hiện hành của nhà cung cấp.
Khi chuyển sang API thương mại có secret, cần backend/proxy giữ secret; không ghi
secret vào JavaScript phía trình duyệt hoặc URL công khai.

- [Weather API](https://open-meteo.com/en/docs)
- [Air Quality API và quy đổi US AQI](https://open-meteo.com/en/docs/air-quality-api)
- [Geocoding API](https://open-meteo.com/en/docs/geocoding-api)
- [Open-Meteo terms](https://open-meteo.com/en/terms)
- [CAMS](https://atmosphere.copernicus.eu/)
- [GeoNames](https://www.geonames.org/)
- [Chart.js](https://www.chartjs.org/docs/latest/)
- [Be Vietnam Pro](https://github.com/google/fonts/tree/main/ofl/bevietnampro)

Giấy phép thư viện giữ tại `vendor/Chart.js-LICENSE.md`; font tại `assets/fonts/OFL.txt`.
