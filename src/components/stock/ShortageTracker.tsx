'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { CheckCircle2, ChevronLeft, Copy, ListPlus, PackageCheck, RotateCcw, Truck } from 'lucide-react'
import Pill from '@/components/glass/Pill'
import Seg from '@/components/glass/Seg'
import { glassToast } from '@/components/glass/toast'
import { agoHe } from '@/lib/text/fold'
import { LEVEL_LABEL } from '@/lib/stock/search'
import type { StockBranch, StockReport, TopMissing } from '@/lib/stock/types'
import { api, messageOf } from './api'
import './stock.css'

// The owner's view of what the branches are missing (owner, 2027-01-01: "the owner to be able to track that across 3 branches").
// All branches at once by default, one tap to one branch. Each report goes waiting → ordered → arrived, and both steps can be undone.

const ALL = 'all'
const POLL_MS = 45_000
type History = { closed: StockReport[]; top: TopMissing[] }

export default function ShortageTracker({ branches, initialOpen, initialBranch }: { branches: StockBranch[]; initialOpen: StockReport[]; initialBranch: string | null }) {
  const [open, setOpen] = useState(initialOpen)
  const [view, setView] = useState<'open' | 'history'>('open')
  const [branch, setBranch] = useState(initialBranch ?? (branches.length === 1 ? branches[0]!.slug : ALL))
  const [history, setHistory] = useState<History | null>(null)
  const [failed, setFailed] = useState(false)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') void api<{ open: StockReport[] }>('/api/owner/shortages').then((d) => setOpen(d.open)).catch(() => undefined) }
    const timer = window.setInterval(refresh, POLL_MS)
    document.addEventListener('visibilitychange', refresh)
    return () => { window.clearInterval(timer); document.removeEventListener('visibilitychange', refresh) }
  }, [])
  const loadHistory = useCallback(() => {
    setFailed(false)
    void api<History>('/api/owner/shortages?view=history').then(setHistory).catch(() => setFailed(true))
  }, [])
  useEffect(() => { if (view === 'history') loadHistory() }, [view, loadHistory])

  const nameOf = useMemo(() => new Map(branches.map((b) => [b.id, b.name])), [branches])
  const shownBranches = branch === ALL ? branches : branches.filter((b) => b.slug === branch)
  const waiting = (id: string) => open.filter((r) => r.branchId === id && r.status === 'open')

  async function mark(ids: string[], status: 'open' | 'ordered' | 'resolved', message: string) {
    if (busy || !ids.length) return
    setBusy(true)
    try {
      setOpen((await api<{ open: StockReport[] }>('/api/owner/shortages', 'PATCH', { ids, status })).open)
      if (view === 'history') loadHistory()
      glassToast(message, 'ok')
    } catch (cause) { glassToast(messageOf(cause), 'bad') } finally { setBusy(false) }
  }
  async function copyList() {
    const text = shownBranches.map((b) => {
      const list = waiting(b.id)
      return list.length ? `${b.name}:\n${list.map((r) => `• ${r.name}${r.level === 'low' ? ' (עומד להיגמר)' : ''}${r.note ? ` – ${r.note}` : ''}`).join('\n')}` : ''
    }).filter(Boolean).join('\n\n')
    try { await navigator.clipboard.writeText(text); glassToast('הרשימה הועתקה. אפשר להדביק בוואטסאפ.', 'ok') } catch { glassToast('לא הצלחנו להעתיק במכשיר הזה', 'bad') }
  }

  const card = (r: StockReport) => (
    <div key={r.id} className="stk-report" data-report={r.status}>
      <div className="stk-report__top"><strong>{r.name}</strong>{r.status === 'ordered' ? <Pill tiny tone="ok">הוזמן</Pill> : <Pill tiny tone={r.level === 'out' ? 'bad' : undefined}>{LEVEL_LABEL[r.level]}</Pill>}</div>
      <p className="stk-report__meta" suppressHydrationWarning>{[r.category, `${r.lastBy}, ${agoHe(r.lastAt)}`, r.times > 1 ? `דווח ${r.times} פעמים` : null, r.status === 'ordered' && r.orderedAt ? `הוזמן ${agoHe(r.orderedAt)}` : null].filter(Boolean).join(' · ')}</p>
      {r.note && <p className="stk-report__note">{r.note}</p>}
      <div className="stk-actions">
        {r.status === 'open'
          ? <button type="button" className="gl-chip gl-chip--soft" disabled={busy} onClick={() => void mark([r.id], 'ordered', `${r.name}: סומן כהוזמן`)}><Truck size={16} aria-hidden="true" />הוזמן</button>
          : <button type="button" className="gl-chip gl-chip--soft" disabled={busy} onClick={() => void mark([r.id], 'open', `${r.name}: חזר לרשימה`)}><RotateCcw size={16} aria-hidden="true" />לא הוזמן</button>}
        <button type="button" className="gl-chip gl-chip--soft" disabled={busy} onClick={() => void mark([r.id], 'resolved', `${r.name}: הגיע`)}><PackageCheck size={16} aria-hidden="true" />הגיע</button>
      </div>
    </div>
  )

  const total = shownBranches.reduce((n, b) => n + waiting(b.id).length, 0)
  const closed = (history?.closed ?? []).filter((r) => branch === ALL || shownBranches.some((b) => b.id === r.branchId))
  const most = Math.max(1, ...(history?.top ?? []).map((t) => t.count))
  return (
    <div className="stk">
      <Seg fill label="תצוגה" value={view} onChange={(v) => setView(v as 'open' | 'history')} items={[{ value: 'open', label: 'מה חסר עכשיו' }, { value: 'history', label: 'היסטוריה' }]} />
      {branches.length > 1 && (
        <div className="stk-branches" role="group" aria-label="סינון לפי סניף">
          {[{ slug: ALL, name: 'כל הסניפים', n: open.filter((r) => r.status === 'open').length }, ...branches.map((b) => ({ slug: b.slug, name: b.name, n: waiting(b.id).length }))].map((b) => (
            <button key={b.slug} type="button" className={`gl-chip${branch === b.slug ? ' is-on' : ' gl-chip--soft'}`} aria-pressed={branch === b.slug} onClick={() => setBranch(b.slug)}>{b.name}{b.n > 0 && ` · ${b.n}`}</button>
          ))}
        </div>
      )}

      {view === 'open' ? (
        <>
          {total > 0 && <div className="stk-actions"><button type="button" className="gl-chip gl-chip--soft" onClick={() => void copyList()}><Copy size={16} aria-hidden="true" />העתקת רשימת ההזמנה</button></div>}
          {shownBranches.map((b) => {
            const list = open.filter((r) => r.branchId === b.id)
            const ids = list.filter((r) => r.status === 'open').map((r) => r.id)
            return (
              <section key={b.id} className="stk-group" aria-label={b.name}>
                <h2 className="gl-label">{b.name}{ids.length > 0 && <> <Pill tiny>{ids.length}</Pill></>}</h2>
                {list.length === 0
                  ? <div className="gl-surf stk-empty"><CheckCircle2 size={24} className="gl-tone-ok" aria-hidden="true" /><strong>לא חסר כלום</strong></div>
                  : <div className="gl-surf stk-list">{list.map(card)}</div>}
                {ids.length > 1 && <div className="stk-actions"><button type="button" className="gl-chip gl-chip--soft" disabled={busy} onClick={() => void mark(ids, 'ordered', `${b.name}: הכול סומן כהוזמן`)}><Truck size={16} aria-hidden="true" />הכול הוזמן</button></div>}
              </section>
            )
          })}
        </>
      ) : failed ? (
        <div className="gl-surf stk-empty"><strong>לא הצלחנו לטעון את ההיסטוריה</strong><button type="button" className="gl-chip" onClick={loadHistory}>ניסיון נוסף</button></div>
      ) : !history ? (
        <div className="gl-surf stk-empty" aria-busy="true"><p className="sr-only" role="status">טוען…</p><span className="sk gl-sk-line gl-sk-line--title" aria-hidden="true" /><span className="sk gl-sk-line" aria-hidden="true" /><span className="sk gl-sk-line gl-sk-line--short" aria-hidden="true" /></div>
      ) : (
        <>
          <section className="stk-group" aria-label="מה חסר הכי הרבה">
            <h2 className="gl-label">מה חסר הכי הרבה בחודש האחרון</h2>
            {history.top.length === 0 ? <p className="gl-note">עדיין אין דיווחים ב־30 הימים האחרונים.</p> : (
              <div className="gl-surf gl-card"><ol className="stk-top">{history.top.map((t) => (
                <li key={t.name}><strong>{t.name}</strong><small>{t.count === 1 ? 'פעם אחת' : `${t.count} פעמים`}{t.branches > 1 && ` · ${t.branches} סניפים`}</small><span className="stk-bar" aria-hidden="true"><span style={{ width: `${(t.count / most) * 100}%` }} /></span></li>
              ))}</ol></div>
            )}
          </section>
          <section className="stk-group" aria-label="מה הגיע">
            <h2 className="gl-label">מה הגיע</h2>
            {closed.length === 0 ? <p className="gl-note">עדיין לא סומן שמשהו הגיע.</p> : (
              <div className="gl-surf stk-list">{closed.map((r) => (
                <div key={r.id} className="stk-report">
                  <div className="stk-report__top"><strong>{r.name}</strong><Pill tiny tone="ok">הגיע</Pill></div>
                  <p className="stk-report__meta" suppressHydrationWarning>{nameOf.get(r.branchId)} · דווח על ידי {r.by}{r.closedAt && ` · הגיע ${agoHe(r.closedAt)}`}</p>
                  <div className="stk-actions"><button type="button" className="gl-chip gl-chip--soft" disabled={busy} onClick={() => void mark([r.id], 'open', `${r.name}: חזר לרשימה`)}><RotateCcw size={16} aria-hidden="true" />בעצם עדיין חסר</button></div>
                </div>
              ))}</div>
            )}
          </section>
        </>
      )}

      <Link href="/owner/shortages/catalog" className="gl-surf gl-row-card">
        <span className="gl-ico" aria-hidden="true"><ListPlus size={22} /></span>
        <span className="gl-row-card__copy"><strong>רשימת הפריטים</strong><small>הוספה, שינוי והסרה של פריטים וקטגוריות</small></span>
        <ChevronLeft size={18} className="gl-chev" aria-hidden="true" />
      </Link>
    </div>
  )
}
