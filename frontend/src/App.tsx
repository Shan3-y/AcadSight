import { FormEvent, useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { configured, supabase, type Profile } from './lib/api'
import StaffPortal from './portals/StaffPortal'
import StudentPortal from './portals/StudentPortal'

type AuthMode = 'login' | 'signup' | 'forgot'
type Portal = 'student' | 'staff'

function ArrowIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  )
}

function EyeIcon({ hidden }: { hidden: boolean }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="M2.5 12s3.5-6 9.5-6 9.5 6 9.5 6-3.5 6-9.5 6-9.5-6-9.5-6Z" />
      <circle cx="12" cy="12" r="2.5" />
      {hidden && <path d="m4 4 16 16" />}
    </svg>
  )
}

function CloseIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true">
      <path d="m6 6 12 12M18 6 6 18" />
    </svg>
  )
}

function PhilippinesEntryGraphic({ onActivate }: { onActivate: () => void }) {
  const handleKeyDown = (event: React.KeyboardEvent<SVGGElement>) => {
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      onActivate()
    }
  }

  const markers = [
    { x: 114, y: 45, label: 'Northern Luzon' },
    { x: 100, y: 91, label: 'Central Luzon' },
    { x: 114, y: 132, label: 'Southern Luzon' },
    { x: 151, y: 116, label: 'Eastern Luzon' },
    { x: 62, y: 215, label: 'Palawan' },
    { x: 122, y: 173, label: 'Western Visayas' },
    { x: 158, y: 184, label: 'Eastern Visayas' },
    { x: 200, y: 200, label: 'Eastern Samar' },
    { x: 144, y: 220, label: 'Central Visayas' },
    { x: 153, y: 270, label: 'Northern Mindanao' },
    { x: 207, y: 239, label: 'Caraga' },
    { x: 205, y: 286, label: 'Davao' },
  ]

  return (
    <svg
      className="philippines-entry"
      viewBox="0 0 250 330"
      role="img"
      aria-labelledby="philippines-title philippines-description"
    >
      <title id="philippines-title">Enter through the Philippines</title>
      <desc id="philippines-description">Select any person standing across the islands to open the login panel.</desc>

      <image
        className="map-outline-image"
        href="/philippines-outline.png"
        x="10"
        y="0"
        width="228"
        height="330"
        preserveAspectRatio="xMidYMid meet"
        aria-hidden="true"
      />

      {markers.map((marker) => (
        <g
          key={marker.label}
          className="human-marker"
          transform={`translate(${marker.x} ${marker.y}) scale(.68)`}
          role="button"
          tabIndex={0}
          aria-label={`Open login from ${marker.label}`}
          onClick={onActivate}
          onKeyDown={handleKeyDown}
        >
          <circle className="marker-hit-area" r="28" />
          <circle className="marker-pulse" r="20" />
          <ellipse className="marker-ground" cy="11" rx="12" ry="3.5" />
          <g className="human-figure">
            <circle cy="-12" r="5.5" />
            <path d="M-8 8c.5-11 3-16 8-16s7.5 5 8 16v5H-8Z" />
            <path d="m-4 13-1 11M4 13l1 11" />
          </g>
        </g>
      ))}
    </svg>
  )
}

const PROFILE_COLS = 'id,role,full_name,student_no,questionnaire_completed_at'
const ID_RE = /^[A-Za-z0-9][A-Za-z0-9-]{2,29}$/
const COPY = {
  student: {
    kicker: 'Student portal',
    login: 'Sign in to see your dashboard and predicted exam score.',
    signup: 'Create your student account.',
  },
  staff: {
    kicker: 'Instructor & counselor portal',
    login: 'Sign in to follow your students’ progress.',
    signup: 'Create your account with the staff ID number your school gave you.',
  },
}

