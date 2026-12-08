"""Thin Supabase REST client using the service role (bypasses RLS - backend only)."""
import httpx
from . import config
from .records import aggregate_weeks

def _h():
    h = {"apikey": config.SERVICE_KEY}
    if not config.SERVICE_KEY.startswith("sb_secret_"):   # legacy service_role keys are JWTs
        h["Authorization"] = f"Bearer {config.SERVICE_KEY}"
    return h

def _get(path: str, params: dict):
    r = httpx.get(f"{config.SUPABASE_URL}/rest/v1/{path}", params=params, headers=_h(), timeout=15)
    r.raise_for_status()
    return r.json()

def get_user_id(token: str) -> str | None:
    r = httpx.get(f"{config.SUPABASE_URL}/auth/v1/user", timeout=15,
                  headers={"apikey": config.SERVICE_KEY, "Authorization": f"Bearer {token}"})
    return r.json().get("id") if r.status_code == 200 else None

def get_role(uid: str) -> str | None:
    rows = _get("profiles", {"id": f"eq.{uid}", "select": "role"})
    return rows[0]["role"] if rows else None

def is_assigned(staff_id: str, student_id: str) -> bool:
    """Counselor assignment, or an instructor of a class this student is actively enrolled in."""
    if _get("staff_assignments", {"staff_id": f"eq.{staff_id}", "student_id": f"eq.{student_id}", "select": "staff_id"}):
        return True
    ids = [c["id"] for c in _get("classes", {"instructor_id": f"eq.{staff_id}", "select": "id"})]
    if not ids:
        return False
    return bool(_get("enrollments", {"student_id": f"eq.{student_id}", "status": "eq.active",
                                     "class_id": f"in.({','.join(ids)})", "select": "class_id", "limit": "1"}))

def latest_questionnaire(student_id: str) -> dict | None:
    rows = _get("questionnaire_responses", {"student_id": f"eq.{student_id}",
                "order": "created_at.desc", "limit": "1", "select": "*"})
    return rows[0] if rows else None

def recent_weeks(student_id: str, n: int) -> list[dict]:
    rows = _get("weekly_records", {"student_id": f"eq.{student_id}", "order": "week_start.desc", "limit": "200",
                "select": "week_start,sessions_held,sessions_absent,participation_count,submissions_assigned,submissions_on_time"})
    return aggregate_weeks(rows, n)


def student_overview(student_id: str) -> dict:
    enrollments = _get("enrollments", {"student_id": f"eq.{student_id}", "status": "eq.active",
                                       "select": "class_id"})
    class_ids = sorted({row["class_id"] for row in enrollments})
    attendance = {"sessions_held": 0, "sessions_absent": 0, "attendance_rate": None}
    if not class_ids:
        return {"classes": [], "attendance": attendance}

    class_filter = f"in.({','.join(class_ids)})"
    classes = _get("classes", {"id": class_filter, "select": "id,code,name,term,instructor_id"})
    records = _get("weekly_records", {"student_id": f"eq.{student_id}", "class_id": class_filter,
                                      "select": "class_id,sessions_held,sessions_absent"})
    instructor_ids = sorted({row["instructor_id"] for row in classes if row["instructor_id"]})
    instructor_names = {}
    if instructor_ids:
        profiles = _get("profiles", {"id": f"in.({','.join(instructor_ids)})", "select": "id,full_name"})
        instructor_names = {row["id"]: row["full_name"] for row in profiles}

    totals = {class_id: {"sessions_held": 0, "sessions_absent": 0} for class_id in class_ids}
    for row in records:
        if row["class_id"] in totals:
            totals[row["class_id"]]["sessions_held"] += row["sessions_held"]
            totals[row["class_id"]]["sessions_absent"] += row["sessions_absent"]

    for values in totals.values():
        attendance["sessions_held"] += values["sessions_held"]
        attendance["sessions_absent"] += values["sessions_absent"]
    if attendance["sessions_held"]:
        attendance["attendance_rate"] = round(
            100 * (attendance["sessions_held"] - attendance["sessions_absent"])
            / attendance["sessions_held"], 2)

    for class_row in classes:
        values = totals[class_row["id"]]
        held = values["sessions_held"]
        class_row["sessions_held"] = held
        class_row["sessions_absent"] = values["sessions_absent"]
        class_row["attendance_rate"] = (
            round(100 * (held - values["sessions_absent"]) / held, 2) if held else None)
        instructor_id = class_row.pop("instructor_id")
        class_row["instructor_name"] = instructor_names.get(instructor_id)

    classes.sort(key=lambda row: (row["term"], row["code"]))
    return {"classes": classes, "attendance": attendance}


def _next_assessment_forecast(percentages: list[float]) -> float | None:
    if not percentages:
        return None
    return round(min(max(percentages[-1], 0), 100), 1)


def student_subject_predictions(student_id: str, class_id: str | None = None) -> dict | None:
    enrollments = _get("enrollments", {"student_id": f"eq.{student_id}", "status": "eq.active",
                                       "select": "class_id"})
    enrolled_ids = {row["class_id"] for row in enrollments}
    if class_id is not None:
        if class_id not in enrolled_ids:
            return None
        class_ids = [class_id]
    else:
        class_ids = sorted(enrolled_ids)
    if not class_ids:
        return {"subjects": []}

    class_filter = f"in.({','.join(class_ids)})"
    classes = _get("classes", {"id": class_filter, "select": "id,code,name,term"})
    assessments = _get("assessments", {
        "class_id": class_filter, "select": "id,class_id,max_score,created_at",
        "order": "created_at.asc,id.asc",
    })
    assessments_by_id = {row["id"]: row for row in assessments}
    scores = []
    if assessments_by_id:
        assessment_filter = f"in.({','.join(assessments_by_id)})"
        scores = _get("assessment_scores", {
            "student_id": f"eq.{student_id}", "assessment_id": assessment_filter,
            "select": "assessment_id,score",
        })

    score_by_assessment = {row["assessment_id"]: float(row["score"]) for row in scores}
    percentages: dict[str, list[float]] = {class_id: [] for class_id in class_ids}
    for assessment in assessments:
        if assessment["id"] in score_by_assessment:
            percentages[assessment["class_id"]].append(
                100 * score_by_assessment[assessment["id"]] / float(assessment["max_score"]))

    q = latest_questionnaire(student_id)
    overview = student_overview(student_id)
    attendance_by_class = {
        c["id"]: c.get("attendance_rate") for c in overview.get("classes", [])
    }

    from .predictor import predict_exam_score

    subjects = []
    for course in classes:
        recorded = percentages.get(course["id"], [])
        latest = recorded[-1] if recorded else None
        subjects.append({
            "class_id": course["id"],
            "code": course["code"],
            "name": course["name"],
            "term": course["term"],
            "assessments_recorded": len(recorded),
            "predicted_score": predict_exam_score(q, attendance_by_class.get(course["id"]), latest),
        })
    subjects.sort(key=lambda row: (row["term"], row["code"]))
    return {"subjects": subjects}


def save_prediction(student_id: str, pred: dict) -> None:
    r = httpx.post(f"{config.SUPABASE_URL}/rest/v1/predictions", timeout=15,
                   headers={**_h(), "Content-Type": "application/json", "Prefer": "return=minimal"},
                   json={"student_id": student_id, **pred})
    r.raise_for_status()
