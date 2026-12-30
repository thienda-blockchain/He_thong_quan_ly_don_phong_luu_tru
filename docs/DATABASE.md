# DATABASE — Thiết kế cơ sở dữ liệu

Phiên bản 0.1 (bản nháp) · PostgreSQL (Supabase). Đây là **thiết kế**, chưa phải migration.

## 1. Quy ước

- Khóa chính `uuid` (`gen_random_uuid()`); mọi bảng có `created_at`, `updated_at` (`timestamptz`, UTC).
- **Ngày nghiệp vụ** (check-in, check-out, service_date) dùng kiểu `date` theo múi giờ cơ sở `Asia/Ho_Chi_Minh` (UTC+7, không có DST). Thời điểm sự kiện dùng `timestamptz`.
- Xóa mềm (`is_active`/`deleted_at`) cho người, tòa, phòng. Booking/job không xóa cứng.
- Bảng nhật ký (`job_events`, `room_cleaning_log`, `audit_logs`) **append-only**: thu hồi quyền UPDATE/DELETE.
- Chuyển trạng thái job chỉ qua hàm RPC (SECURITY DEFINER, khóa dòng, kiểm tra hợp lệ), không `UPDATE status` trực tiếp từ client.
- Cột `version int` (optimistic concurrency) cho `cleaning_jobs`, `bookings`.

## 2. Sơ đồ quan hệ

```mermaid
erDiagram
    profiles ||--o| staff : "có hồ sơ nhân viên"
    buildings ||--o{ rooms : "chứa"
    rooms ||--o{ bookings : "được đặt"
    rooms ||--o{ room_blocks : "bị chặn"
    rooms ||--o| ical_feeds : "đồng bộ từ"
    ical_feeds ||--o{ ical_sync_runs : "ghi lần chạy"
    ical_feeds ||--o{ bookings : "nguồn"
    rooms ||--o{ cleaning_jobs : "cần dọn"
    bookings ||--o{ cleaning_jobs : "sinh ra"
    cleaning_jobs ||--o{ job_assignments : "các lần giao"
    staff ||--o{ job_assignments : "nhận"
    cleaning_jobs ||--o{ job_events : "dòng thời gian"
    cleaning_jobs ||--o{ room_cleaning_log : "ghi nhận dọn"
    rooms ||--o{ room_cleaning_log : "lịch sử"
    staff ||--o{ staff_availability : "lịch làm"
    assignment_plans ||--o{ assignment_plan_items : "gồm"
    cleaning_jobs ||--o{ assignment_plan_items : "được đề xuất"
    profiles ||--o{ notifications : "nhận"
    notifications ||--o{ notification_deliveries : "kênh gửi"
    profiles ||--o{ push_subscriptions : "thiết bị"
```

## 3. Kiểu liệt kê (enum)

| Enum | Giá trị |
|---|---|
| `user_role` | admin, receptionist, cleaner |
| `booking_source` | airbnb, direct, phone |
| `booking_status` | confirmed, checked_in, checked_out, cancelled, no_show |
| `job_type` | checkout, vacant_refresh, stayover |
| `job_status` | pending_assignment, assigned, sent, accepted, rejected, in_progress, completed, cancelled |
| `job_origin` | system, manual |
| `assignment_status` | assigned, sent, accepted, rejected, in_progress, completed, cancelled, reassigned |
| `plan_status` | draft, approved, superseded, discarded |
| `notification_type` | job_sent, job_changed, job_cancelled, job_rejected, job_completed, job_unassigned, sync_failed, overload_warning, plan_due, … |
| `delivery_channel` | in_app, web_push (mở rộng: sms, zalo) |
| `delivery_status` | queued, accepted_by_provider, failed, expired, seen |

## 4. Bảng

### 4.1 Người dùng & nhân viên
**`profiles`** (1–1 `auth.users`): `id` (= auth uid), `full_name`, `role`, `can_assign bool`, `phone`, `is_active`.
**`staff`** (chỉ nhân viên có tài khoản): `id`, `profile_id` (unique), `display_name`, `is_active`, `max_minutes_override`.
**`staff_availability`**: `staff_id`, `work_date`, `status` (available/off/partial), `start_time`, `end_time`, `note`. `UNIQUE(staff_id, work_date)`. Không có dòng = chưa xếp lịch (không tính vào công suất).
**`casual_days`**: `id`, `work_date` (unique), `headcount`, `status` (needed/booked/cancelled), `note`, `created_by`. Casual **không có tài khoản**; bảng chỉ phục vụ tính công suất và kiểm tra quá tải.

