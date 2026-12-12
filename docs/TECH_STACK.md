# TECH_STACK — Kiến trúc & công nghệ

Phiên bản 0.1 (bản nháp). Phiên bản thư viện/giá/giới hạn gói dịch vụ **phải kiểm tra lại tại thời điểm bắt đầu code**; tài liệu này nêu quyết định và lý do, không chốt số phiên bản.

## 1. Kết luận

Giữ nguyên stack bạn đề xuất (Next.js, TypeScript, Tailwind, Supabase, PWA, Web Push, Vercel). Chỉ **bổ sung** vài thành phần và đưa ra vài quyết định có lý do kỹ thuật:

| Quyết định | Lý do |
|---|---|
| Logic nghiệp vụ nằm trong module TypeScript thuần (`src/domain`) + ràng buộc/RPC ở PostgreSQL | Dễ unit test; DB là hàng rào cuối chống trùng job, trùng nhận việc, sai quyền |
| Lập lịch (sync iCal, chuẩn bị 18:00, nhắc, kiểm tra quá hạn) dùng **Supabase `pg_cron` + `pg_net`** gọi route có bảo vệ | Không phụ thuộc gói Vercel; cron chạy lặp vẫn an toàn nhờ `daily_runs.run_key` |
| **Supabase Pro** cho production (không dùng gói miễn phí) | Gói miễn phí có thể tự tạm dừng khi không hoạt động và không đủ bảo đảm sao lưu cho hệ thống vận hành thật |
| **Vercel Pro** (hoặc host khác) cho production | Gói Hobby dành cho mục đích phi thương mại |
| Region gần Đà Nẵng: Supabase Singapore, Vercel `sin1` | Giảm độ trễ cho mạng di động |
| Thêm Zod, Serwist, `node-ical`, `web-push` | Xem mục 2 |

## 2. Thành phần

| Lớp | Lựa chọn | Ghi chú |
|---|---|---|
| Framework | Next.js (App Router), TypeScript `strict` | Server Actions/Route Handlers cho ghi; Server Components cho đọc |
| UI | Tailwind CSS + shadcn/ui (Radix) | Có sẵn khả năng tiếp cận; tự sở hữu code component |
| Lịch | Tự dựng lưới ngày/tuần nhẹ hoặc thư viện lịch; quyết định ở Giai đoạn 3 | Lịch dọn cần làn theo tòa/nhân viên, thư viện chung thường không vừa |
| Dữ liệu client | TanStack Query + Supabase Realtime | Realtime chỉ để *làm mới*; nguồn sự thật luôn là truy vấn DB |
| Validation | Zod ở mọi biên (form, Server Action, payload iCal) | Một schema dùng chung client/server |
| Ngày giờ | `date-fns` + `date-fns-tz`, một module `tz.ts` duy nhất | Cấm dùng `new Date()` rải rác cho ngày nghiệp vụ |
| DB/Auth | Supabase PostgreSQL, RLS bật mọi bảng, Supabase Auth | Migration bằng Supabase CLI, lưu trong git |
| iCal | `node-ical` (kiểm chứng với feed thật) | Chạy ở runtime Node, không Edge |
| PWA | Serwist (service worker), manifest | Chiến lược cache: shell + dữ liệu "stale-while-revalidate", **không cache thao tác ghi** |
| Push | Giao thức Web Push + VAPID, thư viện `web-push` ở server | Khóa VAPID là secret; iOS cần PWA đã cài vào màn hình chính. Không dùng Zalo trong MVP; giữ phương án SMS/Zalo nếu pilot cho thấy push kém tin cậy |
| Test | Vitest (domain), Playwright (E2E), pgTAP/SQL test (RLS & ràng buộc) | RLS và chống trùng phải có test tự động |
| Quan sát | Sentry (lỗi), log có cấu trúc, bảng `ical_sync_runs`/`daily_runs` | Cảnh báo khi cron bỏ lỡ |
| CI/CD | GitHub Actions: lint, typecheck, test, migration dry-run; preview deploy | Staging và Production là hai project Supabase riêng |

## 3. Kiến trúc

```mermaid
flowchart TB
    subgraph Client["Trình duyệt / PWA"]
        UI["Next.js UI"]
        SW["Service Worker: cache + hàng đợi offline + push"]
    end
    subgraph Vercel["Vercel (Next.js)"]
        SA["Server Actions / Route Handlers"]
        DOM["src/domain: quy tắc nghiệp vụ thuần"]
    end
    subgraph Supabase["Supabase"]
        PG[("PostgreSQL + RLS + RPC")]
        AU["Auth"]
        RT["Realtime"]
        CR["pg_cron + pg_net"]
        VT["Vault: iCal URL"]
    end
    UI --> SA
    UI <-->|"subscribe"| RT
    SA --> DOM
    SA --> PG
    AU --> PG
    CR -->|"gọi route có secret"| SA
    SA -->|"tải iCal"| AB["Airbnb"]
    SA -->|"Web Push"| PS["Push service của trình duyệt"]
    PS --> SW
    RT --- PG
```

