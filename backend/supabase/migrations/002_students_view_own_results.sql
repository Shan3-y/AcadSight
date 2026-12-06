-- Students may read their own predictions (owner decision).
create policy pred_student on public.predictions for select
  using (student_id = auth.uid());
