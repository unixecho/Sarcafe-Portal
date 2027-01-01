import { redirect } from 'next/navigation'
import GlassDashboardShell from '@/components/glass/GlassDashboardShell'
import FeedbackForm from '@/components/staff-feedback/FeedbackForm'
import PageHead from '@/components/stock/PageHead'
import { isDeveloper } from '@/lib/checklists/developer'
import { myFeedback } from '@/lib/staff-feedback/server'
import { hasAnyMenuEditAccess } from '@/lib/staff/access'
import { resolveStaffIdentity } from '@/lib/staff/session'
import { createServiceRoleClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

export default async function StaffFeedbackPage() {
  const me = await resolveStaffIdentity()
  if (!me) redirect('/login?next=/staff/feedback&quick=1')
  const items = await myFeedback(createServiceRoleClient(), me.id)
  return (
    <GlassDashboardShell title="Sarcafe צוות" account={{ developer: isDeveloper(me), manager: hasAnyMenuEditAccess(me) }}>
      <PageHead title="בקשה או משוב" sub="כותבים ישירות להנהלה" back={{ href: '/staff', label: 'חזרה למסך הבית' }} />
      <FeedbackForm initial={items} />
    </GlassDashboardShell>
  )
}