Nguyên tắc: UI không bao giờ ghi trực tiếp trạng thái job; mọi chuyển trạng thái đi qua RPC. Service-role key chỉ có ở server.

## 4. Lập lịch

| Tác vụ | Tần suất (mặc định) | Idempotency |
|---|---|---|
| Sync iCal | 30 phút | `ical_sync_runs`, so `payload_hash` |
| Chuẩn bị đề xuất ngày mai | 18:00 (giờ VN) = 11:00 UTC | `daily_runs`: `plan:{date}` |
| Nhắc chưa gửi lịch / cảnh báo | 19:30 / 20:00 | `daily_runs` |
| Tính cảnh báo quá tải 14 ngày | sau mỗi sync + hằng đêm | upsert |
| Kiểm tra job chưa phản hồi / quá hạn | 5–10 phút trong 10:00–15:00 | `notifications.dedupe_key` |
| Dọn dữ liệu cũ | hằng tuần | |

Giờ cron của Postgres là UTC; Việt Nam UTC+7 và không có giờ mùa hè nên quy đổi cố định.

## 5. Bảo mật

- RLS bật trên **mọi** bảng, mặc định từ chối; chính sách theo vai trò (xem DATABASE 5.3), có test tự động.
- Khóa `anon` công khai là bình thường; **service-role key, VAPID private key, cron secret** chỉ ở biến môi trường server, không bao giờ có tiền tố `NEXT_PUBLIC_`, không commit; quét secret trong CI.
- URL iCal chứa token → xem là secret, lưu trong Vault, không trả về client, cleaner không đọc được.
- Route cron xác thực bằng secret + so sánh thời gian hằng định; giới hạn tốc độ cho đăng nhập và các route công khai.
- Kiểm tra đầu vào bằng Zod; truy vấn tham số hóa; escape khi hiển thị ghi chú/ tên khách.
- CSP, cookie `HttpOnly/Secure/SameSite`, bật xác thực hai bước cho Admin (nếu nền tảng hỗ trợ).
- Audit log bất biến; nhật ký không chứa dữ liệu nhạy cảm.
- Dữ liệu cá nhân: lưu tối thiểu; cân nhắc yêu cầu pháp lý về bảo vệ dữ liệu cá nhân tại Việt Nam khi lưu thông tin khách (nên tham khảo chuyên gia pháp lý).

## 6. Sao lưu & khôi phục

| Lớp | Phương án |
|---|---|
| Nền tảng | Backup hằng ngày của Supabase Pro; cân nhắc PITR nếu cần mất dữ liệu tính bằng phút (Q14) |
| Ngoài nền tảng | `pg_dump` mã hóa hằng tuần/hằng ngày bằng GitHub Actions → kho lưu trữ riêng (không nằm cùng nhà cung cấp) |
| Mã nguồn & schema | Git + migration; có thể dựng lại hệ thống từ repo |
| Diễn tập | Mỗi quý khôi phục vào project staging và chạy bộ kiểm tra nhất quán (số booking, job không trùng, RLS) |
| Chế độ hạ cấp | Nếu hệ thống hỏng: xuất lịch hôm nay/ngày mai ra PDF/CSV tự động (hoặc nút "xuất lịch") để vận hành thủ công |

Mục tiêu đề xuất (chờ bạn xác nhận): RPO ≤ 24h (hoặc phút nếu bật PITR), RTO ≤ 4h.

## 7. Phương án đã cân nhắc và không chọn

- **App native:** tốn công, PWA đủ cho 2 nhân viên. Đổi lại phải chấp nhận hạn chế push trên iOS (phải cài vào màn hình chính).
- **Firebase:** NoSQL không hợp với dữ liệu quan hệ và ràng buộc nhiều như job/phân công.
- **Google Calendar/Sheets làm lõi:** không có ràng buộc, quyền và audit theo yêu cầu.
- **Hàng đợi/dịch vụ riêng (Redis, worker):** chưa cần ở quy mô này; `pg_cron` + bảng trạng thái là đủ, thêm sau nếu cần.

## 8. Chi phí & vận hành (ước lượng định tính)

Chi phí cố định hằng tháng chủ yếu là Supabase Pro và Vercel Pro (mức giá cần kiểm tra khi triển khai); Sentry và GitHub Actions dùng gói miễn phí được ở quy mô này. SMS/Zalo (nếu thêm làm kênh dự phòng) tính phí theo tin nhắn.
