-- Giai đoạn 4 — Việc dọn phòng: bảng job, dòng thời gian, lịch sử dọn (bất biến), trạng thái phòng, các hàm thao tác.
-- Quy tắc then chốt: mỗi job có dedupe_key và chỉ một job CHƯA HỦY cho mỗi key (chống trùng ở database).
-- Mã lỗi: HK403 không quyền · HK404 không tìm thấy · HK409 đã tồn tại · HK412 sai phiên bản · HK422 dữ liệu/trạng thái không hợp lệ.

create type public.job_type   as enum ('checkout', 'vacant_refresh', 'stayover');
create type public.job_origin as enum ('system', 'manual');
create type public.job_status as enum ('pending_assignment', 'assigned', 'sent', 'accepted', 'rejected', 'in_progress', 'completed', 'cancelled');

create table public.cleaning_jobs (
  id                  uuid primary key default gen_random_uuid(),
  room_id             uuid not null references public.rooms (id) on delete restrict,
  job_type            public.job_type not null,
  origin              public.job_origin not null,
  service_date        date not null,
  earliest_start_at   timestamptz,
  deadline_at         timestamptz,
  source_booking_id   uuid references public.bookings (id) on delete set null,
  dedupe_key          text not null check (length(dedupe_key) between 5 and 200),
  status              public.job_status not null default 'pending_assignment',
  estimated_minutes   integer not null default 45 check (estimated_minutes between 5 and 600),
  same_day_turnover   boolean not null default false,
  is_late_addition    boolean not null default false,
  special_notes       text check (special_notes is null or length(special_notes) <= 1000),
  cancel_reason       text,
  cancelled_by_user   boolean not null default false,
  completed_at        timestamptz,
  completed_marked_by uuid references public.profiles (id) on delete restrict,
  created_by          uuid references public.profiles (id) on delete restrict,
  version             integer not null default 1,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint cleaning_jobs_cancel_needs_reason check (status <> 'cancelled' or (cancel_reason is not null and length(btrim(cancel_reason)) > 0)),
  constraint cleaning_jobs_completed_needs_time check (status <> 'completed' or completed_at is not null)
);
create unique index cleaning_jobs_dedupe_uidx on public.cleaning_jobs (dedupe_key) where status <> 'cancelled';
create index cleaning_jobs_date_status_idx on public.cleaning_jobs (service_date, status);
create index cleaning_jobs_room_date_idx on public.cleaning_jobs (room_id, service_date);

create table public.job_events (
  id          bigint generated always as identity primary key,
  job_id      uuid not null references public.cleaning_jobs (id) on delete restrict,
  event_type  text not null,
  from_status public.job_status,
  to_status   public.job_status,
  actor_id    uuid,
  payload     jsonb,
  occurred_at timestamptz not null default now()
);
create index job_events_job_idx on public.job_events (job_id, occurred_at);

-- Lịch sử dọn phòng: chỉ thêm, không sửa/xóa. "Phòng sạch" được suy ra từ bảng này (BR-07).
create table public.room_cleaning_log (
  id         uuid primary key default gen_random_uuid(),
  room_id    uuid not null references public.rooms (id) on delete restrict,
  cleaned_at timestamptz not null,
  source     text not null check (source in ('job', 'manual')),
  job_id     uuid references public.cleaning_jobs (id) on delete restrict,
  note       text check (note is null or length(note) <= 500),
  created_by uuid references public.profiles (id) on delete restrict,
  created_at timestamptz not null default now()
);
create index room_cleaning_log_room_idx on public.room_cleaning_log (room_id, cleaned_at desc);

create function public.forbid_update_delete() returns trigger language plpgsql as $$
begin
  raise exception '% là bảng chỉ-ghi-thêm (append-only)', tg_table_name using errcode = '42501';
end $$;
create trigger trg_job_events_immutable before update or delete on public.job_events for each row execute function public.forbid_update_delete();
create trigger trg_room_cleaning_log_immutable before update or delete on public.room_cleaning_log for each row execute function public.forbid_update_delete();

create trigger trg_cleaning_jobs_updated before update on public.cleaning_jobs for each row execute function public.set_updated_at();
create trigger trg_cleaning_jobs_version before update on public.cleaning_jobs for each row execute function public.bump_version();
create trigger trg_audit_cleaning_jobs after insert or update or delete on public.cleaning_jobs for each row execute function public.audit_row();

alter table public.cleaning_jobs      enable row level security;
alter table public.job_events         enable row level security;
alter table public.room_cleaning_log  enable row level security;
create policy cleaning_jobs_select on public.cleaning_jobs for select to authenticated using (public.is_manager_staff());
create policy job_events_select on public.job_events for select to authenticated using (public.is_manager_staff());
create policy room_cleaning_log_select on public.room_cleaning_log for select to authenticated using (public.is_manager_staff());

