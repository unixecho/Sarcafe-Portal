import { after, NextResponse } from 'next/server'
import { z } from 'zod'
import { RateLimited } from '@/lib/http/errors'
import { parseBody } from '@/lib/pos/server/guard'
import { flushStaffPush } from '@/lib/push/staff'
import { checkRateLimit } from '@/lib/rate-limit'
import { myFeedback, sendFeedback } from '@/lib/staff-feedback/server'
import { privateStaffRoute } from '@/lib/staff/records'
import { requireStaffIdentity } from '@/lib/staff/session'
import { createServiceRoleClient } from '@/lib/supabase/server'

// A request, feedback or a problem from an employee to the owners and the developer. Each person reads only their own.

const schema = z.object({ kind: z.enum(['request', 'feedback', 'problem']), message: z.string().trim().min(2).max(1000) })

export const GET = privateStaffRoute(async () => {
  const me = await requireStaffIdentity()
  return NextResponse.json({ items: await myFeedback(createServiceRoleClient(), me.id) })
})

export const POST = privateStaffRoute(async (request: Request) => {
  const me = await requireStaffIdentity()
  const body = await parseBody(request, schema)
  if (!(await checkRateLimit(`staff-feedback:${me.id}`, 10, 3600))) throw RateLimited('נשלחו הרבה פניות בשעה האחרונה. נסו שוב מאוחר יותר.')
  const service = createServiceRoleClient()
  await sendFeedback(service, me, body.kind, body.message)
  after(() => flushStaffPush())
  return NextResponse.json({ items: await myFeedback(service, me.id) })
})
