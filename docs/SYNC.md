# SYNC — Đồng bộ lịch Airbnb (iCal)

## Cách hoạt động
1. Admin dán **liên kết iCal xuất từ Airbnb** của từng phòng ở trang **Đồng bộ Airbnb** (`/feeds`). Liên kết được lưu ở bảng `ical_feed_secrets`: người dùng đã đăng nhập không đọc được, không hiển thị lại, không ghi vào nhật ký audit.
2. Máy chủ tải lịch (chỉ https tới tên miền Airbnb, giới hạn thời gian và dung lượng), đọc **chặt chẽ** (gặp thứ không hiểu thì từ chối cả lịch), đối soát với booking hiện có và áp dụng kết quả **trong một giao dịch**.
3. Booking Airbnb chỉ đọc trên giao diện: phòng và ngày do đồng bộ quản lý; ghi chú và thông tin khách vẫn sửa được.

## Quy tắc an toàn (BR-08)
- Tải lỗi, lịch không phải iCal, lịch rỗng bất thường ⇒ **không đổi gì**, ghi lỗi, banner "dữ liệu Airbnb có thể cũ" (sau 2 giờ không có lần thành công).
- Booking vắng mặt khỏi lịch: lần 1 chỉ **đánh dấu**; vắng **2 lần đồng bộ thành công liên tiếp** mới tự hủy. Không bao giờ hủy booking đã kết thúc, và không tự hủy booking đang ở (chỉ cảnh báo).
- Booking hủy tay trong hệ thống mà vẫn còn trên Airbnb: không nhập lại, chỉ cảnh báo. Booking bị đồng bộ hủy rồi xuất hiện lại: được khôi phục.
- Nhận diện booking theo **mã đặt chỗ** (ổn định nhất), rồi UID, rồi đúng cặp ngày. Hệ thống **không lưu** phần mô tả của Airbnb (có 4 số cuối điện thoại khách), chỉ lưu mã đặt chỗ.
- "Airbnb (Not available)" là chủ nhà chặn lịch: lưu ở `room_blocks`, không phải booking, không sinh việc dọn.
- Dữ liệu Airbnb luôn được nhập dù trùng với booking nhập tay (Airbnb là sự thật bên ngoài); trùng lịch được cảnh báo trên giao diện.

## Chạy đồng bộ
- **Thủ công:** nút "Lưu và đồng bộ" / "Đồng bộ ngay" ở `/feeds` (cần `SUPABASE_SERVICE_ROLE_KEY` trong `.env.local`).
- **Định kỳ (chưa bật):** route `POST /api/cron/ical-sync` đồng bộ mọi phòng đang bật, yêu cầu header `Authorization: Bearer <CRON_SECRET>` (`CRON_SECRET` ≥ 24 ký tự). Chỉ có thể bật tự động sau khi ứng dụng được triển khai lên địa chỉ công khai (Vercel).
  - Thử trên máy bạn (Command Prompt): `curl -X POST -H "Authorization: Bearer <CRON_SECRET>" http://localhost:3000/api/cron/ical-sync`
  - Sau khi triển khai, lập lịch 30 phút/lần bằng `pg_cron` + `pg_net` trong Supabase (đặt `CRON_SECRET` trong Supabase Vault, không viết thẳng vào câu lệnh):
    ```sql
    select cron.schedule('ical-sync', '*/30 * * * *', $$
      select net.http_post(
        url := 'https://<tên-miền-của-bạn>/api/cron/ical-sync',
        headers := jsonb_build_object('Authorization', 'Bearer ' || '<CRON_SECRET>'),
        timeout_milliseconds := 55000);
    $$);
    ```

## Tính lại lịch dọn
Sau mỗi lần đồng bộ thành công, lịch dọn được tính lại (nút bấm, và `POST /api/cron/ical-sync`). Route riêng `POST /api/cron/generate-jobs` (cùng `CRON_SECRET`) chỉ tính lại lịch dọn, nên lập lịch chạy thêm mỗi ngày trước giờ chuẩn bị lịch (mặc định 18:00 giờ VN = 11:00 UTC). Xem `docs/JOBS.md`.

## Lấy liên kết trên Airbnb
Lịch của phòng → Availability → Connect calendars → Export calendar → sao chép liên kết. **Liên kết là bí mật** (ai có nó cũng xem được lịch): chỉ dán vào trang `/feeds`, không gửi qua chat hay email.
