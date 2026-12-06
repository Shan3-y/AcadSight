-- 1) Student number: normalised (UPPERCASE, trimmed), format-checked, and locked once set.
--    Students may set it once; changing it later needs an admin (SQL editor / service role).
alter table public.profiles
  add constraint profiles_student_no_format
  check (student_no is null or student_no ~ '^[A-Z0-9][A-Z0-9-]{2,29}$');

create function public.guard_student_no() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.student_no is not null then new.student_no := upper(btrim(new.student_no)); end if;
  if tg_op = 'UPDATE' and old.student_no is not null
     and new.student_no is distinct from old.student_no and auth.uid() is not null then
    raise exception 'Student number is locked. Ask an administrator to change it.';
  end if;
  return new;
end $$;
create trigger profiles_guard_student_no before insert or update on public.profiles
  for each row execute function public.guard_student_no();
revoke execute on function public.guard_student_no() from public, anon, authenticated;
grant update (student_no) on public.profiles to authenticated;

-- 2) Admins can also record attendance/records and interventions (not only assigned staff).
drop policy tr_insert on public.teacher_records;
drop policy tr_update on public.teacher_records;
create policy tr_insert on public.teacher_records for insert with check (
  entered_by = auth.uid()
  and (app_role() = 'admin' or (app_role() = 'staff' and is_assigned(student_id))));
create policy tr_update on public.teacher_records for update using (
  app_role() = 'admin' or (app_role() = 'staff' and is_assigned(student_id)));

drop policy iv_insert on public.interventions;
drop policy iv_update on public.interventions;
create policy iv_insert on public.interventions for insert with check (
  staff_id = auth.uid()
  and (app_role() = 'admin' or (app_role() = 'staff' and is_assigned(student_id))));
create policy iv_update on public.interventions for update using (
  staff_id = auth.uid()
  and (app_role() = 'admin' or (app_role() = 'staff' and is_assigned(student_id))));
