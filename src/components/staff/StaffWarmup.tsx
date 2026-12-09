'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import { warmTargets, WARM_ROUTE_MS, WARM_TOTAL_MS, WARM_SETTLE_MS } from '@/lib/nav/warmup'
import type { DockPlan } from '@/lib/nav/dock'

// "The whole app loads behind the opening screen" (owner, 2026-12-09). While the staff app's opening screen (StaffAppIntro) is
// playing, this visits every tab of the person's bottom bar once, out of sight, so each tab's page is already in the router's cache
// (next.config staleTimes) with its streamed fields and its client-side loaders finished. It then returns to the page the app was
// opened on and lets go of the opening screen: the screen ends only when no `[data-staff-loading]` is left in the page, and this
// component keeps one there (marked `data-warmup`, so it never counts itself) until the tour is over.
//
// Rules it keeps:
//  - Only while the opening screen is live (`.sai[data-live]`): a plain browser tab, a launch that already played, or a tap on
//    "דלגו" never starts or continues a tour (the person would see pages flicker). A skip mid-tour goes straight back.
//  - Navigation only (router.replace: no history entries, no writes). Pages are asked for exactly as a tap on the tab would.
//  - Time-boxed: WARM_ROUTE_MS per tab, WARM_TOTAL_MS overall (below the opening screen's own INTRO_MAX_MS). A slow or failing tab
//    never holds the app: the screen ends anyway and that tab simply loads when opened, as before.

const introLive = () => !!document.querySelector('.sai[data-live]:not([data-out])')
// A route is ready when nothing in it is still loading: no layout fallback, no page skeleton (aria-busy), no .sk block.
const routeReady = (path: string) =>
  window.location.pathname === path && !document.querySelector('[data-staff-loading]:not([data-warmup]), [aria-busy="true"], .sk')
const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms))

async function until(test: () => boolean, ms: number) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (test()) return true
    await sleep(80)
  }
  return test()
}

export default function StaffWarmup({ plan }: { plan: DockPlan | null }) {
  const router = useRouter()
  // Rendered in the server's HTML so the opening screen never sees a gap between "layout loaded" and "tour started".
  const [busy, setBusy] = useState(true)

  useEffect(() => {
    let cancelled = false
    const origin = window.location.pathname + window.location.search
    const targets = warmTargets(plan, window.location.pathname)
    // Not in the opening screen, or nothing to visit: let go at once.
    if (!introLive() || targets.length === 0) { setBusy(false); return }

    ;(async () => {
      const started = Date.now()
      let moved = false
      for (const path of targets) {
        if (cancelled || !introLive() || Date.now() - started > WARM_TOTAL_MS) break
        moved = true
        router.replace(path)
        await until(() => routeReady(path), Math.min(WARM_ROUTE_MS, WARM_TOTAL_MS - (Date.now() - started)))
        await sleep(WARM_SETTLE_MS)
      }
      if (moved) {
        router.replace(origin)
        await until(() => routeReady(window.location.pathname), WARM_ROUTE_MS)
      }
      if (!cancelled) setBusy(false)
    })().catch(() => { if (!cancelled) setBusy(false) })

    return () => { cancelled = true }
    // Once per document: the layout survives client navigation, so a later route change never starts another tour.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return busy ? <div data-staff-loading="" data-warmup="" style={{ display: 'contents' }} /> : null
}
