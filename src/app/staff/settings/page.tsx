import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ChevronLeft, ShieldCheck, UserRound } from 'lucide-react'
import InstallAppButton from '@/components/app/InstallAppButton'
import GlassDashboardShell from '@/components/glass/GlassDashboardShell'
import SignOutButton from '@/components/SignOutButton'
import StaffPushCard from '@/components/staff/StaffPushCard'
import ThemeRow from '@/components/staff/ThemeRow'
import PageHead from '@/components/stock/PageHead'
import { isDeveloper } from '@/lib/checklists/developer'
import { hasAnyMenuEditAccess } from '@/lib/staff/access'
import { resolveStaffIdentity } from '@/lib/staff/session'
import { loadStaffTheme } from '@/lib/staff/theme-server'
import '@/components/app/app.css'

export const dynamic = 'force-dynamic'

// The app's settings in one place: how it looks, alerts on the phone, the Home Screen, the account, privacy, signing out.
export default async function StaffSettingsPage() {
  const me = await resolveStaffIdentity()
  if (!me) redirect('/login?next=/staff/settings&quick=1')
  const look = await loadStaffTheme(me.id)
  const google = me.via === 'google' && !me.quick
  return (
    <GlassDashboardShell title="Sarcafe צוות" account={{ developer: isDeveloper(me), manager: hasAnyMenuEditAccess(me) }}>
      <PageHead title="הגדרות" back={{ href: '/staff', label: 'חזרה למסך הבית' }} />
      {google && <StaffPushCard />}
      <div className="app-group app-account">
        <ThemeRow theme={look.theme} chosen={look.chosen} />
        <InstallAppButton />
        <Link href="/staff/profile" className="app-row app-row--quiet"><span className="app-row__icon"><UserRound size={22} aria-hidden="true" /></span><span className="app-row__copy"><strong>הפרופיל שלי</strong><small>פרטי חשבון, קוד כניסה ותלושים</small></span><ChevronLeft size={18} className="app-row__chevron" aria-hidden="true" /></Link>
        <Link href="/privacy" className="app-row app-row--quiet"><span className="app-row__icon"><ShieldCheck size={22} aria-hidden="true" /></span><span className="app-row__copy"><strong>פרטיות</strong><small>איזה מידע נשמר ולמה</small></span><ChevronLeft size={18} className="app-row__chevron" aria-hidden="true" /></Link>
      </div>
      <div className="gl-surf stk-out"><SignOutButton label="התנתקות מהמכשיר הזה" /></div>
    </GlassDashboardShell>
  )
}
