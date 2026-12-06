-- AcadSight schema v1 (prototype). Run in the Supabase SQL editor or via migrations.
create type public.user_role as enum ('student', 'staff', 'admin');
create type public.risk_tier as enum ('low', 'moderate', 'high');

-- ---------- tables ----------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role public.user_role not null default 'student',
  full_name text not null default '',
  student_no text unique,
  questionnaire_completed_at timestamptz,
  created_at timestamptz not null default now()
);

create table public.staff_assignments (
  staff_id uuid not null references public.profiles(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  primary key (staff_id, student_id)
);

-- PRIVATE to the student: no staff/admin policy exists on this table.
create table public.questionnaire_responses (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  term text not null,                                   -- e.g. '2026-T1'
  age int check (age between 15 and 80),
  gender text check (gender in ('male', 'female', 'undisclosed')),
  scholarship boolean,
  part_time_job boolean,
  family_income text check (family_income in ('low', 'medium', 'high')),
  study_hours_per_day numeric(4,1) check (study_hours_per_day between 0 and 24),
  sleep_hours numeric(3,1) check (sleep_hours between 0 and 24),
  tutoring_sessions_per_month int check (tutoring_sessions_per_month >= 0),
  internet_access boolean,
  access_to_resources text check (access_to_resources in ('low', 'medium', 'high')),
  gpa numeric(3,2) check (gpa between 1 and 3),         -- 1.00 best, 3.00 worst
  previous_score numeric(5,2) check (previous_score between 0 and 100),
  extracurricular boolean,
  stress_level int check (stress_level between 1 and 10),
  motivation_level text check (motivation_level in ('low', 'medium', 'high')),
  parental_involvement text check (parental_involvement in ('low', 'medium', 'high')),
  created_at timestamptz not null default now(),
  unique (student_id, term)
);

-- Entered weekly by teachers/counselors. Source for attendance + engagement.
create table public.teacher_records (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  week_start date not null,
  attendance_rate numeric(5,2) not null check (attendance_rate between 0 and 100),
  participation_count int not null default 0 check (participation_count >= 0),
  submissions_assigned int not null default 0 check (submissions_assigned >= 0),
  submissions_on_time int not null default 0 check (submissions_on_time >= 0),
  events_attended int not null default 0 check (events_attended >= 0),
  entered_by uuid not null references public.profiles(id),
  created_at timestamptz not null default now(),
  unique (student_id, week_start),
  check (submissions_on_time <= submissions_assigned)
);

-- Written only by the backend (service role).
create table public.predictions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  generated_at timestamptz not null default now(),
  dropout_probability numeric(5,4) not null,
  risk_tier public.risk_tier not null,
  performance_score numeric(5,2),
  engagement_score numeric(5,2),
  confidence text not null default 'normal' check (confidence in ('normal', 'low')),
  defaults_used text[] not null default '{}',
  reasons jsonb not null default '[]',                  -- staff-safe reasons only
  model_version text not null
);

create table public.interventions (
  id uuid primary key default gen_random_uuid(),
  student_id uuid not null references public.profiles(id) on delete cascade,
  staff_id uuid not null references public.profiles(id),
  action text not null,
  notes text,
  status text not null default 'open' check (status in ('open', 'in_progress', 'done')),
  follow_up_date date,
  created_at timestamptz not null default now()
);

create index on public.teacher_records (student_id, week_start desc);
create index on public.predictions (student_id, generated_at desc);
create index on public.interventions (student_id);

-- ---------- helper functions ----------
create function public.app_role() returns public.user_role
language sql stable security definer set search_path = public as
$$ select role from public.profiles where id = auth.uid() $$;

create function public.is_assigned(sid uuid) returns boolean
language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.staff_assignments
                  where staff_id = auth.uid() and student_id = sid) $$;

-- New sign-ups are ALWAYS students. Role is never read from client metadata.
create function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''));
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Questionnaire gate: completing it unlocks the home page.
create function public.mark_questionnaire_done() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.profiles set questionnaire_completed_at = now() where id = new.student_id;
  return new;
end $$;
create trigger on_questionnaire_saved after insert on public.questionnaire_responses
  for each row execute function public.mark_questionnaire_done();

-- ---------- row level security ----------
alter table public.profiles enable row level security;
alter table public.staff_assignments enable row level security;
alter table public.questionnaire_responses enable row level security;
alter table public.teacher_records enable row level security;
alter table public.predictions enable row level security;
alter table public.interventions enable row level security;

-- profiles
create policy profiles_self on public.profiles for select using (id = auth.uid());
create policy profiles_staff_assigned on public.profiles for select
  using (app_role() = 'staff' and is_assigned(id));
create policy profiles_admin on public.profiles for select using (app_role() = 'admin');
create policy profiles_self_update on public.profiles for update
  using (id = auth.uid()) with check (id = auth.uid());
revoke update on public.profiles from authenticated;
grant update (full_name) on public.profiles to authenticated;   -- role/gate not editable by users

-- staff_assignments (managed by admin via backend/service role)
create policy assignments_read on public.staff_assignments for select
  using (staff_id = auth.uid() or student_id = auth.uid() or app_role() = 'admin');

-- questionnaire: student only. Intentionally NO staff/admin policy.
create policy q_select on public.questionnaire_responses for select using (student_id = auth.uid());
create policy q_insert on public.questionnaire_responses for insert
  with check (student_id = auth.uid() and app_role() = 'student');
create policy q_update on public.questionnaire_responses for update
  using (student_id = auth.uid()) with check (student_id = auth.uid());

-- teacher records
create policy tr_select on public.teacher_records for select using (
  student_id = auth.uid() or app_role() = 'admin'
  or (app_role() = 'staff' and is_assigned(student_id)));
create policy tr_insert on public.teacher_records for insert with check (
  app_role() = 'staff' and is_assigned(student_id) and entered_by = auth.uid());
create policy tr_update on public.teacher_records for update
  using (app_role() = 'staff' and is_assigned(student_id));

-- predictions: staff (assigned) + admin read. No insert policy: backend only.
create policy pred_select on public.predictions for select using (
  app_role() = 'admin' or (app_role() = 'staff' and is_assigned(student_id)));
-- OPEN OPTION: let students see their own results by adding:
--   create policy pred_student on public.predictions for select using (student_id = auth.uid());

-- interventions: assigned staff only (+ admin read). Students cannot see.
create policy iv_select on public.interventions for select using (
  app_role() = 'admin' or (app_role() = 'staff' and is_assigned(student_id)));
create policy iv_insert on public.interventions for insert with check (
  app_role() = 'staff' and is_assigned(student_id) and staff_id = auth.uid());
create policy iv_update on public.interventions for update
  using (app_role() = 'staff' and is_assigned(student_id) and staff_id = auth.uid());
