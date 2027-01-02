import 'server-only'

import { ApiError, Forbidden, NotFound } from '@/lib/http/errors'
import { getBranches } from '@/lib/branches/server'
import { createServiceRoleClient } from '@/lib/supabase/server'
import type { StaffIdentity } from '@/lib/staff/session'
import { canReportAt, canTrackBranch } from './access'
import { cleanText, summarizeLines, MAX_NAME, type StockCatalog, type StockLevel } from './search'
import type { OpenStatus, StockBranch, StockReport, TopMissing } from './types'

// Reading and writing the branches' shortages (docs/SARCAFE_SHORTAGES.md). Service role only: the callers decide who may ask.

type Service = ReturnType<typeof createServiceRoleClient>
type Row = {
  id: string; branch_id: string; item_id: string | null; item_name: string; category_name: string | null; level: StockLevel; note: string | null
  status: StockReport['status']; reported_by: string | null; reported_by_name: string | null; last_reported_by: string | null; last_reported_by_name: string | null
  times_reported: number; created_at: string; last_reported_at: string; ordered_at: string | null; closed_at: string | null
}
const COLUMNS = 'id, branch_id, item_id, item_name, category_name, level, note, status, reported_by, reported_by_name, last_reported_by, last_reported_by_name, times_reported, created_at, last_reported_at, ordered_at, closed_at'
const unavailable = () => new ApiError(503, 'unavailable', 'לא הצלחנו לטעון את החוסרים. נסו שוב בעוד רגע.')
const HISTORY_DAYS = 30

const toReport = (r: Row, viewer: string): StockReport => ({
  id: r.id, branchId: r.branch_id, itemId: r.item_id, name: r.item_name, category: r.category_name, level: r.level, note: r.note, status: r.status,
  by: r.reported_by_name ?? 'עובד/ת', lastBy: r.last_reported_by_name ?? r.reported_by_name ?? 'עובד/ת', times: r.times_reported,
  createdAt: r.created_at, lastAt: r.last_reported_at, orderedAt: r.ordered_at, closedAt: r.closed_at,
  mine: r.status === 'open' && r.reported_by === viewer && r.last_reported_by === viewer && r.times_reported === 1,
})

/** The coffee trucks (never an event's stall) this person may report for / follow. */
export async function stockBranches(me: StaffIdentity, use: 'report' | 'track'): Promise<StockBranch[]> {
  const may = use === 'report' ? canReportAt : canTrackBranch
  return (await getBranches()).filter((b) => may(me, b.id)).map((b) => ({ id: b.id, slug: b.slug, name: b.name.he }))
}
export async function stockBranchFor(me: StaffIdentity, slug: string, use: 'report' | 'track'): Promise<StockBranch> {
  const branch = (await stockBranches(me, use)).find((b) => b.slug === slug)
  if (!branch) throw Forbidden()
  return branch
}

export async function loadCatalog(service: Service): Promise<StockCatalog> {
  const [categories, items] = await Promise.all([
    service.from('stock_categories').select('id, parent_id, name, sort_order').eq('active', true).order('sort_order').limit(300),
    service.from('stock_items').select('id, category_id, parent_item_id, name, keywords, sort_order, popularity, report_count').eq('active', true).order('sort_order').limit(1000),
  ])
  if (categories.error || items.error) throw unavailable()
  return {
    categories: (categories.data ?? []).map((c) => ({ id: c.id as string, parentId: (c.parent_id as string | null) ?? null, name: c.name as string, order: c.sort_order as number })),
    items: (items.data ?? []).map((i) => ({ id: i.id as string, categoryId: i.category_id as string, parentItemId: (i.parent_item_id as string | null) ?? null, name: i.name as string, keywords: (i.keywords as string[] | null) ?? [], order: i.sort_order as number, popularity: i.popularity as number, reports: (i.report_count as number | null) ?? 0 })),
  }
}

/** What is waiting at these branches: what ran out first, then the newest. */
export async function loadOpenReports(service: Service, branchIds: string[], viewer: string): Promise<StockReport[]> {
  if (!branchIds.length) return []
  const { data, error } = await service.from('stock_reports').select(COLUMNS).in('branch_id', branchIds).in('status', ['open', 'ordered']).order('last_reported_at', { ascending: false }).limit(500)
  if (error) throw unavailable()
  const rank = (r: StockReport) => (r.status === 'ordered' ? 2 : r.level === 'out' ? 0 : 1)
  return ((data ?? []) as Row[]).map((r) => toReport(r, viewer)).sort((a, b) => rank(a) - rank(b) || Date.parse(b.lastAt) - Date.parse(a.lastAt))
}

