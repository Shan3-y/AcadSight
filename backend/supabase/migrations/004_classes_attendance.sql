-- 004: classes + admin-owned enrollment, daily attendance (instructor owns, admin overrides),
--      weekly records (submissions per week), audit trail.

-- Old per-student weekly table is kept as a read-only archive.
alter table public.teacher_records rename to teacher_records_legacy;
drop policy tr_insert on public.teacher_records_legacy;
drop policy tr_update on public.teacher_records_legacy;

-- ---------- tables ----------
create table public.classes (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  name text not null,
  term text not null,
  instructor_id uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (code, term)
);

create table public.enrollments (            -- roster: admin writes, instructors read only
  class_id uuid not null references public.classes(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  status text not null default 'active' check (status in ('active', 'dropped')),
  enrolled_at timestamptz not null default now(),
  dropped_at timestamptz,
  updated_by uuid references public.profiles(id),
  primary key (class_id, student_id)
);

create table public.attendance_records (     -- one row per student per class session (day)
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  session_date date not null,
  status text not null check (status in ('present', 'absent', 'late', 'excused')),
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id),
  updated_role public.user_role,
  updated_at timestamptz not null default now(),
  unique (class_id, student_id, session_date)
);

create table public.attendance_audit (       -- append-only history (survives deletes)
  id bigint generated always as identity primary key,
  class_id uuid not null,
  student_id uuid not null,
  session_date date not null,
  action text not null check (action in ('insert', 'update', 'delete')),
  old_status text,
  new_status text,
  changed_by uuid,
  changed_role public.user_role,
  changed_at timestamptz not null default now()
);

create table public.weekly_records (         -- one row per student per class per week (Monday)
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  week_start date not null check (extract(isodow from week_start) = 1),
  sessions_held int not null default 0 check (sessions_held >= 0),
  sessions_absent int not null default 0 check (sessions_absent >= 0),
  participation_count int not null default 0 check (participation_count >= 0),
  submissions_assigned int not null default 0 check (submissions_assigned >= 0),
  submissions_on_time int not null default 0 check (submissions_on_time >= 0),
  events_attended int not null default 0 check (events_attended >= 0),
  attendance_source text not null default 'weekly' check (attendance_source in ('daily', 'weekly', 'csv')),
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id),
  updated_role public.user_role,
  updated_at timestamptz not null default now(),
  unique (class_id, student_id, week_start),
  check (sessions_absent <= sessions_held),
  check (submissions_on_time <= submissions_assigned)
);

create index on public.attendance_records (class_id, session_date);
create index on public.attendance_audit (class_id, changed_at desc);
create index on public.weekly_records (student_id, week_start desc);
create index on public.enrollments (student_id);

-- ---------- helpers ----------
create function public.owns_class(cid uuid) returns boolean
language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.classes where id = cid and instructor_id = auth.uid()) $$;

create function public.is_enrolled(cid uuid, sid uuid) returns boolean
language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.enrollments where class_id = cid and student_id = sid and status = 'active') $$;

-- "Assigned" now also means: I teach a class this student is actively enrolled in.
create or replace function public.is_assigned(sid uuid) returns boolean
language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.staff_assignments where staff_id = auth.uid() and student_id = sid)
       or exists (select 1 from public.enrollments e join public.classes c on c.id = e.class_id
                  where e.student_id = sid and e.status = 'active' and c.instructor_id = auth.uid()) $$;

revoke execute on function public.owns_class(uuid), public.is_enrolled(uuid, uuid) from public, anon;
grant execute on function public.owns_class(uuid), public.is_enrolled(uuid, uuid) to authenticated;

-- ---------- audit stamping + triggers ----------
create function public.stamp_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare r public.user_role;
begin
  if tg_op = 'UPDATE' and tg_table_name = 'attendance_records' then
    if new.status is not distinct from old.status then
      return old;                     -- unchanged: keep original author and time
    end if;
  end if;
  if auth.uid() is not null then
    select role into r from public.profiles where id = auth.uid();
    if tg_op = 'INSERT' then new.created_by := auth.uid(); end if;
    new.updated_by := auth.uid();
    new.updated_role := r;
  end if;
  new.updated_at := now();
  return new;
end $$;

