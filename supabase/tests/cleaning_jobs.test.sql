-- Test việc dọn: chống trùng, áp dụng kế hoạch nguyên khối, thao tác thủ công, lịch sử dọn bất biến, trạng thái phòng, quyền.
\set ON_ERROR_STOP on

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000f1', 'admin@test'),
  ('00000000-0000-0000-0000-0000000000f2', 'rec@test'),
  ('00000000-0000-0000-0000-0000000000f3', 'cleaner@test');
insert into public.profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-0000000000f1', 'Admin', 'admin'),
  ('00000000-0000-0000-0000-0000000000f2', 'Le tan', 'receptionist'),
  ('00000000-0000-0000-0000-0000000000f3', 'Cleaner', 'cleaner');
create temp table t_ids (k text primary key, v text);
grant all on t_ids to authenticated, service_role;
insert into t_ids select 'r101', id::text from public.rooms where code = '101';
insert into t_ids select 'r102', id::text from public.rooms where code = '102';
insert into t_ids select 'r201', id::text from public.rooms where code = '201';

-- ================= LỄ TÂN =================
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f2', false) \gset
do $$
declare
  r101 uuid := (select v::uuid from t_ids where k = 'r101');
  d date := public.business_today();
  bk public.bookings; j public.cleaning_jobs; res jsonb;
begin
  bk := public.create_booking(r101, 'direct', d + 3, d + 5, 'Khach A');
  insert into t_ids values ('bk', bk.id::text);

  -- áp dụng kế hoạch: tạo job; chạy lại y hệt ⇒ không tạo thêm (chống trùng)
  res := public.apply_job_plan(jsonb_build_object('inserts', jsonb_build_array(
    jsonb_build_object('room_id', r101, 'job_type', 'checkout', 'service_date', d + 5, 'dedupe_key', 'checkout:' || bk.id,
                       'source_booking_id', bk.id, 'estimated_minutes', 45, 'same_day_turnover', false, 'is_late_addition', false,
                       'earliest_start_at', public.business_instant(d + 5, time '11:00')))));
  assert (res ->> 'inserts')::int = 1, 'tạo job checkout';
  res := public.apply_job_plan(jsonb_build_object('inserts', jsonb_build_array(
    jsonb_build_object('room_id', r101, 'job_type', 'checkout', 'service_date', d + 5, 'dedupe_key', 'checkout:' || bk.id, 'source_booking_id', bk.id))));
  assert (res ->> 'inserts')::int = 0, 'chạy lại không tạo trùng';
  assert (select count(*) from public.cleaning_jobs) = 1, 'chỉ một job';
  assert (select count(*) from public.job_events where event_type = 'created') = 1, 'một sự kiện created';
  select * into j from public.cleaning_jobs where dedupe_key = 'checkout:' || bk.id;
  assert j.status = 'pending_assignment' and j.origin = 'system' and j.version = 1 and j.estimated_minutes = 45, 'job mới đúng trạng thái';
  insert into t_ids values ('job1', j.id::text);

  -- cập nhật theo phiên bản; sai phiên bản ⇒ hủy CẢ kế hoạch (nguyên khối)
  res := public.apply_job_plan(jsonb_build_object('updates', jsonb_build_array(
    jsonb_build_object('id', j.id, 'expected_version', 1, 'service_date', d + 6, 'same_day_turnover', true,
                       'earliest_start_at', public.business_instant(d + 6, time '11:00'), 'deadline_at', public.business_instant(d + 6, time '14:00')))));
  assert (res ->> 'updates')::int = 1, 'đổi ngày job';
  select * into j from public.cleaning_jobs where id = j.id;
  assert j.service_date = d + 6 and j.same_day_turnover and j.version = 2, 'job được dời ngày';
  begin
    perform public.apply_job_plan(jsonb_build_object(
      'inserts', jsonb_build_array(jsonb_build_object('room_id', r101, 'job_type', 'checkout', 'service_date', d + 9, 'dedupe_key', 'checkout:khac')),
      'updates', jsonb_build_array(jsonb_build_object('id', j.id, 'expected_version', 1, 'service_date', d + 7))));
    raise exception 'phải lỗi';
  exception when sqlstate 'HK412' then null; end;
  assert (select count(*) from public.cleaning_jobs where dedupe_key = 'checkout:khac') = 0, 'kế hoạch lỗi bị hủy toàn bộ';
