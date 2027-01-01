import { after, NextResponse } from 'next/server'
import { z } from 'zod'
import { parseBody } from '@/lib/pos/server/guard'
import { flushStaffPush } from '@/lib/push/staff'
import { allFeedback, handleFeedback } from '@/lib/staff-feedback/server'
import { privateStaffRoute } from '@/lib/staff/records'
import { requireStaffFeedbackReader } from '@/lib/stock/guard'
import { createServiceRoleClient } from '@/lib/supabase/server'

// The team's requests and feedback: the owners and the developer, nobody else (a general manager included).

export const GET = privateStaffRoute(async () => {
  await requireStaffFeedbackReader()
  return NextResponse.json({ items: await allFeedback(createServiceRoleClient()) })
})

export const PATCH = privateStaffRoute(async (request: Request) => {
  const me = await requireStaffFeedbackReader()
  const body = await parseBody(request, z.object({ id: z.guid(), status: z.enum(['new', 'seen', 'done']) }))
  const service = createServiceRoleClient()
  await handleFeedback(service, me, body.id, body.status)
  if (body.status === 'done') after(() => flushStaffPush())
  return NextResponse.json({ items: await allFeedback(service) })
})
