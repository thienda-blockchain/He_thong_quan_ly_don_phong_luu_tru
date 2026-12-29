-- Giai đoạn 3 — Đồng bộ Airbnb qua iCal.
-- Đường dẫn iCal là BÍ MẬT (ai có nó cũng xem được lịch): lưu ở bảng riêng mà người dùng đã đăng nhập không đọc được,
-- không ghi vào audit_logs. Áp dụng kế hoạch đồng bộ chỉ qua hàm dành riêng cho service_role (máy chủ).

create table public.ical_feeds (
  id                   uuid primary key default gen_random_uuid(),
  room_id              uuid not null unique references public.rooms (id) on delete restrict,
  provider             text not null default 'airbnb' check (provider = 'airbnb'),
  is_active            boolean not null default true,
  last_attempt_at      timestamptz,
  last_success_at      timestamptz,
  consecutive_failures integer not null default 0 check (consecutive_failures >= 0),
  last_error           text,
  last_payload_hash    text,
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

create table public.ical_feed_secrets (
  feed_id uuid primary key references public.ical_feeds (id) on delete cascade,
  url     text not null check (url ~ '^https://')
);

create table public.ical_sync_runs (
  id             bigint generated always as identity primary key,
  feed_id        uuid not null references public.ical_feeds (id) on delete cascade,
  started_at     timestamptz not null default now(),
  finished_at    timestamptz not null default now(),
  status         text not null check (status in ('ok', 'error', 'rejected')),
  http_status    integer,
  events_seen    integer,
  inserts        integer not null default 0,
  updates        integer not null default 0,
  marked_missing integer not null default 0,
  cancelled      integer not null default 0,
  block_changes  integer not null default 0,
  error_message  text
);
create index ical_sync_runs_feed_idx on public.ical_sync_runs (feed_id, started_at desc);

create table public.room_blocks (
  id           uuid primary key default gen_random_uuid(),
  room_id      uuid not null references public.rooms (id) on delete restrict,
  feed_id      uuid not null references public.ical_feeds (id) on delete cascade,
  external_uid text not null,
  start_date   date not null,
  end_date     date not null,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  constraint room_blocks_dates_valid check (end_date > start_date),
  unique (feed_id, external_uid)
);
create index room_blocks_room_dates_idx on public.room_blocks (room_id, start_date, end_date);

-- Cột đồng bộ trên booking
alter table public.bookings
  add column feed_id        uuid references public.ical_feeds (id) on delete set null,
  add column external_uid   text,
  add column external_ref   text,
  add column missing_since  timestamptz,
  add column missing_count  integer not null default 0 check (missing_count >= 0),
  add column sync_cancelled boolean not null default false;
create unique index bookings_feed_uid_uidx on public.bookings (feed_id, external_uid) where external_uid is not null;

create trigger trg_ical_feeds_updated before update on public.ical_feeds for each row execute function public.set_updated_at();
create trigger trg_room_blocks_updated before update on public.room_blocks for each row execute function public.set_updated_at();
create trigger trg_audit_ical_feeds after insert or update or delete on public.ical_feeds for each row execute function public.audit_row();
create trigger trg_audit_room_blocks after insert or update or delete on public.room_blocks for each row execute function public.audit_row();
-- KHÔNG gắn audit cho ical_feed_secrets (sẽ ghi lộ đường dẫn bí mật vào nhật ký).

alter table public.ical_feeds        enable row level security;
alter table public.ical_feed_secrets enable row level security;   -- không có policy nào: không ai đọc được qua Data API
alter table public.ical_sync_runs    enable row level security;
alter table public.room_blocks       enable row level security;
create policy ical_feeds_select on public.ical_feeds for select to authenticated using (public.is_manager_staff());
create policy ical_runs_select on public.ical_sync_runs for select to authenticated using (public.is_manager_staff());
create policy room_blocks_select on public.room_blocks for select to authenticated using (public.is_manager_staff());

grant select on public.ical_feeds, public.ical_sync_runs, public.room_blocks to authenticated;
grant select, insert, update, delete on public.ical_feeds, public.ical_feed_secrets, public.ical_sync_runs, public.room_blocks to service_role;
grant usage on sequence public.ical_sync_runs_id_seq to service_role;
-- ical_feed_secrets: authenticated/anon KHÔNG có quyền nào.

-- ============ Admin lưu / bật tắt liên kết ============
create function public.save_ical_feed(p_room_id uuid, p_url text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  v_url text := btrim(p_url);
  v_id uuid;
begin
  if not public.is_admin() then
    raise exception 'Chỉ Quản trị viên được cấu hình đồng bộ.' using errcode = 'HK403';
  end if;
  if length(v_url) > 2000 or v_url !~* '^https://([a-z0-9-]+\.)*airbnb\.[a-z]{2,}(\.[a-z]{2})?/calendar/ical/' then
    raise exception 'Đây không phải liên kết xuất lịch (iCal) của Airbnb.' using errcode = 'HK422';
  end if;
  if not exists (select 1 from public.rooms where id = p_room_id) then
    raise exception 'Không tìm thấy phòng.' using errcode = 'HK404';
  end if;
  insert into public.ical_feeds (room_id) values (p_room_id)
  on conflict (room_id) do update set is_active = true, consecutive_failures = 0, last_error = null
  returning id into v_id;
  insert into public.ical_feed_secrets (feed_id, url) values (v_id, v_url)
  on conflict (feed_id) do update set url = excluded.url;
  return v_id;
end $$;

create function public.set_ical_feed_active(p_room_id uuid, p_active boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_admin() then
    raise exception 'Chỉ Quản trị viên được cấu hình đồng bộ.' using errcode = 'HK403';
  end if;
  update public.ical_feeds set is_active = p_active where room_id = p_room_id;
  if not found then raise exception 'Phòng này chưa có liên kết đồng bộ.' using errcode = 'HK404'; end if;
end $$;

-- ============ Máy chủ ghi kết quả đồng bộ (chỉ service_role) ============
create function public.record_ical_sync_failure(p_feed_id uuid, p_status text, p_http_status integer, p_error text)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_status not in ('error', 'rejected') then
    raise exception 'Trạng thái không hợp lệ.' using errcode = 'HK422';
  end if;
  insert into public.ical_sync_runs (feed_id, status, http_status, error_message)
  values (p_feed_id, p_status, p_http_status, left(p_error, 500));
  update public.ical_feeds
  set last_attempt_at = now(), consecutive_failures = consecutive_failures + 1, last_error = left(p_error, 500)
  where id = p_feed_id;
end $$;

-- Áp dụng KẾ HOẠCH (đã tính ở máy chủ) trong MỘT giao dịch. Sai phiên bản ở bất kỳ dòng nào ⇒ hủy toàn bộ (HK412).
create function public.apply_ical_sync(p_feed_id uuid, p_plan jsonb, p_run jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  v_feed public.ical_feeds;
  r record;
  n_ins int := 0; n_upd int := 0; n_mis int := 0; n_can int := 0; n_blk int := 0;
begin
  select * into v_feed from public.ical_feeds where id = p_feed_id for update;
  if not found then raise exception 'Không tìm thấy liên kết đồng bộ.' using errcode = 'HK404'; end if;

  for r in select * from jsonb_to_recordset(coalesce(p_plan -> 'inserts', '[]'::jsonb))
           as x(uid text, reservation_code text, check_in date, check_out date) loop
    insert into public.bookings (room_id, source, status, check_in, check_out, feed_id, external_uid, external_ref)
    values (v_feed.room_id, 'airbnb', 'confirmed', r.check_in, r.check_out, p_feed_id, r.uid, r.reservation_code);
    n_ins := n_ins + 1;
  end loop;

  for r in select * from jsonb_to_recordset(coalesce(p_plan -> 'updates', '[]'::jsonb))
           as x(id uuid, expected_version int, uid text, reservation_code text, check_in date, check_out date, reactivate boolean) loop
    update public.bookings set
      external_uid = r.uid, external_ref = r.reservation_code, check_in = r.check_in, check_out = r.check_out,
      late_checkout_until = case when r.check_out <> check_out then null else late_checkout_until end,
      missing_count = 0, missing_since = null,
      status = case when r.reactivate then 'confirmed'::public.booking_status else status end,
      sync_cancelled = case when r.reactivate then false else sync_cancelled end,
      cancel_reason = case when r.reactivate then null else cancel_reason end
    where id = r.id and version = r.expected_version and feed_id = p_feed_id;
    if not found then raise exception 'Booking đã thay đổi trong lúc đồng bộ. Sẽ thử lại ở lần sau.' using errcode = 'HK412'; end if;
    n_upd := n_upd + 1;
  end loop;

  for r in select * from jsonb_to_recordset(coalesce(p_plan -> 'mark_missing', '[]'::jsonb)) as x(id uuid, expected_version int) loop
    update public.bookings set missing_count = missing_count + 1, missing_since = coalesce(missing_since, now())
    where id = r.id and version = r.expected_version and feed_id = p_feed_id;
    if not found then raise exception 'Booking đã thay đổi trong lúc đồng bộ. Sẽ thử lại ở lần sau.' using errcode = 'HK412'; end if;
    n_mis := n_mis + 1;
  end loop;

  for r in select * from jsonb_to_recordset(coalesce(p_plan -> 'cancels', '[]'::jsonb)) as x(id uuid, expected_version int) loop
    update public.bookings set status = 'cancelled', sync_cancelled = true,
      cancel_reason = 'Không còn trong lịch Airbnb (đồng bộ tự động)',
      missing_count = missing_count + 1, missing_since = coalesce(missing_since, now())
    where id = r.id and version = r.expected_version and feed_id = p_feed_id and status = 'confirmed';
    if not found then raise exception 'Booking đã thay đổi trong lúc đồng bộ. Sẽ thử lại ở lần sau.' using errcode = 'HK412'; end if;
    n_can := n_can + 1;
  end loop;

  delete from public.room_blocks
  where feed_id = p_feed_id
    and external_uid in (select jsonb_array_elements_text(coalesce(p_plan -> 'block_deletes', '[]'::jsonb)));
  get diagnostics n_blk = row_count;
  for r in select * from jsonb_to_recordset(coalesce(p_plan -> 'block_upserts', '[]'::jsonb)) as x(uid text, check_in date, check_out date) loop
    insert into public.room_blocks (room_id, feed_id, external_uid, start_date, end_date)
    values (v_feed.room_id, p_feed_id, r.uid, r.check_in, r.check_out)
    on conflict (feed_id, external_uid) do update set start_date = excluded.start_date, end_date = excluded.end_date;
    n_blk := n_blk + 1;
  end loop;

  insert into public.ical_sync_runs (feed_id, status, http_status, events_seen, inserts, updates, marked_missing, cancelled, block_changes)
  values (p_feed_id, 'ok', nullif(p_run ->> 'http_status', '')::int, nullif(p_run ->> 'events_seen', '')::int, n_ins, n_upd, n_mis, n_can, n_blk);
  update public.ical_feeds set last_attempt_at = now(), last_success_at = now(), consecutive_failures = 0,
    last_error = null, last_payload_hash = p_run ->> 'payload_hash'
  where id = p_feed_id;

  return jsonb_build_object('inserts', n_ins, 'updates', n_upd, 'marked_missing', n_mis, 'cancelled', n_can, 'block_changes', n_blk);
end $$;

revoke execute on function
  public.save_ical_feed(uuid, text), public.set_ical_feed_active(uuid, boolean),
  public.record_ical_sync_failure(uuid, text, integer, text), public.apply_ical_sync(uuid, jsonb, jsonb)
from public, anon, authenticated;
grant execute on function public.save_ical_feed(uuid, text), public.set_ical_feed_active(uuid, boolean) to authenticated;
grant execute on function public.record_ical_sync_failure(uuid, text, integer, text), public.apply_ical_sync(uuid, jsonb, jsonb) to service_role;
