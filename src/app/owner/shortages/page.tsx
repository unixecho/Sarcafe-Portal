import { redirect } from 'next/navigation'
import GlassDashboardShell from '@/components/glass/GlassDashboardShell'
import PageHead from '@/components/stock/PageHead'
import ShortageTracker from '@/components/stock/ShortageTracker'
import { isDeveloper } from '@/lib/checklists/developer'
import { resolveStaffIdentity } from '@/lib/staff/session'
import { canManageStock } from '@/lib/stock/access'
import { isFullLogin, loadOpenReports, stockBranches } from '@/lib/stock/server'
import { createServiceRoleClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

// What the branches are missing (docs/SARCAFE_SHORTAGES.md): the owner and the developer see every branch, a general manager theirs.
export default async function OwnerShortagesPage({ searchParams }: { searchParams: Promise<{ branch?: string | string[] }> }) {
  const me = await resolveStaffIdentity()
  if (!me || !isFullLogin(me)) redirect('/login?next=/owner/shortages')
  if (!canManageStock(me)) redirect('/no-access')
  const branches = await stockBranches(me, 'track')
  const open = await loadOpenReports(createServiceRoleClient(), branches.map((b) => b.id), me.id)
  const wanted = (await searchParams).branch
  return (
    <GlassDashboardShell title="Sarcafe ניהול" account={{ developer: isDeveloper(me), manager: true }}>
      <PageHead title="חוסרים בסניפים" sub="מה שהעובדים דיווחו שנגמר או עומד להיגמר" back={{ href: '/staff', label: 'חזרה למסך הבית' }} />
      <ShortageTracker branches={branches} initialOpen={open} initialBranch={branches.find((b) => b.slug === wanted)?.slug ?? null} />
    </GlassDashboardShell>
  )
}
