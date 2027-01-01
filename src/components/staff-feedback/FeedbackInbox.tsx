'use client'

import { useState } from 'react'
import { Check, Eye, Inbox, RotateCcw } from 'lucide-react'
import Pill from '@/components/glass/Pill'
import { glassToast } from '@/components/glass/toast'
import { api, messageOf } from '@/components/stock/api'
import { agoHe } from '@/lib/text/fold'
import { FEEDBACK_LABEL, type FeedbackStatus, type StaffFeedback } from '@/lib/stock/types'
import '@/components/stock/stock.css'

// What the team wrote, for the owners and the developer. Marking "handled" tells the person who wrote it.

const FILTERS: { id: FeedbackStatus | 'all'; label: string }[] = [{ id: 'new', label: 'חדשות' }, { id: 'seen', label: 'נקראו' }, { id: 'done', label: 'טופלו' }, { id: 'all', label: 'הכול' }]

export default function FeedbackInbox({ initial }: { initial: StaffFeedback[] }) {
  const [items, setItems] = useState(initial)
  const [filter, setFilter] = useState<FeedbackStatus | 'all'>(initial.some((f) => f.status === 'new') ? 'new' : 'all')
  const [busy, setBusy] = useState(false)
  async function mark(f: StaffFeedback, status: FeedbackStatus, message: string) {
    if (busy) return
    setBusy(true)
    try { setItems((await api<{ items: StaffFeedback[] }>('/api/owner/staff-feedback', 'PATCH', { id: f.id, status })).items); glassToast(message, 'ok') }
    catch (cause) { glassToast(messageOf(cause), 'bad') } finally { setBusy(false) }
  }
  const shown = items.filter((f) => filter === 'all' || f.status === filter)
  return (
    <div className="stk">
      <div className="stk-branches" role="group" aria-label="סינון פניות">
        {FILTERS.map((f) => { const n = f.id === 'all' ? items.length : items.filter((i) => i.status === f.id).length; return <button key={f.id} type="button" className={`gl-chip${filter === f.id ? ' is-on' : ' gl-chip--soft'}`} aria-pressed={filter === f.id} onClick={() => setFilter(f.id)}>{f.label}{n > 0 && ` · ${n}`}</button> })}
      </div>
      {shown.length === 0 ? (
        <div className="gl-surf stk-empty"><Inbox size={26} aria-hidden="true" /><strong>{items.length ? 'אין פניות כאן' : 'עוד לא הגיעו פניות'}</strong><small>בקשות, משובים ותקלות שהעובדים שולחים מהאפליקציה מופיעים כאן.</small></div>
      ) : (
        <div className="gl-surf stk-list">{shown.map((f) => (
          <div key={f.id} className="stk-report">
            <div className="stk-report__top"><strong>{f.name}</strong><Pill tiny tone={f.kind === 'problem' ? 'bad' : 'quiet'}>{FEEDBACK_LABEL[f.kind]}</Pill>{f.status === 'new' && <Pill tiny>חדש</Pill>}{f.status === 'done' && <Pill tiny tone="ok">טופל</Pill>}</div>
            <p className="stk-report__note">{f.message}</p>
            <p className="stk-report__meta" suppressHydrationWarning>{[f.branch, agoHe(f.createdAt)].filter(Boolean).join(' · ')}</p>
            <div className="stk-actions">
              {f.status === 'new' && <button type="button" className="gl-chip gl-chip--soft" disabled={busy} onClick={() => void mark(f, 'seen', 'סומן כנקרא')}><Eye size={16} aria-hidden="true" />נקרא</button>}
              {f.status !== 'done' ? <button type="button" className="gl-chip gl-chip--soft" disabled={busy} onClick={() => void mark(f, 'done', 'סומן כטופל. נשלח עדכון למי שכתב')}><Check size={16} aria-hidden="true" />טופל</button>
                : <button type="button" className="gl-chip gl-chip--soft" disabled={busy} onClick={() => void mark(f, 'seen', 'הפנייה נפתחה מחדש')}><RotateCcw size={16} aria-hidden="true" />פתיחה מחדש</button>}
            </div>
          </div>
        ))}</div>
      )}
    </div>
  )
}
