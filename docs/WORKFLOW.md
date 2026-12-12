# WORKFLOW — Quy trình, sơ đồ và trường hợp biên

Phiên bản 0.1 (bản nháp). Sơ đồ viết bằng Mermaid (GitHub/VS Code đều hiển thị được).

## 1. Bức tranh tổng thể

```mermaid
flowchart LR
    A["Airbnb iCal"] -->|"định kỳ 30 phút"| S["Sync Engine"]
    R["Lễ tân nhập tay"] --> B[("Bookings")]
    S -->|"hợp lệ"| B
    S -->|"lỗi"| H["Trạng thái feed: cũ/lỗi + cảnh báo"]
    B --> G["Job Generator (idempotent)"]
    M["Lễ tân tạo job tay"] --> J[("Cleaning Jobs")]
    G --> J
    J --> P["Planner: đề xuất phân công"]
    P --> Q{"Quản lý duyệt?"}
    Q -->|"sửa"| P
    Q -->|"duyệt + gửi"| N["Thông báo"]
    N --> C["Cleaner Portal"]
    C -->|"nhận / từ chối / hoàn thành"| J
    J --> D["Dashboard + Realtime"]
    J --> L[("Lịch sử dọn phòng")]
    L --> G
```

## 2. Đồng bộ Airbnb

```mermaid
flowchart TD
    T["Tới lịch sync (hoặc bấm Sync ngay)"] --> F["Tải iCal (timeout, giới hạn kích thước)"]
    F -->|"lỗi mạng / HTTP != 200"| E1["Ghi sync_run = error; tăng consecutive_failures"]
    F -->|"200"| V{"Là VCALENDAR hợp lệ và không rỗng bất thường?"}
    V -->|"không"| E2["Ghi rejected_payload; KHÔNG áp dụng gì"]
    V -->|"có"| X["Phân loại sự kiện: Reserved = booking; Not available = room_block"]
    X --> U["Upsert theo (feed, UID); đối soát khi UID lạ"]
    U --> Z["Booking vắng mặt: đặt missing_since; hủy khi vắng 2 lần sync thành công liên tiếp và chưa kết thúc"]
    Z --> K["Phát hiện trùng lịch; chạy Job Generator cho các phòng bị ảnh hưởng"]
    E1 --> W{"Lỗi liên tiếp >= ngưỡng?"}
    E2 --> W
    W -->|"có"| NT["Cảnh báo quản lý + banner 'dữ liệu Airbnb có thể cũ'"]
```

Lưu ý về iCal của Airbnb (cần kiểm chứng trên feed thật): thường chỉ có ngày (không có giờ), không có tên khách, booking đã kết thúc có thể biến mất khỏi feed, cập nhật có độ trễ. Vì vậy hệ thống không suy diễn thêm thông tin và không coi "vắng mặt" là "hủy" ngay.

## 3. Sinh job dọn

```mermaid
flowchart TD
    S["Đầu vào: bookings + lịch sử dọn + job hiện có"] --> A{"Booking confirmed có check-out trong cửa sổ?"}
    A -->|"có"| A1["CHECKOUT: key checkout:booking_id, service_date = check_out; nếu có check-in cùng ngày thì deadline + ưu tiên"]
    S --> B{"Khoảng trống giữa 2 booking >= 3 đêm và có booking kế tiếp?"}
    B -->|"không"| B0["Không tạo"]
    B -->|"có"| B1{"Phòng đã clean sau lần check-out gần nhất?"}
    B1 -->|"có"| B0
    B1 -->|"không"| B2{"Đang có job CHECKOUT chờ/đang làm?"}
    B2 -->|"có"| B0
    B2 -->|"không"| B3["VACANT_REFRESH: key refresh:room:next_booking; ngày mặc định D-1 của check-in"]
    S --> C["STAYOVER: chỉ tạo tay, chọn ngày/phòng/ghi chú"]
    A1 --> D["INSERT ... ON CONFLICT (dedupe_key)"]
    B3 --> D
    C --> D
```

## 4. Vòng đời job

