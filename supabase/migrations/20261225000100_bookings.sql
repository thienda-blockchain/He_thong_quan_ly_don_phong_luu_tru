-- Giai đoạn 2 — Booking.
-- Ghi dữ liệu booking CHỈ qua các hàm bên dưới (SECURITY DEFINER, kiểm tra quyền + trùng lịch + phiên bản).
-- Client không có quyền INSERT/UPDATE/DELETE trực tiếp trên bảng.
-- Mã lỗi riêng: HK403 không có quyền · HK404 không tìm thấy · HK409 trùng lịch · HK412 sai phiên bản · HK422 dữ liệu/trạng thái không hợp lệ.

create type public.booking_source as enum ('airbnb', 'direct', 'phone');
create type public.booking_status as enum ('confirmed', 'checked_in', 'checked_out', 'cancelled', 'no_show');

create table public.bookings (
  id                       uuid primary key default gen_random_uuid(),
  room_id                  uuid not null references public.rooms (id) on delete restrict,
  source                   public.booking_source not null,
  status                   public.booking_status not null default 'confirmed',
  check_in                 date not null,
  check_out                date not null,
  check_in_time            time,
  check_out_time           time,
  actual_checkout_at       timestamptz,
  late_checkout_until      timestamptz,
  guest_name               text check (guest_name is null or length(btrim(guest_name)) between 1 and 100),
  guest_count              integer check (guest_count is null or guest_count between 1 and 50),
  notes                    text check (notes is null or length(notes) <= 1000),
  group_id                 uuid,
  cancel_reason            text,
  conflict_override_reason text,
  created_by               uuid references public.profiles (id) on delete restrict,
  version                  integer not null default 1,
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  constraint bookings_dates_valid check (check_out > check_in),
  constraint bookings_cancel_needs_reason check (
    status <> 'cancelled' or (cancel_reason is not null and length(btrim(cancel_reason)) > 0)
  )
);
create index bookings_room_dates_idx on public.bookings (room_id, check_in, check_out);
create index bookings_check_out_idx on public.bookings (check_out);
create index bookings_status_idx on public.bookings (status);
create index bookings_range_gist on public.bookings using gist (daterange(check_in, check_out));

create function public.bump_version() returns trigger language plpgsql as $$
begin
  new.version = old.version + 1;
  return new;
end $$;

create trigger trg_bookings_updated before update on public.bookings for each row execute function public.set_updated_at();
create trigger trg_bookings_version before update on public.bookings for each row execute function public.bump_version();
create trigger trg_audit_bookings after insert or update or delete on public.bookings for each row execute function public.audit_row();

-- RLS: chỉ admin/lễ tân đọc; KHÔNG có policy ghi (ghi qua hàm SECURITY DEFINER).
alter table public.bookings enable row level security;
create policy bookings_select on public.bookings for select to authenticated using (public.is_manager_staff());

-- GRANT tường minh
grant select on public.bookings to authenticated;
grant select, insert, update, delete on public.bookings to service_role;

-- ============ Hàm hỗ trợ ============
create function public.assert_manager() returns void
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_manager_staff() then
    raise exception 'Bạn không có quyền thực hiện thao tác này.' using errcode = 'HK403';
  end if;
end $$;

-- Booking còn "giữ phòng" trùng khoảng ngày [check_in, check_out). Hủy/no-show không giữ phòng.
create function public.booking_conflicts(p_room_id uuid, p_check_in date, p_check_out date, p_exclude uuid default null)
returns setof public.bookings
language sql stable security invoker set search_path = '' as $$
  select b.* from public.bookings b
  where b.room_id = p_room_id
    and b.status in ('confirmed', 'checked_in', 'checked_out')
    and (p_exclude is null or b.id <> p_exclude)
    and daterange(b.check_in, b.check_out) && daterange(p_check_in, p_check_out)
$$;

-- ============ Tạo booking nhập tay ============
create function public.create_booking(
  p_room_id uuid, p_source public.booking_source, p_check_in date, p_check_out date,
  p_guest_name text default null, p_guest_count integer default null, p_notes text default null,
  p_check_in_time time default null, p_check_out_time time default null,
  p_group_id uuid default null, p_override_reason text default null
) returns public.bookings
language plpgsql security definer set search_path = '' as $$
declare
  v_room public.rooms;
  v_conflicts integer;
  v_row public.bookings;
