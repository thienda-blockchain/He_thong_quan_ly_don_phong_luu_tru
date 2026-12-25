-- Cấp quyền bảng tường minh cho Data API.
-- Supabase không còn tự cấp quyền cho bảng mới trong schema public (xem changelog 45329);
-- thiếu GRANT thì mọi truy vấn báo "permission denied" (mã 42501) dù RLS đúng.
-- RLS vẫn là hàng rào quyết định ai thấy dòng nào; GRANT chỉ mở "cánh cửa" tới bảng.
-- Quy tắc dự án: mỗi migration tạo bảng mới phải kèm GRANT của chính nó.

grant usage on schema public to authenticated, service_role;

-- Người dùng đã đăng nhập (admin / lễ tân / cleaner): RLS giới hạn từng vai trò.
grant select, insert, update, delete on
  public.profiles,
  public.staff,
  public.staff_availability,
  public.casual_days,
  public.buildings,
  public.rooms,
  public.app_settings
to authenticated;

-- audit_logs: chỉ đọc (ghi qua trigger SECURITY DEFINER; trigger chặn sửa/xóa).
grant select on public.audit_logs to authenticated;

-- Tác vụ phía máy chủ dùng khóa secret (service_role bỏ qua RLS nhưng vẫn cần quyền bảng).
grant select, insert, update, delete on
  public.profiles,
  public.staff,
  public.staff_availability,
  public.casual_days,
  public.buildings,
  public.rooms,
  public.app_settings
to service_role;
grant select on public.audit_logs to service_role;

-- anon (chưa đăng nhập): không có quyền nào, giữ nguyên.
