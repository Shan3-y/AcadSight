import { useState } from 'react'
import { api, supabase } from '../lib/api'

type Field = {
  key: string; label: string; kind: 'number' | 'select' | 'bool'; required?: boolean
  min?: number; max?: number; step?: number; help?: string; options?: [string, string][]
}
const LMH: [string, string][] = [['low', 'Low'], ['medium', 'Medium'], ['high', 'High']]
const SECTIONS: { title: string; fields: Field[] }[] = [
  { title: 'About you', fields: [
    { key: 'age', label: 'Age', kind: 'number', min: 15, max: 80, step: 1 },
    { key: 'gender', label: 'Gender', kind: 'select', options: [['male', 'Male'], ['female', 'Female'], ['undisclosed', 'Prefer not to say']] },
    { key: 'family_income', label: 'Family income level', kind: 'select', options: LMH },
    { key: 'scholarship', label: 'Do you have a scholarship?', kind: 'bool' },
    { key: 'part_time_job', label: 'Do you have a part-time job?', kind: 'bool' } ] },
  { title: 'Study habits', fields: [
    { key: 'study_hours_per_day', label: 'Hours you study per day', kind: 'number', required: true, min: 0, max: 24, step: 0.5 },
    { key: 'sleep_hours', label: 'Hours of sleep per night', kind: 'number', min: 0, max: 24, step: 0.5 },
    { key: 'tutoring_sessions_per_month', label: 'Tutoring sessions per month', kind: 'number', min: 0, max: 40, step: 1 },
    { key: 'internet_access', label: 'Internet access at home?', kind: 'bool' },
    { key: 'access_to_resources', label: 'Access to study resources', kind: 'select', options: LMH } ] },
  { title: 'Academics', fields: [
    { key: 'gpa', label: 'Previous GPA', kind: 'number', required: true, min: 1, max: 3, step: 0.01, help: 'Your GPA from your last term. 1.00 is the highest and 3.00 the lowest.' },
    { key: 'extracurricular', label: 'Do you join extracurricular activities?', kind: 'bool' } ] },
  { title: 'Wellbeing', fields: [
    { key: 'stress_level', label: 'How stressed have you felt in the past 2 weeks? (1–10)', kind: 'number', required: true, min: 1, max: 10, step: 1 },
    { key: 'motivation_level', label: 'How motivated are you to continue your studies?', kind: 'select', options: LMH },
    { key: 'parental_involvement', label: 'How involved are your parents/guardians in your studies?', kind: 'select', options: LMH } ] },
]
const term = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() < 6 ? 'H1' : 'H2'}` }
const toForm = (row: Record<string, unknown> | null) => {
  const v: Record<string, string> = {}
  SECTIONS.flatMap((s) => s.fields).forEach((f) => {
    const x = row?.[f.key]
    v[f.key] = x == null ? '' : f.kind === 'bool' ? (x ? 'yes' : 'no') : String(x)
  })
  return v
}

const NO_RE = /^[A-Za-z0-9][A-Za-z0-9-]{2,29}$/

export default function Questionnaire({ userId, initial, gate, onSaved, onCancel, askStudentNo = false, studentNo = null }: {
  userId: string; initial: Record<string, unknown> | null; gate: boolean; onSaved: () => void
  onCancel?: () => void; askStudentNo?: boolean; studentNo?: string | null
}) {
  const [sn, setSn] = useState(studentNo ?? '')
  const [step, setStep] = useState(0)
  const [vals, setVals] = useState(() => toForm(initial))
  const [err, setErr] = useState(''); const [busy, setBusy] = useState(false)
  const sec = SECTIONS[step]; const last = step === SECTIONS.length - 1
  const set = (k: string, v: string) => setVals((p) => ({ ...p, [k]: v }))

  const check = (): string => {
    if (askStudentNo && step === 0 && !studentNo && !NO_RE.test(sn.trim()))
      return 'Enter your student number (letters, numbers and hyphens, 3–30 characters).'
    for (const f of sec.fields) {
      const v = vals[f.key]
      if (f.required && v === '') return `Please answer: ${f.label}`
      if (f.kind === 'number' && v !== '' && (Number(v) < f.min! || Number(v) > f.max!))
        return `${f.label} must be between ${f.min} and ${f.max}`
    }
    return ''
  }
  const next = async () => {
    const e = check(); setErr(e); if (e) return
    if (!last) { setStep(step + 1); return }
    setBusy(true)
    if (askStudentNo && !studentNo) {
      const { error: snErr } = await supabase.from('profiles').update({ student_no: sn.trim().toUpperCase() }).eq('id', userId)
      if (snErr) {
        setErr(snErr.code === '23505' ? 'That student number is already registered to another account. Check it or contact your school.' : snErr.message)
        setBusy(false); return
      }
    }
    const row: Record<string, unknown> = { student_id: userId, term: term() }
    SECTIONS.flatMap((s) => s.fields).forEach((f) => {
      const v = vals[f.key]
      row[f.key] = v === '' ? null : f.kind === 'number' ? Number(v) : f.kind === 'bool' ? v === 'yes' : v
    })
    const { error } = await supabase.from('questionnaire_responses').upsert(row, { onConflict: 'student_id,term' })
    if (error) { setErr(error.message); setBusy(false); return }
    try { await api(`/predict/${userId}`) } catch { /* prediction can be refreshed later from Home */ }
    setBusy(false); onSaved()
  }

  return (
    <section className="ps-card ps-form">
      <p className="ps-kicker">{gate ? 'Required before you continue' : 'Update your answers'}</p>
      <h1>Student questionnaire</h1>
      <p className="ps-muted">Your answers are private. Teachers and counselors cannot read them.</p>
      <div className="ps-bar" aria-label={`Step ${step + 1} of ${SECTIONS.length}`}>
        <i style={{ width: `${((step + 1) / SECTIONS.length) * 100}%` }} /></div>
      <h2>{step + 1}. {sec.title}</h2>
      {askStudentNo && step === 0 && (
        <label className="ps-field">
          <span>Student number *</span>
          <input type="text" autoComplete="off" value={sn} disabled={Boolean(studentNo)} maxLength={30}
            placeholder="e.g. 2026-00123" onChange={(e) => setSn(e.target.value)} />
          <small>{studentNo ? 'Already saved to your profile.' : 'Used by your school to match your records. You can’t change it later without an administrator.'}</small>
        </label>
      )}
      {sec.fields.map((f) => (
        <label key={f.key} className="ps-field">
          <span>{f.label}{f.required && ' *'}</span>
          {f.kind === 'number' && (
            <input type="number" inputMode="decimal" min={f.min} max={f.max} step={f.step}
              value={vals[f.key]} onChange={(e) => set(f.key, e.target.value)} />)}
          {f.kind === 'select' && (
            <select value={vals[f.key]} onChange={(e) => set(f.key, e.target.value)}>
              <option value="">Select…</option>
              {f.options!.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>)}
          {f.kind === 'bool' && (
            <span className="ps-seg">{['yes', 'no'].map((o) => (
              <button type="button" key={o} className={vals[f.key] === o ? 'on' : ''}
                onClick={() => set(f.key, o)}>{o === 'yes' ? 'Yes' : 'No'}</button>))}</span>)}
          {f.help && <small>{f.help}</small>}
        </label>
      ))}
      {err && <p className="ps-error" role="alert">{err}</p>}
      <div className="ps-row">
        {step > 0 && <button type="button" className="ps-btn ghost" onClick={() => { setErr(''); setStep(step - 1) }}>Back</button>}
        {step === 0 && onCancel && <button type="button" className="ps-btn ghost" onClick={onCancel}>Cancel</button>}
        <button type="button" className="ps-btn" disabled={busy} onClick={next}>
          {busy ? 'Saving…' : last ? 'Save answers' : 'Next'}</button>
      </div>
    </section>
  )
}
