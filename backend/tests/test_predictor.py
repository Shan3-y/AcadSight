import os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
from fastapi.testclient import TestClient
from app import config, db
config.SUPABASE_URL = "https://example.supabase.co"; config.SERVICE_KEY = "test-key"
from app.main import app
from app.predictor import predict

Q = dict(age=20, gender="male", scholarship=False, part_time_job=False, family_income="medium",
         study_hours_per_day=4, sleep_hours=7, tutoring_sessions_per_month=1, internet_access=True,
         access_to_resources="medium", gpa=1.5, extracurricular=True,
         stress_level=5, motivation_level="medium", parental_involvement="medium")
GOOD = [dict(attendance_rate=92, participation_count=3, submissions_assigned=5, submissions_on_time=5)] * 4
BAD = [dict(attendance_rate=35, participation_count=0, submissions_assigned=5, submissions_on_time=1)] * 4

def test_good_vs_bad_student():
    good = predict(Q, GOOD)
    bad = predict({**Q, "gpa": 2.8, "stress_level": 9, "study_hours_per_day": 1}, BAD)
    assert bad["dropout_probability"] > good["dropout_probability"]
    assert bad["risk_tier"] in ("moderate", "high")
    assert "performance_score" not in good
    assert predict({**Q, "previous_score": 0}, GOOD)["dropout_probability"] == good["dropout_probability"]
    assert good["confidence"] == "normal"
    assert any(r["category"] == "attendance" for r in bad["reasons"])
    assert "9" not in str(bad["reasons"]) and "2.8" not in str(bad["reasons"])  # no raw private values

def test_missing_data_is_flagged():
    r = predict({k: v for k, v in Q.items() if k not in ("gpa", "stress_level")}, [])
    assert r["confidence"] == "low"
    assert "gpa" in r["defaults_used"] and "attendance_rate" in r["defaults_used"]

def test_api_permissions(monkeypatch):
    from app import main; main._last_run.clear()
    saved = []
    monkeypatch.setattr(db, "get_user_id", lambda t: {"s": "stu1", "c": "stf1", "x": "stu2"}.get(t))
    monkeypatch.setattr(db, "get_role", lambda u: "instructor" if u == "stf1" else "student")
    monkeypatch.setattr(db, "is_assigned", lambda a, b: (a, b) == ("stf1", "stu1"))
    monkeypatch.setattr(db, "latest_questionnaire", lambda s: Q)
    monkeypatch.setattr(db, "recent_weeks", lambda s, n: GOOD)
    monkeypatch.setattr(db, "save_prediction", lambda s, p: saved.append(s))
    c = TestClient(app)
    h = lambda t: {"Authorization": f"Bearer {t}"}
    assert c.post("/predict/stu1").status_code == 401
    assert c.post("/predict/stu1", headers=h("x")).status_code == 403      # other student
    assert c.post("/predict/stu2", headers=h("c")).status_code == 403      # unassigned
    assert c.post("/predict/stu1", headers=h("c")).json()["risk_tier"]     # assigned staff
    me = c.post("/predict/stu1", headers=h("s")).json()                    # student sees own result
    assert {"risk_tier", "note"} <= set(me)
    assert "performance_score" not in me and "score_range" not in me
    assert "defaults_used" not in me and "dropout_probability" not in me
    assert c.post("/me/exam-score", headers=h("s")).status_code == 429     # legacy route shares the cooldown
    main._last_run.clear()
    legacy = c.post("/me/exam-score", headers=h("s")).json()
    assert legacy["risk_tier"] in ("low", "moderate", "high")
    assert c.post("/me/exam-score").status_code == 401
    assert saved == ["stu1", "stu1", "stu1"]

def test_gender_mapping():
    from app.config import GENDER_CODE
    assert GENDER_CODE == {"male": 0, "female": 1, "undisclosed": 0}

def test_undisclosed_gender_not_a_missing_answer():
    r = predict({**Q, "gender": "undisclosed"}, GOOD)
    assert "gender" not in r["defaults_used"] and r["confidence"] == "normal"

def test_backend_errors_are_json_with_cors(monkeypatch):
    from app import main; main._last_run.clear()
    monkeypatch.setattr(db, "get_user_id", lambda t: "stu1")
    monkeypatch.setattr(db, "get_role", lambda u: "student")
    monkeypatch.setattr(db, "latest_questionnaire", lambda s: Q)
    monkeypatch.setattr(db, "recent_weeks", lambda s, n: [])          # no attendance records
    def boom(s, p): raise RuntimeError("db down")
    monkeypatch.setattr(db, "save_prediction", boom)
    r = TestClient(app, raise_server_exceptions=False).post(
        "/me/exam-score", headers={"Authorization": "Bearer x", "Origin": "http://localhost:5173"})
    assert r.status_code == 500 and "Prediction failed" in r.json()["detail"]
    assert r.headers.get("access-control-allow-origin") == "http://localhost:5173"