```mermaid
stateDiagram-v2
    state "Pending Assignment" as PA
    state "Assigned" as AS
    state "Sent" as SE
    state "Accepted" as AC
    state "Rejected" as RJ
    state "In Progress" as IP
    state "Completed" as CO
    state "Cancelled" as CA

    [*] --> PA: tạo job
    PA --> AS: quản lý duyệt/chọn người
    AS --> PA: quản lý gỡ người
    AS --> SE: quản lý gửi lịch
    SE --> AC: nhân viên đồng ý
    SE --> RJ: nhân viên từ chối
    RJ --> PA: tự động, cùng transaction
    AC --> IP: bắt đầu (tùy chọn)
    AC --> CO: hoàn thành
    IP --> CO: hoàn thành
    AC --> PA: quản lý chuyển việc
    SE --> PA: quản lý chuyển việc
    PA --> CA
    AS --> CA
    SE --> CA
    AC --> CA
    CO --> [*]
    CA --> [*]
```

| Chuyển | Ai được phép | Điều kiện (guard) | Tác dụng phụ |
|---|---|---|---|
| PA → Assigned | Quản lý | job chưa có assignment hoạt động | tạo `job_assignments`; audit |
| Assigned → Sent | Quản lý | người được giao đang có trong roster | tạo thông báo + push; `sent_at` |
| Sent → Accepted | Chính nhân viên được giao | job đang Sent và `current_staff_id` = tôi | `responded_at`; báo quản lý (nhẹ) |
| Sent → Rejected → PA | Chính nhân viên được giao | như trên | assignment = rejected (giữ lý do); **báo quản lý ngay**; không tính hoàn thành |
| Accepted/In Progress → Completed | Chính nhân viên (hoặc quản lý thay mặt, có audit) | không đã Completed/Cancelled | ghi `completed_at`, người làm, `room_cleaning_log`; cập nhật dashboard; báo quản lý |
| bất kỳ (chưa hoàn thành) → Cancelled | Quản lý; hệ thống khi booking hủy | cần lý do nếu đã Accepted/In Progress | báo nhân viên liên quan |
| Completed → mở lại | Quản lý | có lý do; trong 10 phút nhân viên được hoàn tác | ghi `job_events`, audit |

Mọi chuyển trạng thái chạy qua `transition_job` (khóa dòng, kiểm tra `expected_version`, `idempotency_key`) nên hai thao tác đồng thời không thể cùng thắng.

## 5. Quy trình phân công & duyệt

```mermaid
sequenceDiagram
    participant Cron as Bộ lập lịch
    participant Pl as Planner
    participant Mgr as Quản lý
    participant Sys as Hệ thống
    participant Cl as Cleaner
    Cron->>Pl: 18:00 chuẩn bị ngày mai
    Pl->>Pl: Sync, tính lại job, tổng hợp thay đổi, job tồn từ hôm nay
    Pl->>Mgr: Đề xuất (draft) + cảnh báo tải
    Mgr->>Pl: Sửa (đổi người, thứ tự, chuyển việc)
    Mgr->>Sys: Duyệt và Gửi
    Sys->>Sys: Transaction: tạo assignments, job = Sent
    Sys->>Cl: In-app + Web Push (ghi trạng thái giao nhận thật)
    Cl->>Sys: Đồng ý / Từ chối
    Sys->>Mgr: Từ chối, hoặc chưa phản hồi sau 60 phút
    Note over Cron,Mgr: 19:30 nhắc nếu chưa gửi. 20:00 cảnh báo chưa gửi lịch. Sau 20:00 vẫn sửa và gửi bổ sung
```

