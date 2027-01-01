'use client'

import { createContext, useContext, type ReactNode } from 'react'
import { DEFAULT_STAFF_FEATURES, type StaffFeatures } from '@/lib/features/rules'

// The owner's switches (lib/features/rules.ts) for the menus drawn in the browser. Set by the /staff and /owner layouts. Nobody's menu
// lists a part that is off; an owner prepares it from /owner/app. `manages`: they follow the branches' shortages (owner, general manager, developer).
type Value = { features: StaffFeatures; manages: boolean; inbox: boolean }
const Ctx = createContext<Value>({ features: DEFAULT_STAFF_FEATURES, manages: false, inbox: false })

export function FeaturesProvider({ features, manages = false, inbox = false, children }: { features: StaffFeatures; manages?: boolean; inbox?: boolean; children: ReactNode }) {
  return <Ctx.Provider value={{ features, manages, inbox }}>{children}</Ctx.Provider>
}
export const useFeatures = () => useContext(Ctx)
