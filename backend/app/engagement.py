"""Engagement score (0 - 37.4) computed from teacher-recorded activity (+ study hours).

ASSUMPTION: the weights below are a prototype estimate. They are tuned so a typical
student lands around 6-9 (the dataset's typical range) and very active students climb
toward the dataset's 37.4 ceiling. Recalibrate once real outcomes exist.
"""
from statistics import mean

MAX_SCORE = 37.4
W = dict(attendance=0.045, ontime=2.6, participation=0.55, study=0.28)


def compute_engagement(weeks: list[dict], study_hours_per_day: float | None):
    """weeks: teacher_records rows (recent weeks). Returns (score, low_confidence)."""
    rates = [w["attendance_rate"] for w in weeks if w.get("attendance_rate") is not None]
    if not rates:
        return None, True
    att = mean(rates)
    if att == 0:
        return 0.0, len(weeks) < 2
    assigned = sum(w["submissions_assigned"] for w in weeks)
    ontime = sum(w["submissions_on_time"] for w in weeks) / assigned if assigned else 0.8
    part = mean(w["participation_count"] for w in weeks)
    study = study_hours_per_day if study_hours_per_day is not None else 4.08
    score = (W["attendance"] * att + W["ontime"] * ontime + W["participation"] * part
             + W["study"] * study)
    return round(min(score, MAX_SCORE), 1), len(weeks) < 2
