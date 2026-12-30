# CLAUDE.md — Housekeeping Management System

Hướng dẫn cho Claude (Claude Code) khi làm việc trong repo này. Đọc kỹ trước khi làm bất cứ điều gì.

## Trạng thái hiện tại

**THIẾT KẾ ĐÃ ĐƯỢC DUYỆT (2026-12-12). Đang ở Giai đoạn 1 (nền tảng).** Được code theo `docs/DEVELOPMENT_PLAN.md`. Mọi thay đổi nghiệp vụ phải sửa tài liệu và được chủ dự án duyệt trước khi code.

## Dự án là gì

Web App/PWA quản lý booking (Airbnb iCal + nhập tay), phòng, lịch dọn và nhân viên vệ sinh cho 4 tòa, 23 phòng. 2 nhân viên dọn, cửa sổ làm việc 10:30–14:30. Ngôn ngữ giao diện: tiếng Việt. Ngôn ngữ trao đổi với chủ dự án: tiếng Việt. Mã định danh, tên bảng, commit: tiếng Anh.

Tài liệu gốc (nguồn sự thật, đọc trước khi sửa code liên quan):
`docs/REQUIREMENTS.md` · `docs/DATABASE.md` · `docs/WORKFLOW.md` · `docs/UI_DESIGN.md` · `docs/TECH_STACK.md` · `docs/DEVELOPMENT_PLAN.md`

## Ưu tiên

Chính xác nghiệp vụ > ổn định > khả năng mở rộng > tốc độ. Khi yêu cầu mơ hồ: **hỏi**, đừng đoán; câu hỏi chưa chốt nằm ở REQUIREMENTS mục 8. Khi code mâu thuẫn tài liệu: dừng, báo, sửa tài liệu trước (có duyệt).

## Bất biến nghiệp vụ (không bao giờ vi phạm)

1. Không tự giao việc: chỉ thao tác duyệt của quản lý mới tạo phân công. Planner chỉ tạo *đề xuất*.
2. Một job chỉ một người đang phụ trách (trừ ngoại lệ do quản lý bật).
3. Từ chối ⇒ job về Pending Assignment, không bao giờ coi là hoàn thành.
4. Không tạo job trùng: mọi job có `dedupe_key`, ràng buộc unique ở DB; generator phải idempotent.
5. Ba trạng thái tách biệt: booking status, occupancy, cleaning status. Phòng trống ≠ phòng sạch.
6. Sync Airbnb lỗi ⇒ không tạo booking giả định, không hủy booking, không xóa job; chỉ đánh dấu và cảnh báo.
7. Khoảng ngày booking là nửa mở `[check_in, check_out)`; check-out và check-in cùng ngày không xung đột.
8. Không tuyên bố "đã gửi/đã nhận" khi chưa có xác nhận kỹ thuật tương ứng (push 201 ≠ đã đến máy ≠ đã xem).
9. Lịch sử dọn, `job_events`, `audit_logs` là append-only.
10. Không dữ liệu giả ở production; chỉ seed tòa/phòng thật.
11. Job CHECKOUT có `earliest_start_at` (khách chưa trả phòng ⇒ từ 11:00; đã trả ⇒ từ giờ thực, không sớm hơn 10:30); job có check-in cùng ngày phải xong trước 14:00.
12. Casual không có tài khoản; job do casual làm không đi qua push/assignment, quản lý xác nhận thay mặt (có audit, gắn nhãn).
13. Booking chỉ được ghi qua các hàm RPC (`create_booking`, `update_booking`, `cancel_booking`, …), không `INSERT/UPDATE` trực tiếp; trùng lịch dùng khoảng nửa mở và chỉ Admin được ghi đè (kèm lý do). Mã lỗi `HK4xx` được ánh xạ sang tiếng Việt ở `src/domain/booking-errors.ts`.
14. Liên kết iCal Airbnb là bí mật: chỉ nằm ở `ical_feed_secrets`, không trả về client, không ghi log/audit, không đưa vào thông báo lỗi. Khi đồng bộ lỗi hoặc dữ liệu bất thường ⇒ không đổi gì; chỉ hủy booking sau ≥ 2 lần đồng bộ thành công liên tiếp mà vắng mặt; không bao giờ hủy booking đã kết thúc hay đang ở. Không lưu mô tả/điện thoại khách từ Airbnb. Dữ liệu kiểm thử iCal phải là bản đã làm sạch (repo công khai).
15. Việc dọn do hàm thuần `generateJobs` tính và `apply_job_plan` áp dụng; không `INSERT/UPDATE` trực tiếp `cleaning_jobs`. Mỗi việc có `dedupe_key` (chống trùng ở database). Việc quản lý đã hủy tay (`cancelled_by_user`) không được tạo lại; việc đã giao chỉ cảnh báo, không tự hủy/dời; việc tạo tay không bị hệ thống đụng tới. "Sạch" chỉ suy ra từ `room_cleaning_log` (bất biến); phòng chưa có bản ghi dọn là "chưa rõ", không bao giờ coi là sạch. Hệ thống không tự giao việc.