create function public.log_attendance_audit() returns trigger
language plpgsql security definer set search_path = public as $$
declare r public.user_role;
begin
  if auth.uid() is not null then select role into r from public.profiles where id = auth.uid(); end if;
  if tg_op = 'DELETE' then
    insert into public.attendance_audit (class_id, student_id, session_date, action, old_status, changed_by, changed_role)
    values (old.class_id, old.student_id, old.session_date, 'delete', old.status, auth.uid(), r);
    return old;
  elsif tg_op = 'UPDATE' then
    if new.status is distinct from old.status then
      insert into public.attendance_audit (class_id, student_id, session_date, action, old_status, new_status, changed_by, changed_role)
      values (new.class_id, new.student_id, new.session_date, 'update', old.status, new.status, auth.uid(), r);
    end if;
    return new;
  end if;
  insert into public.attendance_audit (class_id, student_id, session_date, action, new_status, changed_by, changed_role)
  values (new.class_id, new.student_id, new.session_date, 'insert', new.status, auth.uid(), r);
  return new;
end $$;

-- Daily rows roll up into the weekly record (excused days are not counted as held).
create function public.rollup_weekly_attendance() returns trigger
language plpgsql security definer set search_path = public as $$
declare cid uuid; sid uuid; d date; ws date; held int; absent int;
begin
  if tg_op = 'DELETE' then cid := old.class_id; sid := old.student_id; d := old.session_date;
  else cid := new.class_id; sid := new.student_id; d := new.session_date; end if;
  ws := date_trunc('week', d)::date;
  select count(*) filter (where status <> 'excused'), count(*) filter (where status = 'absent')
    into held, absent
    from public.attendance_records
   where class_id = cid and student_id = sid and session_date >= ws and session_date < ws + 7;
  insert into public.weekly_records (class_id, student_id, week_start, sessions_held, sessions_absent, attendance_source)
  values (cid, sid, ws, held, absent, 'daily')
  on conflict (class_id, student_id, week_start) do update
    set sessions_held = excluded.sessions_held, sessions_absent = excluded.sessions_absent, attendance_source = 'daily';
  return null;
end $$;

revoke execute on function public.stamp_audit(), public.log_attendance_audit(), public.rollup_weekly_attendance()
  from public, anon, authenticated;

create trigger att_stamp before insert or update on public.attendance_records
  for each row execute function public.stamp_audit();
create trigger att_audit after insert or update or delete on public.attendance_records
  for each row execute function public.log_attendance_audit();
create trigger att_rollup after insert or update or delete on public.attendance_records
  for each row execute function public.rollup_weekly_attendance();
create trigger wk_stamp before insert or update on public.weekly_records
  for each row execute function public.stamp_audit();

-- ---------- row level security ----------
alter table public.classes enable row level security;
alter table public.enrollments enable row level security;
alter table public.attendance_records enable row level security;
alter table public.attendance_audit enable row level security;
alter table public.weekly_records enable row level security;

create policy classes_read on public.classes for select
  using (app_role() = 'admin' or instructor_id = auth.uid());
create policy classes_admin_write on public.classes for all
  using (app_role() = 'admin') with check (app_role() = 'admin');

create policy enr_read on public.enrollments for select
  using (app_role() = 'admin' or owns_class(class_id));
create policy enr_admin_write on public.enrollments for all
  using (app_role() = 'admin') with check (app_role() = 'admin');

create policy att_read on public.attendance_records for select
  using (app_role() = 'admin' or owns_class(class_id));
create policy att_insert on public.attendance_records for insert
  with check (app_role() = 'admin' or (owns_class(class_id) and is_enrolled(class_id, student_id)));
create policy att_update on public.attendance_records for update
  using (app_role() = 'admin' or (owns_class(class_id) and is_enrolled(class_id, student_id)))
  with check (app_role() = 'admin' or (owns_class(class_id) and is_enrolled(class_id, student_id)));
create policy att_delete on public.attendance_records for delete using (app_role() = 'admin');

create policy audit_read on public.attendance_audit for select
  using (app_role() = 'admin' or owns_class(class_id));

create policy wk_read on public.weekly_records for select
  using (app_role() = 'admin' or owns_class(class_id) or student_id = auth.uid());
create policy wk_insert on public.weekly_records for insert
  with check (app_role() = 'admin' or (owns_class(class_id) and is_enrolled(class_id, student_id)));
create policy wk_update on public.weekly_records for update
  using (app_role() = 'admin' or (owns_class(class_id) and is_enrolled(class_id, student_id)))
  with check (app_role() = 'admin' or (owns_class(class_id) and is_enrolled(class_id, student_id)));
create policy wk_delete on public.weekly_records for delete using (app_role() = 'admin');
