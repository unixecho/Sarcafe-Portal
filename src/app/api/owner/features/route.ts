import { revalidateTag } from 'next/cache'
import { NextResponse } from 'next/server'
import { z } from 'zod'
import { STAFF_FEATURES_KEY, normalizeStaffFeatures } from '@/lib/features/rules'
import { ApiError, RateLimited } from '@/lib/http/errors'
import { requireOwner } from '@/lib/owner/guard'
import { parseBody } from '@/lib/pos/server/guard'
import { checkRateLimit } from '@/lib/rate-limit'
import { SETTINGS_TAG } from '@/lib/settings/keys'
import { privateStaffRoute } from '@/lib/staff/records'
import { createServiceRoleClient } from '@/lib/supabase/server'

// The owner's switches for the parts of the staff app employees see (lib/features/rules.ts). One part per request, merged into what
// is stored now, so two open screens never undo each other.

async function read() {
  const { data, error } = await createServiceRoleClient().from('app_settings').select('value').eq('key', STAFF_FEATURES_KEY).maybeSingle()
  if (error) throw new ApiError(503, 'unavailable', 'לא הצלחנו לטעון את ההגדרה. נסו שוב.')
  return normalizeStaffFeatures(data?.value)
}

export const GET = privateStaffRoute(async () => {
  await requireOwner()
  return NextResponse.json({ features: await read() })
})

export const PATCH = privateStaffRoute(async (request: Request) => {
  const staff = await requireOwner()
  const body = await parseBody(request, z.object({ feature: z.enum(['schedule', 'checklists']), enabled: z.boolean() }))
  if (!(await checkRateLimit(`staff-features:${staff.auth_user_id}`, 60, 60))) throw RateLimited()
  const features = { ...(await read()), [body.feature]: body.enabled }
  const { error } = await createServiceRoleClient().from('app_settings').upsert(
    { key: STAFF_FEATURES_KEY, value: features, is_public: true, updated_at: new Date().toISOString(), updated_by: staff.auth_user_id },
    { onConflict: 'key' },
  )
  if (error) throw new ApiError(503, 'unavailable', 'השינוי לא נשמר. נסו שוב.')
  revalidateTag(SETTINGS_TAG, { expire: 0 })
  return NextResponse.json({ features })
})
