-- Per-class quizzes/exams and scores imported by student number.
create table public.assessments (
  id uuid primary key default gen_random_uuid(),
  class_id uuid not null references public.classes(id) on delete cascade,
  title text not null check (length(btrim(title)) between 1 and 100),
  max_score numeric(8,2) not null check (max_score > 0),
  created_by uuid references public.profiles(id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create unique index assessments_class_title_ci on public.assessments (class_id, lower(title));

create table public.assessment_scores (
  assessment_id uuid not null references public.assessments(id) on delete cascade,
  student_id uuid not null references public.profiles(id) on delete cascade,
  score numeric(8,2) not null check (score >= 0),
  created_at timestamptz not null default now(),
  primary key (assessment_id, student_id)
);
create index assessment_scores_student on public.assessment_scores (student_id);

create function public.validate_assessment_score() returns trigger
language plpgsql security definer set search_path = public as $$
declare v_max_score numeric(8,2);
begin
  select max_score into v_max_score from public.assessments where id = new.assessment_id;
  if not found then raise exception 'Assessment not found.'; end if;
  if new.score > v_max_score then
    raise exception 'Score cannot exceed the assessment maximum of %.', v_max_score;
  end if;
  return new;
end $$;
create trigger assessment_score_max before insert or update on public.assessment_scores
  for each row execute function public.validate_assessment_score();
revoke execute on function public.validate_assessment_score() from public, anon, authenticated;

alter table public.assessments enable row level security;
alter table public.assessment_scores enable row level security;

create policy assessments_staff_read on public.assessments for select
  using (app_role() = 'admin' or (app_role() = 'instructor' and owns_class(class_id)));
create policy assessments_staff_insert on public.assessments for insert
  with check ((app_role() = 'admin' or (app_role() = 'instructor' and owns_class(class_id)))
              and created_by = auth.uid());

create policy assessment_scores_staff_read on public.assessment_scores for select
  using (exists (
    select 1 from public.assessments a
    where a.id = assessment_id
      and (app_role() = 'admin' or (app_role() = 'instructor' and owns_class(a.class_id)))
  ));
create policy assessment_scores_staff_insert on public.assessment_scores for insert
  with check (exists (
    select 1 from public.assessments a
    where a.id = assessment_id
      and (app_role() = 'admin' or (app_role() = 'instructor' and owns_class(a.class_id)))
      and is_enrolled(a.class_id, student_id)
  ));
create policy assessment_scores_staff_update on public.assessment_scores for update
  using (exists (
    select 1 from public.assessments a
    where a.id = assessment_id
      and (app_role() = 'admin' or (app_role() = 'instructor' and owns_class(a.class_id)))
  ))
  with check (exists (
    select 1 from public.assessments a
    where a.id = assessment_id
      and (app_role() = 'admin' or (app_role() = 'instructor' and owns_class(a.class_id)))
      and is_enrolled(a.class_id, student_id)
  ));
create policy assessment_scores_staff_delete on public.assessment_scores for delete
  using (exists (
    select 1 from public.assessments a
    where a.id = assessment_id
      and (app_role() = 'admin' or (app_role() = 'instructor' and owns_class(a.class_id)))
  ));
