"""Pure prediction logic (no network). Maps DB rows -> model features -> prediction row."""
import json
from functools import lru_cache
from statistics import mean

import joblib
import pandas as pd

from . import config
from .config import GENDER_CODE, MODEL_VERSION, SES_CODE
from .engagement import compute_engagement
from .reasons import build_reasons

DROPOUT_DEFAULTS = dict(age=20, gpa=1.66, attendance_rate=83.3, study_hours_per_day=4.08,
                        stress_index=5.5, engagement_score=8.0, gender=0,
                        socio_economic_flag=1, scholarship=0, part_time_job=0)
CRITICAL = {"gpa", "study_hours_per_day", "stress_index", "attendance_rate"}


@lru_cache(maxsize=1)
def _models():
    metrics = json.loads((config.MODELS_DIR / config.DROPOUT_METRICS_FILE).read_text())["dropout_classification"]
    tiers = metrics["risk_tiers"]
    return (joblib.load(config.MODELS_DIR / config.DROPOUT_FILE),
            tiers["low_max_exclusive"], tiers["high_min_inclusive"], metrics["features"])


def student_view(pred: dict) -> dict:
    """What a student may see about their own result (no internal fields)."""
    return dict(
        risk_tier=pred["risk_tier"], confidence=pred["confidence"],
        reasons=pred["reasons"],
        note=("Risk estimate only - based on your answers and teacher records. "
              + ("Some information was missing, so treat this with extra caution."
                 if pred["confidence"] == "low" else "")).strip())


def tier_for(p: float, low_max: float, high_min: float) -> str:
    return "low" if p < low_max else ("high" if p >= high_min else "moderate")


def _pick(src: dict, key: str, defaults_used: list, name: str | None = None):
    v = src.get(key)
    if v is None:
        defaults_used.append(name or key)
    return v


def predict(q: dict, weeks: list[dict]) -> dict:
    """q: questionnaire row (private). weeks: recent teacher_records rows."""
    dropout_m, low_max, high_min, d_features = _models()
    used: list[str] = []

    study = q.get("study_hours_per_day")
    rates = [float(w["attendance_rate"]) for w in weeks if w.get("attendance_rate") is not None]
    attendance = mean(rates) if rates else None
    engagement, eng_low = compute_engagement(weeks, float(study) if study is not None else None)

    d = dict(DROPOUT_DEFAULTS)
    for feat, val in [("age", q.get("age")), ("gpa", q.get("gpa")),
                      ("study_hours_per_day", study), ("stress_index", q.get("stress_level")),
                      ("attendance_rate", attendance), ("engagement_score", engagement)]:
        if val is None:
            used.append(feat)
        else:
            d[feat] = float(val)
    g = GENDER_CODE.get(q.get("gender"))
    if g is None: used.append("gender")
    else: d["gender"] = g
    s = SES_CODE.get(q.get("family_income"))
    if s is None: used.append("socio_economic_flag")
    else: d["socio_economic_flag"] = s
    for feat, key in [("scholarship", "scholarship"), ("part_time_job", "part_time_job")]:
        v = q.get(key)
        if v is None: used.append(feat)
        else: d[feat] = int(bool(v))

    p = float(dropout_m.predict_proba(pd.DataFrame([d])[d_features])[0, 1])

    used = sorted(set(used))
    low_conf = eng_low or bool(CRITICAL & set(used)) or len(used) >= 3
    tier = tier_for(p, low_max, high_min)
    return dict(
        dropout_probability=round(p, 4), risk_tier=tier,
        engagement_score=engagement, confidence="low" if low_conf else "normal",
        defaults_used=used, model_version=MODEL_VERSION,
        reasons=build_reasons(tier, weeks, attendance, engagement, q))


@lru_cache(maxsize=1)
def _performance_model():
    return joblib.load(config.MODELS_DIR / "performance_model.joblib")


def _lmh(val: object, default: str = "Medium") -> str:
    s = str(val or "").strip().lower()
    if s in ("low", "medium", "high"):
        return s.capitalize()
    return default


def predict_exam_score(
    q: dict | None,
    attendance_rate: float | None,
    previous_score: float | None,
) -> float | None:
    """Predict exam score (0-100) using performance_model.joblib and questionnaire + attendance."""
    if previous_score is None:
        return None
    q = q or {}
    study_daily = q.get("study_hours_per_day")
    hours_studied = float(study_daily) * 7 if study_daily is not None else 20.0
    sleep_hours = float(q["sleep_hours"]) if q.get("sleep_hours") is not None else 7.0
    tutoring = int(q["tutoring_sessions_per_month"]) if q.get("tutoring_sessions_per_month") is not None else 1
    attendance = float(attendance_rate) if attendance_rate is not None else 80.0
    gender = "Female" if str(q.get("gender") or "").strip().lower() == "female" else "Male"

    row = {
        "Hours_Studied": hours_studied,
        "Attendance": attendance,
        "Previous_Scores": float(previous_score),
        "Sleep_Hours": sleep_hours,
        "Tutoring_Sessions": tutoring,
        "Motivation_Level": _lmh(q.get("motivation_level")),
        "Parental_Involvement": _lmh(q.get("parental_involvement")),
        "Access_to_Resources": _lmh(q.get("access_to_resources")),
        "Extracurricular_Activities": "Yes" if q.get("extracurricular") else "No",
        "Internet_Access": "Yes" if q.get("internet_access") else "No",
        "Family_Income": _lmh(q.get("family_income")),
        "Gender": gender,
    }
    pred = float(_performance_model().predict(pd.DataFrame([row]))[0])
    return round(min(max(pred, 0.0), 100.0), 1)
