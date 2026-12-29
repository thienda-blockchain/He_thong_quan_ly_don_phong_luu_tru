-- Test đồng bộ Airbnb: bảo vệ đường dẫn bí mật, quyền, áp dụng kế hoạch nguyên khối, khôi phục khi lỗi.
\set ON_ERROR_STOP on

insert into auth.users (id, email) values
  ('00000000-0000-0000-0000-0000000000e1', 'admin@test'),
  ('00000000-0000-0000-0000-0000000000e2', 'rec@test'),
  ('00000000-0000-0000-0000-0000000000e3', 'cleaner@test');
insert into public.profiles (id, full_name, role) values
  ('00000000-0000-0000-0000-0000000000e1', 'Admin', 'admin'),
  ('00000000-0000-0000-0000-0000000000e2', 'Le tan', 'receptionist'),
  ('00000000-0000-0000-0000-0000000000e3', 'Cleaner', 'cleaner');
create temp table t_ids (k text primary key, v text);
grant all on t_ids to authenticated, service_role;
insert into t_ids select 'room101', id::text from public.rooms where code = '101';
insert into t_ids select 'room102', id::text from public.rooms where code = '102';

-- ================= ADMIN: cấu hình liên kết =================
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e1', false) \gset
do $$
declare rid uuid := (select v::uuid from t_ids where k = 'room101'); fid uuid; fid2 uuid;
begin
  fid := public.save_ical_feed(rid, 'https://www.airbnb.com/calendar/ical/123456.ics?s=SECRETTOKEN');
  insert into t_ids values ('feed', fid::text);
  fid2 := public.save_ical_feed(rid, '  https://www.airbnb.com.vn/calendar/ical/123456.ics?s=SECRETTOKEN2  ');
  assert fid = fid2, 'lưu lần hai cập nhật chính dòng cũ';
  assert (select count(*) from public.ical_feeds) = 1, 'mỗi phòng một liên kết';

  -- từ chối liên kết không phải của Airbnb / không an toàn
  begin perform public.save_ical_feed(rid, 'http://www.airbnb.com/calendar/ical/1.ics'); raise exception 'phải lỗi';
  exception when sqlstate 'HK422' then null; end;
  begin perform public.save_ical_feed(rid, 'https://evil.com/calendar/ical/1.ics'); raise exception 'phải lỗi';
  exception when sqlstate 'HK422' then null; end;
  begin perform public.save_ical_feed(rid, 'https://airbnb.com.evil.com/calendar/ical/1.ics'); raise exception 'phải lỗi';
  exception when sqlstate 'HK422' then null; end;
  begin perform public.save_ical_feed(rid, 'https://airbnb.com@evil.com/calendar/ical/1.ics'); raise exception 'phải lỗi';
  exception when sqlstate 'HK422' then null; end;
  begin perform public.save_ical_feed(rid, 'https://www.airbnb.com/hosting/reservations'); raise exception 'phải lỗi';
  exception when sqlstate 'HK422' then null; end;
  begin perform public.save_ical_feed(gen_random_uuid(), 'https://www.airbnb.com/calendar/ical/1.ics'); raise exception 'phải lỗi';
  exception when sqlstate 'HK404' then null; end;

  -- đường dẫn bí mật không đọc được qua Data API, kể cả admin
  begin perform count(*) from public.ical_feed_secrets; raise exception 'phải bị chặn';
  exception when insufficient_privilege then null; end;
  -- không ai gọi được hàm dành cho máy chủ
  begin perform public.apply_ical_sync(fid, '{}'::jsonb, '{}'::jsonb); raise exception 'phải bị chặn';
  exception when insufficient_privilege then null; end;
  begin perform public.record_ical_sync_failure(fid, 'error', 500, 'x'); raise exception 'phải bị chặn';
  exception when insufficient_privilege then null; end;
  perform public.set_ical_feed_active(rid, false);
  assert not (select is_active from public.ical_feeds where id = fid), 'tắt đồng bộ';
  perform public.set_ical_feed_active(rid, true);
end $$;
reset role;

-- Đường dẫn bí mật KHÔNG nằm trong nhật ký audit
do $$ begin
  assert (select count(*) from public.audit_logs where table_name = 'ical_feeds') >= 1, 'có audit cho cấu hình feed';
  assert (select count(*) from public.audit_logs where old_data::text like '%SECRETTOKEN%' or new_data::text like '%SECRETTOKEN%') = 0, 'audit không lộ đường dẫn';
  assert (select url from public.ical_feed_secrets) like '%SECRETTOKEN2', 'đường dẫn mới đã được lưu (đã cắt khoảng trắng)';
end $$;

