import type { DockPlan } from '@/lib/nav/dock'

// Pure rules for the opening-screen tour (components/staff/StaffWarmup.tsx), so the QA unit stage can check them.

/** Most time one tab may take before the tour moves on. */
export const WARM_ROUTE_MS = 4000
/** Most time the whole tour may take. Below INTRO_MAX_MS (15 s), so the opening screen's own cap is never what ends it. */
export const WARM_TOTAL_MS = 10000
/** Pause after a tab is ready, so its page transition and first paint finish before the next one. */
export const WARM_SETTLE_MS = 150
/** Most time the tour waits for the staff layout to say which tabs the person has. */
export const WARM_PLAN_WAIT_MS = 8000
/** Where the staff layout leaves the tab roots for the tour (a window property). */
export const WARM_PLAN_KEY = '__sarcafeWarmRoots'

/** The paths to visit: every tab root of the person's bar (the roots are anchored regexes such as `^/staff/schedule$`), except the
 *  page the app opened on, which is already loaded. No bar (a six-digit-code sign-in): nothing to visit. */
export function warmTargets(plan: DockPlan | null | undefined, current: string): string[] {
  return plan ? warmTargetsFromRoots(plan.roots, current) : []
}

/** The same from the plan's anchored regexes alone (what the staff layout hands the browser). */
export function warmTargetsFromRoots(roots: readonly string[], current: string): string[] {
  const paths: string[] = []
  for (const root of roots) {
    const match = /^\^(\/[A-Za-z0-9/_-]*)\$$/.exec(root)
    const path = match?.[1]
    if (!path) continue
    if (path !== current && !paths.includes(path)) paths.push(path)
  }
  return paths
}
