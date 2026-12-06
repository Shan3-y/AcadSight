import { useEffect, useState } from 'react'
import Shell from '../components/Shell'
import { api, supabase, type Profile, type StudentOverview } from '../lib/api'
import Questionnaire from './Questionnaire'
import SubjectForecasts from './SubjectForecasts'

const NO_RE = /^[A-Za-z0-9][A-Za-z0-9-]{2,29}$/

function MyInfo({ profile, answeredAt, onChanged, onEdit }: {
  profile: Profile; answeredAt: string | null; onChanged: () => void; onEdit: () => void
}) {
  const [email, setEmail] = useState(''); const [name, setName] = useState(profile.full_name)
  const [sn, setSn] = useState(''); const [msg, setMsg] = useState(''); const [err, setErr] = useState('')
  useEffect(() => { supabase.auth.getUser().then(({ data }) => setEmail(data.user?.email ?? '')) }, [])

  const saveName = async () => {
    setErr(''); setMsg('')
    const { error } = await supabase.from('profiles').update({ full_name: name.trim() }).eq('id', profile.id)
    if (error) setErr(error.message); else { setMsg('Name saved.'); onChanged() }
  }
  const saveNo = async () => {
    setErr(''); setMsg('')
    if (!NO_RE.test(sn.trim())) { setErr('Use letters, numbers and hyphens (3–30 characters).'); return }
    const { error } = await supabase.from('profiles').update({ student_no: sn.trim().toUpperCase() }).eq('id', profile.id)
    if (error) setErr(error.code === '23505' ? 'That student number is already registered to another account.' : error.message)
    else { setMsg('Student number saved.'); onChanged() }
  }
  return (<>
    <h1>My info</h1>
    <section className="ps-card">
      <h2>Profile</h2>
      <label className="ps-field"><span>Full name</span>
        <input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></label>
      <button type="button" className="ps-btn" onClick={saveName} disabled={!name.trim() || name.trim() === profile.full_name}>Save name</button>
      <label className="ps-field"><span>Email</span><input value={email} disabled /></label>
      {profile.student_no ? (
        <label className="ps-field"><span>Student number</span><input value={profile.student_no} disabled />
          <small>Locked. Ask an administrator if it needs to be changed.</small></label>
      ) : (<>
        <label className="ps-field"><span>Student number *</span>
          <input value={sn} onChange={(e) => setSn(e.target.value)} placeholder="e.g. 2026-00123" maxLength={30} />
          <small>Required so your teachers’ records can be matched to you. You can’t change it later without an administrator.</small></label>
        <button type="button" className="ps-btn" onClick={saveNo}>Save student number</button></>)}
      {msg && <p className="ps-note" role="status">{msg}</p>}
      {err && <p className="ps-error" role="alert">{err}</p>}
    </section>
    <section className="ps-card">
      <h2>My questionnaire answers</h2>
      <p className="ps-muted">Private to you.{answeredAt ? ` Last updated ${new Date(answeredAt).toLocaleDateString()}.` : ''} Update them whenever your situation changes.</p>
      <button type="button" className="ps-btn" onClick={onEdit}>Update my answers</button>
    </section>
  </>)
}