### 4.2 Tòa & phòng
**`buildings`**: `id`, `code`, `name`, `sort_order`, `is_active`.
**`rooms`**: `id`, `building_id`, `code`, `label` (vd "Tòa 4 · 101"), `default_clean_minutes`, `operational_status` (active/maintenance/retired), `notes`. `UNIQUE(building_id, code)`.

### 4.3 Booking & đồng bộ
**`bookings`**: `id`, `room_id`, `source`, `status`, `check_in date`, `check_out date`, `check_in_time`, `check_out_time` (mặc định 14:00/11:00 lấy từ `app_settings`), `actual_checkout_at` (nullable; quản lý/lễ tân bấm "Khách đã trả phòng"), `late_checkout_until` (nullable; được đồng ý trả muộn), `guest_name`, `guest_count`, `notes`, `group_id` (booking nhiều phòng), `feed_id`, `external_uid`, `missing_since timestamptz`, `cancel_reason`, `created_by`, `version`.
- `CHECK (check_out > check_in)`.
- `UNIQUE (feed_id, external_uid) WHERE external_uid IS NOT NULL`.
- Index `(room_id, check_in, check_out)`; GiST trên `daterange(check_in, check_out)` để truy vấn chồng ngày.
- **Trùng lịch:** *không* dùng exclusion constraint cứng, vì dữ liệu Airbnb phản ánh sự thật bên ngoài và không được phép bị từ chối khi sync. Thay vào đó view `v_booking_overlaps` (so sánh nửa mở, bỏ qua `cancelled`) + kiểm tra ở tầng ứng dụng khi nhập tay (chặn, Admin được override có lý do) + cảnh báo khi sync.

**`room_blocks`**: `id`, `room_id`, `start_date`, `end_date`, `reason`, `source`, `feed_id`, `external_uid`. (Sự kiện "Not available"/owner block — không sinh job.)

**`ical_feeds`**: `id`, `room_id` (unique), `url_ref` (tham chiếu Supabase Vault — không lưu URL thô), `is_active`, `last_attempt_at`, `last_success_at`, `consecutive_failures`, `last_error`, `last_payload_hash`.
**`ical_sync_runs`**: `id`, `feed_id`, `started_at`, `finished_at`, `status` (ok/error/rejected_payload), `http_status`, `events_seen`, `created`, `updated`, `marked_missing`, `error_message`. Giữ 90 ngày.

### 4.4 Job dọn
**`cleaning_jobs`**
| Cột | Ý nghĩa |
|---|---|
| `room_id`, `job_type`, `origin` | |
| `service_date date` | ngày cần dọn |
| `deadline_at timestamptz null` | vd giờ check-in kế tiếp (mặc định 14:00) |
| `earliest_start_at timestamptz null` | giờ bắt đầu sớm nhất (BR-19): giờ khách thực trả phòng, hoặc giờ trả muộn đã xác nhận, hoặc 11:00 nếu chưa có xác nhận, hoặc 10:30 với phòng trống |
| `source_booking_id` | CHECKOUT: booking kết thúc · REFRESH: booking kế tiếp · STAYOVER: booking đang ở |
| `dedupe_key text` | xem 5.1 |
| `status job_status` | trạng thái tổng hợp, nguồn sự thật cho UI |
| `estimated_minutes` | |
| `same_day_turnover`, `is_late_addition`, `allow_multiple_assignees` | cờ |
| `handled_by_casual` | job giao cho casual (ngoài app): không có `job_assignments`, không push; quản lý cập nhật trạng thái thay mặt (có audit) |
| `special_notes`, `cancel_reason` | |
| `current_staff_id` | người đang phụ trách (phi chuẩn hóa từ assignment đang hoạt động) |
| `sent_at`, `responded_at`, `started_at`, `completed_at`, `completed_by_staff_id` (null nếu do casual), `completed_marked_by`, `completed_client_at` | mốc thời gian (server + thiết bị) |
| `created_by` (null nếu hệ thống), `version` | |

- `UNIQUE INDEX (dedupe_key) WHERE status <> 'cancelled'`.
- Index `(service_date, status)`, `(room_id, service_date)`, `(current_staff_id, service_date)`.

**`job_assignments`** (mỗi lần giao là một dòng, giữ lịch sử từ chối/chuyển): `id`, `job_id`, `staff_id`, `status`, `route_order`, `planned_start`, `planned_end`, `approved_by`, `approved_at`, `sent_at`, `responded_at`, `reject_reason`, `is_active`, `is_exception`.
- `UNIQUE (job_id) WHERE is_active AND NOT is_exception` → thực thi BR-10.

