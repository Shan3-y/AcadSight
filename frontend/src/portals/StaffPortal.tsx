import { useCallback, useEffect, useMemo, useState } from 'react'
import Shell from '../components/Shell'
import { supabase, type Profile, type Tier } from '../lib/api'
import type { ClassRow, Enrollment, Pred, Row, Student } from '../lib/staff'
import Attendance from './Attendance'
import Classes from './Classes'
import ExamScores from './ExamScores'
import ImportCsv from './ImportCsv'
import Reports from './Reports'
import StaffAdmin from './StaffAdmin'
import StudentDetail, { Chip } from './StudentDetail'

type Data = { classes: ClassRow[]; enrollments: Enrollment[]; rows: Row[]; instructors: Student[] }
const ORDER: Record<string, number> = { high: 0, moderate: 1, low: 2, none: 3 }

// Row Level Security decides what each person gets back: admins everything, instructors their own classes/students.
async function loadAll(admin: boolean): Promise<Data> {
  const [c, e, p, pr, ins] = await Promise.all([
    supabase.from('classes').select('id,code,name,term,instructor_id').order('code'),
    supabase.from('enrollments').select('class_id,student_id,status,dropped_at'),
    supabase.from('profiles').select('id,full_name,student_no').eq('role', 'student').order('full_name'),
    supabase.from('predictions').select('*').order('generated_at', { ascending: false }).limit(2000),
    admin ? supabase.from('profiles').select('id,full_name,student_no').eq('role', 'instructor').order('full_name') : Promise.resolve({ data: [] as Student[] })])
  const latest = new Map<string, Pred>()
  ;(pr.data ?? []).forEach((x) => { if (!latest.has(x.student_id)) latest.set(x.student_id, x as Pred) })
  return {
    classes: (c.data ?? []) as ClassRow[], enrollments: (e.data ?? []) as Enrollment[],
    rows: ((p.data ?? []) as Student[]).map((s) => ({ ...s, pred: latest.get(s.id) ?? null })),
    instructors: (ins.data ?? []) as Student[],
  }
}

function StudentList({ rows, onOpen }: { rows: Row[]; onOpen: (r: Row) => void }) {
  if (!rows.length) return <p className="ps-muted">No students to show.</p>
  return (
    <ul className="ps-people">
      {rows.map((r) => (
        <li key={r.id}><button type="button" onClick={() => onOpen(r)}>
          <span><b>{r.full_name || 'Unnamed student'}</b><small>{r.student_no ?? 'No student no.'}</small></span>
          <span className="ps-right"><Chip tier={r.pred?.risk_tier} /></span>
        </button></li>
      ))}
    </ul>
  )
}

