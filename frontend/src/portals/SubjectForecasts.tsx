import { useCallback, useEffect, useState } from 'react'
import { api, type StudentClass, type SubjectPredictions as SubjectPredictionsData } from '../lib/api'

export default function SubjectForecasts({ studentId, own = false, studentClasses = [], classesLoading = false }: {
  studentId: string; own?: boolean; studentClasses?: StudentClass[]; classesLoading?: boolean
}) {
  const [data, setData] = useState<SubjectPredictionsData | null>(null)
  const [selectedClassId, setSelectedClassId] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const path = own
    ? `/me/subject-predictions/${selectedClassId}`
    : `/subject-predictions/${studentId}`

  const refresh = useCallback(async () => {
    if (own && !selectedClassId) return
    setBusy(true)
    setError('')
    try {
      setData(await api<SubjectPredictionsData>(path))
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Could not load subject score forecasts.')
    } finally {
      setBusy(false)
    }
  }, [own, path, selectedClassId])

  useEffect(() => {
    if (!own) void refresh()
  }, [own, refresh])

  return (
    <section className="ps-card">
      <div className="ps-row between">
        <h2>Predicted exam score by subject</h2>
        {!own && <button type="button" className="ps-btn ghost" disabled={busy} onClick={() => void refresh()}>
          {busy ? 'Updating…' : 'Refresh'}
        </button>}
      </div>
      <p className="ps-muted">Trend estimates use recorded quiz and exam scores normalized to a 100-point scale. They are estimates, not grades; at least two scored assessments are needed.</p>
      {own && (<>
        {classesLoading && <p className="ps-muted">Loading your subjects…</p>}
        {!classesLoading && studentClasses.length === 0 && <p className="ps-muted">You are not currently enrolled in any subjects.</p>}
        {studentClasses.length > 0 && (<>
          <label className="ps-field"><span>Choose a subject</span>
            <select value={selectedClassId} onChange={(event) => {
              setSelectedClassId(event.target.value)
              setData(null)
              setError('')
            }}>
              <option value="">Select a subject…</option>
              {studentClasses.map((subject) => (
                <option key={subject.id} value={subject.id}>{subject.code} — {subject.name} ({subject.term})</option>
              ))}
            </select>
          </label>
          <button type="button" className="ps-btn" disabled={busy || classesLoading || !selectedClassId}
            onClick={() => void refresh()}>
            {busy ? 'Predicting…' : data ? 'Predict again' : 'Predict exam score'}
          </button>
        </>)}
      </>)}
      {error && <p className="ps-error" role="alert">{error}</p>}
      {!own && busy && !data && <p className="ps-muted">Loading subject forecasts…</p>}
      {!own && !busy && !error && data?.subjects.length === 0 && (
        <p className="ps-muted">No active classes found.</p>
      )}
      {data && data.subjects.length > 0 && (
        <div className="ps-grid2">
          {data.subjects.map((subject) => (
            <section className="ps-card ps-subject-result" key={subject.class_id}>
              <p className="ps-kicker">{subject.code}</p>
              <h3>{subject.name}</h3>
              {subject.predicted_score === null ? (
                <p className="ps-muted">
                  {subject.assessments_recorded === 0
                    ? 'No scored assessments recorded yet.'
                    : `${subject.assessments_recorded} assessment recorded. Add one more to estimate a trend.`}
                </p>
              ) : (
                <>
                  <p className="ps-big">{subject.predicted_score}<small> / 100</small></p>
                  <p className="ps-muted">Estimated next score · based on {subject.assessments_recorded} recorded assessments</p>
                </>
              )}
            </section>
          ))}
        </div>
      )}
    </section>
  )
}
