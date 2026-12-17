import type { Metadata } from 'next'
import AppMotion from '@/components/app/AppMotion'
import ThemeScope from '@/components/staff/ThemeScope'
import GlassPage from '@/components/glass/GlassPage'
import MotionLayer from '@/components/app/MotionLayer'
import { STAFF_THEMES } from '@/lib/staff/theme'
import '@/components/shifts/schedule.css'
import '@/components/app/staff-themes.css'
import MotionLab from './MotionLab'

// TEMPORARY test bench for the motion pass (2026-12-17). Public, no data, no sign-in: it mounts the REAL components (Switch, HoldButton /
// ConfirmSheet, ProgressButton, Seg, MotionLayer, the finder's CSS) so the nine interactions can be felt on a phone from a preview link
// before they go live. Removed before the change reaches main. ?look=neon|glass|pass|crema|latte switches the look.
export const metadata: Metadata = { title: 'Motion lab', robots: { index: false, follow: false } }

export default async function Page({ searchParams }: { searchParams: Promise<{ look?: string }> }) {
  const { look } = await searchParams
  const theme = (STAFF_THEMES as readonly string[]).includes(look ?? '') ? (look as string) : 'neon'
  return (
    <AppMotion theme={theme}>
      <ThemeScope theme={theme} />
      <GlassPage branchSlug="givat-haviva">
        <MotionLab theme={theme} looks={[...STAFF_THEMES]} />
      </GlassPage>
      <MotionLayer />
    </AppMotion>
  )
}
