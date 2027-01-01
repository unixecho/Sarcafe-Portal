import type { StockLevel } from './search'

export type StockBranch = { id: string; slug: string; name: string }
export type OpenStatus = 'open' | 'ordered'
export type StockReport = {
  id: string
  branchId: string
  itemId: string | null
  name: string
  category: string | null
  level: StockLevel
  note: string | null
  status: OpenStatus | 'resolved' | 'cancelled'
  by: string
  lastBy: string
  times: number
  createdAt: string
  lastAt: string
  orderedAt: string | null
  closedAt: string | null
  /** the viewer reported it, nobody else did, and it is still waiting: they may take it back */
  mine: boolean
}
export type TopMissing = { name: string; count: number; branches: number }
export type FeedbackKind = 'request' | 'feedback' | 'problem'
export type FeedbackStatus = 'new' | 'seen' | 'done'
export type StaffFeedback = { id: string; kind: FeedbackKind; message: string; status: FeedbackStatus; createdAt: string; name: string; branch: string | null }
export const FEEDBACK_LABEL: Record<FeedbackKind, string> = { request: 'בקשה', feedback: 'משוב', problem: 'תקלה' }
export const FEEDBACK_STATUS: Record<FeedbackStatus, string> = { new: 'נשלח', seen: 'נקרא', done: 'טופל' }
