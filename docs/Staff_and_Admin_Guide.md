# AcadSight — Staff & Admin Guide

How to add instructor, counselor and admin accounts, and how everything connected to them works.

---

## 1. Who can do what

| | Student | Instructor | Counselor | Admin |
|---|---|---|---|---|
| Sign in at | Student portal | Instructor & Counselor portal | Instructor & Counselor portal | Instructor & Counselor portal |
| Take daily / weekly attendance | – | **Yes** (own classes) | No — **read only** | Yes — **override / backup**, any class |
| Class roster / enrollment | – | **Read only** | – | **Owner**: create classes, add and drop students |
| Create exams/quizzes and import scores | – | **Own classes** | – | **All classes** |
| Dropout-risk & predictions | Own result only | **Class level** (students in their classes) | **Their caseload** (students assigned to them) | **School-wide** |
| Log interventions | – | Yes | Yes | Yes |
| Reports & audit log | – | Their classes | – | School-wide |
| Staff list, roles, caseloads | – | – | – | Yes |
| Questionnaire answers | **Only the student** | Cannot see | Cannot see | Cannot see |
| Correct a student's student number | – | – | – | Yes |

---

## 2. Add instructor and counselor accounts

Staff must register with an **ID number that is on the school's staff list**. Their **role comes from that list**. Nobody can pick their own role.

### Step 1 — The admin imports the staff ID list
1. Sign in as admin → **Staff → Import ID list (CSV)**.
2. Click **Download template** and fill it in:

| id_number | role | full_name | email |
|---|---|---|---|
| INS-001 | instructor | Maria Reyes | maria.reyes@school.edu |
| CNS-001 | counselor | Juan Tan | |

   - `role` must be **instructor** or **counselor**. (Admins are not created this way.)
   - `full_name` and `email` are optional. **If you fill in `email`, the person must sign up with exactly that email** — this is the best protection against someone using another person's ID.
3. Choose the file, read the preview, click **Import**. Rows with problems are listed and skipped. Importing again updates people who have not registered yet.

### Step 2 — The staff member creates their account
1. On the AcadSight start page choose **Instructor & counselor portal → Create account**.
2. Enter **full name, staff ID number, email, password** and click **Create my account**.
3. If the ID matches the list (and has not been used), the account is created with the role from the list and they go straight to their home page.
4. If it does **not** match, no account is created and they see: *"That ID number is not on the staff list, has already been used, or does not match the email your administrator registered."*

An ID number can be used **once**. If email confirmation is on in Supabase, they must confirm their email before signing in.

### Manage staff later (Staff → Staff list)
- **Change role** (instructor ↔ counselor) with the drop-down. Moving someone to counselor removes them as instructor from their classes.
- **Remove access** (two clicks): the person becomes a plain student account, is removed from classes and caseloads, and their ID is deleted from the list.
- **Delete entry**: removes an ID nobody has registered with yet (for example, a typo).

### The very first admin (one time only)
Admins are never created through the app. Create the first one in the **Supabase dashboard**: Authentication → Users → Add user → Create new user (tick **Auto Confirm**), then in the SQL Editor:

```sql
update public.profiles set role = 'admin', full_name = 'Registrar'
where id = (select id from auth.users where email = 'admin@school.edu');
```
Keep only a few admin accounts — admins can override attendance and see every student.

---

## 3. Password reset

On the sign-in screen click **Forgot your password?**, enter the email, and open the link in the email. The app opens a **Set a new password** screen.

**One-time Supabase setup** (otherwise the link will not return to the app): Supabase dashboard → **Authentication → URL Configuration** → set **Site URL** to your app address (for example `http://localhost:5173`, later your real website) and add the same address under **Redirect URLs**.

Note: Supabase's built-in email sender is limited to a few emails per hour. Before a real launch, connect your own email service under **Authentication → SMTP Settings**.

---

## 4. Admin: classes and roster

You own the roster; instructors can only view it.

- **Create a class:** Classes → *New class* (code, name, term, instructor) → **Create class**. Only registered **instructors** appear in the instructor list.
- **Add a student:** open the class → type their **student number** → **Enroll student**. If it says *no student has that number*, the student must first sign up and enter their student number.
- **Drop a student:** open the class → **Drop**. Past attendance is kept. **Re-enroll** brings them back.
- **Correct a student number:** Students → open the student → **Correct student number**. (Students can set it once; only an admin can change it later.)

---

## 5. Instructor: take attendance

Go to **Attendance** and choose your class.

### Daily (that day only) — the usual way
1. Pick the date (today by default).
2. Tap **Mark all present** — everyone turns green.
3. **Tap only the absent students** (they turn red). Need *Late* or *Excused*? Use the small drop-down on that student's row.
4. Tap **Save attendance**. Weekly totals update automatically.

### Weekly summary — when you record once a week
1. Choose **Weekly summary**, pick the week, enter **class days held** and **submissions assigned**.
2. **Mark all present** and **All submitted on time**, then adjust the few students who differ (days absent, submitted on time, participation).
3. **Save weekly summary.**

