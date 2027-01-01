import 'server-only'

import { Forbidden } from '@/lib/http/errors'
import { requireStaffIdentity, type StaffIdentity } from '@/lib/staff/session'
import { canManageStock, canReadStaffFeedback } from './access'

// Management needs the full sign-in (Google): a six-digit code on a shared phone can report a shortage, never run the catalog.
const fullLogin = (me: StaffIdentity) => me.via === 'google' && !me.quick

export async function requireStaffStockManager(): Promise<StaffIdentity> {
  const me = await requireStaffIdentity()
  if (!fullLogin(me) || !canManageStock(me)) throw Forbidden()
  return me
}
export async function requireStaffFeedbackReader(): Promise<StaffIdentity> {
  const me = await requireStaffIdentity()
  if (!fullLogin(me) || !canReadStaffFeedback(me)) throw Forbidden()
  return me
}
