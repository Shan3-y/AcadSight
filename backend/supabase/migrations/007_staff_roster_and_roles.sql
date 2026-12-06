-- 007: staff ID roster + gated staff sign-up, counselor access, admin tools,
--      admin-override locking, student-number correction, remove "events attended".

-- ---------- staff roster (imported by admin) ----------
create table public.staff_roster (
  id_number text primary key check (id_number ~ '^[A-Z0-9][A-Z0-9-]{2,29}$'),
  role public.user_role not null check (role in ('instructor', 'counselor')),
  full_name text,
  email text,                                   -- optional: if set, sign-up must use this email
  claimed_by uuid unique references public.profiles(id) on delete set null,
  claimed_at timestamptz,
  created_by uuid references public.profiles(id),
  created_at timestamptz not null default now()
);
alter table public.staff_roster enable row level security;
create policy roster_admin_read on public.staff_roster for select using (app_role() = 'admin');
-- no write policies: the roster is changed only through the admin functions below.

alter table public.profiles add column staff_no text unique
  check (staff_no is null or staff_no ~ '^[A-Z0-9][A-Z0-9-]{2,29}$');

-- ---------- sign-up: staff must present an ID that is on the roster ----------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare sid text; r public.staff_roster%rowtype; new_role public.user_role := 'student';
begin
  sid := nullif(upper(btrim(coalesce(new.raw_user_meta_data ->> 'staff_id_number', ''))), '');
  if sid is not null then
    select * into r from public.staff_roster where id_number = sid for update;
    if not found or r.claimed_by is not null
       or (r.email is not null and lower(r.email) <> lower(coalesce(new.email, ''))) then
      raise exception 'STAFF_ID_REJECTED';    -- aborts the sign-up: no account is created
    end if;
    new_role := r.role;
  end if;
  insert into public.profiles (id, role, full_name, staff_no)
  values (new.id, new_role,
          coalesce(nullif(btrim(new.raw_user_meta_data ->> 'full_name'), ''), r.full_name, ''),
          case when sid is not null then sid end);
  if sid is not null then
    update public.staff_roster set claimed_by = new.id, claimed_at = now() where id_number = sid;
  end if;
  return new;
end $$;