-- ================= LỄ TÂN / CLEANER =================
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e2', false) \gset
do $$
declare rid uuid := (select v::uuid from t_ids where k = 'room101');
begin
  begin perform public.save_ical_feed(rid, 'https://www.airbnb.com/calendar/ical/1.ics'); raise exception 'phải lỗi';
  exception when sqlstate 'HK403' then null; end;
  begin perform public.set_ical_feed_active(rid, false); raise exception 'phải lỗi';
  exception when sqlstate 'HK403' then null; end;
  assert (select count(*) from public.ical_feeds) = 1, 'lễ tân xem được trạng thái đồng bộ';
  begin perform count(*) from public.ical_feed_secrets; raise exception 'phải bị chặn';
  exception when insufficient_privilege then null; end;
  begin insert into public.ical_feeds (room_id) values ((select v::uuid from t_ids where k = 'room102')); raise exception 'phải bị chặn';
  exception when insufficient_privilege then null; end;
end $$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e3', false) \gset
do $$ begin
  assert (select count(*) from public.ical_feeds) = 0, 'cleaner không thấy đồng bộ';
  assert (select count(*) from public.room_blocks) = 0, 'cleaner không thấy khoảng chặn';
  assert (select count(*) from public.ical_sync_runs) = 0, 'cleaner không thấy nhật ký đồng bộ';
end $$;
reset role;

-- ================= MÁY CHỦ (service_role) áp dụng kế hoạch =================
set role service_role;
do $$
declare fid uuid := (select v::uuid from t_ids where k = 'feed'); res jsonb; b public.bookings;
begin
  res := public.apply_ical_sync(fid, $j${
    "inserts":[
      {"uid":"u-1","reservation_code":"HMAAA00001","check_in":"2029-01-10","check_out":"2029-01-12"},
      {"uid":"u-2","reservation_code":"HMAAA00002","check_in":"2029-01-12","check_out":"2029-01-15"}],
    "block_upserts":[{"uid":"k-1","check_in":"2029-02-01","check_out":"2029-02-04"}]}$j$::jsonb,
    '{"http_status":200,"events_seen":3,"payload_hash":"h1"}'::jsonb);
  assert (res ->> 'inserts')::int = 2 and (res ->> 'block_changes')::int = 1, 'đếm kết quả';
  select * into b from public.bookings where external_uid = 'u-1';
  assert b.source = 'airbnb' and b.status = 'confirmed' and b.external_ref = 'HMAAA00001' and b.feed_id = fid and b.room_id = (select room_id from public.ical_feeds where id = fid), 'booking Airbnb đúng';
  assert (select count(*) from public.room_blocks) = 1, 'có khoảng chặn';
  assert (select consecutive_failures from public.ical_feeds where id = fid) = 0 and (select last_success_at from public.ical_feeds where id = fid) is not null, 'đánh dấu thành công';
  assert (select status from public.ical_sync_runs order by id desc limit 1) = 'ok', 'ghi nhật ký lần chạy';
end $$;

-- Kế hoạch lỗi giữa chừng ⇒ hủy TOÀN BỘ (nguyên khối)
do $$
declare fid uuid := (select v::uuid from t_ids where k = 'feed'); b1 public.bookings;
begin
  select * into b1 from public.bookings where external_uid = 'u-1';
  begin
    perform public.apply_ical_sync(fid, jsonb_build_object(
      'inserts', jsonb_build_array(jsonb_build_object('uid','u-3','reservation_code','HMAAA00003','check_in','2029-03-01','check_out','2029-03-03')),
      'updates', jsonb_build_array(jsonb_build_object('id', b1.id, 'expected_version', b1.version + 99, 'uid','u-1','reservation_code','HMAAA00001','check_in','2029-01-10','check_out','2029-01-13','reactivate',false))),
      '{}'::jsonb);
    raise exception 'phải lỗi';
  exception when sqlstate 'HK412' then null; end;
  assert (select count(*) from public.bookings where external_uid = 'u-3') = 0, 'lần nhập thêm bị hủy cùng giao dịch';
  assert (select check_out from public.bookings where external_uid = 'u-1') = '2029-01-12', 'không đổi gì khi lỗi';
  -- nhập trùng UID bị chặn bởi chỉ mục duy nhất
  begin
    perform public.apply_ical_sync(fid, '{"inserts":[{"uid":"u-1","reservation_code":null,"check_in":"2029-05-01","check_out":"2029-05-02"}]}'::jsonb, '{}'::jsonb);
    raise exception 'phải lỗi';
  exception when unique_violation then null; end;
end $$;

