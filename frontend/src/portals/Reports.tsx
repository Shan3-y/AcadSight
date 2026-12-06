import { useCallback, useEffect, useState } from 'react'
import { localDate, supabase, type Profile } from '../lib/api'
import { downloadCsv, mondayOf } from '../lib/csv'
import { byClassWeek, byStudent, type WeeklyLite } from '../lib/reports'
import type { ClassRow, Student } from '../lib/staff'

type AuditRow = { class_id: string; student_id: string; session_date: string; action: string; old_status: string | null; new_status: string | null
  changed_by: string | null; changed_role: string | null; changed_at: string }
const weeksAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - 7 * n); return mondayOf(d) }
const show = (v: number | null, suffix = '') => (v == null ? '—' : `${v}${suffix}`)

async function fetchAll<T>(make: (from: number, to: number) => PromiseLike<{ data: unknown[] | null }>): Promise<T[]> {
  const out: T[] = []
  for (let i = 0; i < 10; i++) {                        // up to 10,000 rows
    const { data } = await make(i * 1000, i * 1000 + 999)
    out.push(...((data ?? []) as T[])); if (!data || data.length < 1000) break
  }
  return out
}

function AttendanceReport({ classes, students, admin }: { classes: ClassRow[]; students: Student[]; admin: boolean }) {
  const [cls, setCls] = useState('all'); const [from, setFrom] = useState(weeksAgo(8)); const [to, setTo] = useState(localDate())
  const [rows, setRows] = useState<WeeklyLite[]>([]); const [loading, setLoading] = useState(true)
  const load = useCallback(async () => {
    setLoading(true)
    const data = await fetchAll<WeeklyLite>((a, b) => {
      let q = supabase.from('weekly_records').select('class_id,student_id,week_start,sessions_held,sessions_absent,submissions_assigned,submissions_on_time,participation_count')
        .gte('week_start', from).lte('week_start', to).order('week_start', { ascending: false }).range(a, b)
      if (cls !== 'all') q = q.eq('class_id', cls)
      return q
    })
    setRows(data); setLoading(false)
  }, [cls, from, to])
  useEffect(() => { load() }, [load])

  const weeks = byClassWeek(rows, classes); const people = cls === 'all' ? [] : byStudent(rows, students)
  const classLabel = cls === 'all' ? 'all-classes' : (classes.find((c) => c.id === cls)?.code ?? 'class')
  return (<>
    <div className="ps-grid3 ps-filters">
      <label className="ps-field"><span>Class</span><select value={cls} onChange={(e) => setCls(e.target.value)}>
        <option value="all">{admin ? 'All classes (school-wide)' : 'All my classes'}</option>
        {classes.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}</select></label>
      <label className="ps-field"><span>From week</span><input type="date" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
      <label className="ps-field"><span>To</span><input type="date" value={to} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
    </div>
    {loading ? <p className="ps-muted">Loading…</p> : weeks.length === 0 ? <p className="ps-muted">No weekly records in this period.</p> : (<>
      <section className="ps-card"><div className="ps-row between"><h2>By class and week</h2>
        <button type="button" className="ps-btn ghost" onClick={() => downloadCsv(`attendance_by_class_week_${classLabel}.csv`,
          ['Class', 'Class name', 'Week starting', 'Students', 'Days held (total)', 'Days absent (total)', 'Attendance %', 'Submissions assigned', 'Submitted on time', 'On-time %'],
          weeks.map((w) => [w.code, w.name, w.week_start, w.students, w.held, w.absent, w.attendance, w.assigned, w.onTime, w.onTimeRate]))}>Export CSV</button></div>
        <div className="ps-tablewrap"><table className="ps-table"><thead><tr><th>Class</th><th>Week</th><th>Students</th><th>Attendance</th><th>On-time submissions</th></tr></thead>
          <tbody>{weeks.map((w) => <tr key={w.class_id + w.week_start}><td>{w.code}</td><td>{w.week_start}</td><td>{w.students}</td><td>{show(w.attendance, '%')}</td><td>{show(w.onTimeRate, '%')}</td></tr>)}</tbody></table></div>
      </section>
      {cls !== 'all' && people.length > 0 && (
        <section className="ps-card"><div className="ps-row between"><h2>By student (lowest attendance first)</h2>
          <button type="button" className="ps-btn ghost" onClick={() => downloadCsv(`attendance_by_student_${classLabel}.csv`,
            ['Student', 'Student number', 'Days held', 'Days absent', 'Attendance %', 'Submissions assigned', 'Submitted on time', 'On-time %'],
            people.map((p) => [p.name, p.no, p.held, p.absent, p.attendance, p.assigned, p.onTime, p.onTimeRate]))}>Export CSV</button></div>
          <div className="ps-tablewrap"><table className="ps-table"><thead><tr><th>Student</th><th>Absent</th><th>Attendance</th><th>On-time</th></tr></thead>
            <tbody>{people.map((p) => <tr key={p.student_id}><td>{p.name}<small>{p.no}</small></td><td>{p.absent} of {p.held}</td><td>{show(p.attendance, '%')}</td><td>{show(p.onTimeRate, '%')}</td></tr>)}</tbody></table></div>
        </section>)}
    </>)}
  </>)
}

