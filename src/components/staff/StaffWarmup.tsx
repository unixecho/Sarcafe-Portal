'use client'

import { useEffect, useState } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { WARM_PLAN_KEY, WARM_PLAN_WAIT_MS, WARM_ROUTE_MS, WARM_TOTAL_MS, WARM_SETTLE_MS, warmTargetsFromRoots } from '@/lib/nav/warmup'

// "The whole app loads behind the opening screen" (owner, 2026-12-09). While the staff app's opening screen (StaffAppIntro) is
// playing, this visits every tab of the person's bottom bar once, out of sight, so each tab's page is already in the router's cache
// (next.config staleTimes) when the screen ends. It then returns to the page the app was opened on and lets go of the opening
// screen: the screen ends only when no `[data-staff-loading]` is left in the page, and this component keeps one there (marked
// `data-warmup`, so it never counts itself) until the tour is over.
//
// It lives in the ROOT layout, next to the opening screen, because the tabs of an owner or developer are in two layouts (/staff and
// /owner): a component inside the /staff layout would be removed the moment the tour entered /owner (found 2026-12-09: the screen
// ended there and the tour then dragged the app back to /staff, showing its skeleton after the intro). The staff layout tells it
// the person's tabs through <StaffWarmupPlan> (who is signed in is only known there).
//
// Rules it keeps:
//  - Only while the opening screen is live (`.sai[data-live]`): a plain browser tab, a launch that already played, or a tap on
//    "דלגו" never starts or continues a tour (the person would see pages flicker). A skip mid-tour goes straight back.
//  - Navigation only (router.replace: no history entries, no writes). Pages are asked for exactly as a tap on the tab would.
//  - Always ends on the page the app opened on, whatever happens, and never holds the app: WARM_ROUTE_MS per tab, WARM_TOTAL_MS
//    overall (below the opening screen's own INTRO_MAX_MS).

const introLive = () => !!document.querySelector('.sai[data-live]:not([data-out])')
const loading = () => !!document.querySelector('[data-staff-loading]:not([data-warmup]), [aria-busy="true"], .sk')
const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms))

async function until(test: () => boolean, ms: number) {
  const end = Date.now() + ms
  while (Date.now() < end) {
    if (test()) return true
    await sleep(80)
  }
  return test()
}

export default function StaffWarmup() {
  const router = useRouter()
  const pathname = usePathname() ?? ''
  // Rendered in the server's HTML on /staff pages only, so the opening screen never sees a gap between "layout loaded" and "tour".
  const armed = pathname === '/staff' || pathname.startsWith('/staff/')
  const [busy, setBusy] = useState(armed)

  useEffect(() => {
    let cancelled = false
    const origin = window.location.pathname + window.location.search
    const release = () => { if (!cancelled) setBusy(false) }
    if (!armed) { release(); return }

    ;(async () => {
      await sleep(120) // the opening screen decides in its own effect whether it plays
      if (!introLive()) return release()
      // the staff layout says which tabs this person has once it has loaded; a code sign-in has none
      const planned = await until(() => Array.isArray((window as unknown as Record<string, unknown>)[WARM_PLAN_KEY]), WARM_PLAN_WAIT_MS)
      const roots = planned ? ((window as unknown as Record<string, string[]>)[WARM_PLAN_KEY] ?? []) : []
      const targets = warmTargetsFromRoots(roots, window.location.pathname)
      if (targets.length === 0) return release()

      const started = Date.now()
      try {
        for (const path of targets) {
          const left = WARM_TOTAL_MS - (Date.now() - started)
          if (cancelled || !introLive() || left <= 0) break
          const before = window.location.pathname
          router.replace(path)
          // arrived (a tab that redirects elsewhere counts as arrived), then finished loading
          await until(() => window.location.pathname !== before, Math.min(1500, left))
          await sleep(WARM_SETTLE_MS)
          await until(() => !loading(), Math.min(WARM_ROUTE_MS, Math.max(0, WARM_TOTAL_MS - (Date.now() - started))))
        }
      } finally {
        if (window.location.pathname + window.location.search !== origin) {
          router.replace(origin)
          await sleep(WARM_SETTLE_MS)
          await until(() => !loading(), WARM_ROUTE_MS)
        }
        release()
      }
    })().catch(release)

    return () => { cancelled = true }
    // Once per document: the root layout survives client navigation, so a later route change never starts another tour.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  return busy ? <div data-staff-loading="" data-warmup="" style={{ display: 'contents' }} /> : null
}
