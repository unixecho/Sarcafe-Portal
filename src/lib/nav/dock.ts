import { isOp, type AccessRow } from '@/lib/staff/access'
import { isDeveloper } from '@/lib/checklists/developer'
import type { StaffFeatures } from '@/lib/features/rules'

// Which bottom dock a person gets, and on which pages (owner, 2026-11-05: "the bottom nav bar is constant"). The dock lives in the
// /owner and /staff LAYOUTS, so it stays mounted while the person moves between its tabs; it shows on the tab roots only (a task
// opened from a tab, a checklist being filled, an editor, has the screen to itself, as on a phone).
//
// Pure, so the QA unit stage checks it against the access rules: a tab must never point a person at a page they cannot open.

export type DockKind = 'manager' | 'employee'
/** The tabs a bar can show; what each one is called, its icon and its address are in components/glass/GlassDock.tsx. */
export type DockTab = 'home' | 'schedule' | 'staff' | 'checklists' | 'shortages' | 'feedback' | 'workshop' | 'profile' | 'more'
export type DockPlan = { kind: DockKind; home: string; roots: string[]; tabs: DockTab[] }
type Person = Pick<AccessRow, 'role' | 'badge'> & { email?: string | null; via?: string; quick?: boolean }

const ROOT: Record<DockKind, Partial<Record<DockTab, string>>> = {
  manager: { home: '^/owner/dashboard$', schedule: '^/owner/schedule$', staff: '^/owner/staff$', checklists: '^/owner/checklists$', shortages: '^/owner/shortages$', feedback: '^/owner/staff-feedback$' },
  employee: { home: '^/staff$', schedule: '^/staff/schedule$', checklists: '^/staff/checklists$', shortages: '^/staff/shortages$', workshop: '^/staff/workshop$', feedback: '^/staff/feedback$', profile: '^/staff/profile$' },
}
// Pages that keep the bar although they are not one of its tabs: the second dashboard (the kiosk's, its switch leads back), and the
// shortages and the team inbox, which are a tab only while there is room for them.
const ALSO: Record<DockKind, string[]> = {
  manager: ['^/owner/kiosk/control$', '^/owner/shortages$', '^/owner/staff-feedback$'],
  employee: ['^/staff/shortages$', '^/staff/feedback$', '^/staff/settings$'],
}
const DEV_ROOTS = ['^/staff/dev$', '^/staff/dev/qa$']

/** At most five tabs. `features` is what the EMPLOYEES see (the owner's switches): with both parts on the bar is exactly what it
 *  was; a part that is off gives its place to the shortages, the workshop and the feedback. An owner's bar follows the switches too:
 *  a part nobody uses is not worth a tab (it stays one tap away in the tool lists). */
export function dockTabs(kind: DockKind, features: StaffFeatures): DockTab[] {
  const { schedule, checklists } = features
  if (kind === 'manager') {
    if (schedule && checklists) return ['home', 'schedule', 'staff', 'checklists', 'more']
    if (schedule) return ['home', 'shortages', 'schedule', 'staff', 'more']
    if (checklists) return ['home', 'shortages', 'staff', 'checklists', 'more']
    return ['home', 'shortages', 'staff', 'feedback', 'more']
  }
  if (schedule && checklists) return ['home', 'schedule', 'checklists', 'profile', 'more']
  if (schedule) return ['home', 'schedule', 'shortages', 'profile', 'more']
  if (checklists) return ['home', 'checklists', 'shortages', 'profile', 'more']
  return ['home', 'shortages', 'workshop', 'feedback', 'profile']
}

const planOf = (kind: DockKind, home: string, features: StaffFeatures, own: string[] = []): DockPlan => {
  const tabs = dockTabs(kind, features)
  const roots = tabs.flatMap((tab) => (tab === 'home' && own.length ? own : ROOT[kind][tab] ? [ROOT[kind][tab]!] : []))
  // the developer's own pages come first; an owner-developer also keeps the bar on the owner's dashboard
  const extra = own.length && kind === 'manager' ? [ROOT.manager.home!] : []
  return { kind, home, tabs, roots: [...new Set([...roots, ...extra, ...ALSO[kind]])] }
}

/** `area`: the layout asking (/owner or /staff). Null: no dock (signed out, a six-digit-code sign-in, or not this person's area). */
export function dockPlanFor(me: Person | null | undefined, area: 'owner' | 'staff', features: StaffFeatures): DockPlan | null {
  if (!me) return null
  const fullLogin = me.via === 'google' && !me.quick
  if (!fullLogin) return null
  const developer = isDeveloper(me)
  const owner = isOp(me)
  // the developer's home is their own dashboard; an owner-developer gets the manager tabs, otherwise the employee ones
  if (developer) return planOf(owner ? 'manager' : 'employee', '/staff/dev', features, DEV_ROOTS)
  if (area === 'owner') return owner ? planOf('manager', '/owner/dashboard', features) : null
  // an owner on a /staff page is visiting (their tabs are the /owner ones): no employee dock for them
  return owner ? null : planOf('employee', '/staff', features)
}

export const onDockRoot = (plan: DockPlan | null, pathname: string) => !!plan && plan.roots.some((re) => new RegExp(re).test(pathname))
