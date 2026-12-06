import { useCallback, useEffect, useMemo, useState } from 'react'
import { localDate, supabase, type Profile } from '../lib/api'
import { mondayOf, parseDate } from '../lib/csv'
import { STATUS_LABEL, type ClassRow, type Enrollment, type Status, type Student } from '../lib/staff'

type Saved = { student_id: string; status: Status; updated_role: string | null; updated_at: string }
type Audit = { student_id: string; action: string; old_status: string | null; new_status: string | null; changed_role: string | null; changed_at: string }
type WeekRow = { student_id: string; sessions_held: number; sessions_absent: number; participation_count: number; submissions_assigned: number
  submissions_on_time: number; attendance_source: string; updated_role: string | null }
type Vals = { absent: number; onTime: number; part: number }
const STATUSES: Status[] = ['present', 'absent', 'late', 'excused']
const int = (v: string) => Math.max(0, Math.floor(Number(v) || 0))
const addDays = (iso: string, n: number) => { const d = parseDate(iso)!; d.setDate(d.getDate() + n); return localDate(d) }

function Daily({ classId, roster, students, role }: { classId: string; roster: Student[]; students: Student[]; role: Profile['role'] }) {
  const [date, setDate] = useState(localDate())
  const [saved, setSaved] = useState<Record<string, Saved>>({})
  const [marks, setMarks] = useState<Record<string, Status>>({})
  const [audit, setAudit] = useState<Audit[]>([])
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState('')
  // once an admin overrides an entry, only an admin can change it again
  const locked = (id: string) => role !== 'admin' && saved[id]?.updated_role === 'admin'

  const load = useCallback(async () => {
    if (!parseDate(date)) return
    const [a, h] = await Promise.all([
      supabase.from('attendance_records').select('student_id,status,updated_role,updated_at').eq('class_id', classId).eq('session_date', date),
      supabase.from('attendance_audit').select('student_id,action,old_status,new_status,changed_role,changed_at')
        .eq('class_id', classId).eq('session_date', date).order('changed_at', { ascending: false }).limit(30)])
    const m: Record<string, Saved> = {}
    ;(a.data ?? []).forEach((r) => { m[r.student_id] = r as Saved })
    setSaved(m); setMarks(Object.fromEntries(Object.values(m).map((v) => [v.student_id, v.status]))); setAudit((h.data ?? []) as Audit[])
  }, [classId, date])
  useEffect(() => { setMsg(''); load() }, [load])

  const nameOf = (id: string) => students.find((s) => s.id === id)?.full_name || 'Student'
  const n = (s: Status) => roster.filter((r) => marks[r.id] === s).length
  const unmarked = roster.filter((r) => !marks[r.id]).length
  const changed = roster.filter((r) => marks[r.id] && marks[r.id] !== saved[r.id]?.status && !locked(r.id))
  const anyLocked = roster.some((r) => locked(r.id))
  const toggle = (id: string) => { if (!locked(id)) setMarks({ ...marks, [id]: marks[id] === 'present' ? 'absent' : 'present' }) }

  const save = async () => {
    if (unmarked > 0) { setMsg(`${unmarked} student(s) are not marked yet. Tap “Mark all present” first, then tap the absent ones.`); return }
    if (changed.length === 0) { setMsg('Nothing to save: no changes.'); return }
    setBusy(true)
    const { error } = await supabase.from('attendance_records').upsert(
      changed.map((r) => ({ class_id: classId, student_id: r.id, session_date: date, status: marks[r.id] })),
      { onConflict: 'class_id,student_id,session_date' })
    setBusy(false)
    if (error) { setMsg(error.message); return }
    setMsg(`Saved ${changed.length} change(s). Weekly totals were updated automatically.`); load()
  }

  return (<>
    <label className="ps-field"><span>Date</span>
      <input type="date" value={date} max={localDate()} onChange={(e) => e.target.value && setDate(e.target.value)} /></label>
    {role === 'admin' && <p className="ps-note">You are viewing as an administrator. Any change you make overrides the instructor’s entry, is logged, and locks that entry for the instructor.</p>}
    {anyLocked && <p className="ps-note">Entries marked “Locked by admin” were overridden by an administrator and can only be changed by an administrator.</p>}
    <div className="ps-row">
      <button type="button" className="ps-btn" style={{ marginTop: 0 }}
        onClick={() => setMarks({ ...marks, ...Object.fromEntries(roster.filter((r) => !locked(r.id)).map((r) => [r.id, 'present' as Status])) })}>Mark all present</button>
      <button type="button" className="ps-btn ghost" onClick={load}>Reset</button>
    </div>
    <p className="ps-muted">Present {n('present')} · Absent {n('absent')} · Late {n('late')} · Excused {n('excused')}{unmarked > 0 && ` · Not marked ${unmarked}`}</p>
    <ul className="ps-roster">
      {roster.map((r) => {
        const m = marks[r.id]; const lk = locked(r.id)
        return (
          <li key={r.id} className={m ?? 'none'}>
            <button type="button" disabled={lk} onClick={() => toggle(r.id)} aria-label={`${r.full_name}: ${m ? STATUS_LABEL[m] : 'not marked'}${lk ? ', locked by admin' : '. Tap to toggle present or absent'}`}>
              <span><b>{r.full_name || 'Unnamed student'}</b><small>{r.student_no ?? 'No student number'}
                {saved[r.id]?.updated_role === 'admin' && <em className="ps-badge"> {lk ? 'Locked by admin' : 'Edited by admin'}</em>}</small></span>
              <span className="ps-state">{m ? STATUS_LABEL[m] : 'Not marked'}</span>
            </button>
            <select aria-label={`Status for ${r.full_name}`} disabled={lk} value={m ?? ''} onChange={(e) => e.target.value && setMarks({ ...marks, [r.id]: e.target.value as Status })}>
              <option value="">–</option>{STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
            </select>
          </li>)
      })}
    </ul>
    <button type="button" className="ps-btn" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save attendance'}</button>
    {msg && <p className="ps-note" role="status">{msg}</p>}
    <p className="ps-muted">Submissions (assigned / on time) are recorded per week in the “Weekly summary” option.</p>
    {audit.length > 0 && (
      <details className="ps-card"><summary>Change history for this date ({audit.length})</summary>
        <ul className="ps-list">{audit.map((a, i) => (
          <li key={i}>{nameOf(a.student_id)}: {a.action === 'insert' ? `marked ${a.new_status}` : a.action === 'delete' ? `removed (${a.old_status})` : `${a.old_status} → ${a.new_status}`}
            {' '}— by {a.changed_role === 'admin' ? 'admin' : 'instructor'}, {new Date(a.changed_at).toLocaleString()}</li>))}</ul>
      </details>)}
  </>)
}

function Weekly({ classId, roster, role }: { classId: string; roster: Student[]; role: Profile['role'] }) {
  const [week, setWeek] = useState(mondayOf(new Date()))
  const [rows, setRows] = useState<Record<string, WeekRow>>({})
  const [dailyCount, setDailyCount] = useState(0)
  const [held, setHeld] = useState(''); const [assigned, setAssigned] = useState('')
  const [edit, setEdit] = useState<Record<string, Partial<Vals>>>({})
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState('')
  const dailyBacked = dailyCount > 0
  // weekly attendance an admin set by hand is locked for instructors
  const lockedWeek = (id: string) => role !== 'admin' && rows[id]?.updated_role === 'admin' && rows[id]?.attendance_source !== 'daily'

  const load = useCallback(async () => {
    const [w, d] = await Promise.all([
      supabase.from('weekly_records').select('student_id,sessions_held,sessions_absent,participation_count,submissions_assigned,submissions_on_time,attendance_source,updated_role')
        .eq('class_id', classId).eq('week_start', week),
      supabase.from('attendance_records').select('id', { count: 'exact', head: true }).eq('class_id', classId).gte('session_date', week).lte('session_date', addDays(week, 6))])
    const m: Record<string, WeekRow> = {}
    ;(w.data ?? []).forEach((r) => { m[r.student_id] = r as WeekRow })
    setRows(m); setEdit({}); setDailyCount(d.count ?? 0)
    const list = Object.values(m)
    setHeld(list.length ? String(Math.max(...list.map((r) => r.sessions_held))) : '')
    setAssigned(list.length ? String(Math.max(...list.map((r) => r.submissions_assigned))) : '')
  }, [classId, week])
  useEffect(() => { setMsg(''); load() }, [load])

  const base = (id: string): Vals => {
    const r = rows[id]
    return r ? { absent: r.sessions_absent, onTime: r.submissions_on_time, part: r.participation_count }
      : { absent: 0, onTime: Number(assigned) || 0, part: 0 }
  }
  const val = (id: string): Vals => ({ ...base(id), ...edit[id] })
  const set = (id: string, k: keyof Vals, v: string) => setEdit({ ...edit, [id]: { ...edit[id], [k]: int(v) } })
  const all = (k: keyof Vals, v: number) => setEdit(Object.fromEntries(roster.filter((r) => k !== 'absent' || !lockedWeek(r.id)).map((r) => [r.id, { ...edit[r.id], [k]: v }])))

  const save = async () => {
    const heldN = Number(held), asgN = Number(assigned) || 0
    if (!dailyBacked && (!Number.isInteger(heldN) || heldN < 1)) { setMsg('Enter how many class days were held this week (1 or more).'); return }
    if (!Number.isInteger(asgN) || asgN < 0) { setMsg('Submissions assigned must be 0 or more.'); return }
    for (const r of roster) {
      const v = val(r.id)
      if (!dailyBacked && !lockedWeek(r.id) && v.absent > heldN) { setMsg(`${r.full_name}: absent days cannot be more than days held.`); return }
      if (v.onTime > asgN) { setMsg(`${r.full_name}: on-time submissions cannot be more than assigned.`); return }
    }
    setBusy(true)
    const make = (r: Student, withAttendance: boolean) => {
      const v = val(r.id)
      const rec: Record<string, unknown> = { class_id: classId, student_id: r.id, week_start: week, participation_count: v.part, submissions_assigned: asgN, submissions_on_time: v.onTime }
      if (withAttendance) { rec.sessions_held = heldN; rec.sessions_absent = v.absent; rec.attendance_source = 'weekly' }
      return rec
    }
    const editable = roster.filter((r) => !dailyBacked && !lockedWeek(r.id))
    const rest = roster.filter((r) => dailyBacked || lockedWeek(r.id))
    let error = null
    if (editable.length) ({ error } = await supabase.from('weekly_records').upsert(editable.map((r) => make(r, true)), { onConflict: 'class_id,student_id,week_start' }))
    if (!error && rest.length) ({ error } = await supabase.from('weekly_records').upsert(rest.map((r) => make(r, false)), { onConflict: 'class_id,student_id,week_start' }))
    setBusy(false)
    if (error) { setMsg(error.message); return }
    setMsg('Weekly summary saved.'); load()
  }
  const num = (id: string, k: keyof Vals, label: string, disabled = false) => (
    <label className="ps-mini"><span>{label}</span>
      <input type="number" inputMode="numeric" min={0} disabled={disabled} value={val(id)[k]} onChange={(e) => set(id, k, e.target.value)} /></label>)

  return (<>
    <div className="ps-grid2">
      <label className="ps-field"><span>Week (any date — moves to Monday)</span>
        <input type="date" value={week} onChange={(e) => { const d = parseDate(e.target.value); if (d) setWeek(mondayOf(d)) }} /></label>
      <label className="ps-field"><span>Class days held this week</span>
        <input type="number" min={1} max={7} value={held} disabled={dailyBacked} onChange={(e) => setHeld(e.target.value)} placeholder="e.g. 5" /></label>
      <label className="ps-field"><span>Submissions assigned this week</span>
        <input type="number" min={0} value={assigned} onChange={(e) => setAssigned(e.target.value)} placeholder="e.g. 3" /></label>
    </div>
    {dailyBacked && <p className="ps-note">Attendance for this week comes from your daily marking, so it is read-only here. You can still record submissions and participation.</p>}
    {roster.some((r) => lockedWeek(r.id)) && <p className="ps-note">Students marked “locked” had their weekly attendance set by an administrator; only an administrator can change it.</p>}
    <div className="ps-row">
      <button type="button" className="ps-btn" style={{ marginTop: 0 }} disabled={dailyBacked} onClick={() => all('absent', 0)}>Mark all present</button>
      <button type="button" className="ps-btn ghost" onClick={() => all('onTime', Number(assigned) || 0)}>All submitted on time</button>
    </div>
    <ul className="ps-weekly">
      {roster.map((r) => (
        <li key={r.id} className="ps-card">
          <b>{r.full_name || 'Unnamed student'}</b><small>{r.student_no ?? 'No student number'}{lockedWeek(r.id) && <em className="ps-badge"> Attendance locked by admin</em>}</small>
          <div className="ps-fields">
            {dailyBacked ? <label className="ps-mini"><span>Absent</span><input disabled value={rows[r.id] ? `${rows[r.id].sessions_absent} of ${rows[r.id].sessions_held}` : '—'} /></label>
              : num(r.id, 'absent', 'Days absent', lockedWeek(r.id))}
            {num(r.id, 'onTime', 'Submitted on time')}
            {num(r.id, 'part', 'Participation')}
          </div>
        </li>))}
    </ul>
    <button type="button" className="ps-btn" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save weekly summary'}</button>
    {msg && <p className="ps-note" role="status">{msg}</p>}
    <p className="ps-muted">Participation is optional. It feeds the engagement score used by the prediction.</p>
  </>)
}

export default function Attendance({ profile, classes, enrollments, students }: {
  profile: Profile; classes: ClassRow[]; enrollments: Enrollment[]; students: Student[]
}) {
  const [classId, setClassId] = useState(classes[0]?.id ?? '')
  const [mode, setMode] = useState<'daily' | 'weekly'>('daily')
  useEffect(() => { if (!classId && classes[0]) setClassId(classes[0].id) }, [classes, classId])
  const roster = useMemo(() => enrollments.filter((e) => e.class_id === classId && e.status === 'active')
    .map((e) => students.find((s) => s.id === e.student_id)).filter((s): s is Student => Boolean(s))
    .sort((a, b) => a.full_name.localeCompare(b.full_name)), [enrollments, students, classId])

  if (classes.length === 0) {
    return (<><h1>Attendance</h1><p className="ps-muted">{profile.role === 'admin'
      ? 'There are no classes yet. Create one under Classes first.'
      : 'You have no classes yet. An administrator creates classes and assigns you to them.'}</p></>)
  }
  return (<>
    <h1>Attendance</h1>
    <label className="ps-field"><span>Class</span>
      <select value={classId} onChange={(e) => setClassId(e.target.value)}>
        {classes.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name} ({c.term})</option>)}</select></label>
    <div className="ps-seg" role="group" aria-label="Attendance type">
      <button type="button" className={mode === 'daily' ? 'on' : ''} onClick={() => setMode('daily')}>Daily (one day)</button>
      <button type="button" className={mode === 'weekly' ? 'on' : ''} onClick={() => setMode('weekly')}>Weekly summary</button>
    </div>
    {roster.length === 0 ? <p className="ps-muted">No students are enrolled in this class yet. An administrator adds them under Classes.</p>
      : mode === 'daily' ? <Daily key={classId} classId={classId} roster={roster} students={students} role={profile.role} />
      : <Weekly key={classId} classId={classId} roster={roster} role={profile.role} />}
  </>)
}
