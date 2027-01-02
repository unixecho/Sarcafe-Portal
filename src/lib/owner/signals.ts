import { getStaffFeatures } from '@/lib/features/server'
import { countNewFeedback } from '@/lib/staff-feedback/server'
import { readDashboardStats } from '@/lib/owner/dashboard-stats'
import { createServiceRoleClient } from '@/lib/supabase/server'

export type Signal = {
  id: string
  rank: number // >=80 critical, 40-79 warning, <40 info
  icon: string
  title: string
  detail?: string
  href?: string
  /** True when `detail` can run long (a customer's own written message,
   *  not a fixed-shape line the app itself composed) — DashboardLive
   *  renders these collapsed-by-default with a toggle instead of the
   *  plain always-visible detail line the other signals use. */
  expandable?: boolean
}

/**
 * Returns only the signals currently true, sorted by rank. Entirely absent
 * from the dashboard when nothing is true — mirrors AyekaBar's design
 * principle: a quiet night should render nothing, not a stack of
 * "everything's fine" checkmarks nobody needs to read.
 *
 * Deliberately small right now — Phase 2/3 (orders/kitchen/inventory) adds
 * real operational signals (stuck orders, low inventory, notification
 * failures). This is not the place to invent placeholder signals for
 * systems that don't exist yet.
 */
export async function readDashboardSignals(branchId: string): Promise<Signal[]> {
  const signals: Signal[] = []

  try {
    signals.push(...(await readHiddenBranches()))
  } catch {
    // Drops only this signal (e.g. before branches.public_listed exists).
  }

  try {
    const stats = await readDashboardStats(branchId)

    if (stats.hasUnpublishedChanges.known && stats.hasUnpublishedChanges.value === true) {
      signals.push({
        id: 'menu-unpublished',
        rank: 50,
        icon: '📝',
        title: 'יש שינויים בתפריט שלא פורסמו',
        detail: 'לקוחות עדיין רואים את הגרסה הקודמת.',
        href: '/owner/editor',
      })
    }

    if (stats.outOfStockCount.known && (stats.outOfStockCount.value as number) > 0) {
      signals.push({
        id: 'menu-out-of-stock',
        rank: 60,
        icon: '📦',
        title: `${stats.outOfStockCount.value} פריטים אזלו מהמלאי`,
        href: '/owner/editor',
      })
    }
  } catch {
    // A broken read here drops the signal, never the whole dashboard.
  }

  try {
    // Requests are only useful if someone sees them: employees asking to join a shift, and swaps both
    // employees already agreed to, both wait on the manager until decided (and the schedule does not
    // change until then). Above feedback — a person is waiting — below the menu/stock rows.
    const waiting = (await getStaffFeatures()).schedule ? await readScheduleRequests(branchId) : 0
    if (waiting > 0) {
      signals.push({
        id: 'schedule-requests',
        rank: 45,
        icon: '🗓️',
        title: waiting === 1 ? 'בקשה אחת בלוח המשמרות מחכה לאישור שלך' : `${waiting} בקשות בלוח המשמרות מחכות לאישור שלך`,
        detail: 'עובדים ביקשו להצטרף למשמרת, להחליף משמרת או לקבל יום חופש. עד שתחליטו — הלוח לא משתנה.',
        href: '/owner/schedule',
      })
    }
  } catch {
    // Drops only this signal (e.g. before the scheduling migration is applied).
  }

  try {
    // What the team wrote to management (every branch: it is read by the owners and the developer, docs/SARCAFE_SHORTAGES.md).
    const fromTeam = (await countNewFeedback(createServiceRoleClient())) ?? 0
    if (fromTeam > 0) {
      signals.push({
        id: 'staff-feedback-new',
        rank: 40,
        icon: '🙋',
        title: fromTeam === 1 ? 'פנייה חדשה אחת מהצוות' : `${fromTeam} פניות חדשות מהצוות`,
        detail: 'בקשה, משוב או תקלה שעובד/ת שלח/ה להנהלה.',
        href: '/owner/staff-feedback',
      })
    }
  } catch {
    // Same: a broken read drops only this signal.
  }

  try {
    const feedback = await readNewFeedback(branchId)
    if (feedback.count > 0) {
      // Bottom of the stack, same reasoning Ayeka's own feedback signal
      // documents: every other row describes something happening on the
      // floor right now, and a message that will still be there tomorrow
      // must not be allowed to look urgent.
      signals.push({
        id: 'feedback-new',
        rank: 15,
        icon: '💬',
        title: feedback.count === 1 ? 'הודעת משוב חדשה אחת' : `${feedback.count} הודעות משוב חדשות`,
        // The most recent message itself, not just the count — a customer's
        // own written text, so it can run long; DashboardLive collapses it
        // behind a toggle (expandable: true) rather than showing it in full
        // unconditionally the way the other signals' short, app-composed
        // detail lines do.
        detail: feedback.latestMessage ?? undefined,
        expandable: true,
        href: '/owner/feedback',
      })
    }
  } catch {
    // Same posture as every other read here — drop only this signal.
  }

  return signals.sort((a, b) => b.rank - a.rank)
}