end $$;

-- hủy do hệ thống rồi tạo lại cùng khóa (lịch sử giữ nguyên, hai dòng)
do $$
declare d date := public.business_today(); j public.cleaning_jobs := (select c from public.cleaning_jobs c where dedupe_key like 'checkout:%' and status <> 'cancelled');
        r101 uuid := (select v::uuid from t_ids where k = 'r101'); bk uuid := (select v::uuid from t_ids where k = 'bk');
begin
  perform public.apply_job_plan(jsonb_build_object('cancels', jsonb_build_array(jsonb_build_object('id', j.id, 'expected_version', j.version, 'reason', 'Booking đã hủy'))));
  select * into j from public.cleaning_jobs where id = j.id;
  assert j.status = 'cancelled' and not j.cancelled_by_user and j.cancel_reason = 'Booking đã hủy', 'hệ thống hủy, không đánh dấu người dùng';
  perform public.apply_job_plan(jsonb_build_object('inserts', jsonb_build_array(
    jsonb_build_object('room_id', r101, 'job_type', 'checkout', 'service_date', d + 5, 'dedupe_key', 'checkout:' || bk, 'source_booking_id', bk))));
  assert (select count(*) from public.cleaning_jobs where dedupe_key = 'checkout:' || bk) = 2, 'tạo lại sau khi hủy: giữ cả lịch sử';
  assert (select count(*) from public.cleaning_jobs where dedupe_key = 'checkout:' || bk and status <> 'cancelled') = 1, 'chỉ một job đang hoạt động';
  update t_ids set v = (select id::text from public.cleaning_jobs where dedupe_key = 'checkout:' || bk and status <> 'cancelled') where k = 'job1';
end $$;

-- job tạo tay
do $$
declare
  r102 uuid := (select v::uuid from t_ids where k = 'r102'); d date := public.business_today(); j public.cleaning_jobs;
begin
  j := public.create_manual_job(r102, 'stayover', d, 'Khách xin dọn giữa kỳ', 30);
  assert j.origin = 'manual' and j.estimated_minutes = 30 and j.special_notes = 'Khách xin dọn giữa kỳ', 'tạo tay';
  assert j.is_late_addition, 'việc tạo cho hôm nay bị gắn cờ bổ sung muộn';
  assert j.earliest_start_at = public.business_instant(d, time '10:30'), 'bắt đầu từ giờ nhân viên có mặt';
  insert into t_ids values ('manual1', j.id::text);
  j := public.create_manual_job(r102, 'vacant_refresh', d + 10);
  assert not j.is_late_addition, 'việc tạo trước 1 ngày không phải bổ sung muộn' || j.is_late_addition::text;
  begin perform public.create_manual_job(r102, 'stayover', d, null); raise exception 'phải lỗi';
  exception when sqlstate 'HK409' then null; end;
  begin perform public.create_manual_job(r102, 'checkout', d + 1); raise exception 'phải lỗi';
  exception when sqlstate 'HK422' then null; end;
  begin perform public.create_manual_job(r102, 'stayover', d - 1); raise exception 'phải lỗi';
  exception when sqlstate 'HK422' then null; end;
  begin perform public.create_manual_job(gen_random_uuid(), 'stayover', d + 1); raise exception 'phải lỗi';
  exception when sqlstate 'HK404' then null; end;
end $$;

-- hủy tay: cờ cancelled_by_user, bắt buộc lý do, không hủy lần hai
do $$
declare j public.cleaning_jobs := (select c from public.cleaning_jobs c where id = (select v::uuid from t_ids where k = 'manual1'));
begin
  begin perform public.cancel_job(j.id, j.version, ' '); raise exception 'phải lỗi';
  exception when sqlstate 'HK422' then null; end;
  begin perform public.cancel_job(j.id, j.version + 5, 'lý do hợp lệ'); raise exception 'phải lỗi';
  exception when sqlstate 'HK412' then null; end;
  j := public.cancel_job(j.id, j.version, 'Khách không cần nữa');
  assert j.status = 'cancelled' and j.cancelled_by_user, 'người dùng hủy ⇒ đánh dấu để không bị tạo lại';
  begin perform public.cancel_job(j.id, j.version, 'lần hai'); raise exception 'phải lỗi';
  exception when sqlstate 'HK422' then null; end;