-- Vắng mặt → đánh dấu → hủy → khôi phục; đổi ngày; xóa khoảng chặn
do $$
declare fid uuid := (select v::uuid from t_ids where k = 'feed'); b public.bookings;
begin
  select * into b from public.bookings where external_uid = 'u-2';
  perform public.apply_ical_sync(fid, jsonb_build_object('mark_missing', jsonb_build_array(jsonb_build_object('id', b.id, 'expected_version', b.version))), '{}'::jsonb);
  select * into b from public.bookings where id = b.id;
  assert b.missing_count = 1 and b.missing_since is not null and b.status = 'confirmed', 'đánh dấu vắng mặt';

  perform public.apply_ical_sync(fid, jsonb_build_object('cancels', jsonb_build_array(jsonb_build_object('id', b.id, 'expected_version', b.version))), '{}'::jsonb);
  select * into b from public.bookings where id = b.id;
  assert b.status = 'cancelled' and b.sync_cancelled and b.cancel_reason like 'Không còn trong lịch Airbnb%', 'hủy do đồng bộ';

  perform public.apply_ical_sync(fid, jsonb_build_object('updates', jsonb_build_array(jsonb_build_object(
    'id', b.id, 'expected_version', b.version, 'uid','u-2','reservation_code','HMAAA00002','check_in','2029-01-12','check_out','2029-01-16','reactivate',true))), '{}'::jsonb);
  select * into b from public.bookings where id = b.id;
  assert b.status = 'confirmed' and not b.sync_cancelled and b.cancel_reason is null and b.missing_count = 0 and b.check_out = '2029-01-16', 'khôi phục + đổi ngày';

  perform public.apply_ical_sync(fid, '{"block_deletes":["k-1"]}'::jsonb, '{}'::jsonb);
  assert (select count(*) from public.room_blocks) = 0, 'xóa khoảng chặn';
end $$;

-- Ghi nhận lỗi tải
do $$
declare fid uuid := (select v::uuid from t_ids where k = 'feed');
begin
  perform public.record_ical_sync_failure(fid, 'error', 503, 'Airbnb trả lỗi 503');
  perform public.record_ical_sync_failure(fid, 'rejected', 200, 'Nội dung không phải iCal');
  assert (select consecutive_failures from public.ical_feeds where id = fid) = 2, 'đếm lỗi liên tiếp';
  assert (select last_error from public.ical_feeds where id = fid) = 'Nội dung không phải iCal', 'lưu lỗi gần nhất';
  assert (select last_success_at from public.ical_feeds where id = fid) is not null, 'giữ nguyên lần thành công trước';
  begin perform public.record_ical_sync_failure(fid, 'ok', 200, 'x'); raise exception 'phải lỗi';
  exception when sqlstate 'HK422' then null; end;
  perform public.apply_ical_sync(fid, '{}'::jsonb, '{"events_seen":0}'::jsonb);
  assert (select consecutive_failures from public.ical_feeds where id = fid) = 0, 'thành công sau lỗi ⇒ xóa đếm lỗi';
end $$;
reset role;

-- ================= Ghép với tính năng booking của Giai đoạn 2 =================
set role authenticated;
select set_config('request.jwt.claim.sub', '00000000-0000-0000-0000-0000000000e2', false) \gset
do $$
declare rid uuid := (select v::uuid from t_ids where k = 'room101'); b public.bookings; r public.bookings;
begin
  select * into b from public.bookings where external_uid = 'u-1';
  -- booking Airbnb: không sửa tay phòng/ngày, vẫn sửa được ghi chú
  begin perform public.update_booking(b.id, b.version, rid, b.check_in, b.check_out + 1, null, null, null); raise exception 'phải lỗi';
  exception when sqlstate 'HK422' then null; end;
  r := public.update_booking(b.id, b.version, rid, b.check_in, b.check_out, 'Khách Airbnb', 2, 'cần cũi');
  assert r.notes = 'cần cũi' and r.external_ref = 'HMAAA00001', 'sửa ghi chú, giữ mã đặt chỗ';
  -- nhập tay chồng lên booking Airbnb ⇒ bị chặn
  begin perform public.create_booking(rid, 'direct', '2029-01-11', '2029-01-13'); raise exception 'phải lỗi';
  exception when sqlstate 'HK409' then null; end;
  -- nối liền ngày check-out của booking Airbnb ⇒ hợp lệ (same-day turnover)
  r := public.create_booking(rid, 'direct', '2029-01-16', '2029-01-18');
  assert r.status = 'confirmed', 'nối liền booking Airbnb';
end $$;
reset role;

-- Đồng bộ Airbnb KHÔNG bị chặn bởi booking nhập tay: dữ liệu Airbnb là sự thật bên ngoài, trùng lịch được cảnh báo ở giao diện
set role service_role;
do $$
declare fid uuid := (select v::uuid from t_ids where k = 'feed');
begin
  perform public.apply_ical_sync(fid, '{"inserts":[{"uid":"u-9","reservation_code":"HMAAA00009","check_in":"2029-01-17","check_out":"2029-01-20"}]}'::jsonb, '{}'::jsonb);
end $$;
reset role;
do $$ begin
  assert (select count(*) from public.booking_conflicts((select v::uuid from t_ids where k = 'room101'), '2029-01-17', '2029-01-18')) = 2, 'trùng lịch giữa Airbnb và nhập tay được ghi nhận';
end $$;

\echo 'ical_sync.test.sql: OK'
