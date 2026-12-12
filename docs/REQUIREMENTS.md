> **APPROVED** — chủ dự án xác nhận thiết kế ngày 2026-12-12, bao gồm các giả định mặc định nhóm B (Q7–Q13) và Q21. Mọi thay đổi nghiệp vụ sau mốc này phải sửa tài liệu và được duyệt lại.

# REQUIREMENTS — Housekeeping Management System

Phiên bản 0.1 (bản nháp chờ duyệt) · 2026-12-11

## 1. Mục tiêu

Một Web App/PWA giúp vận hành lưu trú (4 tòa, 23 phòng) làm được 4 việc: (1) có một nguồn sự thật duy nhất về booking, (2) tự phát hiện phòng cần dọn mà không bỏ sót và không tạo trùng, (3) đề xuất phân công để quản lý duyệt và gửi lịch bằng một thao tác, (4) theo dõi tiến độ dọn thời gian thực.

**Nguyên tắc xuyên suốt**
- Chính xác nghiệp vụ > ổn định > mở rộng > tốc độ ra mắt.
- Hệ thống không bao giờ tự giao việc khi chưa được quản lý duyệt.
- Hệ thống không bao giờ bịa dữ liệu: sync lỗi thì giữ nguyên dữ liệu cũ, đánh dấu "lỗi/cũ", cảnh báo.
- Không tuyên bố "đã gửi" khi chưa có xác nhận kỹ thuật tương ứng.

## 2. Phạm vi

**Trong MVP:** booking (Airbnb iCal read-only + nhập tay), phòng/tòa, sinh job dọn (3 loại), phân công có duyệt, Cleaner Portal, thông báo (in-app, realtime, Web Push), dashboard, báo cáo cơ bản, phân quyền, audit log, cảnh báo quá tải.

**Ngoài MVP (ghi nhận, làm sau):** xuất iCal ngược cho Airbnb, ghi giá/doanh thu, thanh toán, đồng bộ hai chiều thật với Airbnb API, chụp ảnh nghiệm thu, kiểm kê vật tư, tính lương, đa ngôn ngữ, đổi phòng giữa kỳ (xem Q10).

## 3. Quy mô & ràng buộc vận hành

| Tòa | Phòng | Số phòng |
|---|---|---|
| 1 | 1, 2, 3, 4, 5, 6 | 6 |
| 2 | P1, P2, P3 | 3 |
| 3 | T1, T2 | 2 |
| 4 | 101, 102, 201, 202, 301, 302, 401, 402, 501, 502, 601, 602 | 12 |

- Cửa sổ làm việc 10:30–14:30 = **240 phút/người**. Dọn 1 phòng ≈ 45', chuyển tòa ≈ 15' (cả hai phải cấu hình được).
- Nhân viên không cố định theo tòa và thay đổi theo ngày. Số nhân viên không tăng; khi quá tải quản lý book **casual** bên ngoài hệ thống. Casual **không có tài khoản**; Admin chỉ khai báo "ngày X cần N casual" để hệ thống tính lại công suất và kiểm tra quá tải.
- **Giờ chuẩn (đã chốt):** check-out 11:00, check-in 14:00, nhân viên có mặt từ 10:30. Phòng khách đã trả (lễ tân xác nhận) hoặc phòng trống dọn được từ 10:30; phòng khách chưa trả chỉ dọn được từ 11:00. Phòng có check-in cùng ngày phải xong trước **14:00** (không phải 14:30).
- **Hệ quả công suất:** nếu khách chưa trả phòng trước 11:00 thì 30 phút đầu không dùng được cho phòng đó; trường hợp xấu nhất công suất thực chỉ ≈ 210'/người, và nếu toàn bộ là phòng cùng ngày check-in thì ≈ 180'/người (tối đa 4 phòng). Dự báo quá tải dùng kịch bản thận trọng (khách trả đúng 11:00) trừ khi đã có xác nhận trả sớm.

