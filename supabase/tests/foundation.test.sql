-- Test RLS / ràng buộc / audit của migration nền tảng. Chạy bằng superuser, đổi vai trò qua SET ROLE.
\set ON_ERROR_STOP on

-- ---------- Dữ liệu thử (chỉ trong DB test tạm) ----------
insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000a1', 'admin@test'),
  ('00000000-0000-0000-0000-0000000000b1', 'rec@test'),
  ('00000000-0000-0000-0000-0000000000b2', 'rec2@test'),
  ('00000000-0000-0000-0000-0000000000c1', 'cleaner1@test'),
  ('00000000-0000-0000-0000-0000000000c2', 'cleaner2@test');
insert into public.profiles (id, full_name, role, can_assign) values
  ('00000000-0000-0000-0000-0000000000a1', 'Admin', 'admin', false),
  ('00000000-0000-0000-0000-0000000000b1', 'Le tan 1', 'receptionist', false),
  ('00000000-0000-0000-0000-0000000000b2', 'Le tan 2', 'receptionist', true),
  ('00000000-0000-0000-0000-0000000000c1', 'Cleaner 1', 'cleaner', false),
  ('00000000-0000-0000-0000-0000000000c2', 'Cleaner 2', 'cleaner', false);
insert into public.staff (id, profile_id, display_name) values
  ('00000000-0000-0000-0000-0000000005c1', '00000000-0000-0000-0000-0000000000c1', 'Cleaner 1'),
  ('00000000-0000-0000-0000-0000000005c2', '00000000-0000-0000-0000-0000000000c2', 'Cleaner 2');
insert into public.staff_availability (staff_id, work_date, status) values
  ('00000000-0000-0000-0000-0000000005c1', '2026-12-13', 'available'),
  ('00000000-0000-0000-0000-0000000005c2', '2026-12-13', 'available');
insert into public.casual_days (work_date, headcount) values ('2026-12-20', 1);

-- ---------- Dữ liệu tham chiếu đúng với đặc tả ----------
do $$ begin
  assert (select count(*) from public.buildings) = 4, 'phải có 4 tòa';
  assert (select count(*) from public.rooms) = 23, 'phải có 23 phòng';
  assert (select array_agg(n order by b) from (
            select b.code as b, count(*) as n from public.rooms r join public.buildings b on b.id = r.building_id group by b.code) x)
         = array[6, 3, 2, 12]::bigint[], 'số phòng theo tòa phải là 6/3/2/12';
  assert (select array_agg(code order by code) from public.rooms where building_id = (select id from public.buildings where code = '4'))
         = array['101','102','201','202','301','302','401','402','501','502','601','602'], 'mã phòng tòa 4';
  assert (select value from public.app_settings where key = 'clean_minutes_default') = '45'::jsonb, 'mặc định 45 phút';
end $$;

-- ---------- CHECK / UNIQUE ----------
do $$ begin
  begin insert into public.casual_days (work_date, headcount) values ('2026-12-21', 0); raise exception 'phải lỗi';
  exception when check_violation then null; end;
  begin insert into public.rooms (building_id, code, label) select id, '1', 'x' from public.buildings where code = '1'; raise exception 'phải lỗi';
  exception when unique_violation then null; end;
  begin update public.profiles set can_assign = true where role = 'cleaner'; raise exception 'phải lỗi';
  exception when check_violation then null; end;
  begin insert into public.staff_availability (staff_id, work_date, status) values ('00000000-0000-0000-0000-0000000005c1', '2026-12-14', 'partial'); raise exception 'phải lỗi';
  exception when check_violation then null; end;
end $$;