-- ---------- admin functions (each checks the caller is an admin) ----------
create function public.import_staff_roster(rows jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare r jsonb; i int := 0; v_id text; v_role text; v_name text; v_email text;
        ins int := 0; upd int := 0; skipped jsonb := '[]'::jsonb; ex public.staff_roster%rowtype;
begin
  if public.app_role() is distinct from 'admin' then raise exception 'Only administrators can import the staff roster.'; end if;
  for r in select value from jsonb_array_elements(rows) loop
    i := i + 1;
    v_id := upper(btrim(coalesce(r ->> 'id_number', '')));
    v_role := lower(btrim(coalesce(r ->> 'role', '')));
    v_name := nullif(btrim(coalesce(r ->> 'full_name', '')), '');
    v_email := nullif(lower(btrim(coalesce(r ->> 'email', ''))), '');
    if v_id !~ '^[A-Z0-9][A-Z0-9-]{2,29}$' then
      skipped := skipped || jsonb_build_object('row', i, 'id_number', v_id, 'reason', 'Invalid ID number'); continue; end if;
    if v_role not in ('instructor', 'counselor') then
      skipped := skipped || jsonb_build_object('row', i, 'id_number', v_id, 'reason', 'Role must be instructor or counselor'); continue; end if;
    select * into ex from public.staff_roster where id_number = v_id;
    if found then
      if ex.claimed_by is not null then
        skipped := skipped || jsonb_build_object('row', i, 'id_number', v_id, 'reason', 'Already registered. Change their role under Staff'); continue; end if;
      update public.staff_roster set role = v_role::public.user_role, full_name = v_name, email = v_email where id_number = v_id;
      upd := upd + 1;
    else
      insert into public.staff_roster (id_number, role, full_name, email, created_by)
      values (v_id, v_role::public.user_role, v_name, v_email, auth.uid());
      ins := ins + 1;
    end if;
  end loop;
  return jsonb_build_object('inserted', ins, 'updated', upd, 'skipped', skipped);
end $$;

create function public.admin_set_staff_role(uid uuid, new_role public.user_role) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.app_role() is distinct from 'admin' then raise exception 'Only administrators can do this.'; end if;
  if new_role not in ('instructor', 'counselor') then raise exception 'Role must be instructor or counselor.'; end if;
  update public.profiles set role = new_role where id = uid and role in ('instructor', 'counselor');
  if not found then raise exception 'That account is not an instructor or counselor.'; end if;
  update public.staff_roster set role = new_role where claimed_by = uid;
  if new_role = 'counselor' then update public.classes set instructor_id = null where instructor_id = uid; end if;
end $$;

create function public.admin_remove_staff(uid uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.app_role() is distinct from 'admin' then raise exception 'Only administrators can do this.'; end if;
  perform 1 from public.profiles where id = uid and role in ('instructor', 'counselor');
  if not found then raise exception 'That account is not an instructor or counselor.'; end if;
  update public.classes set instructor_id = null where instructor_id = uid;
  delete from public.staff_assignments where staff_id = uid;
  delete from public.staff_roster where claimed_by = uid;
  update public.profiles set role = 'student', staff_no = null where id = uid;
end $$;

create function public.admin_set_student_no(uid uuid, new_no text) returns void
language plpgsql security definer set search_path = public as $$
declare n text := upper(btrim(coalesce(new_no, '')));
begin
  if public.app_role() is distinct from 'admin' then raise exception 'Only administrators can do this.'; end if;
  if n !~ '^[A-Z0-9][A-Z0-9-]{2,29}$' then raise exception 'Use letters, numbers and hyphens (3 to 30 characters).'; end if;
  begin
    update public.profiles set student_no = n where id = uid and role = 'student';
  exception when unique_violation then
    raise exception 'That student number is already used by another student.';
  end;
  if not found then raise exception 'Student not found.'; end if;
end $$;

revoke execute on function public.import_staff_roster(jsonb), public.admin_set_staff_role(uuid, public.user_role),
  public.admin_remove_staff(uuid), public.admin_set_student_no(uuid, text) from public, anon;
grant execute on function public.import_staff_roster(jsonb), public.admin_set_staff_role(uuid, public.user_role),
  public.admin_remove_staff(uuid), public.admin_set_student_no(uuid, text) to authenticated;

-- admins may correct student numbers (students are still locked once set)
create or replace function public.guard_student_no() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.student_no is not null then new.student_no := upper(btrim(new.student_no)); end if;
  if tg_op = 'UPDATE' and old.student_no is not null
     and new.student_no is distinct from old.student_no and auth.uid() is not null
     and public.app_role() is distinct from 'admin' then
    raise exception 'Student number is locked. Ask an administrator to change it.';
  end if;
  return new;
end $$;

-- ---------- counselors: assigned students only ----------
create policy assign_admin_write on public.staff_assignments for all
  using (app_role() = 'admin') with check (app_role() = 'admin');

drop policy profiles_staff_assigned on public.profiles;
create policy profiles_staff_assigned on public.profiles for select
  using (app_role() in ('instructor', 'counselor') and is_assigned(id));
drop policy pred_select on public.predictions;
create policy pred_select on public.predictions for select using (
  app_role() = 'admin' or (app_role() in ('instructor', 'counselor') and is_assigned(student_id)));
drop policy iv_select on public.interventions;
drop policy iv_insert on public.interventions;
drop policy iv_update on public.interventions;
create policy iv_select on public.interventions for select using (
  app_role() = 'admin' or (app_role() in ('instructor', 'counselor') and is_assigned(student_id)));
create policy iv_insert on public.interventions for insert with check (
  staff_id = auth.uid() and (app_role() = 'admin' or (app_role() in ('instructor', 'counselor') and is_assigned(student_id))));
create policy iv_update on public.interventions for update using (
  staff_id = auth.uid() and (app_role() = 'admin' or (app_role() in ('instructor', 'counselor') and is_assigned(student_id))));
-- counselors can READ attendance for their assigned students (never write it)
create policy att_read_counselor on public.attendance_records for select
  using (app_role() = 'counselor' and is_assigned(student_id));
create policy wk_read_counselor on public.weekly_records for select
  using (app_role() = 'counselor' and is_assigned(student_id));

-- ---------- once an admin overrides a daily entry, only an admin can change it again ----------
drop policy att_update on public.attendance_records;
create policy att_update on public.attendance_records for update
  using (app_role() = 'admin'
         or (owns_class(class_id) and is_enrolled(class_id, student_id) and coalesce(updated_role::text, '') <> 'admin'))
  with check (app_role() = 'admin' or (owns_class(class_id) and is_enrolled(class_id, student_id)));

create function public.guard_weekly_lock() returns trigger
language plpgsql set search_path = public as $$
begin
  if auth.uid() is not null and public.app_role() is distinct from 'admin'
     and old.updated_role = 'admin' and old.attendance_source <> 'daily'
     and (new.sessions_held is distinct from old.sessions_held or new.sessions_absent is distinct from old.sessions_absent) then
    raise exception 'This week''s attendance was set by an administrator and is locked.';
  end if;
  return new;
end $$;
create trigger wk_lock before update on public.weekly_records
  for each row execute function public.guard_weekly_lock();

revoke execute on function public.guard_weekly_lock() from public, anon, authenticated;

-- ---------- "events attended" removed ----------
alter table public.weekly_records drop column events_attended;
