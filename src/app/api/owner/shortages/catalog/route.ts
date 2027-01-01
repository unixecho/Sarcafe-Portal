import { NextResponse } from 'next/server'
import { RateLimited } from '@/lib/http/errors'
import { parseBody } from '@/lib/pos/server/guard'
import { checkRateLimit } from '@/lib/rate-limit'
import { privateStaffRoute } from '@/lib/staff/records'
import { applyCatalogAction, catalogAction } from '@/lib/stock/catalog-admin'
import { requireStaffStockManager } from '@/lib/stock/guard'
import { loadCatalog } from '@/lib/stock/server'
import { createServiceRoleClient } from '@/lib/supabase/server'

// The list employees report from. One catalog for all branches; every answer carries the whole list as it now stands.

export const GET = privateStaffRoute(async () => {
  await requireStaffStockManager()
  return NextResponse.json({ catalog: await loadCatalog(createServiceRoleClient()) })
})

export const POST = privateStaffRoute(async (request: Request) => {
  const me = await requireStaffStockManager()
  const body = await parseBody(request, catalogAction)
  if (!(await checkRateLimit(`stock-catalog:${me.id}`, 120, 600))) throw RateLimited()
  const service = createServiceRoleClient()
  await applyCatalogAction(service, me.id, body)
  return NextResponse.json({ catalog: await loadCatalog(service) })
})
