import { useState, type ReactNode } from 'react'

export type NavItem = { id: string; label: string; icon: string }
const ICONS: Record<string, string> = {
  home: 'M3 11l9-7 9 7v9h-6v-6H9v6H3z', form: 'M6 3h9l4 4v14H6zM9 12h7M9 16h7',
  users: 'M16 11a3 3 0 1 0 0-6M9 11a3 3 0 1 0 0-6M3 20c0-3 3-5 6-5s6 2 6 5M16 15c3 0 5 2 5 5',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21c0-4 4-6 8-6s8 2 8 6',
  book: 'M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2zM19 19v2H6',
  chart: 'M4 20V10M10 20V4M16 20v-7M22 20H2',
  grid: 'M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z',
}
const Icon = ({ name }: { name: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true"><path d={ICONS[name]} /></svg>
)

/** Sidebar on desktop, top bar + bottom nav on phones/tablets. */
export default function Shell(props: {
  theme: 'student' | 'staff'; title: string; items: NavItem[]; active: string
  onNav: (id: string) => void; userName: string; onSignOut: () => void; children: ReactNode
}) {
  const [dark, setDark] = useState(() => {
    const saved = localStorage.getItem('acadsight-theme')
    return saved ? saved === 'dark' : props.theme === 'staff'
  })
  const toggleTheme = () => setDark((prev) => {
    const next = !prev
    localStorage.setItem('acadsight-theme', next ? 'dark' : 'light')
    return next
  })
  const nav = (cls: string) => props.items.length > 0 && (
    <nav className={cls} aria-label={props.title}>
      {props.items.map((it) => (
        <button key={it.id} type="button" className={props.active === it.id ? 'on' : ''}
          aria-current={props.active === it.id ? 'page' : undefined} onClick={() => props.onNav(it.id)}>
          <Icon name={it.icon} /><span>{it.label}</span>
        </button>
      ))}
    </nav>
  )
  return (
    <div className={`ps ${dark ? 'ps-dark' : ''}`}>
      <aside className="ps-side">
        <div className="ps-brand"><img src="/acadsight-logo.png" alt="" /><span>AcadSight<small>{props.title}</small></span></div>
        {nav('ps-nav')}
        <div className="ps-user"><span>{props.userName || 'Account'}</span>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            <button type="button" onClick={toggleTheme} aria-label="Toggle color theme">{dark ? 'Light mode' : 'Dark mode'}</button>
            <button type="button" onClick={props.onSignOut}>Sign out</button>
          </div>
        </div>
      </aside>
      <header className="ps-top">
        <div className="ps-brand"><img src="/acadsight-logo.png" alt="" /><span>AcadSight<small>{props.title}</small></span></div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button type="button" onClick={toggleTheme} aria-label="Toggle color theme">{dark ? 'Light' : 'Dark'}</button>
          <button type="button" onClick={props.onSignOut}>Sign out</button>
        </div>
      </header>
      <main className="ps-main">{props.children}</main>
      {nav('ps-bottom')}
    </div>
  )
}