function AuditLog({ classes, students, admin }: { classes: ClassRow[]; students: Student[]; admin: boolean }) {
  const [cls, setCls] = useState('all'); const [only, setOnly] = useState(false)
  const [from, setFrom] = useState(weeksAgo(4)); const [to, setTo] = useState(localDate())
  const [rows, setRows] = useState<AuditRow[]>([]); const [names, setNames] = useState<Record<string, string>>({}); const [loading, setLoading] = useState(true)
  const load = useCallback(async () => {
    setLoading(true)
    const data = await fetchAll<AuditRow>((a, b) => {
      let q = supabase.from('attendance_audit').select('class_id,student_id,session_date,action,old_status,new_status,changed_by,changed_role,changed_at')
        .gte('changed_at', new Date(`${from}T00:00:00`).toISOString()).lte('changed_at', new Date(`${to}T23:59:59.999`).toISOString())
        .order('changed_at', { ascending: false }).range(a, b)
      if (cls !== 'all') q = q.eq('class_id', cls)
      if (only) q = q.eq('changed_role', 'admin')
      return q
    })
    setRows(data)
    const ids = [...new Set(data.map((r) => r.changed_by).filter(Boolean))] as string[]
    if (admin && ids.length) {
      const { data: p } = await supabase.from('profiles').select('id,full_name').in('id', ids)
      setNames(Object.fromEntries((p ?? []).map((x) => [x.id, x.full_name])))
    }
    setLoading(false)
  }, [cls, only, from, to, admin])
  useEffect(() => { load() }, [load])

  const line = (r: AuditRow) => ({
    when: new Date(r.changed_at).toLocaleString(),
    cls: classes.find((c) => c.id === r.class_id)?.code ?? '?',
    student: students.find((s) => s.id === r.student_id)?.full_name || 'Student',
    change: r.action === 'insert' ? `marked ${r.new_status}` : r.action === 'delete' ? `removed (${r.old_status})` : `${r.old_status} → ${r.new_status}`,
    by: `${r.changed_role === 'admin' ? 'Admin' : 'Instructor'}${r.changed_by && names[r.changed_by] ? ` · ${names[r.changed_by]}` : ''}`,
  })
  return (<>
    <div className="ps-grid3 ps-filters">
      <label className="ps-field"><span>Class</span><select value={cls} onChange={(e) => setCls(e.target.value)}>
        <option value="all">{admin ? 'All classes (school-wide)' : 'All my classes'}</option>
        {classes.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}</select></label>
      <label className="ps-field"><span>From</span><input type="date" value={from} onChange={(e) => e.target.value && setFrom(e.target.value)} /></label>
      <label className="ps-field"><span>To</span><input type="date" value={to} onChange={(e) => e.target.value && setTo(e.target.value)} /></label>
    </div>
    <label className="ps-check"><input type="checkbox" checked={only} onChange={(e) => setOnly(e.target.checked)} /> Only changes made by an administrator (overrides)</label>
    {loading ? <p className="ps-muted">Loading…</p> : rows.length === 0 ? <p className="ps-muted">No attendance changes in this period.</p> : (
      <section className="ps-card"><div className="ps-row between"><h2>{rows.length} change(s)</h2>
        <button type="button" className="ps-btn ghost" onClick={() => downloadCsv('attendance_audit_log.csv', ['When', 'Class', 'Student', 'Session date', 'Change', 'Changed by'],
          rows.map((r) => { const l = line(r); return [l.when, l.cls, l.student, r.session_date, l.change, l.by] }))}>Export CSV</button></div>
        <div className="ps-tablewrap"><table className="ps-table"><thead><tr><th>When</th><th>Class</th><th>Student</th><th>Date</th><th>Change</th><th>By</th></tr></thead>
          <tbody>{rows.map((r, i) => { const l = line(r); return <tr key={i}><td>{l.when}</td><td>{l.cls}</td><td>{l.student}</td><td>{r.session_date}</td><td>{l.change}</td><td>{l.by}</td></tr> })}</tbody></table></div>
        {rows.length >= 10000 && <p className="ps-warn">Showing the first 10,000 changes. Narrow the dates to see the rest.</p>}
      </section>)}
  </>)
}

export default function Reports({ profile, classes, students }: { profile: Profile; classes: ClassRow[]; students: Student[] }) {
  const admin = profile.role === 'admin'; const [tab, setTab] = useState<'attendance' | 'audit'>('attendance')
  return (<>
    <h1>Reports</h1>
    <p className="ps-muted">{admin ? 'School-wide reporting and the full audit trail.' : 'Reports for your classes.'}</p>
    <div className="ps-seg" role="group" aria-label="Report type">
      <button type="button" className={tab === 'attendance' ? 'on' : ''} onClick={() => setTab('attendance')}>Attendance</button>
      <button type="button" className={tab === 'audit' ? 'on' : ''} onClick={() => setTab('audit')}>Audit log</button>
    </div>
    {tab === 'attendance' ? <AttendanceReport classes={classes} students={students} admin={admin} /> : <AuditLog classes={classes} students={students} admin={admin} />}
  </>)
}
