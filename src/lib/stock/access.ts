import { hasAnyMenuEditAccess, isOp, type AccessRow } from '@/lib/staff/access'
import { isDeveloper } from '@/lib/checklists/developer'

// Who may do what with the shortages and the team inbox (owner, 2027-01-01). Pure apart from the developer allow-list (an env var).
type Person = AccessRow & { email?: string | null }

/** Follow the branches' shortages and manage the catalog: the owner, a general manager and the developer. */
export const canManageStock = (me: Person | null | undefined): boolean => !!me && (hasAnyMenuEditAccess(me) || isDeveloper(me))

/** Which branches' reports this person may follow and close: a general manager tied to one branch sees that branch only. */
export function canTrackBranch(me: Person | null | undefined, branchId: string): boolean {
  if (!canManageStock(me)) return false
  if (isOp(me) || isDeveloper(me)) return true
  return !me!.branch_id || me!.branch_id === branchId
}

/** Report for a branch: an employee tied to one branch reports for that one; an owner, and staff without a fixed branch, for any. */
export const canReportAt = (me: Person | null | undefined, branchId: string): boolean => !!me && (isOp(me) || !me.branch_id || me.branch_id === branchId)

/** Requests and feedback from the team are read by the owners and the developer only. */
export const canReadStaffFeedback = (me: Person | null | undefined): boolean => !!me && (isOp(me) || isDeveloper(me))
