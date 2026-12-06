-- is_enrolled() is callable over the API by signed-in users; only the class instructor or an admin may learn the answer.
create or replace function public.is_enrolled(cid uuid, sid uuid) returns boolean
language sql stable security definer set search_path = public as
$$ select (public.owns_class(cid) or public.app_role() = 'admin')
      and exists (select 1 from public.enrollments where class_id = cid and student_id = sid and status = 'active') $$;
