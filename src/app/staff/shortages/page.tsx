import { redirect } from 'next/navigation'
import GlassDashboardShell from '@/components/glass/GlassDashboardShell'
import PageHead from '@/components/stock/PageHead'
import ShortageGuide from '@/components/stock/ShortageGuide'
import ShortageReporter from '@/components/stock/ShortageReporter'
import { isDeveloper } from '@/lib/checklists/developer'
import { hasAnyMenuEditAccess, isOp } from '@/lib/staff/access'
import { resolveStaffIdentity } from '@/lib/staff/session'
import { loadCatalog, loadOpenReports, stockBranches } from '@/lib/stock/server'
import { createServiceRoleClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

// Reporting what ran out (docs/SARCAFE_SHORTAGES.md). Everyone on the team, a six-digit-code sign-in included.
export default async function StaffShortagesPage() {
  const me = await resolveStaffIdentity()
  if (!me) redirect('/login?next=/staff/shortages&quick=1')
  const service = createServiceRoleClient()
  const branches = await stockBranches(me, 'report')
  const [catalog, open] = await Promise.all([loadCatalog(service), loadOpenReports(service, branches.map((b) => b.id), me.id)])
  const fixed = !isOp(me) && me.branch_id ? branches.find((b) => b.id === me.branch_id) ?? null : null
  return (
    <GlassDashboardShell title="Sarcafe צוות" account={{ developer: isDeveloper(me), manager: hasAnyMenuEditAccess(me) }} branchSlug={fixed?.slug ?? null}>
      <PageHead title="דיווח על חוסרים" sub={fixed ? `מה נגמר או עומד להיגמר ב${fixed.name}?` : 'מה נגמר או עומד להיגמר?'} back={{ href: '/staff', label: 'חזרה למסך הבית' }} />
      <ShortageGuide staffId={me.id} branchNames={fixed ? [] : branches.map((b) => b.name)} sendTo={(fixed ?? branches[0])?.name ?? ''} />
      <ShortageReporter catalog={catalog} branches={branches} initialOpen={open} fixedBranch={fixed?.slug ?? null} />
    </GlassDashboardShell>
  )
}
