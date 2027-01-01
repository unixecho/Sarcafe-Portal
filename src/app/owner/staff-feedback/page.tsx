import { redirect } from 'next/navigation'
import GlassDashboardShell from '@/components/glass/GlassDashboardShell'
import FeedbackInbox from '@/components/staff-feedback/FeedbackInbox'
import PageHead from '@/components/stock/PageHead'
import { isDeveloper } from '@/lib/checklists/developer'
import { allFeedback } from '@/lib/staff-feedback/server'
import { resolveStaffIdentity } from '@/lib/staff/session'
import { canReadStaffFeedback } from '@/lib/stock/access'
import { isFullLogin } from '@/lib/stock/server'
import { createServiceRoleClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

// The team's requests and feedback: the owners and the developer only.
export default async function StaffFeedbackInboxPage() {
  const me = await resolveStaffIdentity()
  if (!me || !isFullLogin(me)) redirect('/login?next=/owner/staff-feedback')
  if (!canReadStaffFeedback(me)) redirect('/no-access')
  const items = await allFeedback(createServiceRoleClient())
  return (
    <GlassDashboardShell title="Sarcafe ניהול" account={{ developer: isDeveloper(me), manager: true }}>
      <PageHead title="פניות מהצוות" sub="בקשות, משובים ותקלות שהעובדים שלחו" back={{ href: '/staff', label: 'חזרה למסך הבית' }} />
      <FeedbackInbox initial={items} />
    </GlassDashboardShell>
  )
}