begin
  perform public.assert_manager();
  if p_source not in ('direct', 'phone') then
    raise exception 'Booking nhập tay chỉ có nguồn direct hoặc phone.' using errcode = 'HK422';
  end if;
  if p_check_out <= p_check_in then
    raise exception 'Ngày check-out phải sau ngày check-in.' using errcode = 'HK422';
  end if;
  select * into v_room from public.rooms where id = p_room_id;
  if not found then raise exception 'Không tìm thấy phòng.' using errcode = 'HK404'; end if;
  if v_room.operational_status = 'retired' then
    raise exception 'Phòng đã ngừng sử dụng.' using errcode = 'HK422';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_room_id::text, 0));
  select count(*) into v_conflicts from public.booking_conflicts(p_room_id, p_check_in, p_check_out);
  if v_conflicts > 0 and not (public.is_admin() and coalesce(length(btrim(p_override_reason)), 0) > 0) then
    raise exception 'Trùng lịch với % booking khác của phòng này.', v_conflicts using errcode = 'HK409';
  end if;

  insert into public.bookings (room_id, source, check_in, check_out, check_in_time, check_out_time,
                               guest_name, guest_count, notes, group_id, conflict_override_reason, created_by)
  values (p_room_id, p_source, p_check_in, p_check_out, p_check_in_time, p_check_out_time,
          nullif(btrim(p_guest_name), ''), p_guest_count, nullif(btrim(p_notes), ''), p_group_id,
          case when v_conflicts > 0 then btrim(p_override_reason) end, auth.uid())
  returning * into v_row;
  return v_row;
end $$;

-- ============ Sửa booking ============
create function public.update_booking(
  p_id uuid, p_expected_version integer, p_room_id uuid, p_check_in date, p_check_out date,
  p_guest_name text, p_guest_count integer, p_notes text,
  p_check_in_time time default null, p_check_out_time time default null, p_override_reason text default null
) returns public.bookings
language plpgsql security definer set search_path = '' as $$
declare
  v_cur public.bookings;
  v_room public.rooms;
  v_conflicts integer := 0;
  v_moved boolean;
  v_row public.bookings;
begin
  perform public.assert_manager();
  select * into v_cur from public.bookings where id = p_id for update;
  if not found then raise exception 'Không tìm thấy booking.' using errcode = 'HK404'; end if;
  if v_cur.version <> p_expected_version then
    raise exception 'Booking vừa được người khác thay đổi. Hãy tải lại trang.' using errcode = 'HK412';
  end if;
  if v_cur.status not in ('confirmed', 'checked_in') then
    raise exception 'Chỉ sửa được booking đang hiệu lực (chưa trả phòng/chưa hủy).' using errcode = 'HK422';
  end if;
  if p_check_out <= p_check_in then
    raise exception 'Ngày check-out phải sau ngày check-in.' using errcode = 'HK422';
  end if;

  v_moved := p_room_id <> v_cur.room_id or p_check_in <> v_cur.check_in or p_check_out <> v_cur.check_out;
  if v_moved and v_cur.source = 'airbnb' then
    raise exception 'Phòng và ngày của booking Airbnb do đồng bộ quản lý, không sửa tay.' using errcode = 'HK422';
  end if;
  if v_moved then
    select * into v_room from public.rooms where id = p_room_id;
    if not found then raise exception 'Không tìm thấy phòng.' using errcode = 'HK404'; end if;
    if v_room.operational_status = 'retired' then
      raise exception 'Phòng đã ngừng sử dụng.' using errcode = 'HK422';
    end if;
    perform pg_advisory_xact_lock(hashtextextended(p_room_id::text, 0));
    select count(*) into v_conflicts from public.booking_conflicts(p_room_id, p_check_in, p_check_out, p_id);
    if v_conflicts > 0 and not (public.is_admin() and coalesce(length(btrim(p_override_reason)), 0) > 0) then
      raise exception 'Trùng lịch với % booking khác của phòng này.', v_conflicts using errcode = 'HK409';
    end if;
  end if;

  update public.bookings set
    room_id = p_room_id, check_in = p_check_in, check_out = p_check_out,
    check_in_time = p_check_in_time, check_out_time = p_check_out_time,
    guest_name = nullif(btrim(p_guest_name), ''), guest_count = p_guest_count, notes = nullif(btrim(p_notes), ''),
    -- đổi ngày check-out ⇒ giờ trả muộn đã xác nhận cho ngày cũ không còn đúng
    late_checkout_until = case when p_check_out <> v_cur.check_out then null else v_cur.late_checkout_until end,
    conflict_override_reason = case when v_conflicts > 0 then btrim(p_override_reason) else v_cur.conflict_override_reason end
  where id = p_id
  returning * into v_row;
  return v_row;
end $$;

-- ============ Chuyển trạng thái ============
create function public.cancel_booking(p_id uuid, p_expected_version integer, p_reason text)
returns public.bookings language plpgsql security definer set search_path = '' as $$
declare v_cur public.bookings; v_row public.bookings;
begin
  perform public.assert_manager();
  if coalesce(length(btrim(p_reason)), 0) < 3 then
    raise exception 'Vui lòng nhập lý do hủy (ít nhất 3 ký tự).' using errcode = 'HK422';
  end if;
  select * into v_cur from public.bookings where id = p_id for update;
  if not found then raise exception 'Không tìm thấy booking.' using errcode = 'HK404'; end if;
  if v_cur.version <> p_expected_version then
    raise exception 'Booking vừa được người khác thay đổi. Hãy tải lại trang.' using errcode = 'HK412';
  end if;
  if v_cur.status <> 'confirmed' then
    raise exception 'Chỉ hủy được booking đang ở trạng thái "đã xác nhận".' using errcode = 'HK422';
  end if;
  update public.bookings set status = 'cancelled', cancel_reason = btrim(p_reason)
  where id = p_id returning * into v_row;
  return v_row;
