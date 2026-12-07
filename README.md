# AcadSight

AcadSight is a student-success prototype with student, instructor, counselor, and administrator portals. It uses a React frontend, a FastAPI backend, and Supabase for authentication and data storage.

## What it does

- Students can view attendance by enrolled class and request a predicted next assessment score for a selected subject.
- Subject score estimates use the trend in that student's recorded quiz and exam scores, normalized to a 100-point scale. At least two scored assessments are needed. Estimates are not grades.
- Instructors and administrators can create quizzes/exams and enter scores manually or import a CSV.
- Dropout-risk estimates are available to authorized staff. Students do not see dropout-risk estimates.
- Counselors can view students assigned to their caseload.

See the [Staff and Admin Guide](docs/Staff_and_Admin_Guide.md) for role permissions and portal workflows.

## Requirements

- Python 3.10 or later
- Node.js and npm
- A Supabase project

## Supabase setup

1. Create a Supabase project.
2. In the Supabase SQL Editor, run `001_schema.sql`, then migrations `003` through `009` in numeric order for a new database.
3. Skip `002_students_view_own_results.sql`: it grants students direct read access to their prediction rows, which is not needed by the current student portal.
4. If the project already has some migrations applied, run only the migrations that are still missing. Do not rerun migrations that have already been applied.
5. Apply `backend/supabase/migrations/009_assessment_scores.sql` before using the Exam scores page or subject score predictions.
6. Create the first admin user in Supabase Authentication, then follow `backend/supabase/admin_setup.sql` to promote that user.

## Run locally (Windows PowerShell)

Open two PowerShell terminals from the project root.

### 1. Configure and run the backend

```powershell
Set-Location .\backend
py -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
notepad .env
```

In `backend/.env`, set:

- `SUPABASE_URL` to your Supabase project URL.
- `SUPABASE_SERVICE_ROLE_KEY` to the project's service-role key. Keep this secret; never put it in the frontend or commit it.
- `CORS_ORIGINS` to the frontend origins allowed to call the backend. For local development, the example values are sufficient.

Start the API:

```powershell
uvicorn app.main:app --reload
```

Check that it is running at <http://localhost:8000/health>.

### 2. Configure and run the frontend

In the second terminal:

```powershell
Set-Location .\frontend
Copy-Item .env.example .env
notepad .env
npm install
npm run dev
```

In `frontend/.env`, set `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from your Supabase project. `VITE_API_URL` should point to the backend; its local default is `http://localhost:8000`.

Open the Vite URL shown in the terminal, usually <http://localhost:5173>.

## Tests and production build

Backend tests:

```powershell
Set-Location .\backend
.\.venv\Scripts\python.exe -m pytest -q
```

Frontend type-check and production build:

```powershell
Set-Location .\frontend
npx tsc --noEmit
npm run build
```

## Deployment notes

- Configure the production Supabase URL and anon key in the frontend environment, and the Supabase URL and service-role key in the backend environment.
- Set `VITE_API_URL` to the deployed backend URL.
- Set backend `CORS_ORIGINS` to the deployed frontend origin. The local loopback allowance is for development only.
- Do not deploy `.env` files or expose the service-role key. The root `.gitignore` excludes local environment files and generated directories.
- Configure Supabase Auth Site URL and Redirect URLs to match the deployed frontend.
- The default dropout-risk model, `backend/models/dropout_model_light.joblib`, is included in the repository. The backend selects it automatically when present.