end $$;

-- hoàn thành thủ công ghi lịch sử dọn
do $$
declare j public.cleaning_jobs := (select c from public.cleaning_jobs c where id = (select v::uuid from t_ids where k = 'job1'));
begin
  begin perform public.complete_job(j.id, j.version, now() + interval '1 day'); raise exception 'phải lỗi';
  exception when sqlstate 'HK422' then null; end;
  j := public.complete_job(j.id, j.version, now() - interval '5 minutes', 'Làm ngoài ứng dụng');
  assert j.status = 'completed' and j.completed_at is not null and j.completed_marked_by = auth.uid(), 'hoàn thành lưu giờ và người xác nhận';
  assert (select count(*) from public.room_cleaning_log where job_id = j.id and source = 'job') = 1, 'ghi lịch sử dọn';
  begin perform public.complete_job(j.id, j.version, now()); raise exception 'phải lỗi';
  exception when sqlstate 'HK422' then null; end;
  begin perform public.cancel_job(j.id, j.version, 'đã xong rồi'); raise exception 'phải lỗi';
  exception when sqlstate 'HK422' then null; end;
end $$;

-- trạng thái phòng: occupancy tách khỏi cleaning status; unknown → dirty → clean
do $$
declare
  r201 uuid := (select v::uuid from t_ids where k = 'r201'); d date := public.business_today(); bk public.bookings; s record;
begin
  select * into s from public.v_room_status where room_id = r201;
  assert s.occupancy = 'vacant' and s.cleaning_status = 'unknown', 'phòng chưa có lịch sử dọn ⇒ unknown (không đồng nhất trống với sạch)';
  bk := public.create_booking(r201, 'direct', d - 3, d - 1, 'Khach cu');           -- khách đã trả phòng hôm qua 11:00
  select * into s from public.v_room_status where room_id = r201;
  assert s.cleaning_status = 'unknown' and s.last_checkout_at is not null, 'đã có khách đi nhưng chưa biết sạch hay chưa';
  perform public.mark_room_clean(r201, 'Dọn trước khi khách ở', now() - interval '4 days');
  select * into s from public.v_room_status where room_id = r201;
  assert s.cleaning_status = 'dirty', 'dọn TRƯỚC khi khách trả phòng ⇒ phòng bẩn';
  perform public.mark_room_clean(r201, null);
  select * into s from public.v_room_status where room_id = r201;
  assert s.cleaning_status = 'clean' and s.last_cleaned_at is not null, 'dọn sau khi khách trả ⇒ sạch';
  begin perform public.mark_room_clean(r201, 'x', now() + interval '1 day'); raise exception 'phải lỗi';
  exception when sqlstate 'HK422' then null; end;
  perform public.create_booking(r201, 'phone', d - 1, d + 2, 'Khach dang o');
  select * into s from public.v_room_status where room_id = r201;
  assert s.occupancy = 'occupied' and s.cleaning_status = 'occupied', 'đang có khách';
end $$;
reset role;

-- khoảng chặn của chủ nhà ⇒ occupancy = blocked (làm bằng quyền cao)
insert into public.ical_feeds (room_id) select (select v::uuid from t_ids where k = 'r102');
insert into public.room_blocks (room_id, feed_id, external_uid, start_date, end_date)
  select (select v::uuid from t_ids where k = 'r102'), id, 'k1', public.business_today() - 1, public.business_today() + 2 from public.ical_feeds;
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f2', false) \gset
do $$ begin
  assert (select occupancy from public.v_room_status where code = '102') = 'blocked', 'phòng bị chủ nhà chặn';
  assert (select open_jobs from public.v_room_status where code = '102') = 1, 'đếm việc đang mở: 1 việc dọn trống còn chờ, việc giữa kỳ đã hủy không tính';
end $$;

