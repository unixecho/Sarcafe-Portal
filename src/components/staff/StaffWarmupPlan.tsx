'use client'

import { useEffect } from 'react'
import { WARM_PLAN_KEY } from '@/lib/nav/warmup'

// Rendered by the staff layout, where the server knows the person's bottom bar (lib/nav/dock.ts). Leaves the tab roots on the
// window for the tour in the root layout (components/staff/StaffWarmup.tsx). An empty list = no bar = nothing to visit.
export default function StaffWarmupPlan({ roots }: { roots: string[] }) {
  useEffect(() => {
    ;(window as unknown as Record<string, unknown>)[WARM_PLAN_KEY] = roots
  }, [roots])
  return null
}