**Công suất lý thuyết (1 người, 240')** — để thấy tại sao cảnh báo quá tải quan trọng:

| Kịch bản | Thời gian | Ghi chú |
|---|---|---|
| 5 phòng cùng 1 tòa | 225' | còn dư 15' |
| 5 phòng, 1 lần chuyển tòa | 240' | vừa khít, không còn dự phòng |
| 4 phòng, 2 lần chuyển tòa | 210' | |
| 6 phòng bất kỳ | ≥ 270' | **vượt cửa sổ** |

→ Tối đa lý thuyết ≈ **10 phòng/ngày cho 2 người** nếu gom tòa hoàn hảo; thực tế an toàn ≈ 7–8. Dự báo tải được tính bằng chính thuật toán đề xuất phân công (gồm cả thời gian di chuyển), không chỉ cộng 45'/phòng.

**Cảnh báo quá tải:** với mỗi ngày D trong cửa sổ nhìn trước (mặc định 14 ngày), tính tải dự báo. Vàng ≥ 80% công suất, đỏ > 100% hoặc không có phương án khả thi. Cảnh báo xuất hiện ngay khi dự báo vượt ngưỡng; **mốc muộn nhất là D−2** (để kịp book casual). Booking mới làm vượt ngưỡng trong vòng 2 ngày → cảnh báo khẩn.

## 4. Vai trò

| Vai trò | Quyền chính |
|---|---|
| ADMIN | Toàn quyền: người dùng, tòa/phòng, booking, phân công, báo cáo, cài đặt, audit log |
| RECEPTIONIST | Booking, phòng, tạo job dọn, theo dõi tiến độ; phân công/gửi lịch **chỉ khi được Admin cấp cờ `can_assign`** |
| CLEANER | Chỉ thấy job của mình; nhận / từ chối / hoàn thành; xem lịch sử của mình |

"Quản lý" trong tài liệu này = ADMIN hoặc RECEPTIONIST có `can_assign`.

## 5. Yêu cầu chức năng

**Xác thực & người dùng**
- FR-01 Admin tạo/khóa tài khoản, gán vai trò; không có tự đăng ký công khai.
- FR-02 Đăng nhập giữ phiên dài trên điện thoại (cleaner không phải đăng nhập lại mỗi ngày).

**Tòa & phòng**
- FR-10 CRUD tòa, phòng (mã phòng, tòa, thời lượng dọn mặc định, ghi chú, trạng thái hoạt động/bảo trì). Xóa mềm.
- FR-11 Danh sách phòng nhóm theo tòa, hiển thị đồng thời occupancy và cleaning status (tách biệt).

**Booking**
- FR-20 Thêm/sửa/hủy booking nhập tay (direct, phone): phòng, check-in, check-out, nguồn, số khách, tên khách (tùy chọn), ghi chú.
- FR-21 Phát hiện trùng phòng + trùng ngày (khoảng nửa mở `[check_in, check_out)`), cảnh báo ngay khi nhập và khi sync.
- FR-22 Hủy là đổi trạng thái (không xóa cứng); lưu lý do.
- FR-23 Xem booking dạng danh sách + lịch theo phòng (timeline).
- FR-24 Quản lý hoặc lễ tân xác nhận khách **trả phòng sớm** ("Khách đã trả phòng", lưu giờ thực) hoặc **được trả muộn** ("Cho trả muộn đến HH:mm"); mỗi xác nhận ghi audit và báo cleaner đang được giao job đó.

**Đồng bộ Airbnb**
- FR-30 Mỗi phòng có thể gắn 1 iCal URL; đồng bộ định kỳ (mặc định 30') + nút "Sync ngay".
- FR-31 Theo dõi trạng thái từng feed: lần thử gần nhất, lần thành công gần nhất, số lỗi liên tiếp, thông báo lỗi, số sự kiện.
- FR-32 Lỗi/feed rỗng bất thường/không phải VCALENDAR → **không áp dụng thay đổi**, đánh dấu "cũ", báo quản lý.
- FR-33 Hệ thống vẫn vận hành đầy đủ khi Airbnb lỗi (nhập tay được, job vẫn sinh từ dữ liệu đã biết).
- FR-34 Sự kiện chặn lịch (owner block, "Not available") lưu như `room_block`, không phải booking, không sinh job.
- FR-35 Khi nhập booking direct/phone, form nhắc lễ tân chặn lịch tương ứng trên Airbnb (vì chưa xuất iCal ngược) và hiển thị cảnh báo trùng nếu Airbnb đã có booking cùng ngày.

**Job dọn**
- FR-40 Tự sinh job CHECKOUT, VACANT_REFRESH theo quy tắc mục 6; STAYOVER tạo tay.
- FR-41 Lễ tân tạo job tay bất kỳ lúc nào (chọn ngày, phòng, ghi chú đặc biệt, loại).
- FR-42 Sync/tính lại nhiều lần không bao giờ tạo job trùng.
- FR-43 Lịch sử dọn phòng append-only; lễ tân có thể "đánh dấu đã sạch" thủ công (có lý do, có audit).
- FR-44 Dịch/hủy job tự động theo thay đổi booking (BR-17, BR-18).

**Phân công**
- FR-50 Với mỗi ngày, sinh **đề xuất** phân công (lưu riêng, chưa phải giao việc).
- FR-51 Quản lý sửa đề xuất: đổi người, đổi thứ tự, chuyển việc, thêm/bớt job.
- FR-52 Quản lý "Duyệt & Gửi": một thao tác, gửi cho tất cả nhân viên liên quan.
- FR-53 Một job chỉ một người đang phụ trách; đồng giao chỉ khi quản lý bật ngoại lệ.
- FR-54 Hiển thị tải từng người (phút / 240'), số lần chuyển tòa, cờ cảnh báo.
- FR-55 Admin khai báo "ngày cần casual" (ngày, số người, ghi chú) để dự báo/kiểm tra quá tải; casual không có tài khoản, không nhận thông báo. Việc giao cho casual do quản lý theo dõi và xác nhận thay mặt (Q21); báo cáo tách được việc do casual làm.

**Cleaner**
- FR-60 Xem job được giao (hôm nay/ngày mai), theo thứ tự đề xuất.
- FR-61 Đồng ý / Từ chối (lý do chọn nhanh) / Hoàn thành — mỗi thao tác 1 chạm.
- FR-62 Xem lịch sử việc của bản thân.
- FR-63 Dùng được khi mạng yếu (hàng đợi offline cho thao tác).
- FR-64 Thẻ việc hiển thị giờ có thể bắt đầu: "Dọn ngay được" (khách đã trả/phòng trống) hoặc "Từ 11:00 — chờ khách trả phòng".

**Thông báo**
- FR-70 In-app + realtime; Web Push trên điện thoại.
- FR-71 Sự kiện: có lịch mới/bổ sung, job bị từ chối, job hoàn thành, job chưa có người nhận, job bị hủy/đổi, feed Airbnb lỗi, cảnh báo quá tải, chưa duyệt lịch đến hạn.
- FR-72 Mỗi thông báo có trạng thái giao nhận trung thực (BR-15).

**Dashboard, báo cáo, cài đặt, audit**
- FR-80 Dashboard: tiến độ hôm nay/ngày mai, job chưa giao, bị từ chối, quá hạn, sức khỏe sync, cảnh báo tải.
- FR-81 Báo cáo: số phòng dọn theo nhân viên/ngày, thời gian hoàn thành, tỷ lệ từ chối, job quá hạn, phòng bị bỏ sót, lịch sử sync.
- FR-90 Cài đặt: múi giờ, giờ làm việc, thời lượng dọn, thời gian di chuyển, ngưỡng cảnh báo, số ngày "phòng trống", giờ chốt lịch.
- FR-91 Audit log mọi thay đổi quan trọng (ai, khi nào, trước/sau).

## 6. Quy tắc nghiệp vụ

- **BR-01 Ba trạng thái tách biệt.** *Booking status* (confirmed, checked_in, checked_out, cancelled, no_show) · *Occupancy* (suy ra từ booking + ngày: occupied / vacant / blocked) · *Cleaning status* (suy ra từ lịch sử dọn: clean / dirty / in_progress / unknown). Phòng trống ≠ phòng sạch.
- **BR-02 Khoảng ngày nửa mở.** Check-out ngày D và check-in ngày D cùng phòng **không** xung đột (same-day turnover).
- **BR-03 CHECKOUT.** Mỗi booking confirmed đến ngày check-out sinh đúng 1 job CHECKOUT, `service_date = check_out`. Nếu check-in kế tiếp cùng ngày thì `deadline = giờ check-in` (mặc định 14:00), ưu tiên cao.
- **BR-04 VACANT_REFRESH.** Xét từng khoảng trống giữa check-out trước và check-in kế tiếp:
  1. Không có booking kế tiếp → **không** sinh job.
  2. Khoảng trống < 3 đêm (cấu hình) → không sinh.
  3. Phòng đã `clean` (có bản ghi dọn sau lần check-out gần nhất) → không sinh.
  4. Có job CHECKOUT đang chờ/đang làm cho lần trước → không sinh (job đó sẽ dọn).
  5. Còn lại (dirty/unknown) → sinh job với ngày dọn mặc định = ngày trước check-in (D−1), hệ thống được phép đề xuất dời sớm hơn để cân tải, tối đa đến ngày check-in.
  Lễ tân yêu cầu thủ công: luôn được.
  *(Cách hiểu này cần bạn xác nhận — Q3.)*
- **BR-05 STAYOVER.** Chỉ tạo tay; chọn ngày, phòng, ghi chú.
- **BR-06 Chống trùng.** Mỗi job có `dedupe_key` xác định; chỉ một job chưa-hủy cho mỗi key (ràng buộc ở DB, không chỉ ở code).
- **BR-07 Lịch sử dọn.** Mỗi lần hoàn thành ghi một dòng bất biến (phòng, thời điểm, người, job). `clean` = tồn tại dòng có `cleaned_at` ≥ thời điểm check-out gần nhất và chưa có lượt lưu trú mới. Lúc go-live, phòng chưa có lịch sử là `unknown`, quản lý phải xác lập baseline.
- **BR-08 Sync lỗi.** Không tạo booking giả định, không hủy booking, không xóa job vì lỗi sync. Booking vắng mặt khỏi feed chỉ bị coi là hủy sau ≥ 2 lần sync thành công liên tiếp và chỉ với booking chưa kết thúc.
- **BR-09 Không tự giao việc.** Đề xuất ≠ giao việc. Chỉ thao tác duyệt của quản lý mới tạo phân công.
- **BR-10 Một job một người** (ràng buộc DB), trừ ngoại lệ do quản lý bật.
- **BR-11 Từ chối.** Thông báo quản lý, job về *Pending Assignment*, không bao giờ tính là hoàn thành, giữ lịch sử lần từ chối.
- **BR-12 Hoàn thành.** Lưu thời điểm (server + thiết bị), người thực hiện, cập nhật dashboard, ghi lịch sử dọn.
- **BR-13 Quá tải.** Xem mục 3.
- **BR-14 Chốt lịch 20:00.** Hệ thống chuẩn bị đề xuất *trước* giờ chốt (mặc định 18:00); nhắc 19:30; cảnh báo nếu 20:00 chưa gửi. Sau 20:00 vẫn sửa và gửi bổ sung; job phát sinh sau mốc gắn cờ `late_addition`.
- **BR-15 Thông báo trung thực.** UI chỉ dùng các mức: *Đã tạo* → *Đã chuyển tới dịch vụ push* → *Nhân viên đã mở/xem*. Không có mức nào được hiển thị nếu chưa có xác nhận tương ứng. Push được dịch vụ nhận ≠ máy đã nhận.
- **BR-16 Phân quyền dữ liệu ở tầng DB (RLS)**, không chỉ ở UI.
- **BR-17 Hủy booking:** job chưa bắt đầu → Cancelled (+ báo nhân viên nếu đã Sent/Accepted); job đã In Progress/Completed giữ nguyên và báo quản lý.
- **BR-18 Đổi ngày check-out:** job CHECKOUT dịch `service_date`; nếu đã Sent → quay về Assigned và gửi lại thông báo thay đổi.
- **BR-19 Giờ bắt đầu sớm nhất.** `earliest_start_at` của job CHECKOUT = giờ khách thực sự trả phòng nếu quản lý/lễ tân đã xác nhận (không sớm hơn giờ nhân viên có mặt, 10:30); nếu khách được đồng ý trả muộn = giờ trả muộn đã xác nhận; nếu chưa có xác nhận nào = giờ check-out chuẩn (11:00). Phòng trống (VACANT_REFRESH, STAYOVER trống) bắt đầu từ 10:30. Planner chỉ xếp job vào khoảng thời gian không sớm hơn `earliest_start_at`.

## 7. Yêu cầu phi chức năng

- **Độ chính xác:** các quy tắc BR-03…BR-18 có unit test + test tích hợp trên DB thật; không có job trùng trong mọi kịch bản test sync lặp.
- **Sẵn sàng:** ngoài giờ làm không cần realtime hoàn hảo; trong 10:30–14:30 ưu tiên cao. Mục tiêu 99.5%/tháng (đề xuất).
- **Hiệu năng:** dữ liệu nhỏ (23 phòng) — ưu tiên đúng và đơn giản hơn tối ưu.
- **Bảo mật:** RLS mọi bảng; secret chỉ ở server; iCal URL coi là secret; HTTPS; kiểm tra đầu vào bằng schema (Zod) ở mọi biên; audit log bất biến.
- **Dự phòng:** backup tự động + bản sao ngoài nền tảng + diễn tập khôi phục (xem TECH_STACK.md).
- **Khả dụng di động:** mobile-first, nút ≥ 48px, chịu mạng yếu.
- **Quan sát:** log có cấu trúc, theo dõi lỗi, cảnh báo cho job sync/cron thất bại.
- **Dữ liệu:** không dùng dữ liệu giả ở production; chỉ seed tòa/phòng thật.
- **Dữ liệu cá nhân:** lưu tối thiểu thông tin khách; không lưu giấy tờ tùy thân.

## 8. Điểm chưa rõ cần bạn quyết định

Mỗi câu có **giả định mặc định**; nếu bạn không phản đối, thiết kế sẽ theo giả định đó.

**A. Đã chốt (2026-12-12)**

| # | Quyết định của bạn | Hệ quả thiết kế |
|---|---|---|
| Q1 | Check-in 14:00, check-out 11:00. Nhân viên có mặt từ 10:30; nếu khách đã trả phòng thì dọn được từ 10:30 | Job CHECKOUT có `earliest_start_at` (xem BR-19); job có check-in cùng ngày phải xong trước 14:00; lễ tân cần nút "Khách đã trả phòng" |
| Q2 | Mỗi phòng một listing và một iCal riêng (23 feed); chưa xuất iCal ngược | Rủi ro trùng Airbnb↔direct cao hơn, bù bằng phát hiện trùng + nhắc lễ tân chặn lịch trên Airbnb (FR-35). Xuất iCal ngược để sau MVP |
| Q3 | Phòng trống ≥ 3 đêm hiểu như BR-04, "sạch" không hết hạn | Giữ nguyên BR-04 |
| Q4 | iPhone + Android, có dùng Zalo | Web Push + in-app; không dùng Zalo nếu push tới được máy cleaner (xem Q19). Cần thử trên cả iPhone và Android thật |
| Q5 | Casual không đăng nhập app (xem Q20) | FR-55: Admin khai báo ngày cần casual để kiểm tra quá tải; casual không là `staff` |
| Q6 | 45 phút/phòng mặc định | 45' cho mọi loại job (kể cả stayover), ghi đè được theo phòng |

**A2. Đã chốt bổ sung (2026-12-12)**

| # | Quyết định của bạn | Hệ quả thiết kế |
|---|---|---|
| Q18 | Quản lý và lễ tân xác nhận khách trả phòng sớm hoặc muộn | FR-24: nút "Khách đã trả phòng" và "Cho trả muộn đến HH:mm"; cập nhật `earliest_start_at`, báo cleaner đang được giao, ghi audit |
| Q19 | Nếu web gửi được thông báo về máy cleaner thì không cần Zalo | Bỏ Zalo khỏi MVP. Nếu pilot cho thấy push không tin cậy (đặc biệt iPhone) sẽ xem lại kênh dự phòng. Khi push chưa xác nhận, quản lý thấy cảnh báo và liên hệ trực tiếp |
| Q20 | Casual không đăng nhập app; Admin chỉ khai báo ngày cần casual để kiểm tra, việc book casual làm ngoài hệ thống | Bảng `casual_days` (ngày, số người); casual không là `staff`, không có tài khoản, không nhận push (FR-55) |

**A3. Câu hỏi mới phát sinh**

| # | Câu hỏi | Giả định mặc định |
|---|---|---|
| Q21 | Khi ngày có casual, việc nào giao cho casual và theo dõi thế nào, vì casual không dùng app? | Mỗi casual tính 1 suất công suất như nhân viên (240', 45'/phòng). Planner thêm làn "Casual (ngoài app)" cho phần việc vượt công suất nhân viên chính; quản lý tự liên hệ và **xác nhận hoàn thành thay mặt** (có audit, gắn nhãn "do casual làm") |

**B. Quan trọng**

| # | Câu hỏi | Giả định mặc định |
|---|---|---|
| Q7 | Ai nhập lịch làm việc (roster) mỗi ngày? Tổng số nhân viên có nhiều hơn 2 (mỗi ngày chọn 2)? | Quản lý nhập roster theo ngày; công suất = số người có mặt |
| Q8 | In Progress: cleaner có nút "Bắt đầu" không? | Có nút tùy chọn; cho phép Hoàn thành thẳng từ Accepted |
| Q9 | Từ chối có bắt buộc lý do? Quá bao lâu không phản hồi thì cảnh báo? | Chọn nhanh lý do (tùy chọn); cảnh báo sau 60' |
| Q10 | Đổi phòng giữa kỳ, booking nhiều phòng? | Booking nhiều phòng: nhiều dòng chung `group_id`. Đổi phòng: ngoài MVP |
| Q11 | Đăng nhập cleaner: email/mật khẩu, OTP SMS (tốn phí), hay PIN? | Email/mật khẩu do Admin tạo, giữ phiên dài |
| Q12 | Giờ hệ thống chuẩn bị đề xuất | 18:00; nhắc 19:30 |
| Q13 | Báo cáo cần gì cụ thể (có tính lương theo phòng không)? | Như FR-81 |

**C. Có thể để sau**

| # | Câu hỏi | Giả định mặc định |
|---|---|---|
| Q14 | Mục tiêu khôi phục (mất tối đa bao nhiêu dữ liệu)? | ≤ 24h; muốn phút thì cần PITR |
| Q15 | Ngân sách hạ tầng/tháng? | Supabase Pro + Vercel Pro (xem TECH_STACK) |
| Q16 | Có dữ liệu booking/lịch sử dọn hiện hữu cần import? | Không import lịch sử; chỉ baseline phòng |
| Q17 | Ngôn ngữ giao diện | Tiếng Việt, cấu trúc sẵn sàng i18n |
