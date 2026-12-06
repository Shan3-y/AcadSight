-- Run in the Supabase SQL Editor (NOT from the app). See docs/Staff_and_Admin_Guide.md.
-- Instructors and counselors register themselves in the app using an ID number from the staff list
-- (admin: Staff > Import ID list). Only the FIRST admin needs SQL:

-- 1) Dashboard > Authentication > Users > Add user > Create new user (tick Auto Confirm).
-- 2) Then:
update public.profiles set role = 'admin', full_name = 'Registrar'
where id = (select id from auth.users where email = 'admin@school.edu');