/**
 * A reminder that stays until it is done (owner, 2027-01-02): a branch the staff already work in, but customers cannot see yet. Shown
 * whichever branch is chosen at the top, because nobody would choose the one that is missing. First "prepare its menu"; once a menu
 * with items is published, "show it to customers". It goes away by itself when the branch is listed.
 */
async function readHiddenBranches(): Promise<Signal[]> {
  const service = createServiceRoleClient()
  const { data: hidden, error } = await service.from('branches').select('id, slug, name').eq('active', true).eq('public_listed', false).neq('kind', 'event')
  if (error) throw error
  if (!hidden?.length) return []
  const { data: menus, error: menusError } = await service.from('menus').select('branch_id, published').in('branch_id', hidden.map((b) => b.id as string))
  if (menusError) throw menusError
  const ready = new Set((menus ?? []).filter((m) => ((m.published as { categories?: { items?: unknown[] }[] } | null)?.categories ?? []).some((c) => (c.items ?? []).length > 0)).map((m) => m.branch_id as string))
  return hidden.map((b) => {
    const name = (b.name as { he?: string } | null)?.he || (b.slug as string)
    return ready.has(b.id as string)
      ? { id: `branch-hidden:${b.slug}`, rank: 70, icon: '🚩', title: `התפריט של ${name} מוכן. להציג ללקוחות?`, detail: 'הלקוחות עדיין לא רואים את הסניף. מפעילים ״הסניף מוצג ללקוחות״ בניהול הסניף.', href: `/owner/branches/${b.slug}` }
      : { id: `branch-hidden:${b.slug}`, rank: 70, icon: '🚩', title: `תזכורת: להכין תפריט ל${name}`, detail: 'הסניף מוסתר מהלקוחות עד שיהיה לו תפריט. לחצו כדי להוסיף פריטים ולפרסם.', href: `/owner/editor?branch=${b.slug}` }
  })
}

async function readNewFeedback(branchId: string): Promise<{ count: number; latestMessage: string | null }> {
  const service = createServiceRoleClient()
  const { data: branch } = await service.from('branches').select('slug').eq('id', branchId).maybeSingle()
  if (!branch) return { count: 0, latestMessage: null }

  const [{ count }, { data: latest }] = await Promise.all([
    service.from('customer_feedback').select('id', { count: 'exact', head: true }).eq('branch_slug', branch.slug).eq('status', 'new'),
    service
      .from('customer_feedback')
      .select('message')
      .eq('branch_slug', branch.slug)
      .eq('status', 'new')
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle(),
  ])
  return { count: count ?? 0, latestMessage: latest?.message ?? null }
}

async function readScheduleRequests(branchId: string): Promise<number> {
  const service = createServiceRoleClient()
  const [{ count: requests, error: e1 }, { count: swaps, error: e2 }, { data: people, error: e3 }] = await Promise.all([
    service.from('shift_requests').select('id', { count: 'exact', head: true }).eq('branch_id', branchId).eq('status', 'pending'),
    service.from('shift_swaps').select('id', { count: 'exact', head: true }).eq('branch_id', branchId).eq('status', 'peer_accepted'),
    // Days off belong to the person, not the branch: the ones waiting for this branch's owner are its people's (and floaters').
    service.from('staff').select('id').eq('active', true).or(`branch_id.eq.${branchId},branch_id.is.null`),
  ])
  if (e1 || e2 || e3) throw new Error('schedule requests read failed')
  const ids = (people ?? []).map((row) => row.id as string)
  const { count: daysOff, error: e4 } = ids.length
    ? await service.from('staff_time_off').select('id', { count: 'exact', head: true }).eq('kind', 'day_off').eq('status', 'pending').gte('day', new Date().toISOString().slice(0, 10)).in('staff_id', ids)
    : { count: 0, error: null }
  if (e4) throw new Error('schedule requests read failed')
  return (requests ?? 0) + (swaps ?? 0) + (daysOff ?? 0)
}