export default function StudentPortal({ profile, onSignOut, onProfileChange }: {
  profile: Profile; onSignOut: () => void; onProfileChange: () => void
}) {
  const [view, setView] = useState<'home' | 'classes' | 'info' | 'questionnaire'>('home')
  const [answers, setAnswers] = useState<Record<string, unknown> | null>(null)
  const [overview, setOverview] = useState<StudentOverview | null>(null)
  const [overviewError, setOverviewError] = useState('')
  const [overviewLoading, setOverviewLoading] = useState(false)
  const done = Boolean(profile.questionnaire_completed_at)

  useEffect(() => {
    if (!done) return
    supabase.from('questionnaire_responses').select('*').eq('student_id', profile.id)
      .order('created_at', { ascending: false }).limit(1)
      .then(({ data }) => setAnswers(data?.[0] ?? null))
  }, [done, profile.id, view])

  useEffect(() => {
    if (!done) return
    let active = true
    setOverviewLoading(true)
    setOverviewError('')
    api<StudentOverview>('/me/overview')
      .then((data) => { if (active) setOverview(data) })
      .catch((error) => { if (active) setOverviewError(error instanceof Error ? error.message : 'Could not load classes and attendance.') })
      .finally(() => { if (active) setOverviewLoading(false) })
    return () => { active = false }
  }, [done, profile.id])

  // New students: the questionnaire is a separate, required page. Nothing else is reachable until it is saved.
  if (!done) {
    return (
      <Shell theme="student" title="Student portal" items={[]} active="" onNav={() => {}}
        userName={profile.full_name} onSignOut={onSignOut}>
        <Questionnaire userId={profile.id} initial={null} gate askStudentNo studentNo={profile.student_no} onSaved={onProfileChange} />
      </Shell>
    )
  }
  const items = [
    { id: 'home', label: 'Home', icon: 'home' },
    { id: 'classes', label: 'Classes', icon: 'book' },
    { id: 'info', label: 'My info', icon: 'user' },
  ]
  return (
    <Shell theme="student" title="Student portal" items={items} active={view === 'questionnaire' ? 'info' : view}
      onNav={(id) => setView(id as 'home' | 'classes' | 'info')} userName={profile.full_name} onSignOut={onSignOut}>
      {view === 'questionnaire' ? (
        <Questionnaire key={String(answers?.id)} userId={profile.id} initial={answers} gate={false}
          onCancel={() => setView('info')} onSaved={() => setView('info')} />
      ) : view === 'classes' ? (
        <>
          <h1>My classes</h1>
          <p className="ps-muted">Only classes you are currently enrolled in are shown.</p>
          {overviewLoading && <p className="ps-muted">Loading your classes…</p>}
          {overviewError && <p className="ps-error" role="alert">{overviewError}</p>}
          {!overviewLoading && !overviewError && overview?.classes.length === 0 && (
            <p className="ps-muted">You are not currently enrolled in any classes.</p>
          )}
          {overview?.classes.map((course) => (
            <section className="ps-card" key={course.id}>
              <p className="ps-kicker">{course.code}</p>
              <h2>{course.name}</h2>
              <p className="ps-muted">{course.term} · {course.instructor_name || 'Instructor not assigned'}</p>
            </section>
          ))}
        </>
      ) : view === 'info' ? (
        <MyInfo profile={profile} answeredAt={(answers?.created_at as string) ?? null}
          onChanged={onProfileChange} onEdit={() => setView('questionnaire')} />
      ) : (<>
        <h1>Hello, {profile.full_name.split(' ')[0] || 'student'}.</h1>
        <p className="ps-muted">Here’s how your term looks. Only you can see your questionnaire answers.</p>
        {!profile.student_no && (
          <p className="ps-warn">Please add your student number in <button type="button" className="ps-link" onClick={() => setView('info')}>My info</button> so your teachers’ records can be matched to you.</p>
        )}
        <section className="ps-card">
          <p className="ps-kicker">Attendance</p>
          <h2>Attendance by class</h2>
          {overviewLoading && <p className="ps-muted">Loading attendance…</p>}
          {overviewError && <p className="ps-error" role="alert">{overviewError}</p>}
          {!overviewLoading && !overviewError && overview?.classes.length === 0 && (
            <p className="ps-muted">You are not currently enrolled in any classes.</p>
          )}
          {!overviewLoading && !overviewError && overview && overview.classes.length > 0 && (
            <div className="ps-grid2 ps-attendance-grid">
              {overview.classes.map((course) => (
                <section className="ps-card ps-attendance-class" key={course.id}>
                  <p className="ps-kicker">{course.code}</p>
                  <h3>{course.name}</h3>
                  {course.sessions_held === 0 ? (
                    <p className="ps-muted">No attendance records yet.</p>
                  ) : (
                    <div className="ps-grid2 ps-attendance-stats">
                      <div><small>Absences</small><p className="ps-big">{course.sessions_absent}</p></div>
                      <div><small>Attendance rate</small><p className="ps-big">{course.attendance_rate ?? '—'}%</p></div>
                    </div>
                  )}
                  <p className="ps-muted">{course.sessions_held} sessions recorded</p>
                </section>
              ))}
            </div>
          )}
        </section>
        <SubjectForecasts studentId={profile.id} own studentClasses={overview?.classes ?? []} classesLoading={overviewLoading} />
      </>)}
    </Shell>
  )
}
