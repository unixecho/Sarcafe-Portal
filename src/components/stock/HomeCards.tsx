import { Suspense } from 'react'
import Link from 'next/link'
import { ChevronLeft, ClipboardCheck, MessageSquareText, PackageOpen } from 'lucide-react'
import Pill from '@/components/glass/Pill'
import { isOp } from '@/lib/staff/access'
import type { StaffIdentity } from '@/lib/staff/session'
import { countOpenReports } from '@/lib/stock/server'
import { createServiceRoleClient } from '@/lib/supabase/server'

/** The employee's main door: what ran out. The count streams in; the card is usable at once. */
export function ShortagesCard({ me }: { me: StaffIdentity }) {
  return (
    <Link href="/staff/shortages" className="gl-surf gl-row-card gl-row-card--main">
      <span className="gl-ico" aria-hidden="true"><PackageOpen size={26} /></span>
      <span className="gl-row-card__copy"><strong>דיווח על חוסרים</strong><small>נגמר משהו בסניף? מחפשים, לוחצים ושולחים</small></span>
      <Suspense fallback={null}><OpenCount me={me} /></Suspense>
      <ChevronLeft size={20} className="gl-chev" aria-hidden="true" />
    </Link>
  )
}
async function OpenCount({ me }: { me: StaffIdentity }) {
  const counts = await countOpenReports(createServiceRoleClient()).catch(() => null)
  if (!counts) return null
  const n = !isOp(me) && me.branch_id ? counts[me.branch_id] ?? 0 : Object.values(counts).reduce((a, b) => a + b, 0)
  return n > 0 ? <Pill>{n} פתוחים</Pill> : null
}

export function FeedbackCard() {
  return (
    <Link href="/staff/feedback" className="gl-surf gl-row-card">
      <span className="gl-ico" aria-hidden="true"><MessageSquareText size={22} /></span>
      <span className="gl-row-card__copy"><strong>בקשה או משוב</strong><small>לכתוב ישירות להנהלה</small></span>
      <ChevronLeft size={18} className="gl-chev" aria-hidden="true" />
    </Link>
  )
}

/** The checklists without the schedule: no shift card to carry them, so they get their own door. */
export function ChecklistsCard() {
  return (
    <Link href="/staff/checklists" className="gl-surf gl-row-card">
      <span className="gl-ico" aria-hidden="true"><ClipboardCheck size={22} /></span>
      <span className="gl-row-card__copy"><strong>צ׳קליסטים</strong><small>פתיחה, העברת משמרת וסגירה</small></span>
      <ChevronLeft size={18} className="gl-chev" aria-hidden="true" />
    </Link>
  )
}
