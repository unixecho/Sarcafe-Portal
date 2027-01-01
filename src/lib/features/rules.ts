// Which parts of the staff app the employees see right now (owner, 2027-01-01: "for now don't show the schedule as operational, make a
// disable and enable button for the owner and make sure it's turned off"; the checklists are switched off the same way). PURE: the
// server, the browser, the push sender and the QA unit stage all read these rules.
//
// The switches live in one app_settings row (`staff_features`). They default to OFF and FAIL CLOSED: a missing row, an odd value or
// a failed read means "employees do not see it". Nothing is deleted when a part is off; switching it on brings it back as it was.

export type FeatureKey = 'schedule' | 'checklists'
export type StaffFeatures = Record<FeatureKey, boolean>

export const FEATURE_KEYS: readonly FeatureKey[] = ['schedule', 'checklists']
export const STAFF_FEATURES_KEY = 'staff_features'
export const DEFAULT_STAFF_FEATURES: StaffFeatures = { schedule: false, checklists: false }

/** What the owner's page and the "off" answers call each part. */
export const FEATURE_LABEL: Record<FeatureKey, string> = { schedule: 'סידור העבודה', checklists: 'הצ׳קליסטים' }

/** Only an explicit `true` switches a part on. */
export function normalizeStaffFeatures(value: unknown): StaffFeatures {
  const v = value && typeof value === 'object' ? (value as Record<string, unknown>) : {}
  return { schedule: v.schedule === true, checklists: v.checklists === true }
}

/** Owners and the developer keep seeing a part that is off (they prepare it before switching it on); everyone else does not. */
export type FeatureViewer = { op: boolean; developer: boolean }
export const featureVisible = (features: StaffFeatures, viewer: FeatureViewer, key: FeatureKey): boolean => features[key] || viewer.op || viewer.developer

/** The same answer for both parts at once: what THIS person sees. */
export const visibleFeatures = (features: StaffFeatures, viewer: FeatureViewer): StaffFeatures => ({
  schedule: featureVisible(features, viewer, 'schedule'),
  checklists: featureVisible(features, viewer, 'checklists'),
})

const SCHEDULE_KIND = /^(schedule|shift|swap|request|requests|availability|timeoff)\./
const CHECKLIST_KIND = /^(checklist|issues)\./

/** The part an alert belongs to, or null for alerts that do not depend on a switch (team messages, shortages, the club…). */
export function featureOfKind(kind: string | null | undefined): FeatureKey | null {
  const k = kind ?? ''
  if (SCHEDULE_KIND.test(k)) return 'schedule'
  if (CHECKLIST_KIND.test(k)) return 'checklists'
  return null
}

/** May this alert reach a person who sees `visible`? */
export function kindVisible(kind: string | null | undefined, visible: StaffFeatures): boolean {
  const key = featureOfKind(kind)
  return key === null || visible[key]
}
