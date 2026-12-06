-- 006: proper roles. 'staff' becomes 'instructor'; add 'counselor'. (Must be its own migration:
-- a new enum value cannot be used in the same transaction that adds it.)
alter type public.user_role rename value 'staff' to 'instructor';
alter type public.user_role add value if not exists 'counselor';
