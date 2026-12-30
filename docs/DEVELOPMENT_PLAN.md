# DEVELOPMENT_PLAN — Kế hoạch phát triển & rủi ro

Phiên bản 0.1 (bản nháp). Ước lượng là **tương đối** (S ≈ 2–3 ngày, M ≈ 1 tuần, L ≈ 2 tuần), cho một lập trình viên, chưa tính thời gian chờ bạn duyệt/trả lời.

## 1. Nguyên tắc triển khai

- Mỗi giai đoạn kết thúc bằng thứ **chạy được, kiểm thử được, demo được**; không sang giai đoạn sau khi tiêu chí hoàn thành chưa đạt.
- Làm theo "lát dọc" quan trọng nhất trước: dữ liệu đúng → sinh job đúng → giao việc đúng → thông báo đúng.
- Quy tắc nghiệp vụ viết test **trước hoặc cùng lúc** với code.
- Mỗi giai đoạn có release lên staging; production chỉ khi qua giai đoạn 8.

## 2. Các giai đoạn

### Giai đoạn 0 — Chốt thiết kế (không code)
Duyệt bộ tài liệu, trả lời Q1–Q6 (chặn thiết kế) và các câu B/C có thể giữ mặc định. Lấy một iCal Airbnb thật (1–2 phòng) để kiểm chứng định dạng.
**Hoàn thành khi:** bạn ghi "APPROVED" vào đầu REQUIREMENTS.md; Q1–Q6 có đáp án. ✅ *Hoàn thành 2026-12-12.*

### Giai đoạn 1 — Nền tảng (M)
Repo, CI, hai môi trường Supabase (staging/production), Auth, vai trò, RLS nền, bảng `buildings/rooms/profiles/staff/app_settings/audit_logs`, seed **tòa/phòng thật** (không dữ liệu giả), khung ứng dụng + PWA shell, test RLS tự động.
**Hoàn thành khi:** đăng nhập 3 vai trò; cleaner không đọc được dữ liệu ngoài phạm vi (test chứng minh); migration chạy sạch từ đầu.

**Tiến độ GĐ1 (2026-12-12 → 25):** ✅ migration + test RLS, đã chạy trên Supabase `housekeeping` · ✅ khung Next.js, đăng nhập, phân luồng theo vai trò, màn hình Người dùng (đã build, kiểm thử chuyển hướng/header; **chưa kiểm thử đăng nhập thật với Supabase**) · ⏳ cần: tạo admin đầu tiên, chạy thử cục bộ, deploy Vercel.

### Giai đoạn 2 — Booking (M)
CRUD booking nhập tay, phát hiện trùng nửa mở, hủy có lý do, timeline theo phòng, audit.
**Hoàn thành khi:** bộ test trùng lịch (kể cả same-day turnover) xanh; nhập trùng bị chặn, Admin override có audit.

**Tiến độ GĐ4 (2026-12-29):** ✅ bảng `cleaning_jobs`/`job_events`/`room_cleaning_log` (lịch sử dọn bất biến), trạng thái phòng suy ra (có khách/trống tách khỏi sạch/chưa dọn), chống trùng ở database · ✅ bộ sinh việc CHECKOUT/VACANT_REFRESH + việc tạo tay, hủy/dời theo thay đổi booking, giờ bắt đầu sớm nhất, same-day turnover, cờ bổ sung muộn (xem `docs/JOBS.md`) · ✅ vòng lặp đầu-cuối TypeScript ↔ PostgreSQL qua 7 tình huống · ✅ trang **Lịch dọn** và **Phòng** (kèm xác lập baseline lúc bắt đầu dùng) · ⏳ chưa thử với Supabase thật; chưa phân công nhân viên (Giai đoạn 5).

**Tiến độ GĐ3 (2026-12-27):** ✅ bộ đọc iCal chặt chẽ + đối soát (nhận diện theo mã đặt chỗ, hủy sau 2 lần vắng liên tiếp) kiểm thử bằng lịch thật đã làm sạch · ✅ migration đồng bộ (bảng, bảo vệ liên kết bí mật, hàm áp dụng nguyên khối) · ✅ vòng lặp đầu-cuối TypeScript ↔ PostgreSQL · ✅ trang `/feeds`, banner cảnh báo, route cron có xác thực · ⏳ chưa thử với Airbnb thật; chưa bật đồng bộ định kỳ (cần triển khai lên địa chỉ công khai, xem `docs/SYNC.md`).

**Tiến độ GĐ2 (2026-12-26):** ✅ migration `bookings` + các hàm (tạo/sửa/hủy/nhận phòng/trả phòng/trả muộn) có test DB, đã kiểm chứng bằng 5 lần cố ý làm hỏng · ✅ giao diện: danh sách + lọc, thêm, chi tiết + thao tác, lịch theo phòng 14 ngày (đã build và kiểm thử chuyển hướng; **chưa thử với Supabase thật**) · ⏳ cần: áp dụng migration lên Supabase, thử tay các màn hình.

