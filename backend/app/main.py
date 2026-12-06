import functools
import logging
import time

import httpx
from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware

from . import config, db
from .predictor import predict, student_view

log = logging.getLogger("acadsight")
app = FastAPI(title="AcadSight API")
_last_run: dict[str, float] = {}   # simple per-student cooldown for running a risk prediction
app.add_middleware(CORSMiddleware, allow_origins=config.CORS_ORIGINS,
                   allow_origin_regex=r"^http://(localhost|127\.0\.0\.1)(:\d+)?$",
                   allow_methods=["POST", "GET"], allow_headers=["Authorization", "Content-Type"])


@app.get("/health")
def health():
    return {"status": "ok", "model_version": config.MODEL_VERSION,
            "missing_settings": config.missing_settings(),
            "dropout_model": config.DROPOUT_FILE,
            "dropout_model_present": (config.MODELS_DIR / config.DROPOUT_FILE).exists()}


def _guarded(fn):
    """Turn crashes into JSON errors WITH CORS headers (an uncaught 500 shows up in the
    browser as an unhelpful 'Failed to fetch')."""
    @functools.wraps(fn)
    def wrapper(*a, **k):
        missing = config.missing_settings()
        if missing:
            raise HTTPException(503, "The backend is not configured: " + ", ".join(missing)
                                + ". Create backend/.env from .env.example, then restart the backend.")
        try:
            return fn(*a, **k)
        except HTTPException:
            raise
        except httpx.HTTPStatusError as e:
            log.exception("Supabase request failed")
            raise HTTPException(502, f"Database error {e.response.status_code}: {e.response.text[:200]}")
        except httpx.HTTPError as e:
            log.exception("Supabase unreachable")
            raise HTTPException(502, f"Could not reach the database at {config.SUPABASE_URL} ({type(e).__name__}). "
                                     "Check SUPABASE_URL in backend/.env and your internet connection.")
        except Exception as e:  # noqa: BLE001
            log.exception("Prediction failed")
            raise HTTPException(500, f"Prediction failed ({type(e).__name__}). See the backend terminal.")
    return wrapper


def _run(student_id: str, authorization: str):
    token = authorization.removeprefix("Bearer ").strip()
    uid = db.get_user_id(token) if token else None
    if not uid:
        raise HTTPException(401, "Not signed in")
    role = db.get_role(uid)
    is_self = role == "student" and uid == student_id
    allowed = is_self or role == "admin" or (role in ("instructor", "counselor") and db.is_assigned(uid, student_id))
    if not allowed:
        raise HTTPException(403, "Not allowed")

    if is_self:
        now = time.monotonic()
        if now - _last_run.get(uid, -999) < 10:
            raise HTTPException(429, "Please wait a few seconds before trying again")
        _last_run[uid] = now

    q = db.latest_questionnaire(student_id)
    if not q:
        raise HTTPException(409, "Student has not completed the questionnaire")
    pred = predict(q, db.recent_weeks(student_id, config.RECENT_WEEKS))
    db.save_prediction(student_id, pred)
    return student_view(pred) if is_self else pred


@app.post("/predict/{student_id}")
@_guarded
def run_prediction(student_id: str, authorization: str = Header(default="")):
    return _run(student_id, authorization)


@app.post("/me/exam-score")
@_guarded
def my_exam_score(authorization: str = Header(default="")):
    """Runs the student's latest dropout-risk prediction (legacy route name)."""
    token = authorization.removeprefix("Bearer ").strip()
    uid = db.get_user_id(token) if token else None
    if not uid:
        raise HTTPException(401, "Not signed in")
    return _run(uid, authorization)


@app.post("/me/subject-predictions/{class_id}")
@_guarded
def my_subject_predictions(class_id: str, authorization: str = Header(default="")):
    token = authorization.removeprefix("Bearer ").strip()
    uid = db.get_user_id(token) if token else None
    if not uid:
        raise HTTPException(401, "Not signed in")
    if db.get_role(uid) != "student":
        raise HTTPException(403, "Student account required")
    result = db.student_subject_predictions(uid, class_id)
    if result is None:
        raise HTTPException(403, "You are not currently enrolled in this subject")
    return result


@app.post("/subject-predictions/{student_id}")
@_guarded
def subject_predictions(student_id: str, authorization: str = Header(default="")):
    token = authorization.removeprefix("Bearer ").strip()
    uid = db.get_user_id(token) if token else None
    if not uid:
        raise HTTPException(401, "Not signed in")
    role = db.get_role(uid)
    allowed = role == "admin" or (
        role in ("instructor", "counselor") and db.is_assigned(uid, student_id))
    if not allowed:
        raise HTTPException(403, "Not allowed")
    return db.student_subject_predictions(student_id)


@app.post("/me/overview")
@_guarded
def my_overview(authorization: str = Header(default="")):
    token = authorization.removeprefix("Bearer ").strip()
    uid = db.get_user_id(token) if token else None
    if not uid:
        raise HTTPException(401, "Not signed in")
    if db.get_role(uid) != "student":
        raise HTTPException(403, "Student account required")
    return db.student_overview(uid)