function SetNewPassword({ onDone }: { onDone: () => void }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const pw = String(form.get('password') ?? ''); const again = String(form.get('again') ?? '')
    if (pw.length < 8) { setError('Use at least 8 characters.'); return }
    if (pw !== again) { setError('The two passwords do not match.'); return }
    setBusy(true); setError('')
    const { error: err } = await supabase.auth.updateUser({ password: pw })
    setBusy(false)
    if (err) setError(err.message); else onDone()
  }
  return (
    <div className="ps-splash">
      <form onSubmit={submit} className="ps-card" style={{ width: 'min(420px, 92vw)', background: '#17271f', color: '#f3efe3' }}>
        <h2>Set a new password</h2>
        <p className="ps-muted">Choose a new password for your account.</p>
        <label className="ps-field"><span>New password</span><input name="password" type="password" minLength={8} required autoComplete="new-password" /></label>
        <label className="ps-field"><span>Confirm new password</span><input name="again" type="password" minLength={8} required autoComplete="new-password" /></label>
        {error && <p className="ps-error" role="alert">{error}</p>}
        <button className="ps-btn" type="submit" disabled={busy}>{busy ? 'Saving…' : 'Save new password'}</button>
      </form>
    </div>
  )
}

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [booting, setBooting] = useState(true)
  const [recovery, setRecovery] = useState(false)
  const [isOpen, setIsOpen] = useState(false)
  const [portal, setPortal] = useState<Portal>('student')
  const [mode, setMode] = useState<AuthMode>('login')
  const [showPassword, setShowPassword] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [info, setInfo] = useState('')

  const loadProfile = async (uid: string) => {
    const { data } = await supabase.from('profiles').select(PROFILE_COLS).eq('id', uid).single()
    setProfile((data as Profile) ?? null)
    return data as Profile | null
  }

  useEffect(() => {
    supabase.auth.getSession().then(async ({ data }) => {
      setSession(data.session)
      if (data.session) await loadProfile(data.session.user.id)
      setBooting(false)
    })
    const { data: sub } = supabase.auth.onAuthStateChange((event, next) => {
      if (event === 'PASSWORD_RECOVERY') setRecovery(true)
      setSession(next)
      if (!next) setProfile(null)
    })
    return () => sub.subscription.unsubscribe()
  }, [])

  const openPortal = (next: Portal) => {
    setPortal(next); setMode('login'); setError(''); setInfo(''); setIsOpen(true)
  }
  const chooseMode = (next: AuthMode) => { setMode(next); setError(''); setInfo('') }
  const signOut = async () => { await supabase.auth.signOut(); setProfile(null); setIsOpen(false) }

  const friendly = (message: string) =>
    /database error saving new user/i.test(message)
      ? portal === 'staff'
        ? 'That ID number is not on the staff list, has already been used, or does not match the email your administrator registered. Please check it or contact your administrator.'
        : 'We couldn’t create that account. Please try again.'
      : message

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    const email = String(form.get('email') ?? '').trim()
    const password = String(form.get('password') ?? '')
    const name = String(form.get('name') ?? '').trim()
    const staffId = String(form.get('staffId') ?? '').trim()
    setError(''); setInfo(''); setBusy(true)
    try {
      if (mode === 'forgot') {
        const { error: err } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: window.location.origin })
        if (err) throw err
        setInfo('If an account exists for that email, we sent a link to reset your password. Check your inbox.')
        return
      }
      if (mode === 'signup') {
        if (portal === 'staff' && !ID_RE.test(staffId)) throw new Error('Enter your staff ID number (letters, numbers and hyphens, 3–30 characters).')
        const meta: Record<string, string> = { full_name: name }
        if (portal === 'staff') meta.staff_id_number = staffId.toUpperCase()
        const { data, error: err } = await supabase.auth.signUp({ email, password, options: { data: meta } })
        if (err) throw new Error(friendly(err.message))
        if (!data.session) { setInfo('Account created. Check your email to confirm it, then sign in.'); setMode('login'); return }
        await loadProfile(data.user!.id)
      } else {
        const { data, error: err } = await supabase.auth.signInWithPassword({ email, password })
        if (err) throw err
        const p = await loadProfile(data.user.id)
        const isStaff = p != null && p.role !== 'student'
        if (p && (portal === 'staff') !== isStaff) {
          await supabase.auth.signOut(); setProfile(null)
          throw new Error(isStaff
            ? 'This is an instructor/counselor/admin account. Please use the Instructor & Counselor portal.'
            : 'This is a student account. Please use the Student portal.')
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.')
    } finally { setBusy(false) }
  }

  if (booting) return <div className="ps-splash">Loading…</div>
  if (recovery) return <SetNewPassword onDone={() => setRecovery(false)} />

  if (session && profile) {
    return profile.role === 'student'
      ? <StudentPortal profile={profile} onSignOut={signOut} onProfileChange={() => loadProfile(profile.id)} />
      : <StaffPortal profile={profile} onSignOut={signOut} />
  }
  if (session && !profile) {
    return (
      <div className="ps-splash">
        <div>
          <p>We couldn’t load your profile.</p>
          <button type="button" className="header-sign-in" onClick={signOut}>Sign out</button>
        </div>
      </div>
    )
  }

  const copy = COPY[portal]
  return (
    <main className={`cover ${isOpen ? 'drawer-open' : ''}`}>
      <div className="ambient-light" />

      <header className="topbar">
        <button className="brand" type="button" onClick={() => setIsOpen(false)}>
          <img className="brand-mark" src="/acadsight-logo.png" alt="" />
          <span>
            AcadSight
            <small>Dropout risk &amp; performance</small>
          </span>
        </button>
        <div className="header-actions">
          <span className="term">Student success platform</span>
          <button className="header-sign-in" type="button" onClick={() => openPortal(portal)}>Sign in</button>
        </div>
      </header>

      <section className="hero" aria-label="Welcome to AcadSight">
        <div className="hero-copy">
          <p className="eyebrow">A place to begin</p>
          <h1>
            Your future
            <br />
            <em>starts here.</em>
          </h1>
          <p className="intro">
            Understand your progress early, get support when it matters,
            <br className="desktop-break" /> and keep every student on track.
          </p>
          <div className="hero-actions">
            <button type="button" onClick={() => openPortal('student')}>Student portal</button>
            <button type="button" onClick={() => openPortal('staff')}>Instructor &amp; counselor portal</button>
          </div>
        </div>
        <PhilippinesEntryGraphic onActivate={() => openPortal('student')} />
      </section>

      <div className="footer-note">
        <span>Discover</span>
        <i />
        <span>Your next chapter</span>
      </div>

      <button className="drawer-scrim" type="button" aria-label="Close sign in panel" onClick={() => setIsOpen(false)} />

      <aside className="auth-drawer" aria-hidden={!isOpen} aria-label="Account access">
        <button className="close-button" type="button" onClick={() => setIsOpen(false)} aria-label="Close panel">
          <CloseIcon />
        </button>

        <div className="drawer-content">
          <p className="drawer-kicker">{copy.kicker}</p>
          <h2>{mode === 'login' ? 'Good to see you.' : mode === 'signup' ? 'Begin your journey.' : 'Reset your password.'}</h2>
          <p className="drawer-copy">{mode === 'login' ? copy.login : mode === 'signup' ? copy.signup : 'Enter your email and we’ll send you a reset link.'}</p>

          <div className="portal-switch" role="group" aria-label="Choose portal">
            <button type="button" className={portal === 'student' ? 'active' : ''} onClick={() => openPortal('student')}>Student</button>
            <button type="button" className={portal === 'staff' ? 'active' : ''} onClick={() => openPortal('staff')}>Instructor / Counselor</button>
          </div>

          {mode !== 'forgot' && (
            <div className="auth-tabs" role="tablist" aria-label="Account options">
              <button type="button" role="tab" aria-selected={mode === 'login'} className={mode === 'login' ? 'active' : ''} onClick={() => chooseMode('login')}>Sign in</button>
              <button type="button" role="tab" aria-selected={mode === 'signup'} className={mode === 'signup' ? 'active' : ''} onClick={() => chooseMode('signup')}>Create account</button>
            </div>
          )}

          <form onSubmit={handleSubmit}>
            {mode === 'signup' && (
              <label>
                <span>Full name</span>
                <input name="name" type="text" placeholder="Your full name" required autoComplete="name" />
              </label>
            )}
            {mode === 'signup' && portal === 'staff' && (
              <label>
                <span>Staff ID number</span>
                <input name="staffId" type="text" placeholder="e.g. INS-001" required autoComplete="off" maxLength={30} />
              </label>
            )}
            <label>
              <span>{portal === 'staff' ? 'Email' : 'School email'}</span>
              <input name="email" type="email" placeholder="name@school.edu" required autoComplete="email" />
            </label>
            {mode !== 'forgot' && (
              <label>
                <span>Password</span>
                <span className="password-field">
                  <input
                    name="password"
                    type={showPassword ? 'text' : 'password'}
                    placeholder={mode === 'login' ? 'Enter your password' : 'At least 8 characters'}
                    required
                    minLength={8}
                    autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                  />
                  <button type="button" className="eye-button" aria-label={showPassword ? 'Hide password' : 'Show password'} onClick={() => setShowPassword((c) => !c)}>
                    <EyeIcon hidden={!showPassword} />
                  </button>
                </span>
              </label>
            )}

            <button className="submit-button" type="submit" disabled={busy}>
              <span>{busy ? 'Please wait…' : mode === 'login' ? 'Sign in to portal' : mode === 'signup' ? 'Create my account' : 'Send reset link'}</span>
              <ArrowIcon />
            </button>

            {mode === 'login' && <button type="button" className="forgot-link" onClick={() => chooseMode('forgot')}>Forgot your password?</button>}
            {mode === 'forgot' && <button type="button" className="forgot-link" onClick={() => chooseMode('login')}>← Back to sign in</button>}
            {mode === 'signup' && portal === 'staff' && <p className="success-message">Your staff ID number must be on the list your administrator uploaded. Your role comes from that list.</p>}
            {!configured && <p className="error-message" role="alert">Supabase isn’t configured. Copy .env.example to .env and fill it in.</p>}
            {error && <p className="error-message" role="alert">{error}</p>}
            {info && <p className="success-message" role="status">{info}</p>}
          </form>

          <p className="privacy">By continuing, you agree to our <button type="button">Terms</button> and <button type="button">Privacy Policy</button>.</p>
        </div>
      </aside>
    </main>
  )
}
