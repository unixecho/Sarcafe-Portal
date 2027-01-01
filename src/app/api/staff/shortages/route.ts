import { after, NextResponse } from 'next/server'
import { z } from 'zod'
import { RateLimited } from '@/lib/http/errors'
import { parseBody } from '@/lib/pos/server/guard'
import { flushStaffPush } from '@/lib/push/staff'
import { checkRateLimit } from '@/lib/rate-limit'
import { SLUG_PATTERN } from '@/lib/branches'
import { privateStaffRoute } from '@/lib/staff/records'
import { requireStaffIdentity } from '@/lib/staff/session'
import { MAX_LINES, MAX_NAME, MAX_NOTE } from '@/lib/stock/search'
import { cancelOwnReport, loadOpenReports, notifyShortage, stockBranches, stockBranchFor, submitReports } from '@/lib/stock/server'
import { createServiceRoleClient } from '@/lib/supabase/server'

// What ran out, from the people who see it (owner, 2027-01-01). Any signed-in employee, the cart's six-digit-code sign-in included;
// someone tied to one branch reports for that branch only.

const submitSchema = z.object({
  branch: z.string().regex(SLUG_PATTERN),
  items: z.array(z.object({
    itemId: z.guid().nullable(),
    name: z.string().max(MAX_NAME).optional(),
    level: z.enum(['out', 'low']),
    note: z.string().max(MAX_NOTE).optional(),
  }).refine((l) => l.itemId !== null || !!l.name?.trim())).min(1).max(MAX_LINES),
})

export const GET = privateStaffRoute(async () => {
  const me = await requireStaffIdentity()
  const branches = await stockBranches(me, 'report')
  return NextResponse.json({ open: await loadOpenReports(createServiceRoleClient(), branches.map((b) => b.id), me.id) })
})

export const POST = privateStaffRoute(async (request: Request) => {
  const me = await requireStaffIdentity()
  const body = await parseBody(request, submitSchema)
  if (!(await checkRateLimit(`stock-report:${me.id}`, 30, 600))) throw RateLimited('נשלחו הרבה דיווחים ברצף. נסו שוב בעוד כמה דקות.')
  const service = createServiceRoleClient()
  const branch = await stockBranchFor(me, body.branch, 'report')
  const { results, news } = await submitReports(service, me, branch, body.items)
  after(async () => { await notifyShortage(service, me, branch, news); await flushStaffPush() })
  const branches = await stockBranches(me, 'report')
  return NextResponse.json({ sent: results.length, added: results.filter((r) => r.is_new).length, open: await loadOpenReports(service, branches.map((b) => b.id), me.id) })
})

export const DELETE = privateStaffRoute(async (request: Request) => {
  const me = await requireStaffIdentity()
  const { id } = await parseBody(request, z.object({ id: z.guid() }))
  const service = createServiceRoleClient()
  await cancelOwnReport(service, me, id)
  const branches = await stockBranches(me, 'report')
  return NextResponse.json({ open: await loadOpenReports(service, branches.map((b) => b.id), me.id) })
})
