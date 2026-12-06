import type { ClassRow, Student } from './staff'

export type WeeklyLite = { class_id: string; student_id: string; week_start: string; sessions_held: number; sessions_absent: number
  submissions_assigned: number; submissions_on_time: number; participation_count: number }

export const pct = (num: number, den: number): number | null => (den > 0 ? Math.round((1000 * num) / den) / 10 : null)

export function byClassWeek(rows: WeeklyLite[], classes: ClassRow[]) {
  const map = new Map<string, { class_id: string; week_start: string; students: Set<string>; held: number; absent: number; assigned: number; onTime: number }>()
  for (const r of rows) {
    const k = `${r.class_id}|${r.week_start}`
    const g = map.get(k) ?? { class_id: r.class_id, week_start: r.week_start, students: new Set<string>(), held: 0, absent: 0, assigned: 0, onTime: 0 }
    g.students.add(r.student_id); g.held += r.sessions_held; g.absent += r.sessions_absent
    g.assigned += r.submissions_assigned; g.onTime += r.submissions_on_time; map.set(k, g)
  }
  return [...map.values()].map((g) => {
    const c = classes.find((x) => x.id === g.class_id)
    return { class_id: g.class_id, code: c?.code ?? '?', name: c?.name ?? '', week_start: g.week_start, students: g.students.size,
      held: g.held, absent: g.absent, attendance: pct(g.held - g.absent, g.held), assigned: g.assigned, onTime: g.onTime, onTimeRate: pct(g.onTime, g.assigned) }
  }).sort((a, b) => (a.week_start === b.week_start ? a.code.localeCompare(b.code) : a.week_start < b.week_start ? 1 : -1))
}

export function byStudent(rows: WeeklyLite[], students: Student[]) {
  const map = new Map<string, { held: number; absent: number; assigned: number; onTime: number }>()
  for (const r of rows) {
    const g = map.get(r.student_id) ?? { held: 0, absent: 0, assigned: 0, onTime: 0 }
    g.held += r.sessions_held; g.absent += r.sessions_absent; g.assigned += r.submissions_assigned; g.onTime += r.submissions_on_time
    map.set(r.student_id, g)
  }
  return [...map.entries()].map(([id, g]) => {
    const s = students.find((x) => x.id === id)
    return { student_id: id, name: s?.full_name || 'Student', no: s?.student_no ?? '', held: g.held, absent: g.absent,
      attendance: pct(g.held - g.absent, g.held), assigned: g.assigned, onTime: g.onTime, onTimeRate: pct(g.onTime, g.assigned) }
  }).sort((a, b) => (a.attendance ?? 101) - (b.attendance ?? 101))
}
