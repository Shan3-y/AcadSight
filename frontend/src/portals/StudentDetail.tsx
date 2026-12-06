import { useCallback, useEffect, useState } from 'react'
import { api, supabase, type Prediction, type Profile } from '../lib/api'
import { STATUS_LABEL, TIER, type Pred, type Row, type Status } from '../lib/staff'

type Daily = { id: string; session_date: string; status: Status; updated_role: string | null; updated_at: string; classes: { code: string } | null }
type Weekly = { week_start: string; sessions_held: number; sessions_absent: number; submissions_assigned: number; submissions_on_time: number
  participation_count: number; attendance_source: string; updated_role: string | null; updated_at: string; classes: { code: string } | null }
type Iv = { id: string; staff_id: string; action: string; notes: string | null; status: string; follow_up_date: string | null }

export function Chip({ tier }: { tier?: keyof typeof TIER }) {
  return tier ? <span className={`ps-chip ${tier}`}>{TIER[tier]}</span> : <span className="ps-chip none">No prediction</span>
}

export default function StudentDetail({ row, profile, onBack, onChanged }: { row: Row; profile: Profile; onBack: () => void; onChanged: () => void }) {
  const admin = profile.role === 'admin'
  const canMark = admin || profile.role === 'instructor'          // counselors see attendance read-only
  const [sub, setSub] = useState<'overview' | 'records'>('overview')
  const [pred, setPred] = useState<Pred | null>(row.pred)
  const [daily, setDaily] = useState<Daily[]>([]); const [weekly, setWeekly] = useState<Weekly[]>([]); const [ivs, setIvs] = useState<Iv[]>([])
  const [msg, setMsg] = useState(''); const [busy, setBusy] = useState(false)
  const [iv, setIv] = useState({ action: '', notes: '', follow_up_date: '' })
  const [no, setNo] = useState(row.student_no); const [editNo, setEditNo] = useState(false); const [newNo, setNewNo] = useState('')

  const reload = useCallback(async () => {
    const [w, d, i] = await Promise.all([
      supabase.from('weekly_records').select('week_start,sessions_held,sessions_absent,submissions_assigned,submissions_on_time,participation_count,attendance_source,updated_role,updated_at,classes(code)')
        .eq('student_id', row.id).order('week_start', { ascending: false }).limit(20),
      supabase.from('attendance_records').select('id,session_date,status,updated_role,updated_at,classes(code)').eq('student_id', row.id).order('session_date', { ascending: false }).limit(30),
      supabase.from('interventions').select('*').eq('student_id', row.id).order('created_at', { ascending: false })])
    setWeekly((w.data ?? []) as unknown as Weekly[]); setDaily((d.data ?? []) as unknown as Daily[]); setIvs((i.data ?? []) as Iv[])
  }, [row.id])
  useEffect(() => { reload() }, [reload])

  const run = async () => {
    setBusy(true); setMsg('')
    try { setPred(await api<Prediction & { generated_at: string }>(`/predict/${row.id}`)); onChanged() }
    catch (e) { setMsg(e instanceof Error ? e.message : 'Failed') }
    setBusy(false)
  }
  const setStatus = async (id: string, status: string) => {
    const { error } = await supabase.from('attendance_records').update({ status }).eq('id', id)
    setMsg(error ? error.message : 'Attendance updated (logged). Run a new prediction to refresh the risk.'); if (!error) reload()
  }
  const saveNo = async () => {
    const { error } = await supabase.rpc('admin_set_student_no', { uid: row.id, new_no: newNo })
    if (error) { setMsg(error.message); return }
    setNo(newNo.trim().toUpperCase()); setEditNo(false); setMsg('Student number corrected.'); onChanged()
  }
  const addIv = async () => {
    if (!iv.action.trim()) { setMsg('Describe the action taken.'); return }
    const { error } = await supabase.from('interventions').insert({ student_id: row.id, staff_id: profile.id, action: iv.action.trim(), notes: iv.notes || null, follow_up_date: iv.follow_up_date || null })
    if (error) setMsg(error.message); else { setIv({ action: '', notes: '', follow_up_date: '' }); reload() }
  }
  const done = async (id: string) => { await supabase.from('interventions').update({ status: 'done' }).eq('id', id); reload() }

  return (<>
    <button type="button" className="ps-btn ghost" onClick={onBack}>← Back</button>
    <h1>{row.full_name || 'Unnamed student'}</h1>
    <p className="ps-muted">{no ?? 'No student number yet'} · The student’s questionnaire answers are private.
      {admin && !editNo && <button type="button" className="ps-link" onClick={() => { setEditNo(true); setNewNo(no ?? '') }}>Correct student number</button>}</p>
    {admin && editNo && (
      <div className="ps-row">
        <input style={{ maxWidth: 240 }} value={newNo} onChange={(e) => setNewNo(e.target.value)} aria-label="New student number" />
        <button type="button" className="ps-btn" style={{ marginTop: 0 }} onClick={saveNo}>Save</button>
        <button type="button" className="ps-btn ghost" onClick={() => setEditNo(false)}>Cancel</button>
      </div>)}
    <div className="ps-seg" role="group" aria-label="Student sections">
      <button type="button" className={sub === 'overview' ? 'on' : ''} onClick={() => { setSub('overview'); setMsg('') }}>Overview</button>
      <button type="button" className={sub === 'records' ? 'on' : ''} onClick={() => { setSub('records'); setMsg('') }}>Attendance &amp; records</button>
    </div>
    {msg && <p className="ps-note" role="status">{msg}</p>}
    {sub === 'overview' ? (<>
      <section className="ps-card">
        <div className="ps-row between"><h2>Latest prediction</h2><Chip tier={pred?.risk_tier} /></div>
        {pred ? (<>
          <div className="ps-grid2">
            <div><small>Dropout probability</small><b>{pred.dropout_probability != null ? `${Math.round(pred.dropout_probability * 100)}%` : '—'}</b></div>
            <div><small>Engagement</small><b>{pred.engagement_score ?? '—'}</b></div>
          </div>
          {pred.confidence === 'low' && <p className="ps-warn">Low confidence: some information is missing (e.g. attendance). Record it under Attendance or “Attendance &amp; records”.</p>}
          <h3>Why</h3>
          <ul className="ps-list">{pred.reasons.map((r) => <li key={r.category}>{r.text}</li>)}</ul>
          <p className="ps-muted">Suggested action: {pred.risk_tier === 'high' ? 'Urgent 1-on-1 advisor/counselor intervention.' : pred.risk_tier === 'moderate' ? 'Monitor closely; send study and tutoring resources.' : 'No intervention needed.'}</p>
        </>) : <p className="ps-muted">No prediction yet.</p>}
        <button type="button" className="ps-btn" disabled={busy} onClick={run}>{busy ? 'Running…' : 'Run new prediction'}</button>
      </section>
      <section className="ps-card"><h2>Interventions</h2>
        {ivs.length > 0 ? <ul className="ps-list">{ivs.map((i) => (
          <li key={i.id}><b>{i.action}</b> — {i.status.replace('_', ' ')}{i.follow_up_date && ` · follow up ${i.follow_up_date}`}
            {i.notes && <small>{i.notes}</small>}
            {i.staff_id === profile.id && i.status !== 'done' && <button type="button" className="ps-link" onClick={() => done(i.id)}>Mark done</button>}</li>))}</ul>
          : <p className="ps-muted">None recorded.</p>}
        <h3>Record an action</h3>
        <label className="ps-field"><span>Action taken</span><input value={iv.action} onChange={(e) => setIv({ ...iv, action: e.target.value })} /></label>
        <label className="ps-field"><span>Notes</span><textarea rows={3} value={iv.notes} onChange={(e) => setIv({ ...iv, notes: e.target.value })} /></label>
        <label className="ps-field"><span>Follow-up date</span><input type="date" value={iv.follow_up_date} onChange={(e) => setIv({ ...iv, follow_up_date: e.target.value })} /></label>
        <button type="button" className="ps-btn" onClick={addIv}>Save action</button>
      </section>
    </>) : (<>
      <section className="ps-card"><h2>Daily attendance</h2>
        <p className="ps-muted">{canMark ? 'To take a whole class at once, use the Attendance page. Changes here are logged with who made them.' : 'Read-only for counselors.'}</p>
        {daily.length === 0 ? <p className="ps-muted">No daily attendance recorded yet.</p> : (
          <ul className="ps-people">{daily.map((d) => {
            const locked = !admin && d.updated_role === 'admin'
            return (
              <li key={d.id}><div className="ps-line"><span><b>{d.session_date}</b><small>{d.classes?.code ?? ''}
                {d.updated_role === 'admin' && <em className="ps-badge"> {locked ? 'Locked by admin' : 'Edited by admin'}</em>} · updated {new Date(d.updated_at).toLocaleDateString()}</small></span>
                <select aria-label={`Status on ${d.session_date}`} value={d.status} disabled={!canMark || locked} onChange={(e) => setStatus(d.id, e.target.value)}>
                  {(Object.keys(STATUS_LABEL) as Status[]).map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select></div></li>)
          })}</ul>)}
      </section>
      <section className="ps-card"><h2>Weekly records</h2>
        {weekly.length === 0 ? <p className="ps-muted">No weekly records yet. Predictions are low-confidence until attendance is recorded.</p> : (
          <ul className="ps-list">{weekly.map((w, i) => (
            <li key={i}>Week of {w.week_start} {w.classes?.code && `(${w.classes.code})`}: absent {w.sessions_absent} of {w.sessions_held} days, on-time {w.submissions_on_time}/{w.submissions_assigned}, participation {w.participation_count}
              <small>Source: {w.attendance_source}{w.updated_role === 'admin' ? ' · edited by admin' : ''} · {new Date(w.updated_at).toLocaleDateString()}</small></li>))}</ul>)}
      </section>
    </>)}
  </>)
}
