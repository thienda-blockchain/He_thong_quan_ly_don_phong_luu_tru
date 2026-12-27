-- Test booking: trùng lịch, quyền, phiên bản, chuyển trạng thái, audit.
\set ON_ERROR_STOP on

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000d1', 'admin@test'),
  ('00000000-0000-0000-0000-0000000000d2', 'rec@test'),
  ('00000000-0000-0000-0000-0000000000d3', 'cleaner@test');
insert into public.profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-0000000000d1', 'Admin', 'admin'),
  ('00000000-0000-0000-0000-0000000000d2', 'Le tan', 'receptionist'),
  ('00000000-0000-0000-0000-0000000000d3', 'Cleaner', 'cleaner');
create temp table t_ids (k text primary key, v text);
grant all on t_ids to authenticated;
insert into t_ids select 'room101', id::text from public.rooms where code = '101';
insert into t_ids select 'room102', id::text from public.rooms where code = '102';

-- ================= LỄ TÂN =================
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d2', false) \gset
do $$
declare r public.bookings; rid uuid := (select v::uuid from t_ids where k = 'room101');
begin
  r := public.create_booking(rid, 'direct', '2026-12-10', '2026-12-12', 'Khach A', 2, null);
  assert r.status = 'confirmed' and r.version = 1 and r.created_by = auth.uid(), 'tạo booking đầu tiên';
  insert into t_ids values ('b1', r.id::text);

  -- same-day turnover: check-out 12 và check-in 12 KHÔNG xung đột
  r := public.create_booking(rid, 'phone', '2026-12-12', '2026-12-14', 'Khach B', 1, null);
  insert into t_ids values ('b2', r.id::text);

  begin perform public.create_booking(rid, 'direct', '2026-12-11', '2026-12-13'); raise exception 'phải lỗi';
  exception when sqlstate 'HK409' then null; end;
  begin perform public.create_booking(rid, 'direct', '2026-12-11', '2026-12-13', p_override_reason => 'khách VIP'); raise exception 'phải lỗi';
  exception when sqlstate 'HK409' then null; end;

  begin perform public.create_booking(rid, 'direct', '2026-12-20', '2026-12-20'); raise exception 'phải lỗi';
  exception when sqlstate 'HK422' then null; end;
  begin perform public.create_booking(rid, 'airbnb', '2026-12-20', '2026-12-22'); raise exception 'phải lỗi';
  exception when sqlstate 'HK422' then null; end;
  begin perform public.create_booking(gen_random_uuid(), 'direct', '2026-12-20', '2026-12-22'); raise exception 'phải lỗi';
  exception when sqlstate 'HK404' then null; end;

  begin insert into public.bookings (room_id, source, check_in, check_out) values (rid, 'direct', '2027-01-01', '2027-01-02'); raise exception 'phải bị chặn';
  exception when insufficient_privilege then null; end;
  begin update public.bookings set notes = 'hack'; raise exception 'phải bị chặn';
  exception when insufficient_privilege then null; end;
  begin delete from public.bookings; raise exception 'phải bị chặn';
  exception when insufficient_privilege then null; end;

  assert (select count(*) from public.bookings) = 2, 'lễ tân đọc được booking';
  assert (select count(*) from public.booking_conflicts(rid, '2026-12-11', '2026-12-13')) = 2, 'chồng cả 2 booking';
  assert (select count(*) from public.booking_conflicts(rid, '2026-12-12', '2026-12-13', (select v::uuid from t_ids where k='b2'))) = 0, 'loại trừ chính nó, không chạm booking 1 (same-day)';
end $$;

do $$
declare r public.bookings; rid uuid := (select v::uuid from t_ids where k = 'room101'); b1 uuid := (select v::uuid from t_ids where k = 'b1');
begin
  r := public.update_booking(b1, 1, rid, '2026-12-10', '2026-12-12', 'Khach A (sua)', 3, 'ghi chu');
  assert r.version = 2 and r.guest_name = 'Khach A (sua)' and r.guest_count = 3, 'sửa thông tin tăng version';
  begin perform public.update_booking(b1, 1, rid, '2026-12-10', '2026-12-12', 'x', 1, null); raise exception 'phải lỗi';
  exception when sqlstate 'HK412' then null; end;
  begin perform public.update_booking(b1, 2, rid, '2026-12-10', '2026-12-13', 'x', 1, null); raise exception 'phải lỗi';
  exception when sqlstate 'HK409' then null; end;
  r := public.set_late_checkout(b1, 2, '2026-12-12 12:30:00+07');
  assert r.late_checkout_until = '2026-12-12 12:30:00+07'::timestamptz and r.version = 3, 'trả muộn hợp lệ';
  begin perform public.set_late_checkout(b1, 3, '2026-12-13 12:30:00+07'); raise exception 'phải lỗi';
  exception when sqlstate 'HK422' then null; end;
  r := public.update_booking(b1, 3, rid, '2026-12-10', '2026-12-11', 'x', 1, null);
  assert r.late_checkout_until is null, 'đổi ngày check-out xóa giờ trả muộn';
  r := public.update_booking(b1, r.version, (select v::uuid from t_ids where k = 'room102'), '2026-12-10', '2026-12-11', 'x', 1, null);
  assert r.room_id = (select v::uuid from t_ids where k = 'room102'), 'đổi phòng';
