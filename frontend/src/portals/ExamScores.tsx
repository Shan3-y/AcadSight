import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/api'
import { buildExamScoreImport, downloadCsv, parseCsv } from '../lib/csv'
import type { ClassRow, Enrollment, Student } from '../lib/staff'

type Assessment = { id: string; class_id: string; title: string; max_score: number; created_at: string }
type ScoreRow = { student_id: string; score: number }

function displayError(error: unknown, fallback: string) {
  if (typeof error === 'object' && error !== null && 'code' in error
      && (error.code === 'PGRST205' || error.code === '42P01')) {
    return 'Exam score tables are missing. Apply backend/supabase/migrations/009_assessment_scores.sql in the Supabase SQL Editor, then refresh.'
  }
  if (error instanceof Error) return error.message
  if (typeof error === 'object' && error !== null && 'message' in error && typeof error.message === 'string') {
    return error.message
  }
  return fallback
}

export default function ExamScores({ classes, enrollments, students }: {
  classes: ClassRow[]; enrollments: Enrollment[]; students: Student[]
}) {
  const [classId, setClassId] = useState(classes[0]?.id ?? '')
  const [assessments, setAssessments] = useState<Assessment[]>([])
  const [assessmentId, setAssessmentId] = useState('')
  const [scores, setScores] = useState<Record<string, number>>({})
  const [draftScores, setDraftScores] = useState<Record<string, string>>({})
  const [assessmentsLoading, setAssessmentsLoading] = useState(false)
  const [scoresLoading, setScoresLoading] = useState(false)
  const [busy, setBusy] = useState(false)
  const [savingStudent, setSavingStudent] = useState<string | null>(null)
  const [title, setTitle] = useState('')
  const [maxScore, setMaxScore] = useState('100')
  const [text, setText] = useState('')
  const [fileName, setFileName] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')

  const roster = useMemo(() => {
    const enrolled = new Set(enrollments
      .filter((entry) => entry.class_id === classId && entry.status === 'active')
      .map((entry) => entry.student_id))
    return students.filter((student) => enrolled.has(student.id))
      .sort((a, b) => a.full_name.localeCompare(b.full_name))
  }, [classId, enrollments, students])
  const byNo = useMemo(() => new Map(roster
    .filter((student) => student.student_no)
    .map((student) => [student.student_no!.trim().toUpperCase(), student.id])), [roster])
  const selectedAssessment = assessments.find((assessment) => assessment.id === assessmentId)
  const preview = useMemo(() => text && selectedAssessment
    ? buildExamScoreImport(parseCsv(text), byNo, selectedAssessment.max_score)
    : null, [text, byNo, selectedAssessment])

  useEffect(() => {
    let active = true
    setAssessments([])
    setAssessmentId('')
    setScores({})
    setDraftScores({})
    setText('')
    setFileName('')
    setError('')
    if (!classId) return () => { active = false }

    const load = async () => {
      setAssessmentsLoading(true)
      try {
        const { data, error: loadError } = await supabase.from('assessments')
          .select('id,class_id,title,max_score,created_at').eq('class_id', classId)
          .order('created_at', { ascending: false })
        if (loadError) throw loadError
        if (!active) return
        const list = (data ?? []) as Assessment[]
        setAssessments(list)
        setAssessmentId(list[0]?.id ?? '')
      } catch (loadError) {
        if (active) setError(displayError(loadError, 'Could not load assessments.'))
      } finally {
        if (active) setAssessmentsLoading(false)
      }
    }
    void load()
    return () => { active = false }
  }, [classId])

  useEffect(() => {
    let active = true
    setScores({})
    setDraftScores({})
    if (!assessmentId) return () => { active = false }
    const load = async () => {
      setScoresLoading(true)
      setError('')
      try {
        const { data, error: loadError } = await supabase.from('assessment_scores')
          .select('student_id,score').eq('assessment_id', assessmentId)
        if (loadError) throw loadError
        if (active) {
          const nextScores = Object.fromEntries(((data ?? []) as ScoreRow[]).map((row) => [row.student_id, row.score]))
          setScores(nextScores)
          setDraftScores(Object.fromEntries(Object.entries(nextScores).map(([studentId, score]) => [studentId, String(score)])))
        }
      } catch (loadError) {
        if (active) setError(displayError(loadError, 'Could not load scores.'))
      } finally {
        if (active) setScoresLoading(false)
      }
    }
    void load()
    return () => { active = false }
  }, [assessmentId])

  const createAssessment = async () => {
    const cleanTitle = title.trim()
    const maximum = Number(maxScore)
    if (!classId) { setError('Choose a class first.'); return }
    if (!cleanTitle || cleanTitle.length > 100) { setError('Enter an assessment name (up to 100 characters).'); return }
    if (!Number.isFinite(maximum) || maximum <= 0) { setError('Maximum score must be greater than zero.'); return }

    setBusy(true); setError(''); setMessage('')
    try {
      const { data, error: createError } = await supabase.from('assessments')
        .insert({ class_id: classId, title: cleanTitle, max_score: maximum })
        .select('id,class_id,title,max_score,created_at').single()
      if (createError?.code === '23505') throw new Error('An assessment with that name already exists for this class.')
      if (createError) throw createError
      const created = data as Assessment
      setAssessments((current) => [created, ...current])
      setAssessmentId(created.id)
      setTitle('')
      setMessage(`${created.title} created.`)
    } catch (createError) {
      setError(displayError(createError, 'Could not create assessment.'))
    } finally { setBusy(false) }
  }

  const importScores = async () => {
    if (!preview || !selectedAssessment || !preview.valid.length) return
    const rows = preview.valid.map(({ student_id, score }) => ({
      assessment_id: selectedAssessment.id, student_id, score,
    }))
    setBusy(true); setError(''); setMessage('')
    let saved = 0
    try {
      for (let i = 0; i < rows.length; i += 100) {
        const batch = rows.slice(i, i + 100)
        const { error: importError } = await supabase.from('assessment_scores')
          .upsert(batch, { onConflict: 'assessment_id,student_id' })
        if (importError) throw new Error(`Import stopped after ${saved} score(s): ${importError.message}`)
        saved += batch.length
      }
      setScores((current) => ({
        ...current,
        ...Object.fromEntries(rows.map((row) => [row.student_id, row.score])),
      }))
      setDraftScores((current) => ({
        ...current,
        ...Object.fromEntries(rows.map((row) => [row.student_id, String(row.score)])),
      }))
      setMessage(`Imported ${saved} score(s) for ${selectedAssessment.title}.`)
      setText('')
      setFileName('')
    } catch (importError) {
      setError(displayError(importError, 'Could not import scores.'))
    } finally { setBusy(false) }
  }

  const saveManualScore = async (studentId: string) => {
    if (!selectedAssessment) return
    const raw = (draftScores[studentId] ?? '').trim()
    const score = Number(raw)
    if (!raw || !Number.isFinite(score) || score < 0 || score > selectedAssessment.max_score) {
      setError(`Enter a score from 0 to ${selectedAssessment.max_score}.`)
      return
    }

    setSavingStudent(studentId); setError(''); setMessage('')
    try {
      const { error: saveError } = await supabase.from('assessment_scores').upsert({
        assessment_id: selectedAssessment.id, student_id: studentId, score,
      }, { onConflict: 'assessment_id,student_id' })
      if (saveError) throw saveError
      setScores((current) => ({ ...current, [studentId]: score }))
      setDraftScores((current) => ({ ...current, [studentId]: String(score) }))
      const student = roster.find((item) => item.id === studentId)
      setMessage(`Saved score for ${student?.full_name || 'student'}.`)
    } catch (saveError) {
      setError(displayError(saveError, 'Could not save this score.'))
    } finally { setSavingStudent(null) }
  }

  const downloadTemplate = () => downloadCsv('exam_score_template.csv', ['student_number', 'score'], [['2026-00001', 0]])
  const selectedClass = classes.find((course) => course.id === classId)
  const recordedCount = roster.filter((student) => scores[student.id] != null).length

  return (<>
    <h1>Exam scores</h1>
    <p className="ps-muted">Create quizzes or exams for a class, then enter or import scores for students enrolled in it.</p>
    {classes.length === 0 ? <p className="ps-muted">No classes are assigned to you.</p> : (<>
      <label className="ps-field"><span>Class / subject</span>
        <select value={classId} onChange={(event) => { setClassId(event.target.value); setMessage(''); setError('') }}>
          {classes.map((course) => <option key={course.id} value={course.id}>{course.code} — {course.name} ({course.term})</option>)}
        </select>
      </label>

      <section className="ps-card">
        <h2>Create an exam or quiz</h2>
        <div className="ps-grid2">
          <label className="ps-field"><span>Name</span>
            <input value={title} onChange={(event) => setTitle(event.target.value)} maxLength={100} placeholder="Exam 1 or Quiz 1" /></label>
          <label className="ps-field"><span>Maximum score</span>
            <input type="number" min="0.01" step="0.01" value={maxScore} onChange={(event) => setMaxScore(event.target.value)} /></label>
        </div>
        <button type="button" className="ps-btn" disabled={busy || !classId} onClick={createAssessment}>Create assessment</button>
      </section>

      {assessmentsLoading ? <p className="ps-muted">Loading assessments…</p> : error && !assessments.length ? null : assessments.length === 0 ? (
        <p className="ps-muted">No exams or quizzes have been created for {selectedClass?.code ?? 'this class'} yet.</p>
      ) : (<>
        <label className="ps-field"><span>Exam or quiz</span>
          <select value={assessmentId} onChange={(event) => {
            setAssessmentId(event.target.value); setText(''); setFileName(''); setMessage(''); setError('')
          }}>
            {assessments.map((assessment) => <option key={assessment.id} value={assessment.id}>
              {assessment.title}
            </option>)}
          </select>
        </label>

        {selectedAssessment && (<>
          <p className="ps-muted">Open the scores section to enter or update scores for individual students, or import a CSV.</p>
          <details className="ps-card">
            <summary>{selectedAssessment.title} scores · {recordedCount} of {roster.length} students recorded</summary>
            {scoresLoading ? <p className="ps-muted">Loading scores…</p> : roster.length === 0 ? (
              <p className="ps-muted">No students are actively enrolled in this class.</p>
            ) : (
              <div className="ps-tablewrap"><table className="ps-table">
                <thead><tr><th>Student</th><th>Student number</th><th>Score / {selectedAssessment.max_score}</th><th>Save</th></tr></thead>
                <tbody>{roster.map((student) => (
                  <tr key={student.id}>
                    <td>{student.full_name || 'Unnamed student'}</td>
                    <td>{student.student_no || '—'}</td>
                    <td><input className="ps-score-input" type="number" min="0" max={selectedAssessment.max_score} step="0.01"
                      aria-label={`Score for ${student.full_name || student.student_no || 'student'}`}
                      value={draftScores[student.id] ?? ''}
                      onChange={(event) => setDraftScores((current) => ({ ...current, [student.id]: event.target.value }))} /></td>
                    <td><button type="button" className="ps-btn ghost" disabled={busy || savingStudent !== null}
                      onClick={() => saveManualScore(student.id)}>
                      {savingStudent === student.id ? 'Saving…' : 'Save'}
                    </button></td>
                  </tr>
                ))}</tbody>
              </table></div>
            )}
          </details>

          <section className="ps-card">
            <h2>Import scores from CSV</h2>
            <p className="ps-muted">Use <b>student_number</b> and <b>score</b> columns. Only students actively enrolled in {selectedClass?.code} are accepted; scores must be between 0 and {selectedAssessment.max_score}. Re-importing updates that student’s score for this assessment.</p>
            <button type="button" className="ps-btn ghost" onClick={downloadTemplate}>Download score template</button>
            <label className="ps-field"><span>Choose CSV file</span>
              <input type="file" accept=".csv,text/csv" onChange={async (event) => {
                const input = event.currentTarget
                const file = input.files?.[0]
                setError(''); setMessage('')
                setFileName(file?.name ?? '')
                setText(file ? await file.text() : '')
                input.value = ''
              }} />
            </label>
            {fileName && <p className="ps-muted">{fileName}</p>}
            {preview?.fatal && <p className="ps-error" role="alert">{preview.fatal}</p>}
            {preview && !preview.fatal && (<>
              <p><b>{preview.valid.length}</b> score(s) ready{preview.duplicates ? ` (${preview.duplicates} duplicate student row(s), last score kept)` : ''}.
                {preview.problems.length > 0 && <> <b>{preview.problems.length}</b> row(s) will be skipped.</>}</p>
              {preview.problems.length > 0 && <ul className="ps-list">{preview.problems.slice(0, 20).map((problem) => (
                <li key={problem.line}>Line {problem.line}: {problem.msg}</li>
              ))}{preview.problems.length > 20 && <li>…and {preview.problems.length - 20} more.</li>}</ul>}
              <button type="button" className="ps-btn" disabled={busy || !preview.valid.length} onClick={importScores}>
                {busy ? 'Importing…' : `Import ${preview.valid.length} score(s)`}
              </button>
            </>)}
          </section>
        </>)}
      </>)}
    </>)}
    {error && <p className="ps-error" role="alert">{error}</p>}
    {message && <p className="ps-note" role="status">{message}</p>}
  </>)
}