def test_dev_cors_allows_loopback_vite_fallback_ports():
    r = TestClient(app).options(
        "/me/exam-score",
        headers={"Origin": "http://127.0.0.1:5174", "Access-Control-Request-Method": "POST",
                 "Access-Control-Request-Headers": "authorization"},
    )
    assert r.status_code == 200
    assert r.headers.get("access-control-allow-origin") == "http://127.0.0.1:5174"


def test_env_file_is_loaded(tmp_path, monkeypatch):
    import importlib
    (tmp_path / ".env").write_text('SUPABASE_URL="https://abc.supabase.co/rest/v1/"\nSUPABASE_SERVICE_ROLE_KEY=secret # x\n', encoding="utf-8-sig")
    monkeypatch.delenv("SUPABASE_URL", raising=False); monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY", raising=False)
    monkeypatch.chdir(tmp_path)
    c = importlib.reload(config)
    assert c.SUPABASE_URL == "https://abc.supabase.co"           # quotes, /rest/v1 and trailing slash removed
    assert c.missing_settings() == []
    monkeypatch.delenv("SUPABASE_URL"); monkeypatch.delenv("SUPABASE_SERVICE_ROLE_KEY")
    importlib.reload(config); config.SUPABASE_URL = "https://example.supabase.co"; config.SERVICE_KEY = "test-key"

def test_missing_settings_gives_clear_error(monkeypatch):
    from app import main; main._last_run.clear()
    monkeypatch.setattr(config, "SUPABASE_URL", "")
    r = TestClient(app, raise_server_exceptions=False).post("/me/exam-score", headers={"Authorization": "Bearer x"})
    assert r.status_code == 503 and "SUPABASE_URL" in r.json()["detail"] and ".env" in r.json()["detail"]

def test_weeks_are_combined_across_classes():
    from app.records import aggregate_weeks
    rows = [dict(week_start="2026-11-30", sessions_held=3, sessions_absent=1, participation_count=2, submissions_assigned=2, submissions_on_time=2),
            dict(week_start="2026-11-30", sessions_held=2, sessions_absent=0, participation_count=1, submissions_assigned=3, submissions_on_time=1),
            dict(week_start="2026-11-23", sessions_held=0, sessions_absent=0, participation_count=0, submissions_assigned=0, submissions_on_time=0)]
    w = aggregate_weeks(rows, 4)
    assert w[0]["attendance_rate"] == 80.0 and w[0]["submissions_assigned"] == 5
    assert w[1]["attendance_rate"] is None                      # nothing recorded that week

def test_predict_ignores_weeks_without_attendance():
    r = predict(Q, [dict(attendance_rate=None, participation_count=0, submissions_assigned=0, submissions_on_time=0)])
    assert "attendance_rate" in r["defaults_used"] and r["confidence"] == "low"

def test_counselor_can_run_for_assigned_student(monkeypatch):
    from app import main; main._last_run.clear()
    monkeypatch.setattr(db, "get_user_id", lambda t: "cns1")
    monkeypatch.setattr(db, "get_role", lambda u: "counselor")
    monkeypatch.setattr(db, "is_assigned", lambda a, b: (a, b) == ("cns1", "stu1"))
    monkeypatch.setattr(db, "latest_questionnaire", lambda s: Q)
    monkeypatch.setattr(db, "recent_weeks", lambda s, n: GOOD)
    monkeypatch.setattr(db, "save_prediction", lambda s, p: None)
    c = TestClient(app); h = {"Authorization": "Bearer x"}
    assert c.post("/predict/stu1", headers=h).status_code == 200
    assert c.post("/predict/stu2", headers=h).status_code == 403

def test_engagement_without_events_is_still_typical():
    from app.engagement import compute_engagement
    typ = [dict(attendance_rate=85, participation_count=2, submissions_assigned=5, submissions_on_time=4)] * 4
    score, low = compute_engagement(typ, 4.1)
    assert 7.5 <= score <= 8.5 and low is False

def test_student_overview_only_returns_the_signed_in_student_data(monkeypatch):
    from app import main
    calls = []

    def fake_get(path, params):
        calls.append((path, params))
        return {
            "enrollments": [{"class_id": "c1"}, {"class_id": "c2"}],
            "classes": [
                {"id": "c2", "code": "ENG101", "name": "English", "term": "2026-H1", "instructor_id": None},
                {"id": "c1", "code": "MATH101", "name": "Math", "term": "2026-H1", "instructor_id": "i1"},
            ],
            "weekly_records": [
                {"class_id": "c1", "sessions_held": 10, "sessions_absent": 2},
                {"class_id": "c2", "sessions_held": 5, "sessions_absent": 1},
                {"class_id": "other", "sessions_held": 9, "sessions_absent": 9},
            ],
            "profiles": [{"id": "i1", "full_name": "Instructor"}],
        }[path]

    monkeypatch.setattr(db, "_get", fake_get)
    monkeypatch.setattr(db, "get_user_id", lambda token: "stu1" if token == "student-token" else "staff1")
    monkeypatch.setattr(db, "get_role", lambda uid: "student" if uid == "stu1" else "instructor")
    client = TestClient(app)
    headers = {"Authorization": "Bearer student-token"}
    response = client.post("/me/overview", headers=headers)
    assert response.status_code == 200
    result = response.json()
    assert [row["code"] for row in result["classes"]] == ["ENG101", "MATH101"]
    assert result["classes"][1]["instructor_name"] == "Instructor"
    assert result["attendance"] == {
        "sessions_held": 15, "sessions_absent": 3, "attendance_rate": 80.0,
    }
    assert calls[0][1]["student_id"] == "eq.stu1"
    assert client.post("/me/overview", headers={"Authorization": "Bearer staff-token"}).status_code == 403


