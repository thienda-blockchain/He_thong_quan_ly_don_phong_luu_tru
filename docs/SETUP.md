# SETUP — Chạy thử trên máy

## 1. Yêu cầu
Node.js ≥ 20.9, Git. Đã có project Supabase `housekeeping` với 2 migration đã chạy.

## 2. Lấy khóa Supabase (đừng dán vào chat)
Trong project `housekeeping`: nút **Connect** hoặc **Project Settings → API Keys**.
- Project URL → `NEXT_PUBLIC_SUPABASE_URL`
- Khóa công khai (anon / publishable) → `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- Khóa bí mật (service_role / secret) → `SUPABASE_SERVICE_ROLE_KEY` — **chỉ ở máy/server, không chia sẻ, không commit**.

## 3. Chạy
```
npm ci
cp .env.example .env.local     # Windows PowerShell: Copy-Item .env.example .env.local
# mở .env.local, điền 3 giá trị ở trên
npm run dev
```
Mở http://localhost:3000, đăng nhập bằng tài khoản admin đã tạo.

## 4. Kiểm tra nhanh
1. Đăng nhập admin ⇒ vào `/dashboard`.
2. Menu "Người dùng" ⇒ tạo thử 1 lễ tân và 1 nhân viên vệ sinh.
3. Đăng xuất, đăng nhập bằng nhân viên vệ sinh ⇒ vào `/today`; thử gõ `/users` phải bị đưa về `/today`.
4. Dùng admin khóa nhân viên đó ⇒ đăng nhập lại phải thấy trang "Chưa thể truy cập".

## 5. Lỗi thường gặp
- Báo thiếu biến môi trường: chưa tạo `.env.local` hoặc chưa khởi động lại `npm run dev`.
- "Chưa được cấp quyền": tài khoản có trong Authentication nhưng chưa có dòng trong `public.profiles`.
- Tạo người dùng báo thiếu khóa quản trị: chưa điền `SUPABASE_SERVICE_ROLE_KEY`.
