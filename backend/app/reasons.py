"""Rule-based, staff-safe reasons. Never exposes raw questionnaire answers:
questionnaire-derived factors are reported only as a generic category."""


def build_reasons(tier: str, weeks: list[dict], attendance, engagement, q: dict) -> list[dict]:
    out = []
    if attendance is not None and attendance < 75:
        out.append({"category": "attendance", "text": "Attendance is below 75%."})
    if engagement is not None and engagement < 5:
        out.append({"category": "engagement", "text": "Class/school activity is low."})
    assigned = sum(w["submissions_assigned"] for w in weeks)
    if assigned:
        ratio = sum(w["submissions_on_time"] for w in weeks) / assigned
        if ratio < 0.6:
            out.append({"category": "submissions", "text": "Many submissions are late or missing."})
    private_flags = [
        (q.get("gpa") or 0) >= 2.2,                      # 1.00 best ... 3.00 worst
        (q.get("stress_level") or 0) >= 8,
        q.get("study_hours_per_day") is not None and q["study_hours_per_day"] < 2,
        (q.get("sleep_hours") or 8) < 5,
        q.get("motivation_level") == "low",
    ]
    if any(private_flags):
        out.append({"category": "self_reported",
                    "text": "Self-reported factors (details are private to the student) add to the risk."})
    if not out and tier != "low":
        out.append({"category": "combined", "text": "Several factors combine to raise the risk."})
    return out
