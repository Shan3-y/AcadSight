"""Turn per-class weekly_records rows into one record per week for a student."""


def aggregate_weeks(rows: list[dict], n: int) -> list[dict]:
    by_week: dict[str, list[dict]] = {}
    for r in rows:
        by_week.setdefault(r["week_start"], []).append(r)
    out = []
    for ws in sorted(by_week, reverse=True)[:n]:
        rs = by_week[ws]
        held = sum(r["sessions_held"] for r in rs)
        absent = sum(r["sessions_absent"] for r in rs)
        out.append(dict(
            week_start=ws,
            attendance_rate=round(100 * (held - absent) / held, 2) if held > 0 else None,
            participation_count=sum(r["participation_count"] for r in rs),
            submissions_assigned=sum(r["submissions_assigned"] for r in rs),
            submissions_on_time=sum(r["submissions_on_time"] for r in rs),
        ))
    return out