**`assignment_plans`** / **`assignment_plan_items`**: bản **đề xuất** (BR-09). Plan: `service_date`, `generated_at`, `algorithm_version`, `input_snapshot jsonb`, `status`, `warnings jsonb`, `approved_by`. Item: `plan_id`, `job_id`, `staff_id`, `route_order`, `planned_start`, `planned_end`, `travel_minutes`. Duyệt plan = tạo `job_assignments` trong một transaction.

**`job_events`** (dòng thời gian nghiệp vụ, append-only): `id`, `job_id`, `event_type`, `from_status`, `to_status`, `actor_id`, `actor_role`, `payload jsonb`, `occurred_at`, `client_occurred_at`, `idempotency_key` (unique, chống gửi lặp).

**`room_cleaning_log`** (lịch sử dọn, append-only): `id`, `room_id`, `cleaned_at`, `source` (job/manual), `job_id`, `staff_id`, `note`, `created_by`.

### 4.5 Ba trạng thái tách biệt (suy ra, không lưu trùng)
- **Booking status**: cột `bookings.status`.
- **Occupancy**: view `v_room_occupancy(room_id, date)` = occupied nếu có booking `confirmed|checked_in` phủ ngày; blocked nếu có `room_blocks`; ngược lại vacant.
- **Cleaning status**: view `v_room_cleanliness(room_id)`: so `last_checkout_at` với `max(cleaned_at)` trong `room_cleaning_log`; có job `in_progress` → `in_progress`; không có lịch sử → `unknown`.
Với 23 phòng, view tính trực tiếp là đủ; chỉ materialize nếu đo thấy chậm.

### 4.6 Thông báo
**`notifications`**: `id`, `recipient_id`, `type`, `title`, `body`, `entity_type`, `entity_id`, `dedupe_key`, `created_at`, `seen_at`.
**`notification_deliveries`**: `id`, `notification_id`, `channel`, `status`, `provider_status_code`, `error`, `attempt_count`, `last_attempt_at`. Chỉ `accepted_by_provider` khi dịch vụ push trả HTTP 201; `seen` khi người dùng mở. UI dựa vào đây để thỏa BR-15.
**`push_subscriptions`**: `id`, `profile_id`, `endpoint` (unique), `p256dh`, `auth`, `user_agent`, `last_seen_at`, `revoked_at` (đặt khi push trả 404/410).

### 4.7 Vận hành
**`app_settings`** (`key`, `value jsonb`): múi giờ, giờ làm việc, thời lượng mặc định, thời gian di chuyển, ngưỡng vàng/đỏ, `vacant_threshold_nights`, giờ chuẩn bị/chốt/nhắc lịch, số ngày nhìn trước, tần suất sync. Giá trị đã chốt: check-in 14:00, check-out 11:00, nhân viên có mặt 10:30, thời lượng 45' cho mọi loại job, di chuyển giữa tòa 15'.
**`daily_runs`**: `run_key` (unique, vd `plan:2026-12-12`), `kind`, `started_at`, `finished_at`, `status`, `summary jsonb` — để cron chạy lặp vẫn **idempotent**.
**`audit_logs`**: `id`, `occurred_at`, `actor_id`, `action`, `table_name`, `record_id`, `old_data jsonb`, `new_data jsonb`, `request_id`. Ghi qua trigger trên các bảng quan trọng; không UPDATE/DELETE.

## 5. Quy tắc dữ liệu then chốt

### 5.1 `dedupe_key` (BR-06)
| Loại | Key | Ghi chú |
|---|---|---|
| checkout | `checkout:{booking_id}` | đổi ngày check-out ⇒ **cập nhật** `service_date`, không tạo job mới |
| vacant_refresh (hệ thống) | `refresh:{room_id}:{next_booking_id}` | |
| vacant_refresh (tay) / stayover | `manual:{type}:{room_id}:{service_date}` | tạo lần hai cùng phòng-ngày ⇒ UI hiển thị job đã có |

Job sinh bằng `INSERT … ON CONFLICT DO NOTHING/UPDATE` — an toàn khi sync chạy nhiều lần hoặc hai tiến trình chạy song song.

### 5.2 Đối soát booking Airbnb khi UID đổi
Khi gặp UID lạ: trước tiên so khớp với booking Airbnb hiện có cùng phòng và ngày trùng/gần trùng chưa có trong feed; nếu khớp thì **cập nhật** `external_uid`/ngày thay vì tạo mới + hủy cũ (giảm job bị hủy-tạo-lại). Không khớp mới tạo booking mới.

### 5.3 Phân quyền dữ liệu (GRANT + RLS)
*Hai lớp:* GRANT tường minh mở quyền truy cập bảng cho `authenticated`/`service_role` (Supabase không còn tự cấp cho bảng mới; `anon` không có quyền nào), RLS giới hạn từng dòng theo vai trò.