**Thuật toán đề xuất (xác định, giải thích được).** Bài toán nhỏ (≲ 20 job/ngày, 2 người) nên dùng tìm kiếm có cắt tỉa/quy hoạch động thay vì heuristic mơ hồ:
1. Lọc nhân viên có trong roster ngày đó, cửa sổ làm việc từng người.
2. Chia job cho các nhân viên; trong mỗi người sắp thứ tự gom theo tòa, ưu tiên job có `deadline` sớm.
3. Thời gian một người = Σ(thời lượng job) + 15' × số lần chuyển tòa; lần đến tòa đầu tiên không tính.
4. Ràng buộc cứng: kết thúc ≤ cuối cửa sổ; không bắt đầu trước `earliest_start_at`; job có deadline (check-in cùng ngày, 14:00) phải xong trước deadline.
5. Mục tiêu theo thứ tự: (a) đảm bảo khả thi, (b) tối thiểu số lần chuyển tòa, (c) cân bằng tải (tối thiểu người làm nhiều nhất), (d) ổn định so với đề xuất trước.
6. Không khả thi → vẫn trả bản "ít tệ nhất" kèm cảnh báo và gợi ý: dời VACANT_REFRESH sang ngày nhẹ tải, book casual. **Không bao giờ tự bỏ job.**
Mỗi đề xuất lưu `input_snapshot` + phiên bản thuật toán để tái hiện khi tranh chấp.

## 6. Thông báo trung thực (BR-15)

```mermaid
stateDiagram-v2
    state "Đã tạo (in-app)" as Q
    state "Dịch vụ push đã nhận" as A
    state "Lỗi hoặc hết hạn" as F
    state "Nhân viên đã mở" as S
    [*] --> Q
    Q --> A: push trả 201
    Q --> F: lỗi / 404 / 410
    A --> S: nhân viên mở app
    F --> S: nhân viên thấy trong in-app
```

Thông báo "đã gửi" trên giao diện quản lý chỉ hiển thị đúng mức đã đạt được. Nếu job ở *Sent* mà sau thời gian chờ nhân viên chưa mở, quản lý nhận cảnh báo "chưa xác nhận đã xem".

## 7. Trường hợp biên

**Booking & đồng bộ**
| # | Tình huống | Xử lý |
|---|---|---|
| 1 | Check-out và check-in cùng ngày cùng phòng | Hợp lệ; job CHECKOUT có `same_day_turnover`, deadline = giờ check-in, ưu tiên cao |
| 2 | Hai booking chồng ngày cùng phòng | Tạo cảnh báo trùng, không tự hủy; nhập tay bị chặn (Admin override có lý do); job vẫn sinh theo từng booking |
| 3 | Airbnb đổi UID khi sửa booking | Đối soát theo phòng + ngày trước khi coi là booking mới (DATABASE 5.2) |
| 4 | Booking biến mất khỏi feed | Chỉ sau ≥ 2 lần sync thành công; không hủy booking đã kết thúc (Airbnb có thể ẩn booking cũ) |
| 5 | Feed trả HTML/rỗng với HTTP 200 | Coi là lỗi, bỏ payload, không áp dụng |
| 6 | Sync lỗi kéo dài | Giữ dữ liệu cũ, banner, cảnh báo quản lý; nhập tay vẫn hoạt động |
| 7 | Sự kiện "Not available" | Lưu `room_block`; không job; hiển thị "bị chặn" |
| 8 | Khách gia hạn/rút ngắn | Job CHECKOUT dịch ngày; nếu đã Sent → về Assigned + thông báo đổi |
| 9 | Khách trả phòng sớm trong ngày | Quản lý/lễ tân bấm "Khách đã trả phòng" (lưu giờ thực) ⇒ `earliest_start_at` cập nhật (không sớm hơn 10:30), cleaner được báo "dọn ngay được"; planner cập nhật đề xuất. Khách đi sớm từ hôm trước: "Dọn sớm" đổi `service_date`, cần quản lý giao |
| 10 | No-show | Trạng thái no_show; hủy job chưa bắt đầu; cân nhắc refresh nếu có khách kế tiếp |
| 11 | Booking nhiều phòng | Nhiều dòng chung `group_id` |
| 12 | Phòng bảo trì | Không sinh refresh; vẫn cho tạo job tay sau sửa chữa |
| 13 | Go-live: phòng chưa có lịch sử dọn | `unknown`; quản lý xác lập baseline, tránh vừa bật đã sinh hàng loạt refresh |