### Giai đoạn 3 — Đồng bộ Airbnb (M)
Feed theo phòng (URL trong Vault), parser, phân loại Reserved/Not available, upsert + đối soát UID, `missing_since`, trạng thái feed, cảnh báo lỗi, nút Sync ngay; nhắc lễ tân chặn lịch Airbnb khi nhập booking direct (chưa xuất iCal ngược; xem xét ở giai đoạn sau).
**Hoàn thành khi:** test với feed hỏng/rỗng/HTML/timeout **không làm đổi dữ liệu**; sync lặp 10 lần không đổi gì; mô phỏng sửa/hủy booking cho kết quả đúng.

### Giai đoạn 4 — Lõi job dọn (L) — giai đoạn rủi ro nhất
Job Generator (CHECKOUT, VACANT_REFRESH, STAYOVER tay), `dedupe_key` + chỉ mục unique, `room_cleaning_log`, view occupancy/cleanliness, state machine qua RPC, `job_events`, baseline go-live, dịch/hủy job theo thay đổi booking.
**Hoàn thành khi:** bảng test theo BR-03…BR-18 và các trường hợp biên 1–13, 19, 27 đều xanh; chạy generator song song hai tiến trình không tạo trùng; property test: sync ngẫu nhiên nhiều lần ⇒ tập job không đổi.

### Giai đoạn 5 — Phân công (L)
Roster nhân viên, khai báo ngày cần casual (casual không có tài khoản), nút "Khách đã trả phòng"/"Cho trả muộn" và `earliest_start_at`, Planner (đề xuất), lưu `assignment_plans`, giao diện duyệt/sửa, "Duyệt & Gửi" trong một transaction, chuyển việc, ngoại lệ đồng giao, dự báo tải + cảnh báo quá tải.
**Hoàn thành khi:** không có đường nào tạo assignment mà không qua duyệt (test); planner có test với tình huống quá tải/không khả thi; số lần chuyển tòa và cân tải đúng theo ví dụ mẫu.

### Giai đoạn 6 — Cleaner Portal & thông báo (L)
Cleaner Portal (nhận/từ chối/hoàn thành, hoàn tác), hàng đợi offline, thông báo in-app + Realtime, Web Push (VAPID, đăng ký/thu hồi subscription), trạng thái giao nhận trung thực, nhắc/chưa phản hồi/quá hạn, hướng dẫn cài PWA trên iOS; thử Web Push trên cả iPhone và Android thật, nếu không tin cậy sẽ xem lại kênh dự phòng.
**Hoàn thành khi:** thử trên iPhone và Android thật; tắt mạng rồi bấm Hoàn thành → đồng bộ lại đúng; quản lý không thấy "đã nhận" khi push chưa được xác nhận.

### Giai đoạn 7 — Dashboard, lịch dọn, báo cáo, cài đặt (M)
Dashboard, Cleaning Calendar (ngày/tuần/tháng), Notification Center, Reports + xuất CSV, Settings, màn hình audit log, xuất lịch ngày (chế độ hạ cấp).
**Hoàn thành khi:** các số liệu dashboard khớp truy vấn kiểm chứng độc lập.

### Giai đoạn 8 — Củng cố & chạy song song (M)
Rà soát bảo mật (RLS, secret, CSP), diễn tập khôi phục backup, giám sát/cảnh báo cron, thử tải nhẹ, E2E các luồng chính, tài liệu vận hành. **Chạy song song 1–2 tuần** với quy trình hiện tại (hệ thống đề xuất, con người vẫn làm như cũ) để so sánh và sửa lệch.
**Hoàn thành khi:** 1–2 tuần không có job bị bỏ sót/trùng so với thực tế; backup khôi phục thành công; checklist go-live đạt.

### Giai đoạn 9 — Go-live & theo dõi sát (S + liên tục)
Baseline trạng thái sạch từng phòng, bật sync thật, đào tạo lễ tân/nhân viên (kèm hướng dẫn 1 trang), 2 tuần hỗ trợ sát, kênh phản hồi.
**Rollback:** quay lại quy trình thủ công bằng lịch xuất sẵn; hệ thống chỉ ở chế độ đọc cho tới khi sửa xong.

```mermaid
gantt
    dateFormat  YYYY-MM-DD
    axisFormat  %d/%m
    title Lộ trình tương đối (tuần tính từ ngày duyệt thiết kế)
    section Chuẩn bị
    GĐ0 Chốt thiết kế        :g0, 2026-12-14, 7d
    section Nền tảng
    GĐ1 Nền tảng             :g1, after g0, 7d
    GĐ2 Booking              :g2, after g1, 7d
    GĐ3 Sync Airbnb          :g3, after g2, 7d
    section Lõi
    GĐ4 Job dọn              :g4, after g3, 14d
    GĐ5 Phân công            :g5, after g4, 14d
    GĐ6 Cleaner + Thông báo  :g6, after g5, 14d
    section Hoàn thiện
    GĐ7 Dashboard/Báo cáo    :g7, after g6, 7d
    GĐ8 Củng cố + song song  :g8, after g7, 14d
    GĐ9 Go-live              :g9, after g8, 7d
```
Tổng khoảng **15–17 tuần** theo ước lượng thô; ngày trên biểu đồ chỉ để minh họa độ dài.

