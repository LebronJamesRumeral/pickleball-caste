'use client'

import type { ReactNode } from 'react'
import Link from 'next/link'
import { CalendarDays, LogOut, ScrollText, ShieldCheck, Tag, Users } from 'lucide-react'
import { BrandLink } from '@/components/landing/site'

export type AdminNavItem = 'bookings' | 'accounts' | 'confirmations' | 'pricing' | 'audit-logs'

const navigation: { id: AdminNavItem; label: string; href: string; Icon: typeof CalendarDays }[] = [
  { id: 'bookings', label: 'Bookings', href: '/admin', Icon: CalendarDays },
  { id: 'accounts', label: 'Accounts', href: '/admin/accounts', Icon: Users },
  { id: 'confirmations', label: 'Confirmations', href: '/admin/confirmations', Icon: ShieldCheck },
  { id: 'pricing', label: 'Pricing', href: '/admin/pricing', Icon: Tag },
  { id: 'audit-logs', label: 'Audit logs', href: '/admin/audit-logs', Icon: ScrollText },
]

export function AdminShell({
  activeNav,
  subtitle,
  statusLabel = 'LIVE',
  onSignOut,
  children,
}: {
  activeNav: AdminNavItem
  subtitle: string
  statusLabel?: string
  onSignOut: () => void
  children: ReactNode
}) {
  const renderLinks = () => navigation.map(({ id, label, href, Icon }) => (
    <Link href={href} key={id} className={activeNav === id ? 'active' : undefined} aria-current={activeNav === id ? 'page' : undefined}>
      <Icon aria-hidden="true" />
      <span>{label}</span>
    </Link>
  ))

  return (
    <main className="admin-page">
      <aside className="admin-sidebar">
        <BrandLink admin />
        <nav className="admin-sidebar-nav" aria-label="Admin navigation">{renderLinks()}</nav>
        <div className="admin-sidebar-foot"><span><i /> Staff portal</span><small>RALLY 7 · Castillejos</small></div>
      </aside>
      <section className="admin-workspace">
        <header className="admin-workspace-header">
          <div><span>Staff portal</span><small>{subtitle}</small></div>
          <div className="admin-topbar-actions">
            <span className="admin-live"><i /> {statusLabel}</span>
            <button type="button" className="admin-logout" onClick={onSignOut}><LogOut aria-hidden="true" /><span>Sign out</span></button>
          </div>
        </header>
        {children}
      </section>
      <nav className="admin-mobile-nav" aria-label="Admin navigation">
        {renderLinks()}
        <button type="button" onClick={onSignOut}><LogOut aria-hidden="true" /><span>Sign out</span></button>
      </nav>
    </main>
  )
}