**Job & phân công**
| # | Tình huống | Xử lý |
|---|---|---|
| 14 | Job phát sinh sau 20:00 | Gắn `late_addition`, nổi bật, gửi bổ sung |
| 15 | Nhân viên từ chối | Về Pending, báo quản lý, giữ lịch sử; không tự giao lại |
| 16 | Nhân viên không phản hồi trong 60' | Cảnh báo quản lý; không tự chuyển |
| 17 | Hai thao tác nhận đồng thời | `transition_job` khóa dòng + chỉ mục unique; người thua nhận thông báo rõ ràng |
| 18 | Chuyển việc khi đã Accepted | Người cũ nhận thông báo hủy; người mới ở Assigned, phải Gửi lại |
| 19 | Booking hủy khi job đã Sent/Accepted | Job Cancelled + báo nhân viên; nếu In Progress/Completed giữ nguyên + báo quản lý |
| 20 | Quá tải trong ngày | Plan khả thi=false, gợi ý dời refresh/book casual; không bỏ job. Admin khai báo ngày cần casual (số người) ⇒ planner thêm làn "Casual (ngoài app)" và tính lại |
| 21 | Nhân viên nghỉ sát giờ | Roster đổi ⇒ plan lỗi thời + cảnh báo; job Sent của người đó về Pending sau khi quản lý xác nhận |
| 22 | Job không xong trong ngày | Giữ nguyên, nhãn "Quá hạn", vào danh sách tồn của lần chuẩn bị kế tiếp; cảnh báo đỏ nếu có check-in cùng ngày |
| 23 | Bấm Hoàn thành nhầm | Hoàn tác 10 phút; sau đó quản lý mở lại (audit) |
| 24 | Hoàn thành khi offline | Hàng đợi cục bộ; lưu giờ thiết bị + giờ server; nếu job đã bị hủy trong lúc offline → báo xung đột, không ghi đè |
| 25 | Gửi lặp/mạng chập chờn | `idempotency_key` |
| 26 | Làm quá 14:30 | Cho phép, hiển thị cảnh báo, ghi nhận |
| 27 | Hai job STAYOVER cùng phòng-ngày | Chặn theo `dedupe_key`, mở job đã có |

**Thông báo & hệ thống**
| # | Tình huống | Xử lý |
|---|---|---|
| 28 | Từ chối quyền thông báo / subscription hết hạn | Đánh dấu `revoked`; vẫn có in-app; quản lý thấy "chưa xác nhận đã nhận" và liên hệ nhân viên trực tiếp (điện thoại) |
| 29 | Đăng nhập nhiều thiết bị | Mỗi thiết bị một subscription; thông báo gửi tất cả |
| 30 | Realtime mất kết nối | Hiển thị trạng thái kết nối; refetch khi nối lại |
| 31 | Lệch đồng hồ thiết bị | Quyết định logic theo giờ server; giờ thiết bị chỉ để tham khảo |
| 32 | Cron chạy lặp hoặc bỏ lỡ | `daily_runs.run_key` idempotent; kiểm tra "lần chạy gần nhất" trên dashboard + cảnh báo nếu bỏ lỡ |
| 33 | Xóa nhân viên/phòng | Xóa mềm; giữ lịch sử và báo cáo |
| 34 | Lỗi lệch múi giờ ở mốc nửa đêm | Mọi tính toán ngày dùng `Asia/Ho_Chi_Minh` tập trung một chỗ; test biên 23:59/00:01 |
| 35 | Đến 11:00 khách vẫn chưa trả phòng | Job CHECKOUT chưa thể bắt đầu; cleaner thấy "chờ khách trả phòng"; nếu có check-in cùng ngày và còn ít thời gian trước 14:00 ⇒ cảnh báo quản lý; nếu được đồng ý trả muộn, quản lý/lễ tân nhập "Cho trả muộn đến HH:mm" ⇒ `earliest_start_at` dời, cleaner được báo; hệ thống không tự suy diễn |
| 36 | Lễ tân nhập booking direct nhưng quên chặn lịch trên Airbnb | Chưa có iCal ngược: form nhắc chặn lịch; nếu Airbnb sau đó nhận booking trùng thì sync phát hiện và báo đỏ ngay |
| 37 | Job giao cho casual (ngoài app) | Không push, không `job_assignments`; quản lý tự liên hệ, đánh dấu "do casual làm", xác nhận hoàn thành thay mặt (audit); dashboard ghi rõ "ngoài app" và vẫn ghi `room_cleaning_log` |
