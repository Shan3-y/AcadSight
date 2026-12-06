// Self-contained CSV parsing + validation for attendance imports (no network, easy to test).
export type ImportRow = {
  student_id: string; week_start: string; sessions_held: number; sessions_absent: number
  participation_count: number; submissions_assigned: number; submissions_on_time: number
  line: number; no: string
}
export type ImportResult = { valid: ImportRow[]; problems: { line: number; msg: string }[]; duplicates: number; fatal?: string }

export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\uFEFF/, '')
  const first = src.split(/\r?\n/, 1)[0] ?? ''
  const delim = [',', ';', '\t'].map((d) => [d, first.split(d).length] as const).sort((a, b) => b[1] - a[1])[0][0]
  const out: string[][] = []
  let row: string[] = []; let cell = ''; let quoted = false
  const endRow = () => { row.push(cell); cell = ''; if (row.some((x) => x.trim() !== '')) out.push(row); row = [] }
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (quoted) {
      if (c === '"') { if (src[i + 1] === '"') { cell += '"'; i++ } else quoted = false } else cell += c
    } else if (c === '"') quoted = true
    else if (c === delim) { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') { if (c === '\r' && src[i + 1] === '\n') i++; endRow() }
    else cell += c
  }
  endRow()
  return out
}

const pad = (n: number) => String(n).padStart(2, '0')
const fmt = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`
export function parseDate(s: string): Date | null {
  const t = s.trim(); let y: number, m: number, d: number
  let r = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t)
  if (r) { y = +r[1]; m = +r[2]; d = +r[3] } else {
    r = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(t)           // M/D/YYYY
    if (!r) return null
    m = +r[1]; d = +r[2]; y = +r[3]
  }
  const dt = new Date(y, m - 1, d)
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d ? dt : null
}
export const mondayOf = (d: Date) => { const x = new Date(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return fmt(x) }

const ALIASES: Record<string, string[]> = {
  student: ['student_number', 'student_no', 'student_id', 'studentnumber', 'id_number', 'id'],
  week: ['week_start', 'week', 'date', 'week_starting'],
  attendance: ['attendance_rate', 'attendance', 'attendance_%', 'attendance_percent'],
  held: ['sessions_held', 'days_held', 'class_days', 'classes_held'],
  absent: ['sessions_absent', 'days_absent', 'absences', 'absent'],
  participation: ['participation_count', 'participation', 'times_participated'],
  assigned: ['submissions_assigned', 'assigned', 'assignments_assigned'],
  ontime: ['submissions_on_time', 'on_time', 'ontime', 'submitted_on_time'],
}
const norm = (h: string) => h.trim().toLowerCase().replace(/[^a-z0-9%]+/g, '_').replace(/^_|_$/g, '')

/** byNo: UPPERCASE student number -> profile id (only students the user may manage). */
/** defaultHeld: class days per week, used for rows that only give an attendance % */
export function buildImport(rows: string[][], byNo: Map<string, string>, defaultHeld = 5, today = new Date()): ImportResult {
  const empty = { valid: [], problems: [], duplicates: 0 }
  if (rows.length < 2) return { ...empty, fatal: 'The file has no data rows.' }
  const head = rows[0].map(norm)
  const col = Object.fromEntries(Object.entries(ALIASES).map(([k, names]) => [k, head.findIndex((h) => names.includes(h))]))
  const hasCounts = col.held >= 0 && col.absent >= 0
  if (col.student < 0) return { ...empty, fatal: 'Missing column: student_number.' }
  if (col.attendance < 0 && !hasCounts) return { ...empty, fatal: 'Missing attendance: add attendance_rate, or sessions_held + sessions_absent.' }

  const problems: ImportResult['problems'] = []
  const byKey = new Map<string, ImportRow>(); let duplicates = 0
  rows.slice(1).forEach((cells, i) => {
    const line = i + 2; const get = (k: string) => (col[k] >= 0 ? (cells[col[k]] ?? '').trim() : '')
    const bad = (msg: string) => problems.push({ line, msg })
    const no = get('student').toUpperCase()
    if (!no) return bad('Missing student number.')
    const id = byNo.get(no)
    if (!id) return bad(`Student number ${no} was not found (or is not assigned to you).`)
    let held: number, absent: number
    if (hasCounts && get('held') !== '') {
      held = Number(get('held')); absent = get('absent') === '' ? 0 : Number(get('absent'))
      if (!Number.isInteger(held) || held < 1 || !Number.isInteger(absent) || absent < 0) return bad('sessions_held must be 1 or more and sessions_absent 0 or more (whole numbers).')
      if (absent > held) return bad('sessions_absent cannot be more than sessions_held.')
    } else {
      const att = Number(get('attendance').replace('%', ''))
      if (col.attendance < 0 || get('attendance') === '' || Number.isNaN(att) || att < 0 || att > 100) return bad('Attendance must be a number from 0 to 100.')
      held = defaultHeld; absent = Math.round((held * (100 - att)) / 100)
    }
    const ints: Record<string, number> = {}
    for (const k of ['participation', 'assigned', 'ontime']) {
      const raw = get(k); const n = raw === '' ? 0 : Number(raw)
      if (!Number.isInteger(n) || n < 0) return bad(`${k} must be a whole number of 0 or more.`)
      ints[k] = n
    }
    if (ints.ontime > ints.assigned) return bad('On-time submissions cannot be more than assigned submissions.')
    let week = mondayOf(today)
    if (col.week >= 0 && get('week') !== '') {
      const d = parseDate(get('week')); if (!d) return bad('Week must look like 2026-11-30 or 11/30/2026.')
      week = mondayOf(d)
    }
    const key = `${id}|${week}`; if (byKey.has(key)) duplicates++
    byKey.set(key, { student_id: id, week_start: week, sessions_held: held, sessions_absent: absent, participation_count: ints.participation,
      submissions_assigned: ints.assigned, submissions_on_time: ints.ontime, line, no })
  })
  return { valid: [...byKey.values()], problems, duplicates }
}

export const TEMPLATE = 'student_number,week_start,sessions_held,sessions_absent,participation_count,submissions_assigned,submissions_on_time\n2026-00001,2026-11-30,5,1,3,5,5\n'

export type ExamScoreImportRow = { student_id: string; score: number; line: number; no: string }
export type ExamScoreImportResult = {
  valid: ExamScoreImportRow[]; problems: { line: number; msg: string }[]; duplicates: number; fatal?: string
}
const EXAM_SCORE_ALIASES = {
  student: ['student_number', 'student_no', 'student_id', 'studentnumber', 'id_number', 'id'],
  score: ['score', 'points', 'points_earned', 'mark', 'marks', 'exam_score'],
}

export function buildExamScoreImport(rows: string[][], byNo: Map<string, string>, maxScore: number): ExamScoreImportResult {
  const empty = { valid: [], problems: [], duplicates: 0 }
  if (rows.length < 2) return { ...empty, fatal: 'The file has no data rows.' }
  if (!Number.isFinite(maxScore) || maxScore <= 0) return { ...empty, fatal: 'The assessment maximum score must be greater than zero.' }
  const head = rows[0].map(norm)
  const col = Object.fromEntries(Object.entries(EXAM_SCORE_ALIASES).map(([k, names]) => [k, head.findIndex((h) => names.includes(h))]))
  if (col.student < 0) return { ...empty, fatal: 'Missing column: student_number.' }
  if (col.score < 0) return { ...empty, fatal: 'Missing column: score.' }

  const problems: ExamScoreImportResult['problems'] = []
  const byStudent = new Map<string, ExamScoreImportRow>()
  let duplicates = 0
  rows.slice(1).forEach((cells, i) => {
    const line = i + 2
    const no = (cells[col.student] ?? '').trim().toUpperCase()
    const rawScore = (cells[col.score] ?? '').trim()
    const bad = (msg: string) => problems.push({ line, msg })
    if (!no) return bad('Missing student number.')
    const studentId = byNo.get(no)
    if (!studentId) return bad(`Student number ${no} is not enrolled in this class.`)
    if (!rawScore) return bad('Missing score.')
    const score = Number(rawScore)
    if (!Number.isFinite(score) || score < 0) return bad('Score must be a non-negative number.')
    if (score > maxScore) return bad(`Score cannot exceed the assessment maximum of ${maxScore}.`)
    if (byStudent.has(studentId)) duplicates++
    byStudent.set(studentId, { student_id: studentId, score, line, no })
  })
  return { valid: [...byStudent.values()], problems, duplicates }
}

// ---------- staff ID list (admin import) ----------
export type StaffRow = { id_number: string; role: 'instructor' | 'counselor'; full_name: string; email: string; line: number }
export const STAFF_TEMPLATE = 'id_number,role,full_name,email\nINS-001,instructor,Maria Reyes,maria.reyes@school.edu\nCNS-001,counselor,Juan Tan,\n'
const STAFF_ALIASES: Record<string, string[]> = {
  id: ['id_number', 'id', 'staff_id', 'staff_no', 'staff_number', 'employee_id', 'employee_number', 'faculty_id'],
  role: ['role', 'position', 'type'],
  name: ['full_name', 'name'],
  email: ['email', 'school_email'],
}
const ROLE_WORDS: Record<string, 'instructor' | 'counselor'> = {
  instructor: 'instructor', teacher: 'instructor', professor: 'instructor', faculty: 'instructor',
  counselor: 'counselor', counsellor: 'counselor', 'guidance counselor': 'counselor', guidance: 'counselor',
}
export function buildStaffImport(rows: string[][]): { valid: StaffRow[]; problems: { line: number; msg: string }[]; duplicates: number; fatal?: string } {
  const none = { valid: [], problems: [], duplicates: 0 }
  if (rows.length < 2) return { ...none, fatal: 'The file has no data rows.' }
  const head = rows[0].map(norm)
  const col = Object.fromEntries(Object.entries(STAFF_ALIASES).map(([k, names]) => [k, head.findIndex((h) => names.includes(h))]))
  if (col.id < 0 || col.role < 0) return { ...none, fatal: 'The file needs an id_number column and a role column.' }
  const problems: { line: number; msg: string }[] = []; const byId = new Map<string, StaffRow>(); let duplicates = 0
  rows.slice(1).forEach((cells, i) => {
    const line = i + 2; const get = (k: string) => (col[k] >= 0 ? (cells[col[k]] ?? '').trim() : '')
    const id = get('id').toUpperCase()
    if (!/^[A-Z0-9][A-Z0-9-]{2,29}$/.test(id)) return void problems.push({ line, msg: `“${get('id')}” is not a valid ID number (letters, numbers, hyphens; 3–30 characters).` })
    const role = ROLE_WORDS[get('role').toLowerCase()]
    if (!role) return void problems.push({ line, msg: `Role “${get('role')}” must be instructor or counselor.` })
    const email = get('email').toLowerCase()
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return void problems.push({ line, msg: `“${email}” is not a valid email address.` })
    if (byId.has(id)) duplicates++
    byId.set(id, { id_number: id, role, full_name: get('name'), email, line })
  })
  return { valid: [...byId.values()], problems, duplicates }
}

// ---------- CSV export ----------
export function toCsv(headers: string[], data: (string | number | null)[][]): string {
  const cell = (v: string | number | null) => { const s = v == null ? '' : String(v); return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
  return '\uFEFF' + [headers, ...data].map((r) => r.map(cell).join(',')).join('\r\n')
}
export function downloadCsv(filename: string, headers: string[], data: (string | number | null)[][]) {
  const a = document.createElement('a')
  a.href = URL.createObjectURL(new Blob([toCsv(headers, data)], { type: 'text/csv;charset=utf-8' })); a.download = filename; a.click()
}