end $$;

do $$
declare r public.bookings; rid uuid := (select v::uuid from t_ids where k = 'room101'); b2 uuid := (select v::uuid from t_ids where k = 'b2');
begin
  begin perform public.cancel_booking(b2, 1, '  '); raise exception 'phải lỗi';
  exception when sqlstate 'HK422' then null; end;
  r := public.cancel_booking(b2, 1, 'Khách đổi kế hoạch');
  assert r.status = 'cancelled' and r.cancel_reason = 'Khách đổi kế hoạch', 'hủy có lý do';
  r := public.create_booking(rid, 'direct', '2026-12-12', '2026-12-14', 'Khach C');   -- booking đã hủy không giữ phòng
  insert into t_ids values ('b3', r.id::text);
  begin perform public.cancel_booking(b2, 2, 'lần hai'); raise exception 'phải lỗi';
  exception when sqlstate 'HK422' then null; end;
  begin perform public.update_booking(b2, 2, rid, '2026-12-12', '2026-12-14', 'x', 1, null); raise exception 'phải lỗi';
  exception when sqlstate 'HK422' then null; end;

  r := public.mark_booking_checked_in((select v::uuid from t_ids where k = 'b3'), 1);
  assert r.status = 'checked_in', 'nhận phòng';
  begin perform public.mark_booking_checked_in(r.id, r.version); raise exception 'phải lỗi';
  exception when sqlstate 'HK422' then null; end;
  begin perform public.mark_booking_checked_out(r.id, r.version, now() + interval '1 day'); raise exception 'phải lỗi';
  exception when sqlstate 'HK422' then null; end;
  r := public.mark_booking_checked_out(r.id, r.version, now() - interval '10 minutes');
  assert r.status = 'checked_out' and r.actual_checkout_at is not null, 'trả phòng lưu giờ thực';
  begin perform public.cancel_booking(r.id, r.version, 'quá muộn'); raise exception 'phải lỗi';
  exception when sqlstate 'HK422' then null; end;
end $$;
reset role;

-- ================= ADMIN: override có lý do =================
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d1', false) \gset
do $$
declare r public.bookings; rid uuid := (select v::uuid from t_ids where k = 'room101');
begin
  begin perform public.create_booking(rid, 'direct', '2026-12-13', '2026-12-15'); raise exception 'phải lỗi';
  exception when sqlstate 'HK409' then null; end;
  r := public.create_booking(rid, 'direct', '2026-12-13', '2026-12-15', 'Khach D', 1, null, null, null, null, 'Chủ nhà cho phép ghép phòng');
  assert r.conflict_override_reason = 'Chủ nhà cho phép ghép phòng', 'admin override có lý do';
  assert (select count(*) from public.audit_logs where table_name = 'bookings' and action = 'INSERT' and actor_id = auth.uid()) = 1, 'audit ghi admin';
end $$;
reset role;

do $$ begin
  assert (select count(*) from public.audit_logs where table_name = 'bookings' and action = 'UPDATE'
          and actor_id = '00000000-0000-0000-0000-0000000000d2') >= 5, 'audit ghi thao tác sửa của lễ tân';
end $$;

-- ================= CLEANER: không có quyền =================
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000d3', false) \gset
do $$
declare rid uuid := (select v::uuid from t_ids where k = 'room101');
begin
  assert (select count(*) from public.bookings) = 0, 'cleaner không thấy booking';
  assert (select count(*) from public.booking_conflicts(rid, '2026-12-01', '2027-01-01')) = 0, 'cleaner không thấy trùng lịch';
  begin perform public.create_booking(rid, 'direct', '2027-02-01', '2027-02-03'); raise exception 'phải lỗi';
  exception when sqlstate 'HK403' then null; end;
  begin perform public.cancel_booking((select v::uuid from t_ids where k = 'b1'), 1, 'hack'); raise exception 'phải lỗi';
  exception when sqlstate 'HK403' then null; end;
end $$;
reset role;

-- ================= ANON =================
set role anon;
do $$ begin
  begin perform public.create_booking(gen_random_uuid(), 'direct', '2027-02-01', '2027-02-03'); raise exception 'phải lỗi';
  exception when insufficient_privilege then null; end;
  begin perform count(*) from public.bookings; raise exception 'phải lỗi';
  exception when insufficient_privilege then null; end;
end $$;
reset role;

-- ================= Ràng buộc DB =================
do $$ begin
  begin insert into public.bookings (room_id, source, check_in, check_out, status)
        values ((select v::uuid from t_ids where k = 'room101'), 'direct', '2028-01-01', '2028-01-02', 'cancelled'); raise exception 'phải lỗi';
  exception when check_violation then null; end;
  begin insert into public.bookings (room_id, source, check_in, check_out)
        values ((select v::uuid from t_ids where k = 'room101'), 'direct', '2028-01-05', '2028-01-05'); raise exception 'phải lỗi';
  exception when check_violation then null; end;
end $$;

\echo 'bookings.test.sql: OK'
