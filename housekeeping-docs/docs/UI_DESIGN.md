# UI_DESIGN — Thiết kế giao diện

Phiên bản 0.1 (bản nháp). Wireframe dạng ASCII để thống nhất bố cục; thiết kế hình ảnh chi tiết làm sau khi duyệt.

## 1. Nguyên tắc

1. **Mobile-first**, tối giản, một việc chính mỗi màn hình.
2. **Cleaner ≤ 1 chạm cho mỗi hành động chính**; không form, không menu sâu.
3. **Không chỉ dựa vào màu**: mỗi trạng thái có màu + biểu tượng + chữ.
4. **Nút lớn** (≥ 48px), khoảng cách đủ để bấm bằng ngón cái; hành động phá hủy cần xác nhận hoặc có Hoàn tác.
5. **Trung thực về dữ liệu**: luôn hiển thị "cập nhật lúc …", trạng thái realtime, trạng thái sync Airbnb.
6. Tiếng Việt là mặc định; chuỗi chữ tách khỏi code để sau thêm ngôn ngữ.
7. Quản lý dùng chủ yếu laptop/tablet (sidebar); cleaner chỉ điện thoại (thanh tab dưới).

## 2. Hệ thống trạng thái (chip)

| Trạng thái | Màu | Biểu tượng | Nhãn |
|---|---|---|---|
| Pending Assignment | cam | ⚠ | Chưa giao |
| Assigned | xanh dương nhạt | ✎ | Đã chọn người (chưa gửi) |
| Sent | xanh dương | ➤ | Đã gửi, chờ phản hồi |
| Accepted | xanh lá nhạt | ✓ | Đã nhận |
| In Progress | tím | ▶ | Đang dọn |
| Completed | xanh lá | ✔ | Hoàn thành |
| Rejected | đỏ | ✕ | Bị từ chối |
| Cancelled | xám | ⊘ | Đã hủy |

Cleaning status của phòng: Sạch (xanh) · Chưa dọn (cam) · Đang dọn (tím) · Chưa rõ (xám, đường viền đứt). Occupancy: Có khách · Trống · Bị chặn. Hai nhãn này luôn hiển thị **tách riêng**, không gộp.

## 3. Điều hướng

- **Quản lý (desktop):** sidebar: Dashboard · Booking · Phòng & Tòa · Lịch dọn · Phân công · Nhân viên · Thông báo · Báo cáo · Cài đặt. Chuông thông báo + biểu tượng sức khỏe sync luôn ở thanh trên.
- **Quản lý (mobile):** thanh tab dưới (Dashboard, Lịch dọn, Phân công, Thông báo, Thêm).
- **Cleaner:** 3 tab: *Hôm nay* · *Sắp tới* · *Lịch sử*.

## 4. Các màn hình

### 4.1 Dashboard
Mục đích: biết ngay hôm nay/ngày mai có an toàn không.
```
┌────────────────────────────────────────────────────────┐
│ ⚠ Airbnb: Phòng 301 sync lỗi 3 lần (lần cuối 09:10)    │
├───────────────┬───────────────┬────────────────────────┤
│ Hôm nay       │ Chưa giao  3  │ Cảnh báo tải           │
│ 7/9 hoàn thành│ Bị từ chối 1  │ Thứ Bảy: 112% ⛔       │
│ ███████░░     │ Quá hạn    0  │ Cần book casual trước  │
├───────────────┴───────────────┴────────────────────────┤
│ Tiến độ theo tòa/nhân viên (realtime)                  │
│ Tòa 4  101 ✔ 102 ▶ 201 ➤ 202 ⚠ ...                     │
├────────────────────────────────────────────────────────┤
│ Ngày mai: lịch đã duyệt? [Chưa] → [Xem đề xuất]        │
└────────────────────────────────────────────────────────┘
```
Thành phần: banner sức khỏe sync, thẻ KPI, bảng tiến độ theo tòa, danh sách việc cần chú ý (chưa giao, bị từ chối, chưa phản hồi, quá hạn), trạng thái "đã chuẩn bị/đã duyệt lịch ngày mai".

### 4.2 Booking Management
Danh sách + lọc (nguồn, ngày, phòng, trạng thái) và chuyển sang **timeline theo phòng** (trục ngang là ngày, hàng là phòng nhóm theo tòa). Booking trùng viền đỏ; booking Airbnb có nhãn nguồn và "đồng bộ lúc …". Form thêm/sửa: phòng, ngày (kiểm tra trùng ngay khi chọn), nguồn, số khách, ghi chú. Hủy yêu cầu lý do. Có nút nhanh "Khách đã trả phòng" (lưu giờ thực) và "Cho trả muộn đến …" cho quản lý/lễ tân; form booking direct/phone nhắc chặn lịch trên Airbnb. Banner nổi bật khi feed liên quan đang "cũ".

### 4.3 Building & Room Management
Thẻ theo tòa; mỗi phòng là ô nhỏ với 2 chip: Occupancy và Cleaning status; bấm vào mở ngăn bên: booking hiện tại/tiếp theo, lịch sử dọn, nút "Tạo job dọn", "Đánh dấu đã sạch" (có lý do), cấu hình iCal, trạng thái hoạt động/bảo trì.