/** How many are waiting for someone to act (not the ones already ordered), per branch id. Null when it could not be read. */
export async function countOpenReports(service: Service): Promise<Record<string, number> | null> {
  const { data, error } = await service.from('stock_reports').select('branch_id').eq('status', 'open').limit(1000)
  if (error) return null
  const counts: Record<string, number> = {}
  for (const row of (data ?? []) as { branch_id: string }[]) counts[row.branch_id] = (counts[row.branch_id] ?? 0) + 1
  return counts
}

/** One branch's waiting reports next to the whole business's, for the owner's dashboard. */
export async function readStockCount(service: Service, branchId: string): Promise<{ branch: number; total: number } | null> {
  const counts = await countOpenReports(service)
  return counts && { branch: counts[branchId] ?? 0, total: Object.values(counts).reduce((a, b) => a + b, 0) }
}

export async function loadHistory(service: Service, branchIds: string[], viewer: string): Promise<{ closed: StockReport[]; top: TopMissing[] }> {
  if (!branchIds.length) return { closed: [], top: [] }
  const since = new Date(Date.now() - HISTORY_DAYS * 86_400_000).toISOString()
  const { data, error } = await service.from('stock_reports').select(COLUMNS).in('branch_id', branchIds).gte('created_at', since).order('created_at', { ascending: false }).limit(1000)
  if (error) throw unavailable()
  const rows = (data ?? []) as Row[]
  const seen = new Map<string, { count: number; branches: Set<string> }>()
  for (const r of rows) {
    if (r.status === 'cancelled') continue
    const entry = seen.get(r.item_name) ?? { count: 0, branches: new Set<string>() }
    entry.count++
    entry.branches.add(r.branch_id)
    seen.set(r.item_name, entry)
  }
  return {
    closed: rows.filter((r) => r.status === 'resolved').sort((a, b) => Date.parse(b.closed_at ?? b.created_at) - Date.parse(a.closed_at ?? a.created_at)).slice(0, 80).map((r) => toReport(r, viewer)),
    top: [...seen].map(([name, e]) => ({ name, count: e.count, branches: e.branches.size })).sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'he')).slice(0, 8),
  }
}

export type ShortageNews = { id: string; name: string; level: StockLevel; times: number; again: boolean }
export type SubmitLine = { itemId: string | null; name?: string; level: StockLevel; note?: string }

/** Sends one list. `news` = what to alert about: every report (owner, 2027-01-01: "whenever something is reported as חסר"), an item that
 *  is already waiting included (`again`). Only the same person sending the same thing twice within ten minutes is not news: the
 *  database does not count that either (a double tap, a retry after a lost answer). */
export async function submitReports(service: Service, me: StaffIdentity, branch: StockBranch, lines: SubmitLine[]) {
  const before = await service.from('stock_reports').select('id, level, times_reported').eq('branch_id', branch.id).in('status', ['open', 'ordered'])
  const waiting = new Map(((before.data ?? []) as { id: string; level: StockLevel; times_reported: number }[]).map((r) => [r.id, r]))
  const { data, error } = await service.rpc('stock_report_submit', {
    p_branch_id: branch.id,
    p_staff_id: me.id,
    p_items: lines.map((l) => ({ item_id: l.itemId, name: cleanText(l.name ?? '', MAX_NAME), level: l.level, note: l.note ?? '' })),
  })
  if (error) {
    if (error.code === '42501') throw Forbidden()
    if (error.code === '22023') throw new ApiError(409, 'catalog_changed', 'הרשימה השתנתה בינתיים. רעננו את העמוד ונסו שוב.')
    throw new ApiError(503, 'unavailable', 'הדיווח לא נשלח. נסו שוב.')
  }
  const results = (Array.isArray(data) ? data : []) as { id: string; name: string; level: StockLevel; is_new: boolean; times: number }[]
  const news = new Map<string, ShortageNews>()
  for (const r of results) {
    const was = waiting.get(r.id)
    if (r.is_new || !was || r.times > was.times_reported || (was.level === 'low' && r.level === 'out')) news.set(r.id, { id: r.id, name: r.name, level: r.level, times: r.times, again: news.get(r.id)?.again ?? !r.is_new })
  }
  return { results, news: [...news.values()] }
}

/** The owners, the developer and the branch's general manager hear about every report, their own included
 *  (the owner reported from their own account and expected the alert). */
