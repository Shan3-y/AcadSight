import type { Prediction, Tier } from './api'

export type ClassRow = { id: string; code: string; name: string; term: string; instructor_id: string | null }
export type Enrollment = { class_id: string; student_id: string; status: 'active' | 'dropped'; dropped_at: string | null }
export type Student = { id: string; full_name: string; student_no: string | null }
export type Pred = Prediction & { generated_at: string }
export type Row = Student & { pred: Pred | null }
export type Status = 'present' | 'absent' | 'late' | 'excused'
export const TIER: Record<Tier, string> = { low: 'Low risk', moderate: 'Moderate risk', high: 'High risk' }
export const STATUS_LABEL: Record<Status, string> = { present: 'Present', absent: 'Absent', late: 'Late', excused: 'Excused' }
export const termNow = () => { const d = new Date(); return `${d.getFullYear()}-${d.getMonth() < 6 ? 'H1' : 'H2'}` }