-- lịch sử dọn và nhật ký job bất biến
do $$ begin
  begin update public.room_cleaning_log set note = 'sửa'; raise exception 'phải bị chặn';
  exception when insufficient_privilege then null; end;
  begin delete from public.job_events; raise exception 'phải bị chặn';
  exception when insufficient_privilege then null; end;
  begin insert into public.cleaning_jobs (room_id, job_type, origin, service_date, dedupe_key) values ((select v::uuid from t_ids where k='r101'), 'stayover', 'manual', current_date, 'x'); raise exception 'phải bị chặn';
  exception when insufficient_privilege then null; end;
  assert (select count(*) from public.job_events where event_type in ('created','rescheduled','cancelled','cancelled_by_system','completed')) >= 6, 'nhật ký job ghi đủ sự kiện';
end $$;
reset role;
do $$ begin
  begin update public.room_cleaning_log set note = 'sửa'; raise exception 'phải bị chặn';
  exception when insufficient_privilege then null; end;                                   -- kể cả quyền cao cũng bị trigger chặn
  begin delete from public.job_events; raise exception 'phải bị chặn';
  exception when insufficient_privilege then null; end;
  begin insert into public.cleaning_jobs (room_id, job_type, origin, service_date, dedupe_key)
        select (select v::uuid from t_ids where k = 'r102'), 'stayover', 'manual', public.business_today(), dedupe_key from public.cleaning_jobs where status <> 'cancelled' and dedupe_key like 'manual:vacant_refresh:%' limit 1;
        raise exception 'phải bị chặn';
  exception when unique_violation then null; end;                                         -- chỉ mục duy nhất chặn trùng khóa
  assert (select count(*) from public.audit_logs where table_name = 'cleaning_jobs' and actor_id = '00000000-0000-0000-0000-0000000000f2') >= 3, 'audit ghi thao tác của lễ tân';
end $$;

-- ================= CLEANER / ANON / SERVICE_ROLE =================
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000f3', false) \gset
do $$ begin
  assert (select count(*) from public.cleaning_jobs) = 0, 'cleaner không thấy job (Giai đoạn 5 sẽ mở phần của riêng họ)';
  assert (select count(*) from public.room_cleaning_log) = 0, 'cleaner không thấy lịch sử dọn';
  assert (select count(*) from public.job_events) = 0, 'cleaner không thấy nhật ký job';
  assert (select count(*) from public.v_room_status) = 0, 'cleaner không thấy trạng thái phòng';
  begin perform public.apply_job_plan('{}'::jsonb); raise exception 'phải lỗi';
  exception when sqlstate 'HK403' then null; end;
  begin perform public.create_manual_job((select v::uuid from t_ids where k = 'r101'), 'stayover', public.business_today() + 20); raise exception 'phải lỗi';
  exception when sqlstate 'HK403' then null; end;
  begin perform public.mark_room_clean((select v::uuid from t_ids where k = 'r101')); raise exception 'phải lỗi';
  exception when sqlstate 'HK403' then null; end;
end $$;
reset role;
set role anon;
do $$ begin
  begin perform public.apply_job_plan('{}'::jsonb); raise exception 'phải lỗi';
  exception when insufficient_privilege then null; end;
  begin perform count(*) from public.cleaning_jobs; raise exception 'phải lỗi';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
-- lời gọi của máy chủ không có người dùng (JWT không có sub)
select set_config('request.jwt.claim.sub', '', false) \gset
set role service_role;
do $$ declare res jsonb; begin
  res := public.apply_job_plan(jsonb_build_object('inserts', jsonb_build_array(jsonb_build_object(
    'room_id', (select v::uuid from t_ids where k = 'r101'), 'job_type', 'vacant_refresh', 'service_date', public.business_today() + 30, 'dedupe_key', 'refresh:svc:1'))));
  assert (res ->> 'inserts')::int = 1, 'máy chủ (service_role) áp dụng được kế hoạch';
  assert (select actor_id from public.job_events order by id desc limit 1) is null, 'sự kiện do máy chủ ghi không có người thực hiện';
end $$;
reset role;

\echo 'cleaning_jobs.test.sql: OK'
