import { after, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/pos/server/guard'
import { flushStaffPush } from '@/lib/push/staff'
import { privateStaffRoute } from '@/lib/staff/records'
import { requireStaffStockManager } from '@/lib/stock/guard'
import { loadHistory, loadOpenReports, notifyResolved, setReportStatus, stockBranches } from '@/lib/stock/server'
import { createServiceRoleClient } from '@/lib/supabase/server'

// The branches' shortages, followed by the owner, the developer and the branch's general manager (their branch only).

export const GET = privateStaffRoute(async (request: Request) => {
  const me = await requireStaffStockManager()
  const service = createServiceRoleClient()
  const ids = (await stockBranches(me, 'track')).map((b) => b.id)
  const history = new URL(request.url).searchParams.get('view') === 'history'
  return NextResponse.json(history ? await loadHistory(service, ids, me.id) : { open: await loadOpenReports(service, ids, me.id) })
})

const schema = z.object({ ids: z.array(z.guid()).min(1).max(100), status: z.enum(['open', 'ordered', 'resolved']) })

export const PATCH = privateStaffRoute(async (request: Request) => {
  const me = await requireStaffStockManager()
  const body = await parseBody(request, schema)
  const service = createServiceRoleClient()
  const changed = await setReportStatus(service, me, body.ids, body.status)
  if (body.status === 'resolved' && changed.length) after(async () => { await notifyResolved(service, me, changed.map((r) => r.id)); await flushStaffPush() })
  const ids = (await stockBranches(me, 'track')).map((b) => b.id)
  return NextResponse.json({ changed: changed.length, open: await loadOpenReports(service, ids, me.id) })
})
