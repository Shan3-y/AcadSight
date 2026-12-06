import { createClient } from '@supabase/supabase-js'

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined
export const API_URL = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:8000'
export const configured = Boolean(url && key)
export const supabase = createClient(url || 'http://localhost', key || 'missing-key')

export type Role = 'student' | 'instructor' | 'counselor' | 'admin'
export type Tier = 'low' | 'moderate' | 'high'
export type Profile = {
  id: string; role: Role; full_name: string; student_no: string | null
  questionnaire_completed_at: string | null
}
export type Prediction = {
  risk_tier: Tier; confidence: 'normal' | 'low'
  reasons: { category: string; text: string }[]
  note?: string
  dropout_probability?: number; engagement_score?: number | null; generated_at?: string
}
export type SubjectPrediction = {
  class_id: string; code: string; name: string; term: string
  assessments_recorded: number; predicted_score: number | null
}
export type SubjectPredictions = { subjects: SubjectPrediction[] }
export type StudentClass = {
  id: string; code: string; name: string; term: string; instructor_name: string | null
  sessions_held: number; sessions_absent: number; attendance_rate: number | null
}
export type StudentOverview = {
  classes: StudentClass[]
  attendance: { sessions_held: number; sessions_absent: number; attendance_rate: number | null }
}

/** Calls the Python backend with the signed-in user's token. */
export async function api<T>(path: string): Promise<T> {
  const { data } = await supabase.auth.getSession()
  let res: Response
  try {
    res = await fetch(`${API_URL}${path}`, {
      method: 'POST', headers: { Authorization: `Bearer ${data.session?.access_token ?? ''}` },
    })
  } catch {
    throw new Error(`Can't reach the AcadSight server at ${API_URL}. Make sure the backend is running (open ${API_URL}/health to check).`)
  }
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    throw new Error(body.detail || `Request failed (${res.status})`)
  }
  return res.json() as Promise<T>
}

export const localDate = (d = new Date()) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