### 4.4 Cleaning Calendar
Chế độ Ngày (mặc định) · Tuần · Tháng. Chế độ Ngày có hai cách xem: **theo tòa** và **theo nhân viên** (làn từng người, thanh thời gian 10:30–14:30 với thời gian di chuyển; tràn cửa sổ hiện đỏ). Chip tải mỗi ngày (xanh/vàng/đỏ) ở chế độ Tuần/Tháng. Bấm job mở ngăn chi tiết (loại, nguồn booking, ghi chú, dòng thời gian trạng thái, thao tác).

### 4.5 Staff Management
Danh sách nhân viên (chỉ người có tài khoản); mục "Ngày cần casual": khai báo ngày + số người để kiểm tra quá tải (casual không đăng nhập app), roster theo tuần (lưới nhân viên × ngày: có mặt/nghỉ/một phần), tài khoản đăng nhập, lịch sử khối lượng.

### 4.6 Assignment Management (màn hình quan trọng nhất của quản lý)
```
Ngày 12/12  ·  Đề xuất tạo 18:00  ·  Trạng thái: CHỜ DUYỆT        [Duyệt & Gửi]
┌ Chưa giao (2) ───────────────────────────────────────────────┐
│ 502 · Checkout · deadline 14:00 ⚠      [Kéo thả / Chọn người]│
├ An  (tải 195/240') ─────────────────────────────────────────┤
│ 1 → 2 → 3 → 4   (Tòa 1, 0 lần chuyển)            ✎ Assigned  │
├ Bình (tải 225/240') ────────────────────────────────────────┤
│ 101 → 102 → 201 → P1 (1 lần chuyển)              ✎ Assigned  │
└──────────────────────────────────────────────────────────────┘
Cảnh báo: Tải ngày 14/12 vượt công suất 12%  ·  [Xem]
```
Thao tác: kéo thả/chọn người, đổi thứ tự, chuyển việc, thêm job tay, bật ngoại lệ đồng giao. Khi ngày có khai báo casual, hiện thêm làn "Casual (ngoài app)": job trong làn này do quản lý tự liên hệ và xác nhận hoàn thành thay mặt. Nút **Duyệt & Gửi** hiển thị tóm tắt (bao nhiêu job, bao nhiêu người) trước khi gửi. Sau khi gửi hiển thị trạng thái giao nhận *thật* từng người (đã tạo / dịch vụ push đã nhận / đã mở).

### 4.6b Cleaner Portal (mobile)
```
┌──────────────────────────┐
│ Hôm nay · Thứ Sáu 12/12  │
│ 4 việc · ~3h 15'         │
├──────────────────────────┤
│ 1  Tòa 1 · Phòng 3       │
│    Checkout · xong trước │
│    14:00 ⚠ Ghi chú: ... │
│ ┌────────┐ ┌───────────┐ │
│ │ NHẬN   │ │ TỪ CHỐI   │ │   (khi trạng thái Sent)
│ └────────┘ └───────────┘ │
├──────────────────────────┤
│ 2  Tòa 1 · Phòng 4       │
│ ┌──────────────────────┐ │
│ │     HOÀN THÀNH ✔     │ │   (khi đã Nhận)
│ └──────────────────────┘ │
└──────────────────────────┘
```
Quy tắc: thẻ việc hiển thị giờ có thể bắt đầu ("Dọn ngay được" hoặc "Từ 11:00 — chờ khách trả phòng"); thẻ việc là đơn vị duy nhất; chỉ hiện nút phù hợp trạng thái; Từ chối mở bảng chọn lý do nhanh (tùy chọn, 1 chạm); Hoàn thành không hỏi lại mà hiện thanh "Đã hoàn thành — Hoàn tác" 10 giây; thao tác offline được xếp hàng và có biểu tượng "đang chờ đồng bộ"; thẻ nổi bật các việc "bổ sung" sau 20:00.

### 4.7 Notification Center
Danh sách theo thời gian, lọc loại (cần xử lý / thông tin), đánh dấu đã đọc, điều hướng thẳng tới đối tượng. Quản lý thấy trạng thái giao nhận từng thông báo. Màn hình hướng dẫn bật Push (và hướng dẫn "Thêm vào Màn hình chính" cho iPhone).

### 4.8 Reports
Bộ lọc khoảng ngày; số phòng/ngày theo nhân viên; thời gian từ gửi → phản hồi → hoàn thành; tỷ lệ từ chối; việc quá hạn; phòng bị bỏ sót; nhật ký sync. Xuất CSV.

### 4.9 Settings
Múi giờ, giờ làm việc, thời lượng, thời gian di chuyển, ngưỡng cảnh báo, số đêm "phòng trống", giờ chuẩn bị/nhắc/chốt, tần suất sync, quản lý người dùng & quyền `can_assign`, xem audit log.

## 5. Trạng thái rỗng / lỗi / tải
- Rỗng: nói rõ vì sao rỗng và việc tiếp theo ("Chưa có việc hôm nay").
- Lỗi mạng: giữ dữ liệu đang xem, hiển thị "mất kết nối — dữ liệu lúc 10:42".
- Tải: skeleton, không spinner toàn trang.

## 6. Khả năng tiếp cận & PWA
Tương phản đạt WCAG AA; cỡ chữ ≥ 16px trên mobile; không phụ thuộc màu; hỗ trợ chế độ tối (tùy chọn). Manifest + biểu tượng, chế độ standalone, màn hình offline có ý nghĩa, nhắc cài app ở lần mở đầu của cleaner.