export default function StaffPortal({ profile, onSignOut }: { profile: Profile; onSignOut: () => void }) {
  const admin = profile.role === 'admin'
  const [view, setView] = useState('dashboard')
  const [data, setData] = useState<Data | null>(null); const [error, setError] = useState('')
  const [open, setOpen] = useState<Row | null>(null)
  const [filter, setFilter] = useState<'all' | Tier | 'none'>('all'); const [search, setSearch] = useState('')
  const [classFilter, setClassFilter] = useState('all')
  const refresh = useCallback(() => loadAll(admin).then(setData).catch((e) => setError(e instanceof Error ? e.message : 'Could not load data')), [admin])
  useEffect(() => { refresh() }, [refresh])

  const rows = useMemo(() => {
    if (!data) return []
    const inClass = (sid: string) => classFilter === 'all' || data.enrollments.some((e) => e.class_id === classFilter && e.student_id === sid && e.status === 'active')
    return data.rows.filter((r) => inClass(r.id)).sort((a, b) => ORDER[a.pred?.risk_tier ?? 'none'] - ORDER[b.pred?.risk_tier ?? 'none'])
  }, [data, classFilter])
  const count = (t: string) => rows.filter((r) => (r.pred?.risk_tier ?? 'none') === t).length
  const shown = rows.filter((r) => (filter === 'all' || (r.pred?.risk_tier ?? 'none') === filter) && (r.full_name + (r.student_no ?? '')).toLowerCase().includes(search.toLowerCase()))
  const go = (v: string) => { setView(v); setOpen(null) }
  const counselor = profile.role === 'counselor'
  const nav = counselor
    ? [{ id: 'dashboard', label: 'Dashboard', icon: 'grid' }, { id: 'students', label: 'Students', icon: 'users' }]
    : [{ id: 'dashboard', label: 'Dashboard', icon: 'grid' }, { id: 'attendance', label: 'Attendance', icon: 'form' },
       { id: 'students', label: 'Students', icon: 'users' }, { id: 'classes', label: 'Classes', icon: 'book' },
       { id: 'exams', label: 'Exam scores', icon: 'chart' },
       ...(admin ? [{ id: 'staff', label: 'Staff', icon: 'user' }] : []), { id: 'reports', label: 'Reports', icon: 'chart' }]

  const classPicker = data && data.classes.length > 0 && (
    <label className="ps-field"><span>{admin ? 'Class (school-wide view shows all)' : 'Class (class-level view)'}</span>
      <select value={classFilter} onChange={(e) => setClassFilter(e.target.value)}>
        <option value="all">{admin ? 'All classes — school-wide' : 'All my classes'}</option>
        {data.classes.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name}</option>)}</select></label>)

  let body
  if (error) body = <p className="ps-error" role="alert">{error}</p>
  else if (!data) body = <p className="ps-muted">Loading…</p>
  else if (view === 'import') body = <ImportCsv classes={data.classes} enrollments={data.enrollments} students={data.rows} onBack={() => setView('students')} onDone={refresh} />
  else if (open) body = <StudentDetail key={open.id} row={open} profile={profile} onBack={() => setOpen(null)} onChanged={refresh} />
  else if (view === 'attendance') body = <Attendance profile={profile} classes={data.classes} enrollments={data.enrollments} students={data.rows} />
  else if (view === 'exams' && !counselor) body = <ExamScores classes={data.classes} enrollments={data.enrollments} students={data.rows} />
  else if (view === 'staff' && admin) body = <StaffAdmin students={data.rows} onChanged={refresh} />
  else if (view === 'reports' && !counselor) body = <Reports profile={profile} classes={data.classes} students={data.rows} />
  else if (view === 'classes') body = <Classes profile={profile} classes={data.classes} enrollments={data.enrollments} students={data.rows} instructors={data.instructors} onChanged={refresh} />
  else if (view === 'dashboard') body = (<>
    <div className="ps-row between"><h1>Dashboard</h1>{!counselor && <button type="button" className="ps-btn ghost" onClick={() => setView('import')}>Import CSV</button>}</div>
    <p className="ps-muted">{admin ? 'School-wide view: all students.' : counselor ? 'Your caseload: students assigned to you.' : 'Class-level view: students in your classes.'}</p>
    {classPicker}
    <div className="ps-grid3">
      <div className="ps-card stat"><small>High risk</small><b>{count('high')}</b></div>
      <div className="ps-card stat"><small>Moderate risk</small><b>{count('moderate')}</b></div>
      <div className="ps-card stat"><small>Low risk</small><b>{count('low')}</b></div>
    </div>
    <h2>Needs attention</h2>
    <StudentList rows={rows.filter((r) => r.pred && r.pred.risk_tier !== 'low').slice(0, 8)} onOpen={setOpen} />
    {count('none') > 0 && <p className="ps-note">{count('none')} student(s) have no prediction yet.</p>}
  </>)
  else body = (<>
    <div className="ps-row between"><h1>Students</h1>
      {!counselor && <button type="button" className="ps-btn" style={{ marginTop: 0 }} onClick={() => setView('import')}>Import CSV</button>}</div>
    {classPicker}
    <input className="ps-search" placeholder="Search by name or student number" value={search} onChange={(e) => setSearch(e.target.value)} />
    <div className="ps-seg wrap">{(['all', 'high', 'moderate', 'low', 'none'] as const).map((f) => (
      <button key={f} type="button" className={filter === f ? 'on' : ''} onClick={() => setFilter(f)}>{f === 'none' ? 'No prediction' : f[0].toUpperCase() + f.slice(1)}</button>))}</div>
    <StudentList rows={shown} onOpen={setOpen} />
  </>)

  return (
    <Shell theme="staff" title={admin ? 'Admin portal' : counselor ? 'Counselor portal' : 'Instructor portal'} items={nav}
      active={view === 'import' ? 'students' : view} onNav={go} userName={profile.full_name} onSignOut={onSignOut}>
      {body}
    </Shell>
  )
}