If a week already has daily attendance, the attendance fields are read-only there (the daily marks are the source); you can still record submissions and participation.

| Status | Counts as |
|---|---|
| Present, Late | Present |
| Absent | Absent |
| Excused | Not counted (neither present nor absent) |

Attendance % = (days held − days absent) ÷ days held.

**Submissions assigned / submitted on time** are recorded per week. **Participation** is optional.

---

## 6. Admin override, locking and the audit trail

- Every attendance row stores **who changed it last, when, and their role**.
- **When an admin changes an entry, it becomes locked**: the instructor sees *Locked by admin* and cannot change it again; only an admin can. The same applies to weekly attendance an admin set by hand.
- Every change is also saved in a permanent history that cannot be edited or deleted from the app. Re-saving without changing anything leaves no trace.
- On the Attendance page, **Change history for this date** shows the changes for that day. For everything, use **Reports → Audit log** (section 7).

---

## 7. Reports and the audit log (Reports page)

Instructors see their classes; admins see the whole school.

- **Attendance report** — pick a class (or all), and a period. *By class and week* shows attendance % and on-time submission %. Pick one class to also see *By student* (lowest attendance first).
- **Audit log** — every attendance change: when, class, student, what changed, and who (admin or instructor; admins also see the name). Tick **Only changes made by an administrator** to review overrides.
- **Export CSV** on every table (opens in Excel).

---

## 8. Counselors

A counselor sees the predictions of the students **assigned to them** and can log interventions. Attendance is **read-only** for them.

Assign students: **Staff → Counselor caseloads** → choose the counselor → add students by student number (or remove them).

---

## 9. Import attendance from a CSV

1. **Dashboard** or **Students → Import CSV**, choose the **class** (only its enrolled students can be matched).
2. **Download template**, fill it in, save as CSV, choose the file, read the preview, **Import**.

| Column | Needed? | Notes |
|---|---|---|
| `student_number` | Yes | Any capitalisation |
| `sessions_held` + `sessions_absent` | Yes* | Whole numbers |
| `attendance_rate` | Yes* | Use instead of the two above (`92` or `92%`); the page asks how many class days a week to assume |
| `week_start` | No | `2026-11-30` or `11/30/2026`; any day moves to that Monday; blank = this week |
| `participation_count`, `submissions_assigned`, `submissions_on_time` | No | Whole numbers, blank = 0 |

Rows with problems are listed and skipped. Importing the same student and week again replaces the earlier row.

---

## 9b. Exam and quiz scores

The **Exam scores** page is available to instructors and admins. Instructors manage their own classes; admins can select any class.

1. Choose a class/subject and create an assessment, for example **Exam 1** or **Quiz 1**, with its maximum score.
2. Select the assessment and download the CSV template.
3. Fill in `student_number` and `score`, choose the file, review the preview, and import. Only actively enrolled students are matched.
4. Expand the assessment's **Scores** section to see enrolled students, their student numbers, and scores. The section is collapsed by default to keep the page compact.

To enter or update one score manually, expand **Scores**, type the score in the student's row, and click **Save**. You can also import or re-import scores by CSV.

The template columns are `student_number,score`. Scores may be decimal numbers from zero through the assessment maximum. Duplicate rows for a student keep the last score; invalid rows are skipped and reported.

Before using this page, apply `backend/supabase/migrations/009_assessment_scores.sql` in the Supabase SQL Editor.

---

## 9c. Predictions

- **Dashboard** shows High / Moderate / Low counts for your students (class-level for instructors, school-wide for admins, caseload for counselors).
- Open a student → **Run new prediction** after new attendance.
- **Low confidence** means information is missing (usually no attendance yet).
- The **engagement score** is built from four signals: attendance, on-time submissions, participation and study hours.
- Staff see categories of reasons only; the student's private questionnaire answers are never shown.

---

## 10. Troubleshooting

| What you see | Why / what to do |
|---|---|
| "That ID number is not on the staff list…" | The ID is wrong, already used, or the email differs from the one on the list. Check the Staff list. |
| Password-reset link opens the wrong page | Set the Site URL / Redirect URLs in Supabase (section 3). |
| "Can't reach the AcadSight server" | Start the Python backend, then open `http://localhost:8000/health`. |
| "The backend is not configured: SUPABASE_URL…" | Create `backend/.env` from `.env.example`, fill it in, restart the backend. |
| "Could not reach the database at …" | `SUPABASE_URL` in `backend/.env` is wrong, or you are offline. |
| Instructor sees no classes / students | An admin has not assigned them to a class, or no students are enrolled yet. |
| Counselor sees no students | Nobody is assigned to them yet (Staff → Counselor caseloads). |
| "No student has that student number" | The student has not entered their student number yet. |
| Attendance entry won't change for an instructor | It was overridden by an admin and is locked. |
| Prediction shows "low confidence" | No attendance recorded yet. |
