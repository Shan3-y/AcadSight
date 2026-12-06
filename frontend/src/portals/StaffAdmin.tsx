import { useCallback, useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/api'
import { buildStaffImport, parseCsv, STAFF_TEMPLATE } from '../lib/csv'
import type { Student } from '../lib/staff'

type RosterRow = { id_number: string; role: 'instructor' | 'counselor'; full_name: string | null; email: string | null; claimed_by: string | null }
type StaffProfile = { id: string; full_name: string; role: 'instructor' | 'counselor'; staff_no: string | null }
type Assign = { staff_id: string; student_id: string }
type ImportOut = { inserted: number; updated: number; skipped: { row: number; id_number: string; reason: string }[] }

export default function StaffAdmin({ students, onChanged }: { students: Student[]; onChanged: () => void }) {
  const [tab, setTab] = useState<'list' | 'import' | 'caseload'>('list')
  const [roster, setRoster] = useState<RosterRow[]>([]); const [staff, setStaff] = useState<StaffProfile[]>([]); const [assigns, setAssigns] = useState<Assign[]>([])
  const [msg, setMsg] = useState(''); const [confirm, setConfirm] = useState('')
  const [text, setText] = useState(''); const [fileName, setFileName] = useState(''); const [busy, setBusy] = useState(false); const [out, setOut] = useState<ImportOut | null>(null)
  const [cns, setCns] = useState(''); const [no, setNo] = useState('')

  const load = useCallback(async () => {
    const [r, p, a] = await Promise.all([
      supabase.from('staff_roster').select('id_number,role,full_name,email,claimed_by').order('id_number'),
      supabase.from('profiles').select('id,full_name,role,staff_no').in('role', ['instructor', 'counselor']).order('full_name'),
      supabase.from('staff_assignments').select('staff_id,student_id')])
    setRoster((r.data ?? []) as RosterRow[]); setStaff((p.data ?? []) as StaffProfile[]); setAssigns((a.data ?? []) as Assign[])
  }, [])
  useEffect(() => { load() }, [load])

  const preview = useMemo(() => (text ? buildStaffImport(parseCsv(text)) : null), [text])
  const profileOf = (id: string | null) => staff.find((s) => s.id === id)
  const rpc = async (fn: string, args: Record<string, unknown>, ok: string) => {
    const { error } = await supabase.rpc(fn, args)
    setMsg(error ? error.message : ok); setConfirm(''); if (!error) { await load(); onChanged() }
  }
  const doImport = async () => {
    if (!preview || !preview.valid.length) return
    setBusy(true); setOut(null); setMsg('')
    const { data, error } = await supabase.rpc('import_staff_roster', { rows: preview.valid.map(({ line: _l, ...r }) => r) })
    setBusy(false)
    if (error) { setMsg(error.message); return }
    setOut(data as ImportOut); setText(''); setFileName(''); load()
  }
  const addCase = async () => {
    const s = students.find((x) => (x.student_no ?? '').toUpperCase() === no.trim().toUpperCase())
    if (!cns) { setMsg('Choose a counselor first.'); return }
    if (!no.trim() || !s) { setMsg('No student has that student number.'); return }
    const { error } = await supabase.from('staff_assignments').insert({ staff_id: cns, student_id: s.id })
    setMsg(error ? (error.code === '23505' ? `${s.full_name} is already on this caseload.` : error.message) : `${s.full_name} added to the caseload.`)
    if (!error) { setNo(''); load() }
  }
  const dropCase = async (sid: string) => {
    const { error } = await supabase.from('staff_assignments').delete().eq('staff_id', cns).eq('student_id', sid)
    setMsg(error ? error.message : 'Removed from caseload.'); if (!error) load()
  }
  const download = () => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([STAFF_TEMPLATE], { type: 'text/csv' })); a.download = 'staff_id_template.csv'; a.click()
  }

  const manual = staff.filter((s) => !roster.some((r) => r.claimed_by === s.id))
  const counselors = staff.filter((s) => s.role === 'counselor')
  const caseload = assigns.filter((a) => a.staff_id === cns)

  return (<>
    <h1>Staff</h1>
    <p className="ps-muted">Instructors and counselors must register with an ID number on this list. Their role comes from the list.</p>
    <div className="ps-seg wrap" role="group" aria-label="Staff sections">
      {([['list', 'Staff list'], ['import', 'Import ID list (CSV)'], ['caseload', 'Counselor caseloads']] as const).map(([k, l]) => (
        <button key={k} type="button" className={tab === k ? 'on' : ''} onClick={() => { setTab(k); setMsg('') }}>{l}</button>))}
    </div>
    {msg && <p className="ps-note" role="status">{msg}</p>}

    {tab === 'import' && (<>
      <section className="ps-card"><h2>Import the staff ID list</h2>
        <p className="ps-muted">Columns: <b>id_number</b>, <b>role</b> (instructor or counselor); optional <b>full_name</b> and <b>email</b>. If you add an email, the person must sign up with that exact email. Importing again updates people who have not registered yet.</p>
        <button type="button" className="ps-btn ghost" onClick={download}>Download template</button>
        <h3>Choose the CSV</h3>
        <input type="file" accept=".csv,text/csv" aria-label="Staff CSV file" onChange={async (e) => { const f = e.target.files?.[0]; setOut(null); setText(f ? await f.text() : ''); setFileName(f?.name ?? '') }} />
        {fileName && <p className="ps-muted">{fileName}</p>}
      </section>
      {preview?.fatal && <p className="ps-error" role="alert">{preview.fatal}</p>}
      {preview && !preview.fatal && (
        <section className="ps-card"><h2>Check and import</h2>
          <p><b>{preview.valid.length}</b> entr{preview.valid.length === 1 ? 'y' : 'ies'} ready{preview.duplicates ? ` (${preview.duplicates} duplicate ID(s) merged)` : ''}.
            {preview.problems.length > 0 && <> <b>{preview.problems.length}</b> row(s) have problems and will be skipped.</>}</p>
          {preview.problems.length > 0 && <ul className="ps-list">{preview.problems.slice(0, 20).map((p) => <li key={p.line}>Line {p.line}: {p.msg}</li>)}</ul>}
          <button type="button" className="ps-btn" disabled={busy || !preview.valid.length} onClick={doImport}>{busy ? 'Importing…' : `Import ${preview.valid.length} entr${preview.valid.length === 1 ? 'y' : 'ies'}`}</button>
        </section>)}
      {out && (
        <section className="ps-card"><h2>Import finished</h2>
          <p>{out.inserted} added, {out.updated} updated{out.skipped.length ? `, ${out.skipped.length} skipped` : ''}.</p>
          {out.skipped.length > 0 && <ul className="ps-list">{out.skipped.map((s, i) => <li key={i}>Row {s.row} ({s.id_number || 'no ID'}): {s.reason}</li>)}</ul>}
        </section>)}
    </>)}

    {tab === 'list' && (
      <section className="ps-card"><h2>Staff ({roster.length + manual.length})</h2>
        {roster.length + manual.length === 0 ? <p className="ps-muted">No staff yet. Import the ID list first.</p> : (
          <ul className="ps-people">
            {roster.map((r) => {
              const p = profileOf(r.claimed_by)
              return (
                <li key={r.id_number}><div className="ps-line">
                  <span><b>{p?.full_name || r.full_name || 'Unnamed'}</b><small>{r.id_number} · {r.claimed_by ? 'Registered' : 'Not registered yet'}{r.email ? ` · ${r.email}` : ''}</small></span>
                  <span className="ps-actions">
                    {r.claimed_by ? (<>
                      <select aria-label={`Role for ${r.id_number}`} value={r.role} onChange={(e) => rpc('admin_set_staff_role', { uid: r.claimed_by, new_role: e.target.value }, 'Role updated.')}>
                        <option value="instructor">Instructor</option><option value="counselor">Counselor</option></select>
                      {confirm === r.id_number
                        ? <button type="button" className="ps-btn" onClick={() => rpc('admin_remove_staff', { uid: r.claimed_by }, 'Access removed. They can no longer use the staff portal.')}>Confirm remove</button>
                        : <button type="button" className="ps-btn ghost" onClick={() => setConfirm(r.id_number)}>Remove access</button>}
                    </>) : (<>
                      <span className={`ps-chip ${r.role === 'counselor' ? 'moderate' : 'low'}`}>{r.role === 'counselor' ? 'Counselor' : 'Instructor'}</span>
                      {confirm === r.id_number
                        ? <button type="button" className="ps-btn" onClick={() => rpc('admin_delete_roster_entry', { p_id: r.id_number }, 'Entry deleted.')}>Confirm delete</button>
                        : <button type="button" className="ps-btn ghost" onClick={() => setConfirm(r.id_number)}>Delete entry</button>}
                    </>)}
                  </span></div></li>)
            })}
            {manual.map((p) => (
              <li key={p.id}><div className="ps-line"><span><b>{p.full_name || 'Unnamed'}</b><small>Added manually (no ID on the list) · {p.role}</small></span>
                <span className="ps-actions"><select aria-label={`Role for ${p.full_name}`} value={p.role} onChange={(e) => rpc('admin_set_staff_role', { uid: p.id, new_role: e.target.value }, 'Role updated.')}>
                  <option value="instructor">Instructor</option><option value="counselor">Counselor</option></select></span></div></li>))}
          </ul>)}
      </section>)}

    {tab === 'caseload' && (
      <section className="ps-card"><h2>Counselor caseloads</h2>
        <p className="ps-muted">A counselor sees the predictions of the students assigned to them and can log interventions. Attendance is read-only for them.</p>
        {counselors.length === 0 ? <p className="ps-muted">No registered counselors yet.</p> : (<>
          <label className="ps-field"><span>Counselor</span>
            <select value={cns} onChange={(e) => setCns(e.target.value)}><option value="">Choose…</option>
              {counselors.map((c) => <option key={c.id} value={c.id}>{c.full_name || c.staff_no || c.id}</option>)}</select></label>
          {cns && (<>
            {caseload.length === 0 ? <p className="ps-muted">No students assigned yet.</p> : (
              <ul className="ps-people">{caseload.map((a) => { const s = students.find((x) => x.id === a.student_id); return (
                <li key={a.student_id}><div className="ps-line"><span><b>{s?.full_name || 'Student'}</b><small>{s?.student_no ?? ''}</small></span>
                  <button type="button" className="ps-btn ghost" onClick={() => dropCase(a.student_id)}>Remove</button></div></li>) })}</ul>)}
            <label className="ps-field"><span>Add a student by student number</span>
              <input value={no} onChange={(e) => setNo(e.target.value)} placeholder="e.g. 2026-00123" /></label>
            <button type="button" className="ps-btn" onClick={addCase}>Add to caseload</button></>)}
        </>)}
      </section>)}
  </>)
}