end $$;

create function public.mark_booking_checked_in(p_id uuid, p_expected_version integer)
returns public.bookings language plpgsql security definer set search_path = '' as $$
declare v_cur public.bookings; v_row public.bookings;
begin
  perform public.assert_manager();
  select * into v_cur from public.bookings where id = p_id for update;
  if not found then raise exception 'Không tìm thấy booking.' using errcode = 'HK404'; end if;
  if v_cur.version <> p_expected_version then
    raise exception 'Booking vừa được người khác thay đổi. Hãy tải lại trang.' using errcode = 'HK412';
  end if;
  if v_cur.status <> 'confirmed' then
    raise exception 'Chỉ đánh dấu nhận phòng được cho booking đang ở trạng thái "đã xác nhận".' using errcode = 'HK422';
  end if;
  update public.bookings set status = 'checked_in' where id = p_id returning * into v_row;
  return v_row;
end $$;

-- "Khách đã trả phòng": lưu giờ thực để job dọn biết có thể bắt đầu (BR-19).
create function public.mark_booking_checked_out(p_id uuid, p_expected_version integer, p_at timestamptz default now())
returns public.bookings language plpgsql security definer set search_path = '' as $$
declare v_cur public.bookings; v_row public.bookings;
begin
  perform public.assert_manager();
  if p_at > now() + interval '5 minutes' then
    raise exception 'Giờ trả phòng không được ở tương lai.' using errcode = 'HK422';
  end if;
  select * into v_cur from public.bookings where id = p_id for update;
  if not found then raise exception 'Không tìm thấy booking.' using errcode = 'HK404'; end if;
  if v_cur.version <> p_expected_version then
    raise exception 'Booking vừa được người khác thay đổi. Hãy tải lại trang.' using errcode = 'HK412';
  end if;
  if v_cur.status not in ('confirmed', 'checked_in') then
    raise exception 'Booking này không thể đánh dấu trả phòng.' using errcode = 'HK422';
  end if;
  update public.bookings set status = 'checked_out', actual_checkout_at = p_at
  where id = p_id returning * into v_row;
  return v_row;
end $$;

-- "Cho trả muộn đến HH:mm" (p_until = null để xóa).
create function public.set_late_checkout(p_id uuid, p_expected_version integer, p_until timestamptz)
returns public.bookings language plpgsql security definer set search_path = '' as $$
declare v_cur public.bookings; v_row public.bookings;
begin
  perform public.assert_manager();
  select * into v_cur from public.bookings where id = p_id for update;
  if not found then raise exception 'Không tìm thấy booking.' using errcode = 'HK404'; end if;
  if v_cur.version <> p_expected_version then
    raise exception 'Booking vừa được người khác thay đổi. Hãy tải lại trang.' using errcode = 'HK412';
  end if;
  if v_cur.status not in ('confirmed', 'checked_in') then
    raise exception 'Chỉ cho trả muộn được với booking đang hiệu lực.' using errcode = 'HK422';
  end if;
  if p_until is not null and (p_until at time zone 'Asia/Ho_Chi_Minh')::date <> v_cur.check_out then
    raise exception 'Giờ trả muộn phải nằm trong đúng ngày check-out.' using errcode = 'HK422';
  end if;
  update public.bookings set late_checkout_until = p_until where id = p_id returning * into v_row;
  return v_row;
end $$;

-- ============ Quyền thực thi ============
revoke execute on function
  public.assert_manager(), public.booking_conflicts(uuid, date, date, uuid),
  public.create_booking(uuid, public.booking_source, date, date, text, integer, text, time, time, uuid, text),
  public.update_booking(uuid, integer, uuid, date, date, text, integer, text, time, time, text),
  public.cancel_booking(uuid, integer, text), public.mark_booking_checked_in(uuid, integer),
  public.mark_booking_checked_out(uuid, integer, timestamptz), public.set_late_checkout(uuid, integer, timestamptz)
from public, anon;
grant execute on function
  public.booking_conflicts(uuid, date, date, uuid),
  public.create_booking(uuid, public.booking_source, date, date, text, integer, text, time, time, uuid, text),
  public.update_booking(uuid, integer, uuid, date, date, text, integer, text, time, time, text),
  public.cancel_booking(uuid, integer, text), public.mark_booking_checked_in(uuid, integer),
  public.mark_booking_checked_out(uuid, integer, timestamptz), public.set_late_checkout(uuid, integer, timestamptz)
to authenticated;
