import 'server-only'

import { redirect } from 'next/navigation'
import { ApiError } from '@/lib/http/errors'
import { readSetting } from '@/lib/settings/server'
import { isDeveloper } from '@/lib/checklists/developer'
import { isOp, type AccessRow } from '@/lib/staff/access'
import { DEFAULT_STAFF_FEATURES, FEATURE_LABEL, STAFF_FEATURES_KEY, normalizeStaffFeatures, visibleFeatures, type FeatureKey, type StaffFeatures } from './rules'

type Person = AccessRow & { email?: string | null }

/** The owner's switches (cached; the owner's save clears the cache, so a flip is live on the next page). Off when unreadable. */
export async function getStaffFeatures(): Promise<StaffFeatures> {
  return normalizeStaffFeatures(await readSetting<unknown>(STAFF_FEATURES_KEY, DEFAULT_STAFF_FEATURES))
}

export const viewerOf = (me: Person | null | undefined) => ({ op: isOp(me), developer: isDeveloper(me) })

/** What one person sees right now. */
export async function featuresFor(me: Person | null | undefined): Promise<StaffFeatures> {
  return visibleFeatures(await getStaffFeatures(), viewerOf(me))
}

/** For a page: a part that is off for this person sends them home instead of showing an error. */
export async function requireFeaturePage(me: Person, key: FeatureKey): Promise<void> {
  if (!(await featuresFor(me))[key]) redirect('/staff')
}

/** For an API route: the same rule, as a 403 with words a screen can show. */
export async function requireFeatureApi(me: Person, key: FeatureKey): Promise<void> {
  if (!(await featuresFor(me))[key]) throw new ApiError(403, 'feature_off', `${FEATURE_LABEL[key]} לא בשימוש כרגע.`)
}
