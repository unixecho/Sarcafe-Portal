import { redirect } from 'next/navigation'
import GlassDashboardShell from '@/components/glass/GlassDashboardShell'
import CatalogManager from '@/components/stock/CatalogManager'
import PageHead from '@/components/stock/PageHead'
import { isDeveloper } from '@/lib/checklists/developer'
import { resolveStaffIdentity } from '@/lib/staff/session'
import { canManageStock } from '@/lib/stock/access'
import { isFullLogin, loadCatalog } from '@/lib/stock/server'
import { createServiceRoleClient } from '@/lib/supabase/server'

export const dynamic = 'force-dynamic'

export default async function StockCatalogPage() {
  const me = await resolveStaffIdentity()
  if (!me || !isFullLogin(me)) redirect('/login?next=/owner/shortages/catalog')
  if (!canManageStock(me)) redirect('/no-access')
  const catalog = await loadCatalog(createServiceRoleClient())
  return (
    <GlassDashboardShell title="Sarcafe ניהול" account={{ developer: isDeveloper(me), manager: true }}>
      <PageHead title="רשימת הפריטים" sub="מה שהעובדים יכולים לדווח עליו, בכל הסניפים" back={{ href: '/owner/shortages', label: 'חזרה לחוסרים' }} />
      <CatalogManager initial={catalog} />
    </GlassDashboardShell>
  )
}
