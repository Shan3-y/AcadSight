import { useMemo, useState } from 'react'
import { api, supabase } from '../lib/api'
import { buildImport, parseCsv, TEMPLATE, type ImportResult } from '../lib/csv'
import type { ClassRow, Enrollment, Student } from '../lib/staff'

export default function ImportCsv({ classes, enrollments, students, onBack, onDone }: {
  classes: ClassRow[]; enrollments: Enrollment[]; students: Student[]; onBack: () => void; onDone: () => void
}) {
  const [classId, setClassId] = useState(classes[0]?.id ?? '')
  const [heldDefault, setHeldDefault] = useState('5')
  const [fileName, setFileName] = useState('')
  const [text, setText] = useState('')
  const [predict, setPredict] = useState(true)
  const [busy, setBusy] = useState(false); const [msg, setMsg] = useState('')

  const byNo = useMemo(() => {
    const ids = new Set(enrollments.filter((e) => e.class_id === classId && e.status === 'active').map((e) => e.student_id))
    return new Map(students.filter((s) => s.student_no && ids.has(s.id)).map((s) => [s.student_no!.toUpperCase(), s.id]))
  }, [enrollments, students, classId])
  const res: ImportResult | null = useMemo(() => (text ? buildImport(parseCsv(text), byNo, Math.max(1, Math.floor(Number(heldDefault)) || 5)) : null), [text, byNo, heldDefault])

  const download = () => {
    const a = document.createElement('a')
    a.href = URL.createObjectURL(new Blob([TEMPLATE], { type: 'text/csv' })); a.download = 'attendance_template.csv'; a.click()
  }
  const run = async () => {
    if (!res || !res.valid.length || !classId) return
    setBusy(true); setMsg('')
    const rows = res.valid.map(({ line: _l, no: _n, ...r }) => ({ ...r, class_id: classId, attendance_source: 'csv' }))
    for (let i = 0; i < rows.length; i += 100) {
      const { error } = await supabase.from('weekly_records').upsert(rows.slice(i, i + 100), { onConflict: 'class_id,student_id,week_start' })
      if (error) { setMsg(`Import stopped: ${error.message}`); setBusy(false); return }
    }
    let note = `Imported ${rows.length} weekly record(s).`
    if (predict) {
      const ids = [...new Set(res.valid.map((r) => r.student_id))]; let ok = 0, skipped = 0
      for (let i = 0; i < ids.length; i++) {
        setMsg(`${note} Updating predictions ${i + 1}/${ids.length}…`)
        try { await api(`/predict/${ids[i]}`); ok++ } catch { skipped++ }
      }
      note += ` Predictions updated for ${ok} student(s)${skipped ? `; ${skipped} skipped (no questionnaire yet or an error)` : ''}.`
    }
    setMsg(note); setText(''); setFileName(''); setBusy(false); onDone()
  }

  return (<>
    <button type="button" className="ps-btn ghost" onClick={onBack}>← Back</button>
    <h1>Import attendance (CSV)</h1>
    <p className="ps-muted">Rows are matched to students <b>enrolled in the chosen class</b> by student number. Every row becomes that class’s weekly record.</p>
    <section className="ps-card">
      <h2>1. Choose the class</h2>
      {classes.length === 0 ? <p className="ps-muted">No classes available.</p> : (
        <select value={classId} onChange={(e) => setClassId(e.target.value)} aria-label="Class">
          {classes.map((c) => <option key={c.id} value={c.id}>{c.code} — {c.name} ({c.term})</option>)}</select>)}
      <h2 style={{ marginTop: 18 }}>2. Prepare your file</h2>
      <p className="ps-muted">Columns: <b>student_number</b> and either <b>sessions_held + sessions_absent</b> or <b>attendance_rate</b> (%). Optional: week_start, participation_count, submissions_assigned, submissions_on_time. Dates: 2026-11-30 or 11/30/2026 — any day moves to that week’s Monday (blank = this week).</p>
      <label className="ps-field"><span>Class days per week (only used for rows that give just an attendance %)</span>
        <input type="number" min={1} max={7} value={heldDefault} onChange={(e) => setHeldDefault(e.target.value)} /></label>
      <button type="button" className="ps-btn ghost" onClick={download}>Download template</button>
      <h2 style={{ marginTop: 18 }}>3. Choose the CSV</h2>
      <input type="file" accept=".csv,text/csv" aria-label="CSV file" onChange={async (e) => {
        const f = e.target.files?.[0]; setMsg(''); setText(f ? await f.text() : ''); setFileName(f?.name ?? '') }} />
      {fileName && <p className="ps-muted">{fileName}</p>}
    </section>
    {res?.fatal && <p className="ps-error" role="alert">{res.fatal}</p>}
    {res && !res.fatal && (
      <section className="ps-card">
        <h2>4. Check and import</h2>
        <p><b>{res.valid.length}</b> row(s) ready{res.duplicates ? ` (${res.duplicates} duplicate week row(s) merged, last one kept)` : ''}.
          {res.problems.length > 0 && <> <b>{res.problems.length}</b> row(s) have problems and will be skipped.</>}</p>
        {res.problems.length > 0 && <ul className="ps-list">{res.problems.slice(0, 20).map((p) => <li key={p.line}>Line {p.line}: {p.msg.replace('or is not assigned to you', 'or is not enrolled in this class')}</li>)}
          {res.problems.length > 20 && <li>…and {res.problems.length - 20} more.</li>}</ul>}
        <label className="ps-check"><input type="checkbox" checked={predict} onChange={(e) => setPredict(e.target.checked)} /> Update predictions for these students afterwards</label>
        <button type="button" className="ps-btn" disabled={busy || !res.valid.length} onClick={run}>{busy ? 'Importing…' : `Import ${res.valid.length} row(s)`}</button>
      </section>)}
    {msg && <p className="ps-note" role="status">{msg}</p>}
  </>)
}
