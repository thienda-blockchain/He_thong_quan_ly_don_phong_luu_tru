-- Giai đoạn 1 — Nền tảng: người dùng, nhân viên, tòa, phòng, cài đặt, audit, RLS.
-- Chỉ tiến (forward-only). Không sửa file này sau khi đã áp dụng lên môi trường nào.

-- ============ Kiểu liệt kê ============
create type public.user_role as enum ('admin', 'receptionist', 'cleaner');
create type public.room_operational_status as enum ('active', 'maintenance', 'retired');
create type public.availability_status as enum ('available', 'off', 'partial');
create type public.casual_status as enum ('needed', 'booked', 'cancelled');

-- ============ Hàm dùng chung ============
create function public.set_updated_at() returns trigger
language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end $$;

-- ============ Bảng ============
create table public.profiles (
  id          uuid primary key references auth.users (id) on delete restrict,
  full_name   text not null check (length(btrim(full_name)) > 0),
  role        public.user_role not null,
  can_assign  boolean not null default false,
  phone       text,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  -- cờ can_assign chỉ có nghĩa với lễ tân (admin luôn có quyền, cleaner không bao giờ có)
  constraint profiles_can_assign_only_receptionist check (can_assign = false or role = 'receptionist')
);

create table public.staff (
  id                   uuid primary key default gen_random_uuid(),
  profile_id           uuid not null unique references public.profiles (id) on delete restrict,
  display_name         text not null check (length(btrim(display_name)) > 0),
  is_active            boolean not null default true,
  max_minutes_override integer check (max_minutes_override is null or max_minutes_override > 0),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

create table public.staff_availability (
  id          uuid primary key default gen_random_uuid(),
  staff_id    uuid not null references public.staff (id) on delete restrict,
  work_date   date not null,
  status      public.availability_status not null,
  start_time  time,
  end_time    time,
  note        text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (staff_id, work_date),
  constraint availability_partial_needs_times check (
    status <> 'partial' or (start_time is not null and end_time is not null and end_time > start_time)
  )
);

-- Casual KHÔNG có tài khoản: bảng này chỉ để tính công suất / kiểm tra quá tải.
create table public.casual_days (
  id          uuid primary key default gen_random_uuid(),
  work_date   date not null unique,
  headcount   integer not null check (headcount > 0),
  status      public.casual_status not null default 'needed',
  note        text,
  created_by  uuid references public.profiles (id) on delete restrict,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.buildings (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique check (length(btrim(code)) > 0),
  name        text not null,
  sort_order  integer not null default 0,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.rooms (
  id                    uuid primary key default gen_random_uuid(),
  building_id           uuid not null references public.buildings (id) on delete restrict,
  code                  text not null check (length(btrim(code)) > 0),
  label                 text not null,
  default_clean_minutes integer not null default 45 check (default_clean_minutes > 0),
  operational_status    public.room_operational_status not null default 'active',
  notes                 text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (building_id, code)
);

create table public.app_settings (
  key         text primary key,
  value       jsonb not null,
  updated_by  uuid references public.profiles (id) on delete restrict,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.audit_logs (
  id          bigint generated always as identity primary key,
  occurred_at timestamptz not null default now(),
  actor_id    uuid,
  action      text not null,
  table_name  text not null,
  record_id   text,
  old_data    jsonb,
  new_data    jsonb
);
create index audit_logs_table_record_idx on public.audit_logs (table_name, record_id, occurred_at desc);
create index audit_logs_occurred_idx on public.audit_logs (occurred_at desc);

-- updated_at
create trigger trg_profiles_updated before update on public.profiles for each row execute function public.set_updated_at();
create trigger trg_staff_updated before update on public.staff for each row execute function public.set_updated_at();
create trigger trg_staff_availability_updated before update on public.staff_availability for each row execute function public.set_updated_at();
create trigger trg_casual_days_updated before update on public.casual_days for each row execute function public.set_updated_at();
create trigger trg_buildings_updated before update on public.buildings for each row execute function public.set_updated_at();
create trigger trg_rooms_updated before update on public.rooms for each row execute function public.set_updated_at();
create trigger trg_app_settings_updated before update on public.app_settings for each row execute function public.set_updated_at();

-- ============ Hàm hỗ trợ phân quyền (SECURITY DEFINER, tránh đệ quy RLS) ============
create function public.current_profile_role() returns public.user_role
language sql stable security definer set search_path = '' as $$
  select p.role from public.profiles p where p.id = auth.uid() and p.is_active
$$;

create function public.is_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.current_profile_role() = 'admin', false)
$$;

-- admin hoặc lễ tân (đang hoạt động)
create function public.is_manager_staff() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(public.current_profile_role() in ('admin', 'receptionist'), false)
$$;

-- được phân công/gửi lịch: admin, hoặc lễ tân có cờ can_assign
create function public.can_assign_jobs() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.profiles p
    where p.id = auth.uid() and p.is_active
      and (p.role = 'admin' or (p.role = 'receptionist' and p.can_assign))
  )
$$;

create function public.current_staff_id() returns uuid
language sql stable security definer set search_path = '' as $$
  select s.id from public.staff s
  join public.profiles p on p.id = s.profile_id
  where s.profile_id = auth.uid() and s.is_active and p.is_active
$$;

revoke execute on function
  public.current_profile_role(), public.is_admin(), public.is_manager_staff(),
  public.can_assign_jobs(), public.current_staff_id()
from public, anon;
grant execute on function
  public.current_profile_role(), public.is_admin(), public.is_manager_staff(),
  public.can_assign_jobs(), public.current_staff_id()
to authenticated;

-- ============ Audit log (append-only) ============
create function public.audit_row() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  rowj jsonb;
begin
  rowj := case when tg_op = 'DELETE' then to_jsonb(old) else to_jsonb(new) end;
  insert into public.audit_logs (actor_id, action, table_name, record_id, old_data, new_data)
  values (
    auth.uid(), tg_op, tg_table_name,
    coalesce(rowj ->> 'id', rowj ->> 'key'),
    case when tg_op = 'INSERT' then null else to_jsonb(old) end,
    case when tg_op = 'DELETE' then null else to_jsonb(new) end
  );
  return null;
end $$;

create function public.audit_logs_immutable() returns trigger
language plpgsql as $$
begin
  raise exception 'audit_logs là bảng chỉ-ghi-thêm (append-only)' using errcode = '42501';
end $$;
create trigger trg_audit_logs_immutable before update or delete on public.audit_logs
  for each row execute function public.audit_logs_immutable();

create trigger trg_audit_profiles after insert or update or delete on public.profiles for each row execute function public.audit_row();
create trigger trg_audit_staff after insert or update or delete on public.staff for each row execute function public.audit_row();
create trigger trg_audit_staff_availability after insert or update or delete on public.staff_availability for each row execute function public.audit_row();
create trigger trg_audit_casual_days after insert or update or delete on public.casual_days for each row execute function public.audit_row();
create trigger trg_audit_buildings after insert or update or delete on public.buildings for each row execute function public.audit_row();
create trigger trg_audit_rooms after insert or update or delete on public.rooms for each row execute function public.audit_row();
create trigger trg_audit_app_settings after insert or update or delete on public.app_settings for each row execute function public.audit_row();

-- ============ RLS: bật mọi bảng, mặc định từ chối ============
alter table public.profiles           enable row level security;
alter table public.staff              enable row level security;
alter table public.staff_availability enable row level security;
alter table public.casual_days        enable row level security;
alter table public.buildings          enable row level security;
alter table public.rooms              enable row level security;
alter table public.app_settings       enable row level security;
alter table public.audit_logs         enable row level security;

-- profiles
create policy profiles_select on public.profiles for select to authenticated
  using (id = auth.uid() or public.is_manager_staff());
create policy profiles_admin_write on public.profiles for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- staff
create policy staff_select on public.staff for select to authenticated
  using (profile_id = auth.uid() or public.is_manager_staff());
create policy staff_admin_write on public.staff for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- staff_availability (roster)
create policy availability_select on public.staff_availability for select to authenticated
  using (staff_id = public.current_staff_id() or public.is_manager_staff());
create policy availability_write on public.staff_availability for all to authenticated
  using (public.can_assign_jobs()) with check (public.can_assign_jobs());

-- casual_days
create policy casual_select on public.casual_days for select to authenticated
  using (public.is_manager_staff());
create policy casual_admin_write on public.casual_days for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- buildings / rooms: mọi người dùng đang hoạt động đọc được (mã/nhãn, không nhạy cảm)
create policy buildings_select on public.buildings for select to authenticated
  using (public.current_profile_role() is not null);
create policy buildings_admin_write on public.buildings for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
create policy rooms_select on public.rooms for select to authenticated
  using (public.current_profile_role() is not null);
create policy rooms_manager_write on public.rooms for all to authenticated
  using (public.is_manager_staff()) with check (public.is_manager_staff());

-- app_settings
create policy settings_select on public.app_settings for select to authenticated
  using (public.is_manager_staff());
create policy settings_admin_write on public.app_settings for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- audit_logs: chỉ admin đọc; không ai ghi trực tiếp (chỉ trigger SECURITY DEFINER)
create policy audit_admin_select on public.audit_logs for select to authenticated
  using (public.is_admin());

-- ============ Quyền cấp bảng ============
revoke all on all tables in schema public from anon;
revoke insert, update, delete, truncate on public.audit_logs from authenticated;
