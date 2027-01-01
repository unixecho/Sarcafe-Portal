import Link from 'next/link'
import { ChevronLeft, Settings, UserRound } from 'lucide-react'
import InstallAppButton from '@/components/app/InstallAppButton'
import ShiftStatusCard from '@/components/staff/ShiftStatusCard'
import { ChecklistsCard, FeedbackCard, ShortagesCard } from '@/components/stock/HomeCards'
import WorkshopCard from '@/components/workshop/WorkshopCard'
import { getStaffFeatures } from '@/lib/features/server'
import { loadShiftStatus } from '@/lib/staff/shift-status'
import { createServiceRoleClient } from '@/lib/supabase/server'
import type { StaffIdentity } from '@/lib/staff/session'

// The dashboard of a SIX-DIGIT-CODE sign-in (owner, 2026-10-17): the QR code on the cart opens /crew, the person types their
// number and code, and lands here to do the shift's checklists, nothing else. So the page is the shift card and one row to put
// the page on the phone's Home Screen (that shortcut matters only here: the app sign-in already lives on the Home Screen).
// The schedule is not available on a code session: the card still points at it, and the tap goes to the sign-in that
// needs the app installed (/login?next=/staff/schedule). Since 2027-01-01 the first thing here is reporting what ran out, and the
// workshop, the profile, the settings and a note to the owners are open on a code too; the shift card shows only while the schedule is on.
export const CODE_SCHEDULE_HREF = '/login?next=/staff/schedule'

export default async function CodeDashboardView({ me }: { me: StaffIdentity }) {
  const features = await getStaffFeatures()
  const shiftStatus = features.schedule ? await loadShiftStatus(createServiceRoleClient(), me.id) : null
  const name = me.first_name || me.display_name || 'צוות Sarcafe'
  const date = new Intl.DateTimeFormat('he-IL', { timeZone: 'Asia/Jerusalem', weekday: 'long', day: 'numeric', month: 'long' }).format(new Date())
  return (
    <>
      <div className="app-welcome"><div><h2>שלום, <span className="app-welcome__name">{name}</span></h2><p>{date}</p></div></div>
      <div className="stk-home">
        <ShortagesCard me={me} />
        {shiftStatus && <ShiftStatusCard status={shiftStatus} scheduleHref={CODE_SCHEDULE_HREF} developer={false} codeMode checklists={features.checklists} />}
        {!features.schedule && features.checklists && <ChecklistsCard />}
        <WorkshopCard />
        <FeedbackCard />
      </div>
      <div className="app-group app-account">
        <Link href="/staff/profile" className="app-row app-row--quiet"><span className="app-row__icon"><UserRound size={22} aria-hidden="true" /></span><span className="app-row__copy"><strong>הפרופיל שלי</strong><small>פרטי חשבון וקוד כניסה</small></span><ChevronLeft size={18} className="app-row__chevron" aria-hidden="true" /></Link>
        <Link href="/staff/settings" className="app-row app-row--quiet"><span className="app-row__icon"><Settings size={22} aria-hidden="true" /></span><span className="app-row__copy"><strong>הגדרות</strong><small>מראה, פרטיות והתנתקות</small></span><ChevronLeft size={18} className="app-row__chevron" aria-hidden="true" /></Link>
        <InstallAppButton />
      </div>
    </>
  )
}
