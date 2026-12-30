# JOBS — Sinh việc dọn phòng (Giai đoạn 4)

## Nguyên tắc
- Việc dọn được **tính từ booking + lịch sử dọn**, bằng hàm thuần `generateJobs` (`src/domain/cleaning/generate.ts`), rồi áp dụng nguyên khối bằng `apply_job_plan` ở database. Chạy lại bao nhiêu lần cũng không tạo trùng (khóa `dedupe_key` + chỉ mục duy nhất cho việc chưa hủy).
- Hệ thống **không bao giờ tự giao việc**; giai đoạn này chỉ tạo việc ở trạng thái "Chưa giao".

## Ba loại việc
| Loại | Khi nào | Ngày dọn | Khóa chống trùng |
|---|---|---|---|
| CHECKOUT (Dọn sau trả phòng) | Mỗi booking còn giữ phòng | Ngày check-out, hoặc ngày khách **thực sự** trả phòng nếu quản lý/lễ tân đã xác nhận | `checkout:<booking>` |
| VACANT_REFRESH (Dọn phòng trống) | Trước booking kế tiếp, khoảng trống ≥ 3 đêm, phòng **chưa sạch**, chưa có việc CHECKOUT sắp dọn | Ngày trước check-in (không lùi về quá khứ) | `refresh:<phòng>:<booking kế tiếp>` |
| STAYOVER (Dọn giữa kỳ) | Chỉ lễ tân tạo tay | Ngày chọn | `manual:stayover:<phòng>:<ngày>` |

- **Giờ bắt đầu sớm nhất** (BR-19): khách đã trả (xác nhận) ⇒ giờ thực, không sớm hơn 10:30; được trả muộn ⇒ giờ trả muộn; chưa có xác nhận ⇒ 11:00. Phòng trống ⇒ 10:30.
- **Same-day turnover:** check-out và check-in cùng ngày ⇒ việc có hạn chót = giờ check-in (mặc định 14:00) và cờ "Khách mới đến trong ngày".
- **Bổ sung muộn:** việc phát sinh sau 20:00 của ngày hôm trước ngày dọn.
- Phòng ngừng sử dụng: không sinh việc. Phòng bảo trì: có việc CHECKOUT, không có refresh.

## "Sạch" được xác định thế nào
Phòng **sạch** khi có bản ghi dọn (`room_cleaning_log`) **sau** lần trả phòng gần nhất. **Chưa rõ** khi chưa có bản ghi dọn nào. Bản ghi dọn chỉ thêm, không sửa/xóa. Ngày bắt đầu dùng hệ thống, vào trang **Phòng** để xác lập các phòng hiện đã sạch (sau khi kiểm tra thực tế), nếu không hệ thống coi là "chưa rõ" và có thể tạo việc dọn trước khi khách đến.

## Khi booking thay đổi (BR-17, BR-18)
| Thay đổi | Việc dọn |
|---|---|
| Hủy booking | Việc **chưa giao** bị hệ thống hủy (kèm lý do); việc đã giao thì chỉ **cảnh báo**, không tự hủy |
| Đổi ngày check-out / khách trả sớm | Việc chưa giao được dời ngày/giờ; đã giao ⇒ cảnh báo |
| Có booking nối liền mới | Việc thành same-day turnover (hạn chót) |
| Quản lý **hủy tay** một việc | Hệ thống **không tạo lại** việc đó |
| Việc đã hoàn thành | Không bị đụng tới |
| Việc tạo tay | Không bao giờ bị hệ thống tạo/hủy |

## Khi nào lịch dọn được tính lại
Sau mỗi thao tác booking, sau đồng bộ Airbnb, khi đánh dấu phòng sạch/hoàn thành việc, bằng nút **Tính lại lịch dọn**, và định kỳ qua `POST /api/cron/generate-jobs` (cần `CRON_SECRET`, xem `docs/SYNC.md` về cách lập lịch sau khi triển khai). `POST /api/cron/ical-sync` cũng tính lại lịch dọn sau khi đồng bộ xong.