grant select on public.cleaning_jobs, public.job_events, public.room_cleaning_log to authenticated;
grant select, insert, update on public.cleaning_jobs to service_role;
grant select, insert on public.job_events, public.room_cleaning_log to service_role;
grant usage on sequence public.job_events_id_seq to service_role;

-- ============ Hàm hỗ trợ giờ giấc / cài đặt ============
create function public.business_today() returns date
language sql stable as $$ select (now() at time zone 'Asia/Ho_Chi_Minh')::date $$;

create function public.business_instant(p_date date, p_time time) returns timestamptz
language sql stable as $$ select (p_date + p_time) at time zone 'Asia/Ho_Chi_Minh' $$;

create function public.app_setting_time(p_key text, p_default time) returns time
language sql stable security definer set search_path = '' as $$
  select coalesce((select nullif(value #>> '{}', '')::time from public.app_settings where key = p_key), p_default)
$$;

create function public.work_start_time() returns time
language sql stable security definer set search_path = '' as $$
  select coalesce((select (value ->> 'start')::time from public.app_settings where key = 'work_window'), time '10:30')
$$;

-- ============ Trạng thái phòng (suy ra, không lưu): occupancy và cleaning status tách biệt (BR-01) ============
create view public.v_room_status with (security_invoker = true) as
select
  r.id as room_id,
  r.code,
  r.label,
  r.operational_status,
  case
    when occ.occupied then 'occupied'
    when exists (select 1 from public.room_blocks k where k.room_id = r.id and k.start_date <= public.business_today() and public.business_today() < k.end_date) then 'blocked'
    else 'vacant'
  end as occupancy,
  case
    when exists (select 1 from public.cleaning_jobs j where j.room_id = r.id and j.status = 'in_progress') then 'in_progress'
    when occ.occupied then 'occupied'
    when lc.last_cleaned_at is null then 'unknown'
    when co.last_checkout_at is not null and lc.last_cleaned_at < co.last_checkout_at then 'dirty'
    else 'clean'
  end as cleaning_status,
  lc.last_cleaned_at,
  co.last_checkout_at,
  (select count(*) from public.cleaning_jobs j where j.room_id = r.id and j.status not in ('completed', 'cancelled')) as open_jobs
from public.rooms r
cross join lateral (
  select exists (
    select 1 from public.bookings b
    where b.room_id = r.id and b.status in ('confirmed', 'checked_in')
      and b.check_in <= public.business_today() and public.business_today() < b.check_out
  ) as occupied
) occ
cross join lateral (select max(l.cleaned_at) as last_cleaned_at from public.room_cleaning_log l where l.room_id = r.id) lc
cross join lateral (
  select max(t.at) as last_checkout_at from (
    select coalesce(b.actual_checkout_at,
                    public.business_instant(b.check_out, coalesce(b.check_out_time, public.app_setting_time('standard_check_out_time', time '11:00')))) as at
    from public.bookings b
    where b.room_id = r.id and b.status in ('confirmed', 'checked_in', 'checked_out')
  ) t where t.at <= now()
) co
where public.is_manager_staff();
grant select on public.v_room_status to authenticated;

-- ============ Ghi nhật ký job (nội bộ) ============
create function public.log_job_event(p_job uuid, p_type text, p_from public.job_status, p_to public.job_status, p_payload jsonb default null)
returns void language sql security definer set search_path = '' as $$
  insert into public.job_events (job_id, event_type, from_status, to_status, actor_id, payload)
  values (p_job, p_type, p_from, p_to, auth.uid(), p_payload)
$$;

-- ============ Áp dụng KẾ HOẠCH sinh việc (tính ở máy chủ; idempotent) ============
create function public.apply_job_plan(p_plan jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_id uuid;
  n_ins int := 0; n_upd int := 0; n_can int := 0;
begin
  -- người dùng đăng nhập phải là admin/lễ tân; lời gọi của máy chủ (service_role) không có JWT
  if auth.uid() is not null and not public.is_manager_staff() then
    raise exception 'Bạn không có quyền thực hiện thao tác này.' using errcode = 'HK403';
  end if;

  for r in select * from jsonb_to_recordset(coalesce(p_plan -> 'inserts', '[]'::jsonb)) as x(
      room_id uuid, job_type public.job_type, service_date date, earliest_start_at timestamptz, deadline_at timestamptz,
      source_booking_id uuid, dedupe_key text, estimated_minutes int, same_day_turnover boolean, is_late_addition boolean) loop
    v_id := null;
    insert into public.cleaning_jobs (room_id, job_type, origin, service_date, earliest_start_at, deadline_at, source_booking_id,
                                      dedupe_key, estimated_minutes, same_day_turnover, is_late_addition, created_by)
    values (r.room_id, r.job_type, 'system', r.service_date, r.earliest_start_at, r.deadline_at, r.source_booking_id,
            r.dedupe_key, coalesce(r.estimated_minutes, 45), coalesce(r.same_day_turnover, false), coalesce(r.is_late_addition, false), auth.uid())
    on conflict (dedupe_key) where status <> 'cancelled' do nothing
    returning id into v_id;
    if v_id is not null then
      perform public.log_job_event(v_id, 'created', null, 'pending_assignment', jsonb_build_object('dedupe_key', r.dedupe_key));
      n_ins := n_ins + 1;
    end if;
  end loop;

  for r in select * from jsonb_to_recordset(coalesce(p_plan -> 'updates', '[]'::jsonb)) as x(
      id uuid, expected_version int, service_date date, earliest_start_at timestamptz, deadline_at timestamptz, same_day_turnover boolean) loop
    update public.cleaning_jobs set service_date = r.service_date, earliest_start_at = r.earliest_start_at,
           deadline_at = r.deadline_at, same_day_turnover = coalesce(r.same_day_turnover, false)
    where id = r.id and version = r.expected_version and status in ('pending_assignment', 'assigned');
    if not found then raise exception 'Việc dọn đã thay đổi trong lúc tính lịch. Sẽ thử lại ở lần sau.' using errcode = 'HK412'; end if;
    perform public.log_job_event(r.id, 'rescheduled', null, null, jsonb_build_object('service_date', r.service_date));
    n_upd := n_upd + 1;
  end loop;

  for r in select * from jsonb_to_recordset(coalesce(p_plan -> 'cancels', '[]'::jsonb)) as x(id uuid, expected_version int, reason text) loop
    update public.cleaning_jobs set status = 'cancelled', cancel_reason = left(btrim(r.reason), 500), cancelled_by_user = false
    where id = r.id and version = r.expected_version and status in ('pending_assignment', 'assigned');
    if not found then raise exception 'Việc dọn đã thay đổi trong lúc tính lịch. Sẽ thử lại ở lần sau.' using errcode = 'HK412'; end if;
    perform public.log_job_event(r.id, 'cancelled_by_system', null, 'cancelled', jsonb_build_object('reason', r.reason));
    n_can := n_can + 1;
  end loop;

  return jsonb_build_object('inserts', n_ins, 'updates', n_upd, 'cancels', n_can);
end $$;

-- ============ Việc dọn tạo tay (lễ tân/admin): refresh hoặc stayover ============
create function public.create_manual_job(
  p_room_id uuid, p_type public.job_type, p_service_date date, p_notes text default null, p_estimated_minutes integer default null
) returns public.cleaning_jobs
language plpgsql security definer set search_path = '' as $$
declare
  v_room public.rooms;
  v_row public.cleaning_jobs;
begin
  perform public.assert_manager();
  if p_type not in ('vacant_refresh', 'stayover') then
    raise exception 'Việc tạo tay chỉ gồm dọn phòng trống (vacant_refresh) hoặc dọn giữa kỳ (stayover).' using errcode = 'HK422';
  end if;
  select * into v_room from public.rooms where id = p_room_id;
  if not found then raise exception 'Không tìm thấy phòng.' using errcode = 'HK404'; end if;
  if v_room.operational_status = 'retired' then raise exception 'Phòng đã ngừng sử dụng.' using errcode = 'HK422'; end if;
  if p_service_date < public.business_today() then
    raise exception 'Ngày dọn không được ở quá khứ.' using errcode = 'HK422';
  end if;
  insert into public.cleaning_jobs (room_id, job_type, origin, service_date, earliest_start_at, estimated_minutes,
                                    is_late_addition, special_notes, dedupe_key, created_by)
  values (p_room_id, p_type, 'manual', p_service_date, public.business_instant(p_service_date, public.work_start_time()),
          coalesce(p_estimated_minutes, v_room.default_clean_minutes),
          now() > public.business_instant(p_service_date - 1, public.app_setting_time('plan_deadline_time', time '20:00')),
          nullif(btrim(p_notes), ''), 'manual:' || p_type || ':' || p_room_id || ':' || p_service_date, auth.uid())
  returning * into v_row;
  perform public.log_job_event(v_row.id, 'created', null, 'pending_assignment', jsonb_build_object('manual', true));
  return v_row;
exception when unique_violation then
  raise exception 'Đã có việc dọn cùng loại cho phòng này vào ngày đó.' using errcode = 'HK409';
end $$;

-- ============ Hủy / hoàn thành thủ công ============
create function public.cancel_job(p_id uuid, p_expected_version integer, p_reason text)
returns public.cleaning_jobs language plpgsql security definer set search_path = '' as $$
declare v_cur public.cleaning_jobs; v_row public.cleaning_jobs;
begin
  perform public.assert_manager();
  if coalesce(length(btrim(p_reason)), 0) < 3 then
    raise exception 'Vui lòng nhập lý do hủy (ít nhất 3 ký tự).' using errcode = 'HK422';
  end if;
  select * into v_cur from public.cleaning_jobs where id = p_id for update;
  if not found then raise exception 'Không tìm thấy việc dọn.' using errcode = 'HK404'; end if;
  if v_cur.version <> p_expected_version then
    raise exception 'Việc dọn vừa được người khác thay đổi. Hãy tải lại trang.' using errcode = 'HK412';
  end if;
  if v_cur.status not in ('pending_assignment', 'assigned') then
    raise exception 'Chỉ hủy được việc chưa gửi cho nhân viên.' using errcode = 'HK422';
  end if;
  -- cancelled_by_user = true: hệ thống sinh việc sẽ KHÔNG tạo lại việc này
  update public.cleaning_jobs set status = 'cancelled', cancel_reason = btrim(p_reason), cancelled_by_user = true
  where id = p_id returning * into v_row;
  perform public.log_job_event(p_id, 'cancelled', v_cur.status, 'cancelled', jsonb_build_object('reason', btrim(p_reason)));
  return v_row;
end $$;

-- Quản lý xác nhận đã dọn xong (vd việc làm ngoài ứng dụng). Ghi vào lịch sử dọn ⇒ phòng được tính là sạch.
create function public.complete_job(p_id uuid, p_expected_version integer, p_cleaned_at timestamptz default now(), p_note text default null)
returns public.cleaning_jobs language plpgsql security definer set search_path = '' as $$
declare v_cur public.cleaning_jobs; v_row public.cleaning_jobs;
begin
  perform public.assert_manager();
  if p_cleaned_at > now() + interval '5 minutes' then
    raise exception 'Giờ hoàn thành không được ở tương lai.' using errcode = 'HK422';
  end if;
  select * into v_cur from public.cleaning_jobs where id = p_id for update;
  if not found then raise exception 'Không tìm thấy việc dọn.' using errcode = 'HK404'; end if;
  if v_cur.version <> p_expected_version then
    raise exception 'Việc dọn vừa được người khác thay đổi. Hãy tải lại trang.' using errcode = 'HK412';
  end if;
  if v_cur.status not in ('pending_assignment', 'assigned') then
    raise exception 'Việc này không thể đánh dấu hoàn thành thủ công.' using errcode = 'HK422';
  end if;
  update public.cleaning_jobs set status = 'completed', completed_at = p_cleaned_at, completed_marked_by = auth.uid()
  where id = p_id returning * into v_row;
  insert into public.room_cleaning_log (room_id, cleaned_at, source, job_id, note, created_by)
  values (v_cur.room_id, p_cleaned_at, 'job', p_id, nullif(btrim(p_note), ''), auth.uid());
  perform public.log_job_event(p_id, 'completed', v_cur.status, 'completed', jsonb_build_object('manual', true, 'cleaned_at', p_cleaned_at));
  return v_row;
end $$;

-- Xác lập trạng thái sạch của phòng (baseline lúc go-live, hoặc phòng đã được dọn ngoài hệ thống).
create function public.mark_room_clean(p_room_id uuid, p_note text default null, p_at timestamptz default now())
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform public.assert_manager();
  if p_at > now() + interval '5 minutes' then
    raise exception 'Giờ dọn không được ở tương lai.' using errcode = 'HK422';
  end if;
  if not exists (select 1 from public.rooms where id = p_room_id) then
    raise exception 'Không tìm thấy phòng.' using errcode = 'HK404';
  end if;
  insert into public.room_cleaning_log (room_id, cleaned_at, source, note, created_by)
  values (p_room_id, p_at, 'manual', coalesce(nullif(btrim(p_note), ''), 'Xác lập trạng thái sạch'), auth.uid());
end $$;

-- ============ Quyền thực thi ============
revoke execute on function
  public.business_today(), public.business_instant(date, time), public.app_setting_time(text, time), public.work_start_time(),
  public.log_job_event(uuid, text, public.job_status, public.job_status, jsonb),
  public.apply_job_plan(jsonb),
  public.create_manual_job(uuid, public.job_type, date, text, integer),
  public.cancel_job(uuid, integer, text), public.complete_job(uuid, integer, timestamptz, text),
  public.mark_room_clean(uuid, text, timestamptz)
from public, anon;
grant execute on function public.business_today(), public.business_instant(date, time), public.app_setting_time(text, time), public.work_start_time() to authenticated, service_role;
grant execute on function
  public.create_manual_job(uuid, public.job_type, date, text, integer),
  public.cancel_job(uuid, integer, text), public.complete_job(uuid, integer, timestamptz, text),
  public.mark_room_clean(uuid, text, timestamptz)
to authenticated;
grant execute on function public.apply_job_plan(jsonb) to authenticated, service_role;