export async function notifyShortage(service: Service, me: StaffIdentity, branch: StockBranch, news: ShortageNews[]) {
  if (!news.length) return
  const { data, error } = await service.from('staff').select('id, role, badge, branch_id, email').eq('active', true).limit(300)
  if (error) { console.error('shortage alert: recipients', error.code); return }
  const people = (data ?? []) as { id: string; role: string | null; badge: string | null; branch_id: string | null; email: string | null }[]
  const recipients = people.filter((p) => canTrackBranch(p, branch.id))
  if (!recipients.length) return
  const who = me.first_name || me.display_name || 'עובד/ת'
  const rows = recipients.map((p) => ({
    branch_id: branch.id, staff_id: p.id, kind: 'stock.report', title: `חוסרים ב${branch.name}`, body: `${summarizeLines(news.map((n) => ({ level: n.level, name: n.again ? `${n.name} (שוב)` : n.name })))} · ${who}`,
    link: { url: `/owner/shortages?branch=${branch.slug}` }, dedupe_key: `stock.report:${news[0]!.id}:${news.map((n) => `${n.level[0]}${n.times}`).join('')}`,
  }))
  const insert = await service.from('schedule_notifications').upsert(rows, { onConflict: 'staff_id,dedupe_key', ignoreDuplicates: true })
  if (insert.error) console.error('shortage alert: insert', insert.error.code)
}

export async function cancelOwnReport(service: Service, me: StaffIdentity, id: string): Promise<void> {
  const { data, error } = await service.from('stock_reports')
    .update({ status: 'cancelled', closed_at: new Date().toISOString(), closed_by: me.id })
    .eq('id', id).eq('status', 'open').eq('reported_by', me.id).eq('last_reported_by', me.id).eq('times_reported', 1).select('id')
  if (error) throw unavailable()
  if (!data?.length) throw new ApiError(409, 'not_cancellable', 'אי אפשר לבטל: הדיווח כבר בטיפול או שעוד מישהו דיווח עליו.')
}

/** Ordered / arrived / back to waiting, for reports of branches this person follows. Returns the rows that changed. */
export async function setReportStatus(service: Service, me: StaffIdentity, ids: string[], status: OpenStatus | 'resolved'): Promise<StockReport[]> {
  const { data, error } = await service.from('stock_reports').select('id, branch_id, status').in('id', ids)
  if (error) throw unavailable()
  const rows = (data ?? []) as { id: string; branch_id: string; status: string }[]
  if (!rows.length) throw NotFound('הדיווח לא נמצא')
  if (rows.some((r) => !canTrackBranch(me, r.branch_id))) throw Forbidden()
  const now = new Date().toISOString()
  const change = status === 'resolved' ? { status, closed_at: now, closed_by: me.id }
    : status === 'ordered' ? { status, ordered_at: now, ordered_by: me.id, closed_at: null, closed_by: null }
      : { status, ordered_at: null, ordered_by: null, closed_at: null, closed_by: null }
  // a report its employee took back stays closed; "arrived" may be undone
  const from = status === 'resolved' ? ['open', 'ordered'] : status === 'ordered' ? ['open', 'resolved'] : ['ordered', 'resolved']
  const updated = await service.from('stock_reports').update(change).in('id', rows.map((r) => r.id)).in('status', from).select(COLUMNS)
  if (updated.error) {
    if (updated.error.code === '23505') throw new ApiError(409, 'reported_again', 'הפריט הזה כבר דווח מחדש, והדיווח החדש ברשימה.')
    throw unavailable()
  }
  return ((updated.data ?? []) as Row[]).map((r) => toReport(r, me.id))
}

/** Closes the loop: whoever reported it hears that it arrived (one alert per person, however many items). */
export async function notifyResolved(service: Service, me: StaffIdentity, reportIds: string[]) {
  const { data, error } = await service.from('stock_reports').select('id, branch_id, item_name, reported_by').in('id', reportIds).eq('status', 'resolved')
  if (error || !data?.length) return
  const byPerson = new Map<string, { id: string; branch_id: string; item_name: string }[]>()
  for (const r of data as { id: string; branch_id: string; item_name: string; reported_by: string | null }[]) {
    if (!r.reported_by || r.reported_by === me.id) continue
    byPerson.set(r.reported_by, [...(byPerson.get(r.reported_by) ?? []), r])
  }
  if (!byPerson.size) return
  const rows = [...byPerson].map(([staffId, list]) => ({
    branch_id: list[0]!.branch_id, staff_id: staffId, kind: 'stock.resolved', title: 'מה שדיווחת שחסר הגיע',
    body: list.slice(0, 6).map((r) => r.item_name).join(', '), link: { url: '/staff/shortages' }, dedupe_key: `stock.resolved:${list[0]!.id}`,
  }))
  const insert = await service.from('schedule_notifications').upsert(rows, { onConflict: 'staff_id,dedupe_key', ignoreDuplicates: true })
  if (insert.error) console.error('shortage arrived alert', insert.error.code)
}

export const isFullLogin = (me: StaffIdentity) => me.via === 'google' && !me.quick
