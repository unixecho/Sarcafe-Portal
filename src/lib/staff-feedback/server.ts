import 'server-only'

import { ApiError, NotFound } from '@/lib/http/errors'
import { createServiceRoleClient } from '@/lib/supabase/server'
import type { StaffIdentity } from '@/lib/staff/session'
import { canReadStaffFeedback } from '@/lib/stock/access'
import { FEEDBACK_LABEL, type FeedbackKind, type FeedbackStatus, type StaffFeedback } from '@/lib/stock/types'

// An employee's request, feedback or problem, read by the owners and the developer only (docs/SARCAFE_SHORTAGES.md).

type Service = ReturnType<typeof createServiceRoleClient>
type Row = { id: string; staff_id: string | null; staff_name: string | null; kind: FeedbackKind; message: string; status: FeedbackStatus; created_at: string; branches: { name: { he?: string } | null } | null }
const COLUMNS = 'id, staff_id, staff_name, kind, message, status, created_at, branches(name)'
const unavailable = (message = 'לא הצלחנו לטעון את הפניות. נסו שוב בעוד רגע.') => new ApiError(503, 'unavailable', message)
const toFeedback = (r: Row): StaffFeedback => ({ id: r.id, kind: r.kind, message: r.message, status: r.status, createdAt: r.created_at, name: r.staff_name ?? 'עובד/ת', branch: r.branches?.name?.he ?? null })

export async function myFeedback(service: Service, staffId: string): Promise<StaffFeedback[]> {
  const { data, error } = await service.from('staff_feedback').select(COLUMNS).eq('staff_id', staffId).order('created_at', { ascending: false }).limit(30)
  if (error) throw unavailable()
  return ((data ?? []) as unknown as Row[]).map(toFeedback)
}
export async function allFeedback(service: Service): Promise<StaffFeedback[]> {
  const { data, error } = await service.from('staff_feedback').select(COLUMNS).order('created_at', { ascending: false }).limit(200)
  if (error) throw unavailable()
  return ((data ?? []) as unknown as Row[]).map(toFeedback)
}
export async function countNewFeedback(service: Service): Promise<number | null> {
  const { count, error } = await service.from('staff_feedback').select('id', { count: 'exact', head: true }).eq('status', 'new')
  return error ? null : (count ?? 0)
}

export async function sendFeedback(service: Service, me: StaffIdentity, kind: FeedbackKind, message: string): Promise<void> {
  const name = [me.first_name, me.last_name].filter(Boolean).join(' ') || me.display_name || 'עובד/ת'
  const { data, error } = await service.from('staff_feedback').insert({ staff_id: me.id, staff_name: name, branch_id: me.branch_id ?? null, kind, message }).select('id').single()
  if (error || !data) throw unavailable('הפנייה לא נשלחה. נסו שוב.')
  const staff = await service.from('staff').select('id, role, badge, branch_id, email').eq('active', true).limit(300)
  const readers = ((staff.data ?? []) as { id: string; role: string | null; badge: string | null; email: string | null }[]).filter((p) => p.id !== me.id && canReadStaffFeedback(p))
  if (!readers.length) return
  const insert = await service.from('schedule_notifications').upsert(readers.map((p) => ({
    branch_id: me.branch_id ?? null, staff_id: p.id, kind: 'staff.feedback', title: `${FEEDBACK_LABEL[kind]} מ${name}`, body: message.length > 120 ? `${message.slice(0, 119)}…` : message,
    link: { url: '/owner/staff-feedback' }, dedupe_key: `staff.feedback:${data.id as string}`,
  })), { onConflict: 'staff_id,dedupe_key', ignoreDuplicates: true })
  if (insert.error) console.error('staff feedback alert', insert.error.code)
}

export async function handleFeedback(service: Service, me: StaffIdentity, id: string, status: Exclude<FeedbackStatus, 'new'> | 'new'): Promise<void> {
  const { data, error } = await service.from('staff_feedback').update({ status, handled_at: status === 'new' ? null : new Date().toISOString(), handled_by: status === 'new' ? null : me.id }).eq('id', id).select('id, staff_id, branch_id, message')
  if (error) throw unavailable('השינוי לא נשמר. נסו שוב.')
  const row = data?.[0] as { id: string; staff_id: string | null; branch_id: string | null; message: string } | undefined
  if (!row) throw NotFound('הפנייה לא נמצאה')
  if (status !== 'done' || !row.staff_id || row.staff_id === me.id) return
  const insert = await service.from('schedule_notifications').upsert([{
    branch_id: row.branch_id, staff_id: row.staff_id, kind: 'feedback.handled', title: 'הפנייה שלך טופלה', body: row.message.slice(0, 120), link: { url: '/staff/feedback' }, dedupe_key: `feedback.handled:${row.id}`,
  }], { onConflict: 'staff_id,dedupe_key', ignoreDuplicates: true })
  if (insert.error) console.error('feedback handled alert', insert.error.code)
}
