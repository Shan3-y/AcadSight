import { useState } from 'react'
import { supabase, type Profile } from '../lib/api'
import { termNow, type ClassRow, type Enrollment, type Student } from '../lib/staff'

export default function Classes({ profile, classes, enrollments, students, instructors, onChanged }: {
  profile: Profile; classes: ClassRow[]; enrollments: Enrollment[]; students: Student[]; instructors: Student[]; onChanged: () => void
}) {
  const admin = profile.role === 'admin'
  const [openId, setOpenId] = useState<string | null>(null)
  const [f, setF] = useState({ code: '', name: '', term: termNow(), instructor: '' })
  const [no, setNo] = useState(''); const [msg, setMsg] = useState('')
  const open = classes.find((c) => c.id === openId)
  const instName = (id: string | null) => (id === profile.id ? 'You' : instructors.find((i) => i.id === id)?.full_name || (id ? 'Instructor' : 'No instructor yet'))
  const active = (cid: string) => enrollments.filter((e) => e.class_id === cid && e.status === 'active')
  const who = (id: string) => students.find((s) => s.id === id)

  const create = async () => {
    if (!f.code.trim() || !f.name.trim()) { setMsg('Enter a class code and name.'); return }
    const { error } = await supabase.from('classes').insert({ code: f.code.trim().toUpperCase(), name: f.name.trim(), term: f.term.trim(), instructor_id: f.instructor || null })
    if (error) setMsg(error.code === '23505' ? 'A class with that code already exists for this term.' : error.message)
    else { setMsg('Class created.'); setF({ ...f, code: '', name: '' }); onChanged() }
  }
  const setInstructor = async (cid: string, v: string) => {
    const { error } = await supabase.from('classes').update({ instructor_id: v || null }).eq('id', cid)
    setMsg(error ? error.message : 'Instructor updated.'); if (!error) onChanged()
  }
  const add = async () => {
    if (!open) return
    const s = students.find((x) => (x.student_no ?? '').toUpperCase() === no.trim().toUpperCase())
    if (!no.trim() || !s) { setMsg('No student has that student number. They must sign up and enter their student number first.'); return }
    const ex = enrollments.find((e) => e.class_id === open.id && e.student_id === s.id)
    if (ex?.status === 'active') { setMsg(`${s.full_name} is already enrolled.`); return }
    const { error } = ex
      ? await supabase.from('enrollments').update({ status: 'active', dropped_at: null, updated_by: profile.id }).eq('class_id', open.id).eq('student_id', s.id)
      : await supabase.from('enrollments').insert({ class_id: open.id, student_id: s.id, updated_by: profile.id })
    if (error) setMsg(error.message); else { setMsg(`${s.full_name} enrolled.`); setNo(''); onChanged() }
  }
  const drop = async (sid: string) => {
    const { error } = await supabase.from('enrollments').update({ status: 'dropped', dropped_at: new Date().toISOString(), updated_by: profile.id })
      .eq('class_id', open!.id).eq('student_id', sid)
    if (error) setMsg(error.message); else { setMsg('Student dropped. Their past attendance is kept.'); onChanged() }
  }
  const reenroll = async (sid: string) => {
    const { error } = await supabase.from('enrollments').update({ status: 'active', dropped_at: null, updated_by: profile.id }).eq('class_id', open!.id).eq('student_id', sid)
    if (error) setMsg(error.message); else { setMsg('Student re-enrolled.'); onChanged() }
  }

  if (open) {
    const dropped = enrollments.filter((e) => e.class_id === open.id && e.status === 'dropped')
    return (<>
      <button type="button" className="ps-btn ghost" onClick={() => { setOpenId(null); setMsg('') }}>← Back</button>
      <h1>{open.code} — {open.name}</h1>
      <p className="ps-muted">{open.term} · Instructor: {instName(open.instructor_id)}</p>
      {!admin && <p className="ps-note">The roster is managed by your administrator. You can view it here and take attendance under Attendance.</p>}
      {msg && <p className="ps-note" role="status">{msg}</p>}
      {admin && (
        <section className="ps-card"><h2>Instructor</h2>
          <select value={open.instructor_id ?? ''} onChange={(e) => setInstructor(open.id, e.target.value)}>
            <option value="">No instructor</option>{instructors.map((i) => <option key={i.id} value={i.id}>{i.full_name || i.id}</option>)}</select>
        </section>)}
      <section className="ps-card"><h2>Enrolled students ({active(open.id).length})</h2>
        {active(open.id).length === 0 ? <p className="ps-muted">No students yet.</p> : (
          <ul className="ps-people">{active(open.id).map((e) => (
            <li key={e.student_id}><div className="ps-line"><span><b>{who(e.student_id)?.full_name || 'Student'}</b><small>{who(e.student_id)?.student_no ?? 'No student number'}</small></span>
              {admin && <button type="button" className="ps-btn ghost" onClick={() => drop(e.student_id)}>Drop</button>}</div></li>))}</ul>)}
        {admin && (<><h3>Add a student</h3>
          <label className="ps-field"><span>Student number</span>
            <input value={no} onChange={(e) => setNo(e.target.value)} placeholder="e.g. 2026-00123" /></label>
          <button type="button" className="ps-btn" onClick={add}>Enroll student</button></>)}
      </section>
      {dropped.length > 0 && (
        <section className="ps-card"><h2>Dropped ({dropped.length})</h2>
          <ul className="ps-people">{dropped.map((e) => (
            <li key={e.student_id}><div className="ps-line"><span><b>{who(e.student_id)?.full_name || 'Student'}</b>
              <small>Dropped {e.dropped_at ? new Date(e.dropped_at).toLocaleDateString() : ''}</small></span>
              {admin && <button type="button" className="ps-btn ghost" onClick={() => reenroll(e.student_id)}>Re-enroll</button>}</div></li>))}</ul>
        </section>)}
    </>)
  }
  return (<>
    <h1>Classes</h1>
    <p className="ps-muted">{admin ? 'You own the class roster: create classes, assign instructors, and add or drop students.' : 'Your classes (read-only roster).'}</p>
    {msg && <p className="ps-note" role="status">{msg}</p>}
    {classes.length === 0 ? <p className="ps-muted">No classes yet.</p> : (
      <ul className="ps-people">{classes.map((c) => (
        <li key={c.id}><button type="button" onClick={() => { setOpenId(c.id); setMsg('') }}>
          <span><b>{c.code} — {c.name}</b><small>{c.term} · {instName(c.instructor_id)}</small></span>
          <span className="ps-right"><small>{active(c.id).length} student(s)</small></span></button></li>))}</ul>)}
    {admin && (
      <section className="ps-card"><h2>New class</h2>
        <div className="ps-grid2">
          <label className="ps-field"><span>Class code</span><input value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} placeholder="MATH101" /></label>
          <label className="ps-field"><span>Term</span><input value={f.term} onChange={(e) => setF({ ...f, term: e.target.value })} /></label>
        </div>
        <label className="ps-field"><span>Class name</span><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="College Algebra" /></label>
        <label className="ps-field"><span>Instructor</span>
          <select value={f.instructor} onChange={(e) => setF({ ...f, instructor: e.target.value })}>
            <option value="">Assign later</option>{instructors.map((i) => <option key={i.id} value={i.id}>{i.full_name || i.id}</option>)}</select></label>
        <button type="button" className="ps-btn" onClick={create}>Create class</button>
      </section>)}
  </>)
}
