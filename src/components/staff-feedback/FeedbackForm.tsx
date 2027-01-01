'use client'

import { useId, useState, type FormEvent } from 'react'
import Pill from '@/components/glass/Pill'
import Seg from '@/components/glass/Seg'
import { glassToast } from '@/components/glass/toast'
import { api, messageOf } from '@/components/stock/api'
import { agoHe } from '@/lib/text/fold'
import { FEEDBACK_LABEL, FEEDBACK_STATUS, type FeedbackKind, type StaffFeedback } from '@/lib/stock/types'
import '@/components/stock/stock.css'

// An employee writes to the owners and the developer, and sees what happened to it: sent, read, handled.

const HINT: Record<FeedbackKind, string> = { request: 'מה יעזור לכם בעבודה? למשל: עוד מגבות לסניף, יום הדרכה', feedback: 'מה עובד טוב ומה כדאי לשפר?', problem: 'מה לא עובד? באיזה מסך או מכשיר, ומה קרה?' }

export default function FeedbackForm({ initial }: { initial: StaffFeedback[] }) {
  const id = useId()
  const [items, setItems] = useState(initial)
  const [kind, setKind] = useState<FeedbackKind>('request')
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  async function send(event: FormEvent) {
    event.preventDefault()
    if (busy || message.trim().length < 2) return
    setBusy(true)
    try {
      setItems((await api<{ items: StaffFeedback[] }>('/api/staff/feedback', 'POST', { kind, message: message.trim() })).items)
      setMessage('')
      glassToast('נשלח להנהלה. תודה!', 'ok')
    } catch (cause) { glassToast(messageOf(cause, 'הפנייה לא נשלחה. נסו שוב.'), 'bad') } finally { setBusy(false) }
  }
  return (
    <div className="stk">
      <form className="gl-surf gl-card stk-sheet" onSubmit={(e) => void send(e)}>
        <Seg fill label="סוג הפנייה" value={kind} onChange={(v) => setKind(v as FeedbackKind)} items={(['request', 'feedback', 'problem'] as const).map((value) => ({ value, label: FEEDBACK_LABEL[value] }))} />
        <label className="stk-field" htmlFor={`${id}-text`}>מה תרצו לכתוב?</label>
        <textarea id={`${id}-text`} className="stk-text" value={message} maxLength={1000} onChange={(e) => setMessage(e.target.value)} placeholder={HINT[kind]} />
        <p>הבעלים ומפתח האפליקציה רואים את הפנייה עם השם שלך.</p>
        <button type="submit" className="stk-send stk-send--wide press" disabled={busy || message.trim().length < 2}>{busy ? 'שולח…' : 'שליחה'}</button>
      </form>
      {items.length > 0 && (
        <section className="stk-group" aria-label="הפניות שלי">
          <h2 className="gl-label">הפניות שלי</h2>
          <div className="gl-surf stk-list">{items.map((f) => (
            <div key={f.id} className="stk-report">
              <div className="stk-report__top"><strong>{FEEDBACK_LABEL[f.kind]}</strong><Pill tiny tone={f.status === 'done' ? 'ok' : 'quiet'}>{FEEDBACK_STATUS[f.status]}</Pill></div>
              <p className="stk-report__note">{f.message}</p>
              <p className="stk-report__meta" suppressHydrationWarning>{agoHe(f.createdAt)}</p>
            </div>
          ))}</div>
        </section>
      )}
    </div>
  )
}