def test_next_assessment_forecast_uses_score_trend_and_clamps():
    assert db._next_assessment_forecast([80]) is None
    assert db._next_assessment_forecast([70, 80]) == 90
    assert db._next_assessment_forecast([65, 65]) == 65
    assert db._next_assessment_forecast([95, 100]) == 100


def test_student_subject_predictions_scope_classes_and_order_scores(monkeypatch):
    calls = []

    def fake_get(path, params):
        calls.append((path, params))
        return {
            "enrollments": [{"class_id": "c1"}, {"class_id": "c2"}],
            "classes": [
                {"id": "c2", "code": "ENG101", "name": "English", "term": "2026-H1"},
                {"id": "c1", "code": "MATH101", "name": "Math", "term": "2026-H1"},
            ],
            "assessments": [
                {"id": "a1", "class_id": "c1", "max_score": 100, "created_at": "2026-01-01"},
                {"id": "a2", "class_id": "c1", "max_score": 50, "created_at": "2026-02-01"},
                {"id": "a3", "class_id": "c2", "max_score": 20, "created_at": "2026-03-01"},
            ],
            "assessment_scores": [
                {"assessment_id": "a3", "score": 10},
                {"assessment_id": "a2", "score": 40},
                {"assessment_id": "a1", "score": 70},
            ],
        }[path]

    monkeypatch.setattr(db, "_get", fake_get)
    result = db.student_subject_predictions("stu1")
    assert [row["code"] for row in result["subjects"]] == ["ENG101", "MATH101"]
    assert result["subjects"][0]["assessments_recorded"] == 1
    assert result["subjects"][0]["predicted_score"] is None
    assert result["subjects"][1]["assessments_recorded"] == 2
    assert result["subjects"][1]["predicted_score"] == 90
    assert calls[0][1]["student_id"] == "eq.stu1"
    assert calls[0][1]["status"] == "eq.active"
    assert "c1,c2" in calls[2][1]["class_id"]


def test_subject_prediction_endpoints_enforce_student_and_staff_access(monkeypatch):
    from app import main
    monkeypatch.setattr(db, "get_user_id", lambda token: {
        "student-token": "stu1", "other-token": "stu2", "instructor-token": "inst",
    }.get(token))
    monkeypatch.setattr(db, "get_role", lambda uid: "instructor" if uid == "inst" else "student")
    monkeypatch.setattr(db, "is_assigned", lambda staff, student: staff == "inst" and student == "stu1")
    monkeypatch.setattr(db, "student_subject_predictions", lambda student, class_id=None:
                        None if class_id == "c2" else {"student_id": student, "class_id": class_id})
    client = TestClient(main.app)

    own = client.post("/me/subject-predictions/c1", headers={"Authorization": "Bearer student-token"})
    assert own.json() == {"student_id": "stu1", "class_id": "c1"}
    assert client.post("/me/subject-predictions/c1", headers={"Authorization": "Bearer instructor-token"}).status_code == 403
    assert client.post("/me/subject-predictions/c2", headers={"Authorization": "Bearer student-token"}).status_code == 403
    assert client.post("/subject-predictions/stu1", headers={"Authorization": "Bearer instructor-token"}).status_code == 200
    assert client.post("/subject-predictions/stu2", headers={"Authorization": "Bearer instructor-token"}).status_code == 403
    assert client.post("/subject-predictions/stu1", headers={"Authorization": "Bearer student-token"}).status_code == 403
    assert client.post("/subject-predictions/stu2", headers={"Authorization": "Bearer student-token"}).status_code == 403
    assert client.post("/me/subject-predictions/c1").status_code == 401


def test_instructor_assignment_via_class(monkeypatch):
    calls = {"staff_assignments": [], "classes": [{"id": "c1"}], "enrollments": [{"class_id": "c1"}]}
    monkeypatch.setattr(db, "_get", lambda path, params: calls[path])
    assert db.is_assigned("inst", "stu") is True
    calls["enrollments"] = []
    assert db.is_assigned("inst", "stu") is False
    calls["classes"] = []
    assert db.is_assigned("inst", "stu") is False


def test_light_model_is_default_and_small():
    import os
    assert config.USING_LIGHT and config.DROPOUT_FILE == "dropout_model_light.joblib"
    assert os.path.getsize(config.MODELS_DIR / config.DROPOUT_FILE) < 2_000_000
    good = predict(Q, GOOD)
    bad = predict({**Q, "gpa": 2.8, "stress_level": 9, "study_hours_per_day": 1}, BAD)
    assert good["risk_tier"] == "low" and bad["risk_tier"] == "high"
    assert bad["dropout_probability"] > good["dropout_probability"] + 0.3
