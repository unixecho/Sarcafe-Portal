import type { Metadata } from 'next'
import StaffInstallIntro from '@/components/staff/StaffInstallIntro'
import ThemedApp from '@/components/app/ThemedApp'
import { resolveStaffIdentity } from '@/lib/staff/session'
import DockHost from '@/components/glass/DockHost'
import RouterFreshness from '@/components/app/RouterFreshness'
import { dockPlanFor } from '@/lib/nav/dock'
import { FeaturesProvider } from '@/components/app/FeaturesContext'
import { getStaffFeatures } from '@/lib/features/server'
import { canManageStock, canReadStaffFeedback } from '@/lib/stock/access'
import { GeistSans } from 'geist/font/sans'

export const metadata: Metadata = {
  title: 'Sarcafe ניהול',
  manifest: '/staff-manifest.json',
  appleWebApp: { capable: true, title: 'Sarcafe צוות', statusBarStyle: 'black-translucent' },
}

// The owner and manager pages wear the same look the person chose for the staff app (src/lib/staff/theme.ts): one choice, the whole panel.
// The bottom dock lives HERE (not in the pages) so it stays mounted between its tabs; lib/nav/dock.ts decides who gets it and where.
export default async function OwnerLayout({ children }: { children: React.ReactNode }) {
  const [me, features] = await Promise.all([resolveStaffIdentity().catch(() => null), getStaffFeatures()])
  return (
    <ThemedApp staffId={me?.id} className={GeistSans.variable}>
      <FeaturesProvider features={features} manages={canManageStock(me)} inbox={canReadStaffFeedback(me)}>
        <StaffInstallIntro />{children}<DockHost plan={dockPlanFor(me, 'owner', features)} /><RouterFreshness />
      </FeaturesProvider>
    </ThemedApp>
  )
}
