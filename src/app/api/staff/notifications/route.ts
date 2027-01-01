import { NextResponse, type NextRequest } from 'next/server'
import { z } from 'zod'
import { ApiError } from '@/lib/http/errors'
import { requireStaffIdentity } from '@/lib/staff/session'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { parseBody } from '@/lib/pos/server/guard'
import { privateStaffRoute } from '@/lib/staff/records'
import { isDeveloper } from '@/lib/checklists/developer'
import { alertTitle } from '@/lib/push/staff-rules'
import { isOp } from '@/lib/staff/access'
import { ensureUnreachableNotice } from '@/lib/shifts/unreachable-server'
import { getStaffFeatures, viewerOf } from '@/lib/features/server'
import { kindVisible, visibleFeatures } from '@/lib/features/rules'

// How far back the list looks when alerts of a switched-off part have to be left out of it.
const LIST = 40
const LOOK_BACK = 200

const headers = { 'Cache-Control': 'private, no-store' }
export const GET = privateStaffRoute(async () => {
  const me = await requireStaffIdentity()
  const service = createServiceRoleClient()
  // The owner is told when someone on the coming schedule will not get its alerts (no app / notifications off).
  const features = await getStaffFeatures()
  if (isOp(me) && features.schedule) await ensureUnreachableNotice(service, me.id)
  const visible = visibleFeatures(features, viewerOf(me))
  // A part the owner switched off (the schedule, the checklists) is off in the bell too: its older alerts would open pages this
  // person no longer has. They stay in the table and come back with the part.
  const filtering = !visible.schedule || !visible.checklists
  const [items, count] = await Promise.all([
    service.from('schedule_notifications').select('id, kind, title, body, link, created_at, read_at').eq('staff_id', me.id).order('created_at', { ascending: false }).limit(filtering ? LOOK_BACK : LIST),
    service.from('schedule_notifications').select('id', { count: 'exact', head: true }).eq('staff_id', me.id).is('read_at', null),
  ])
  if (items.error || count.error) throw new ApiError(503, 'unavailable', 'לא הצלחנו לטעון את העדכונים')
  const named = { developer: isDeveloper(me) }
  const rows = (items.data ?? []).filter((row) => kindVisible(row.kind as string, visible))
  const unread = filtering ? rows.filter((row) => !row.read_at).length : count.count ?? 0
  const notifications = rows.slice(0, LIST).map((row) => ({ ...row, title: alertTitle(row.kind as string, row.title as string, named) }))
  return NextResponse.json({ notifications, unread }, { headers })
})
export const POST = privateStaffRoute(async (request: NextRequest) => {
  const me = await requireStaffIdentity()
  const { ids } = await parseBody(request, z.object({ ids: z.array(z.guid()).min(1).max(40) }).strict())
  const { error } = await createServiceRoleClient().from('schedule_notifications').update({ read_at: new Date().toISOString() }).eq('staff_id', me.id).is('read_at', null).in('id', ids)
  if (error) throw new ApiError(503, 'unavailable', 'לא הצלחנו לסמן כנקרא')
  return NextResponse.json({ ok: true }, { headers })
})