-- ================= CLEANER 1 =================
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c1', false) \gset
do $$
declare n int;
begin
  assert (select count(*) from public.profiles) = 1, 'cleaner chỉ thấy hồ sơ của mình';
  assert (select count(*) from public.staff) = 1, 'cleaner chỉ thấy staff của mình';
  assert (select count(*) from public.staff_availability) = 1, 'cleaner chỉ thấy roster của mình';
  assert (select count(*) from public.casual_days) = 0, 'cleaner không thấy casual_days';
  assert (select count(*) from public.app_settings) = 0, 'cleaner không thấy app_settings';
  assert (select count(*) from public.audit_logs) = 0, 'cleaner không thấy audit';
  assert (select count(*) from public.rooms) = 23, 'cleaner đọc được phòng';
  assert (select count(*) from public.buildings) = 4, 'cleaner đọc được tòa';
  update public.rooms set notes = 'hack'; get diagnostics n = row_count;
  assert n = 0, 'cleaner không sửa được phòng';
  update public.profiles set role = 'admin' where id = auth.uid(); get diagnostics n = row_count;
  assert n = 0, 'cleaner không tự nâng quyền';
  begin insert into public.buildings (code, name) values ('9', 'x'); raise exception 'phải bị chặn';
  exception when insufficient_privilege then null; end;
  begin insert into public.audit_logs (action, table_name) values ('x', 'y'); raise exception 'phải bị chặn';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- ================= LỄ TÂN (không có can_assign) =================
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b1', false) \gset
do $$
declare n int;
begin
  assert (select count(*) from public.profiles) = 5, 'lễ tân thấy mọi hồ sơ';
  assert (select count(*) from public.casual_days) = 1, 'lễ tân đọc casual_days';
  assert (select count(*) from public.audit_logs) = 0, 'lễ tân không đọc audit';
  update public.rooms set notes = 'sửa chữa vòi nước' where code = 'P1'; get diagnostics n = row_count;
  assert n = 1, 'lễ tân sửa được phòng';
  begin insert into public.buildings (code, name) values ('9', 'x'); raise exception 'phải bị chặn';
  exception when insufficient_privilege then null; end;
  begin insert into public.casual_days (work_date, headcount) values ('2026-12-22', 1); raise exception 'phải bị chặn';
  exception when insufficient_privilege then null; end;
  begin insert into public.staff_availability (staff_id, work_date, status) values ('00000000-0000-0000-0000-0000000005c1', '2026-12-15', 'off'); raise exception 'phải bị chặn';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- ================= LỄ TÂN có can_assign =================
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000b2', false) \gset
do $$ begin
  insert into public.staff_availability (staff_id, work_date, status) values ('00000000-0000-0000-0000-0000000005c1', '2026-12-15', 'off');
  assert (select count(*) from public.staff_availability) = 3, 'lễ tân can_assign xếp được roster';
end $$;
reset role;

-- ================= ADMIN =================
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000a1', false) \gset
do $$
declare n int;
begin
  insert into public.casual_days (work_date, headcount, created_by) values ('2026-12-22', 2, auth.uid());
  insert into public.buildings (code, name) values ('5', 'Tòa 5');
  update public.app_settings set value = '50' where key = 'clean_minutes_default'; get diagnostics n = row_count;
  assert n = 1, 'admin sửa được cài đặt';
  update public.app_settings set value = '45' where key = 'clean_minutes_default';
  -- audit ghi đúng người thực hiện
  assert (select count(*) from public.audit_logs where table_name = 'rooms' and action = 'UPDATE' and actor_id = '00000000-0000-0000-0000-0000000000b1'
            and new_data ->> 'notes' = 'sửa chữa vòi nước') = 1, 'audit ghi thao tác của lễ tân';
  assert (select count(*) from public.audit_logs where table_name = 'casual_days' and action = 'INSERT' and actor_id = auth.uid()) >= 1, 'audit ghi thao tác của admin';
  -- audit không sửa/xóa được, kể cả admin
  begin delete from public.audit_logs; raise exception 'phải bị chặn';
  exception when insufficient_privilege then null; end;
  begin update public.audit_logs set action = 'x'; raise exception 'phải bị chặn';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- Ngay cả superuser cũng bị trigger chặn sửa/xóa audit
do $$ begin
  begin delete from public.audit_logs; raise exception 'phải bị chặn';
  exception when insufficient_privilege then null; end;
end $$;

-- ================= Tài khoản bị khóa mất quyền =================
update public.profiles set is_active = false where id = '00000000-0000-0000-0000-0000000000c2';
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000c2', false) \gset
do $$ begin
  assert (select count(*) from public.rooms) = 0, 'tài khoản bị khóa không đọc được phòng';
  assert (select count(*) from public.staff_availability) = 0, 'tài khoản bị khóa không thấy roster';
end $$;
reset role;

-- ================= anon bị chặn hoàn toàn =================
set role anon;
do $$ begin
  begin perform count(*) from public.rooms; raise exception 'phải bị chặn';
  exception when insufficient_privilege then null; end;
  begin perform count(*) from public.profiles; raise exception 'phải bị chặn';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- ================= Quyền bảng tường minh (GRANT) =================
do $$ begin
  assert has_table_privilege('authenticated', 'public.profiles', 'select'), 'authenticated phải có SELECT profiles';
  assert has_table_privilege('authenticated', 'public.rooms', 'update'), 'authenticated phải có UPDATE rooms';
  assert not has_table_privilege('authenticated', 'public.audit_logs', 'delete'), 'authenticated không được DELETE audit_logs';
  assert not has_table_privilege('authenticated', 'public.audit_logs', 'insert'), 'authenticated không được INSERT audit_logs';
  assert not has_table_privilege('anon', 'public.rooms', 'select'), 'anon không được SELECT rooms';
  assert has_table_privilege('service_role', 'public.profiles', 'select'), 'service_role phải có SELECT profiles';
end $$;

\echo 'foundation.test.sql: OK'
