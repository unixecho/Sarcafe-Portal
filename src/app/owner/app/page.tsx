import { redirect } from 'next/navigation'
import AppParts from '@/components/app-parts/AppParts'
import GlassDashboardShell from '@/components/glass/GlassDashboardShell'
import PageHead from '@/components/stock/PageHead'
import { isDeveloper } from '@/lib/checklists/developer'
import { getStaffFeatures } from '@/lib/features/server'
import { isOp } from '@/lib/staff/access'
import { resolveStaffIdentity } from '@/lib/staff/session'
import { isFullLogin } from '@/lib/stock/server'

export const dynamic = 'force-dynamic'

// The owner's switches: which parts of the staff app employees see (lib/features/rules.ts).
export default async function OwnerAppPage() {
  const me = await resolveStaffIdentity()
  if (!me || !isFullLogin(me)) redirect('/login?next=/owner/app')
  if (!isOp(me)) redirect('/no-access')
  return (
    <GlassDashboardShell title="Sarcafe ניהול" account={{ developer: isDeveloper(me), manager: true }}>
      <PageHead title="מה העובדים רואים" sub="הפעלה וכיבוי של חלקים באפליקציית הצוות" back={{ href: '/staff', label: 'חזרה למסך הבית' }} />
      <AppParts initial={await getStaffFeatures()} />
    </GlassDashboardShell>
  )
}