## Quy ước kỹ thuật

- Stack: Next.js (App Router) · TypeScript `strict` · Tailwind + shadcn/ui · Supabase (Postgres, Auth, Realtime, `pg_cron`) · Zod · Vitest · Playwright.
- Quy tắc nghiệp vụ nằm ở `src/domain` (hàm thuần, không import framework). Ràng buộc/chuyển trạng thái quan trọng phải **có thêm** ở DB (constraint, RPC), không chỉ ở code.
- Chuyển trạng thái job chỉ qua RPC `transition_job`/`accept_job`/… — không `UPDATE status` trực tiếp.
- Ngày nghiệp vụ dùng `date` theo `Asia/Ho_Chi_Minh`; thời điểm dùng `timestamptz` UTC. Chỉ dùng module `src/lib/tz.ts` để tính ngày; cấm `new Date()` rải rác cho ngày nghiệp vụ.
- Mọi dữ liệu vào (form, action, iCal) validate bằng Zod.
- RLS bật mọi bảng, mặc định từ chối. Bảng/chính sách mới phải kèm test RLS.
- Migration: file SQL trong `supabase/migrations`, chỉ tiến (forward-only), không sửa migration đã áp dụng.
- **Mỗi bảng/hàm mới phải kèm GRANT tường minh** trong chính migration tạo ra nó (Supabase không còn tự cấp quyền cho bảng mới trong `public`; thiếu GRANT ⇒ lỗi `permission denied`, mã 42501). RLS quyết định ai thấy dòng nào, GRANT chỉ mở quyền truy cập bảng.

## Bảo mật

- Không bao giờ in/commit secret. Service-role key, VAPID private key, cron secret, iCal URL chỉ ở server/Vault, không tiền tố `NEXT_PUBLIC_`.
- Không log dữ liệu cá nhân của khách hoặc token.
- Không thêm dependency mới khi chưa nêu lý do; ghim phiên bản cụ thể, tránh bản mới phát hành dưới 14 ngày.

## Cấu trúc thư mục dự kiến

```
housekeeping/
├─ CLAUDE.md
├─ docs/                      # tài liệu thiết kế (nguồn sự thật)
├─ supabase/
│  ├─ migrations/             # SQL forward-only
│  ├─ tests/                  # pgTAP: RLS, ràng buộc, RPC
│  └─ seed/                   # chỉ tòa/phòng thật
├─ src/
│  ├─ app/
│  │  ├─ (auth)/login
│  │  ├─ (manager)/           # dashboard, bookings, rooms, calendar, assignments,
│  │  │                       # staff, notifications, reports, settings
│  │  ├─ (cleaner)/           # today, upcoming, history
│  │  └─ api/                 # cron/*, push/*, health
│  ├─ domain/                 # booking, cleaning (generator), planner, state machine, load forecast
│  ├─ server/                 # actions, repositories, ical sync, notifications, push
│  ├─ lib/                    # supabase clients, tz, zod schemas, env, logger
│  ├─ components/             # ui/, bookings/, jobs/, calendar/, cleaner/
│  └─ sw/                     # service worker (Serwist)
├─ tests/                     # unit, integration, e2e
└─ .github/workflows/         # CI, backup
```

## Cách làm việc

1. Đọc tài liệu liên quan; nêu giả định; hỏi nếu mơ hồ.
2. Với thay đổi nghiệp vụ: viết/cập nhật test trước hoặc cùng lúc.
3. Thay đổi nhỏ, có thể review; mỗi PR một mục đích; commit rõ ràng (`feat:`, `fix:`, `docs:`, `test:`).
4. Trước khi báo "xong": chạy lint, typecheck, test; kiểm tra các bất biến ở trên không bị vi phạm; cập nhật tài liệu nếu hành vi đổi.
5. Báo cáo trung thực: nêu rõ phần nào chưa kiểm thử hoặc chưa chạy được; không khẳng định thành công khi chưa kiểm chứng.

## Lệnh thường dùng (điền khi có code)

```
npm ci                 # cài đặt (phiên bản đã ghim, không dùng ^ ~)
npm run typecheck      # tsc --noEmit
npm test               # Vitest: test domain (không cần DB)
npm run test:db        # chạy migration + test RLS trên một database PostgreSQL tạm
                       #   cần psql + quyền superuser (biến PGHOST/PGUSER/PGPASSWORD)
npm run dev            # chạy cục bộ (cần .env.local, xem docs/SETUP.md)
npm run build          # build production (không cần biến môi trường để build)
```

## Thuật ngữ

- **Job**: một công việc dọn một phòng trong một ngày. Loại: CHECKOUT, VACANT_REFRESH, STAYOVER.
- **Plan / đề xuất**: bản phân công do hệ thống tạo, chưa có hiệu lực cho tới khi quản lý duyệt.
- **Quản lý**: ADMIN hoặc RECEPTIONIST có `can_assign`.
- **Same-day turnover**: check-out và check-in cùng ngày cùng phòng.
- **Baseline**: xác lập trạng thái sạch ban đầu cho phòng lúc go-live.
