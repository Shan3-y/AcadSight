# AcadSight
Student dropout-risk and performance prediction (prototype).

- `frontend/` React + Vite + Tailwind v4 (`npm install && npm run dev`)
- `backend/` Python (FastAPI) - models in `backend/models/`
  (put `dropout_model.joblib` here too; it is 89 MB and not in this zip)
- Python deps are pinned: scikit-learn==1.6.1 (models were pickled with it)

Status: steps 1-4 done (setup, Supabase schema + RLS, FastAPI service, separate student and instructor/counselor portals). Next: polish, CSV import, lighter dropout model.

## Run the backend
    cd backend && python -m venv .venv && source .venv/bin/activate
    pip install -r requirements.txt
    cp .env.example .env   # fill in Supabase URL + service role key (never commit)
    uvicorn app.main:app --reload
    pytest tests

## Run the frontend
    cd frontend && cp .env.example .env   # Supabase URL + anon key + VITE_API_URL
    npm install && npm run dev

## Create staff accounts
See `backend/supabase/admin_setup.sql` (staff are promoted and assigned students by an admin).

## First run checklist (project: acadsight-db)
1. Database is already set up (schema 001 applied; migration 002 intentionally NOT applied).
2. `frontend/.env` is filled in (public values only).
3. `backend/.env`: copy `.env.example`, then paste the **service_role** key from Supabase
   Dashboard > Project Settings > API Keys (keep it secret; never put it in the frontend).
4. Copy `dropout_model.joblib` into `backend/models/`.
5. Start backend (`uvicorn app.main:app --reload`) and frontend (`npm run dev`).
6. Sign in to the **Instructor & Counselor portal** with admin@acadsight.edu to see the admin view,
   then create a student account in the **Student portal** and complete the questionnaire.
7. Supabase Dashboard > Authentication: for quick testing you may turn off "Confirm email";
   also turn ON "Prevent use of leaked passwords".

## What changed in step 6
- Questionnaire is its own required page for NEW students only (includes a mandatory student number).
  Existing students go straight to Home and update answers under **My info**.
- "Current GPA" is now **Previous GPA** (stored in the same `gpa` column / model input).
- Instructor & admin portals: per-student **Attendance & records** page, and **Import CSV**
  (matches rows to students by student number; any day in a week is moved to that Monday).
- Migration `003_student_no_and_admin_edit.sql` is applied to acadsight-db: student numbers are
  uppercase, format-checked and locked once set; admins can edit records/interventions.
- Backend errors now return readable messages; `GET /health` reports missing settings.

## Create instructor / counselor accounts (current method)
1. Supabase Dashboard > Authentication > Users > Add user > Create new user (email + password, tick Auto Confirm).
2. SQL Editor: run the snippets in `backend/supabase/admin_setup.sql` (promote to `staff`, assign students).
   Admins see all students; staff see only their assigned students.

## Step 7 (attendance redesign)
- Instructors own daily attendance (roster screen, "Mark all present", daily or weekly); admins override and audit.
- Admin owns classes and enrollment; instructors have a read-only roster.
- Instructor dashboards are class-level; admin dashboards are school-wide.
- Migrations 004 + 005 applied to acadsight-db. Old `teacher_records` kept as `teacher_records_legacy`.
- Staff & admin guide: `docs/Staff_and_Admin_Guide.md`.
- Backend now reads `backend/.env` itself (that was why "Could not reach the database" appeared).

## Step 8
- Roles are now: student, instructor, counselor, admin (`staff` was renamed `instructor`).
- Staff sign up with an ID number from an admin-imported list (role comes from the list); wrong ID = no account.
- Admin screens: Staff (list, CSV import, roles, counselor caseloads) and Reports (attendance + audit log, CSV export).
- Admin overrides lock the entry for instructors. "Events attended" removed everywhere.
- Password reset ("Forgot your password?"); set Site URL / Redirect URLs in Supabase Auth.
- Migrations 006-008 applied to acadsight-db.
- Apply `backend/supabase/migrations/009_assessment_scores.sql` in the Supabase SQL Editor to enable class exam/quiz scores.
- **Lighter dropout model**: `backend/models/dropout_model_light.joblib` (0.46 MB, used automatically).
  Metrics are in `backend/models/dropout_light_metrics.json`. The old 89 MB `dropout_model.joblib` is no longer needed
  (set `DROPOUT_MODEL_FILE=dropout_model.joblib` in `backend/.env` to use it again).
  Note: the old model's reported AUC 0.94 was inflated by duplicate rows (40% of the dataset);
  on unique held-out rows it is ~0.895, and the light model ~0.892.