| Bảng | admin | receptionist | cleaner |
|---|---|---|---|
| bookings, room_blocks | CRUD | CRUD | không |
| buildings, rooms | CRUD | rooms: CRUD; buildings: đọc | chỉ đọc (mã/nhãn phòng, không nhạy cảm; cần để hiển thị job) |
| cleaning_jobs | tất cả | đọc/tạo; đổi trạng thái giao việc nếu `can_assign` | chỉ đọc job có assignment của mình |
| job_assignments / plans | tất cả | nếu `can_assign` | chỉ dòng của mình |
| job_events | đọc tất cả | đọc tất cả | đọc của job mình |
| notifications | của mình | của mình | của mình |
| ical_feeds (URL) | quản trị | chỉ đọc trạng thái | không |
| audit_logs, app_settings | đọc/ghi | đọc (settings) | không |
Cleaner đổi trạng thái **chỉ qua RPC** (`accept_job`, `reject_job`, `start_job`, `complete_job`) kiểm tra "job này đang giao cho tôi và đang ở trạng thái hợp lệ". Service-role key chỉ dùng ở server.

### 5.4 Hàm/RPC booking (đã triển khai, GĐ2)
Ghi booking **chỉ qua hàm** (SECURITY DEFINER, kiểm tra vai trò, khóa theo phòng, kiểm tra phiên bản); client chỉ có quyền SELECT trên `bookings`. Hàm: `create_booking`, `update_booking`, `cancel_booking`, `mark_booking_checked_in`, `mark_booking_checked_out`, `set_late_checkout`, `booking_conflicts`. Mã lỗi: `HK403` không có quyền · `HK404` không tìm thấy · `HK409` trùng lịch · `HK412` sai phiên bản (sửa đồng thời) · `HK422` dữ liệu/trạng thái không hợp lệ. Chỉ Quản trị viên ghi đè được trùng lịch và phải kèm lý do (lưu ở `conflict_override_reason`). Booking Airbnb không sửa tay phòng/ngày (do đồng bộ quản lý).

### 5.4a Đồng bộ Airbnb (đã triển khai, GĐ3)
Bảng `ical_feeds` (trạng thái từng phòng), `ical_feed_secrets` (liên kết bí mật, chỉ `service_role` đọc, **không** có trigger audit), `ical_sync_runs` (nhật ký), `room_blocks` (khoảng chủ nhà chặn); cột mới trên `bookings`: `feed_id, external_uid, external_ref (mã đặt chỗ), missing_since, missing_count, sync_cancelled`. Hàm: `save_ical_feed`/`set_ical_feed_active` (admin), `apply_ical_sync`/`record_ical_sync_failure` (chỉ `service_role`; áp dụng nguyên khối, sai phiên bản ⇒ hủy toàn bộ `HK412`). Chi tiết quy tắc: `docs/SYNC.md`.

### 5.4c Việc dọn (đã triển khai, GĐ4)
Bảng `cleaning_jobs` (khóa chống trùng `dedupe_key`, chỉ mục duy nhất cho việc chưa hủy; cờ `cancelled_by_user` để hệ thống không tạo lại việc người dùng đã hủy), `job_events` và `room_cleaning_log` (cả hai **chỉ thêm**, trigger chặn sửa/xóa kể cả quyền cao). View `v_room_status` (security_invoker, chỉ admin/lễ tân thấy dòng) cho occupancy và cleaning status tách biệt. Hàm: `apply_job_plan` (admin/lễ tân hoặc máy chủ; nguyên khối, sai phiên bản ⇒ hủy toàn bộ `HK412`), `create_manual_job`, `cancel_job`, `complete_job`, `mark_room_clean`. Chi tiết quy tắc: `docs/JOBS.md`.

### 5.4b Hàm/RPC dự kiến (các giai đoạn sau)
`upsert_bookings_from_feed(feed_id, events)` · `generate_cleaning_jobs(from, to)` (idempotent) · `approve_plan_and_send(plan_id)` · `transition_job(job_id, action, expected_version, idempotency_key)` · `accept_job` / `reject_job` / `start_job` / `complete_job` · `mark_room_clean(room_id, note)` · `forecast_load(from, to)`.

### 5.5 Sao lưu & khôi phục
Xem TECH_STACK.md mục 6. Dữ liệu cần khôi phục được: toàn bộ bảng nghiệp vụ + `audit_logs`; `push_subscriptions` có thể dựng lại khi người dùng đăng nhập lại.

### 5.6 Lưu giữ dữ liệu
booking/job/lịch sử dọn/audit: ≥ 2 năm (đề xuất); `ical_sync_runs` 90 ngày; `notification_deliveries` 180 ngày; subscription đã thu hồi xóa sau 30 ngày.