## 3. Chiến lược kiểm thử

| Lớp | Công cụ | Phạm vi |
|---|---|---|
| Unit | Vitest | generator, planner, tính ngày/múi giờ, state machine |
| DB | SQL/pgTAP | RLS, ràng buộc unique, RPC chuyển trạng thái |
| Tích hợp | Vitest + Supabase local | sync iCal với feed mẫu (kể cả hỏng), idempotency |
| E2E | Playwright (viewport mobile) | luồng quản lý duyệt/gửi, luồng cleaner nhận/từ chối/hoàn thành |
| Thiết bị thật | thủ công | Web Push iOS/Android, offline |
| Kiểm thử tính chất | Vitest | sync ngẫu nhiều lần ⇒ không trùng job |

## 4. Định nghĩa "Xong" (cho mỗi hạng mục)
Có test tự động cho quy tắc liên quan · không lỗi lint/type · RLS đã kiểm · có audit cho thao tác ghi quan trọng · xử lý đủ trạng thái rỗng/lỗi/tải · cập nhật tài liệu liên quan · không có secret trong repo.

## 5. Bảng rủi ro kỹ thuật

| # | Rủi ro | Mức | Phương án xử lý |
|---|---|---|---|
| R1 | iCal Airbnb chỉ có ngày, không tên khách, trễ cập nhật, có thể giấu booking cũ | Cao | Không suy diễn; chống-hủy-nhầm (≥2 lần sync, chỉ booking chưa kết thúc); cho nhập tay; hiển thị "cập nhật lúc"; kiểm chứng bằng feed thật ở GĐ0 |
| R2 | Double-booking Airbnb ↔ direct do độ trễ đồng bộ | Cao | Chưa xuất iCal ngược nên rủi ro cao hơn: phát hiện trùng + cảnh báo đỏ ngay khi sync, form booking direct nhắc chặn lịch Airbnb, cân nhắc rút ngắn chu kỳ sync và xuất iCal ngược ở giai đoạn sau |
| R3 | Web Push trên iOS cần cài PWA và có thể không tin cậy | Cao | Hướng dẫn cài, kiểm thử thiết bị thật, in-app luôn có, hiển thị giao nhận trung thực, nếu pilot cho thấy push kém tin cậy thì bổ sung kênh dự phòng ở giai đoạn sau; khi push chưa xác nhận, quản lý liên hệ trực tiếp |
| R4 | Tạo job trùng/bỏ sót do đồng thời hoặc sync lặp | Cao | `dedupe_key` + chỉ mục unique, generator idempotent, property test |
| R5 | Cron bỏ lỡ hoặc chạy lặp (đặc biệt 18:00/20:00) | Trung bình | `daily_runs.run_key`, giám sát "lần chạy gần nhất", cảnh báo, nút chạy tay |
| R6 | RLS sai ⇒ lộ dữ liệu | Cao | Mặc định từ chối, test RLS tự động mọi bảng, rà soát ở GĐ8 |
| R7 | Lỗi múi giờ/ngày nghiệp vụ | Trung bình | Một module thời gian duy nhất, test biên nửa đêm, lưu UTC |
| R8 | Dịch vụ miễn phí tạm dừng/mất dữ liệu | Cao | Production dùng gói trả phí, backup ngoài nền tảng, diễn tập khôi phục |
| R9 | Mạng yếu trong tòa nhà | Trung bình | Hàng đợi offline, idempotency key, hiển thị trạng thái chờ đồng bộ |
| R10 | Planner cho đề xuất khó chấp nhận | Trung bình | Thuật toán giải thích được, quản lý luôn sửa được, lưu snapshot để tái hiện, chạy song song ở GĐ8 |
| R11 | Dữ liệu nhập tay sai (lễ tân) | Trung bình | Validate, cảnh báo trùng, audit, hoàn tác/sửa có lý do |
| R12 | Phụ thuộc nhà cung cấp (Supabase/Vercel) | Thấp–TB | Dùng Postgres chuẩn, schema trong git, backup ngoài, logic nằm ở TypeScript thuần |
| R13 | Mở rộng phạm vi (giá, thanh toán, đổi phòng…) | Trung bình | Danh sách "ngoài MVP", thay đổi qua duyệt tài liệu |
| R14 | Rủi ro một người phát triển/bảo trì | Trung bình | Tài liệu, CLAUDE.md, test, quy trình triển khai tự động |
| R15 | Cleaner lúng túng với giao diện/Push | Trung bình | Giao diện 1 chạm, hướng dẫn 1 trang, thử với người thật ở GĐ6/8 |
| R16 | Dữ liệu cá nhân của khách | Trung bình | Lưu tối thiểu, RLS, không lưu giấy tờ, xem lại yêu cầu pháp lý |
