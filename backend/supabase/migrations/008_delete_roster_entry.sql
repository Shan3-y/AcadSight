-- Admins can delete a staff ID that nobody has registered with yet.
create function public.admin_delete_roster_entry(p_id text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if public.app_role() is distinct from 'admin' then raise exception 'Only administrators can do this.'; end if;
  delete from public.staff_roster where id_number = upper(btrim(p_id)) and claimed_by is null;
  if not found then raise exception 'Entry not found, or it is already registered (use Remove access instead).'; end if;
end $$;
revoke execute on function public.admin_delete_roster_entry(text) from public, anon;
grant execute on function public.admin_delete_roster_entry(text) to authenticated;
