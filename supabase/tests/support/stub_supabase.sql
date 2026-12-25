-- Giả lập tối thiểu những gì Supabase cung cấp sẵn, CHỈ dùng cho test cục bộ/CI.
-- (Không bao giờ chạy trên Supabase thật.)
do $$ begin
  if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated nologin; end if;
  if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role nologin bypassrls; end if;
end $$;

create schema if not exists auth;
create table auth.users (id uuid primary key default gen_random_uuid(), email text);
create function auth.uid() returns uuid language sql stable as $$
  select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid
$$;

grant usage on schema public, auth to anon, authenticated, service_role;
grant execute on function auth.uid() to anon, authenticated;
-- Supabase (dự án tạo từ 2026, và mọi dự án từ 30/10/2026) KHÔNG còn tự cấp quyền bảng cho
-- anon/authenticated/service_role: migration phải GRANT tường minh. Vì vậy ở đây không có
-- 'alter default privileges ... grant ...' để test bắt được lỗi "permission denied" (42501).
