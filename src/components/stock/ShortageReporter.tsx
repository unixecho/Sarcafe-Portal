'use client'

import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Check, CheckCircle2, MapPin, Plus, Search, Trash2, X } from 'lucide-react'
import SheetShell from '@/components/SheetShell'
import Pill from '@/components/glass/Pill'
import Seg from '@/components/glass/Seg'
import { glassToast } from '@/components/glass/toast'
import { haptic } from '@/lib/haptics'
import { agoHe, highlight, norm } from '@/lib/text/fold'
import { LEVEL_LABEL, MAX_LINES, MAX_NAME, MAX_NOTE, cleanText, popularStock, searchStock, stockTree, type StockCatalog, type StockItem, type StockLevel } from '@/lib/stock/search'
import type { StockBranch, StockReport } from '@/lib/stock/types'
import { api, messageOf } from './api'
import './stock.css'

// Reporting what ran out (owner, 2027-01-01: easy, intuitive, fast). Three taps for the common case: type "ח", tap חלב, send.
// Typing replaces the catalog with the ranked matches (Enter takes the first); without typing there are the common items and the
// categories. A tap adds the item as "נגמר"; the list at the bottom opens to change it to "עומד להיגמר" or add a note. The send
// button names the branch, always.

type Line = { key: string; itemId: string | null; name: string; level: StockLevel; note: string }
const BRANCH_KEY = 'sarcafe.stock-branch'
const COMMON = 'common'

type Answer = { open: StockReport[]; sent?: number }
const call = (method: 'GET' | 'POST' | 'DELETE', body?: unknown) => api<Answer>('/api/staff/shortages', method, body)

export default function ShortageReporter({ catalog, branches, initialOpen, fixedBranch }: { catalog: StockCatalog; branches: StockBranch[]; initialOpen: StockReport[]; fixedBranch: string | null }) {
  const uid = useId().replace(/:/g, '')
  const input = useRef<HTMLInputElement>(null)
  const [branch, setBranch] = useState<string | null>(fixedBranch ?? (branches.length === 1 ? branches[0]!.slug : null))
  const [open, setOpen] = useState(initialOpen)
  const [q, setQ] = useState('')
  const [active, setActive] = useState(0)
  const [cat, setCat] = useState(COMMON)
  const [lines, setLines] = useState<Line[]>([])
  const [tray, setTray] = useState(false)
  const [busy, setBusy] = useState(false)

  // The branch chosen last time on this phone; the send button names it, so a wrong one is seen before it is used.
  useEffect(() => {
    if (fixedBranch || branches.length < 2) return
    try { const saved = localStorage.getItem(BRANCH_KEY); if (saved && branches.some((b) => b.slug === saved)) setBranch(saved) } catch { /* not remembered */ }
  }, [branches, fixedBranch])
  function chooseBranch(slug: string) { setBranch(slug); try { localStorage.setItem(BRANCH_KEY, slug) } catch { /* not remembered */ } }

  useEffect(() => {
    const refresh = () => { if (document.visibilityState === 'visible') void call('GET').then((d) => setOpen(d.open)).catch(() => undefined) }
    document.addEventListener('visibilitychange', refresh)
    return () => document.removeEventListener('visibilitychange', refresh)
  }, [])

  const here = branches.find((b) => b.slug === branch) ?? null
  const reports = useMemo(() => (here ? open.filter((r) => r.branchId === here.id) : []), [open, here])
  const reportOf = useMemo(() => new Map(reports.filter((r) => r.itemId).map((r) => [r.itemId!, r])), [reports])
  const tree = useMemo(() => stockTree(catalog), [catalog])
  const categoryName = useMemo(() => new Map(catalog.categories.map((c) => [c.id, c.name])), [catalog])
  const typed = cleanText(q, MAX_NAME)
  const results = useMemo(() => (typed ? searchStock(typed, catalog) : []), [typed, catalog])
  // What is not in the catalog can still be reported as written.
  const free = typed.length >= 2 && !results.some((i) => norm(i.name) === norm(typed))
  const rows = results.length + (free ? 1 : 0)
  useEffect(() => setActive(0), [typed])

  const has = useCallback((itemId: string) => lines.some((l) => l.itemId === itemId), [lines])
  const toggle = useCallback((item: StockItem) => {
    haptic()
    setLines((list) => {
      if (list.some((l) => l.itemId === item.id)) return list.filter((l) => l.itemId !== item.id)
      if (list.length >= MAX_LINES) { glassToast(`אפשר לשלוח עד ${MAX_LINES} פריטים בכל פעם`, 'bad'); return list }
      return [...list, { key: item.id, itemId: item.id, name: item.name, level: 'out', note: '' }]
    })
  }, [])
  function addFree(name: string) {
    haptic()
    setLines((list) => (list.length >= MAX_LINES || list.some((l) => norm(l.name) === norm(name)) ? list : [...list, { key: `t:${norm(name)}`, itemId: null, name, level: 'out', note: '' }]))
  }
  function takeResult(index: number) {
    const item = results[index]
    if (item) { if (!has(item.id)) toggle(item) } else if (free) addFree(typed); else return
    setQ('')
    input.current?.focus()
  }
  function onKeyDown(e: KeyboardEvent<HTMLInputElement>) {
    if (!rows) return
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive((i) => Math.min(rows - 1, i + 1)) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive((i) => Math.max(0, i - 1)) }
    else if (e.key === 'Enter') { e.preventDefault(); takeResult(active) }
    else if (e.key === 'Escape') { e.preventDefault(); setQ('') }
  }
  const edit = (key: string, change: Partial<Line>) => setLines((list) => list.map((l) => (l.key === key ? { ...l, ...change } : l)))
  const drop = (key: string) => setLines((list) => { const next = list.filter((l) => l.key !== key); if (!next.length) setTray(false); return next })

  async function send() {
    if (busy || !here || !lines.length) return
    setBusy(true)
    try {
      const data = await call('POST', { branch: here.slug, items: lines.map((l) => ({ itemId: l.itemId, ...(l.itemId ? {} : { name: l.name }), level: l.level, ...(l.note.trim() ? { note: l.note.trim() } : {}) })) })
      setOpen(data.open)
      setLines([])
      setTray(false)
      setQ('')
      haptic()
      glassToast(data.sent === 1 ? `הדיווח נשלח: ${here.name}` : `${data.sent} דיווחים נשלחו: ${here.name}`, 'ok')
    } catch (cause) { glassToast(messageOf(cause, 'הדיווח לא נשלח. נסו שוב.'), 'bad') } finally { setBusy(false) }
  }
  async function takeBack(report: StockReport) {
    if (busy) return
    setBusy(true)
    try { setOpen((await call('DELETE', { id: report.id })).open); glassToast('הדיווח בוטל', 'ok') }
    catch (cause) { glassToast(messageOf(cause, 'הביטול לא הצליח. נסו שוב.'), 'bad') } finally { setBusy(false) }
  }

  const state = (item: StockItem) => {
    const report = reportOf.get(item.id)
    return report ? <Pill tiny tone={report.status === 'ordered' ? 'ok' : 'quiet'}>{report.status === 'ordered' ? 'הוזמן' : 'כבר דווח'}</Pill> : null
  }
  const itemRow = (item: StockItem) => (
    <li key={item.id}>
      <button type="button" className="stk-row" aria-pressed={has(item.id)} onClick={() => toggle(item)}>
        <span className="stk-row__copy"><strong>{item.name}</strong></span>
        {state(item)}
        <span className="stk-row__mark" aria-hidden="true">{has(item.id) ? <Check size={17} strokeWidth={3} /> : <Plus size={17} />}</span>
      </button>
    </li>
  )
  const shown = tree.find((t) => t.category.id === cat)

  return (
    <div className="stk">
      {branches.length > 1 && !fixedBranch ? (
        <section className="stk-group" aria-labelledby={`${uid}-branch`}>
          <h2 id={`${uid}-branch`} className="gl-label">{branch ? 'הסניף שלי' : 'באיזה סניף אתם?'}</h2>
          <div className="stk-branches">
            {branches.map((b) => <button key={b.slug} type="button" className={`gl-chip${branch === b.slug ? ' is-on' : ' gl-chip--soft'}`} aria-pressed={branch === b.slug} onClick={() => chooseBranch(b.slug)}><MapPin size={15} aria-hidden="true" />{b.name}</button>)}
          </div>
        </section>
      ) : null}

      <div className="stk-search">
        <Search size={20} aria-hidden="true" />
        <input
          ref={input} type="search" value={q} onChange={(e) => setQ(e.target.value.slice(0, MAX_NAME))} onKeyDown={onKeyDown}
          placeholder="מה נגמר? למשל: חלב" aria-label="חיפוש פריט שנגמר" autoComplete="off" autoCorrect="off" spellCheck={false} enterKeyHint="done"
          role="combobox" aria-expanded={rows > 0} aria-controls={`${uid}-list`} aria-autocomplete="list" aria-activedescendant={rows ? `${uid}-opt-${active}` : undefined}
        />
        {q && <button type="button" className="stk-search__clear" aria-label="ניקוי החיפוש" onClick={() => { setQ(''); input.current?.focus() }}><X size={19} aria-hidden="true" /></button>}
      </div>
      <p className="sr-only" aria-live="polite">{typed ? `${results.length} פריטים נמצאו` : ''}</p>

      {typed ? (
        rows > 0 ? (
          <div className="gl-surf stk-list" role="listbox" id={`${uid}-list`} aria-label="פריטים שנמצאו">
            {results.map((item, i) => (
              <button key={item.id} type="button" role="option" id={`${uid}-opt-${i}`} tabIndex={-1} aria-selected={i === active} className={`stk-row${i === active ? ' is-active' : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={() => takeResult(i)}>
                <span className="stk-row__copy">
                  <strong>{highlight(item.name, typed).map((p, n) => (p.m ? <mark key={n}>{p.t}</mark> : <span key={n}>{p.t}</span>))}</strong>
                  <small>{categoryName.get(item.categoryId)}</small>
                </span>
                {has(item.id) ? <Pill tiny>ברשימה</Pill> : state(item)}
                <span className="stk-row__mark" aria-hidden="true">{has(item.id) ? <Check size={17} strokeWidth={3} /> : <Plus size={17} />}</span>
              </button>
            ))}
            {free && (
              <button type="button" role="option" id={`${uid}-opt-${results.length}`} tabIndex={-1} aria-selected={active === results.length} className={`stk-row${active === results.length ? ' is-active' : ''}`} onMouseDown={(e) => e.preventDefault()} onClick={() => takeResult(results.length)}>
                <span className="stk-row__copy"><strong>הוספת ״{typed}״</strong><small>לא ברשימה? אפשר לדווח גם ככה</small></span>
                <span className="stk-row__mark" aria-hidden="true"><Plus size={17} /></span>
              </button>
            )}
          </div>
        ) : <p className="gl-note">ממשיכים להקליד…</p>
      ) : (
        <>
          <div className="stk-cats" role="group" aria-label="קטגוריות">
            <button type="button" className={`gl-chip${cat === COMMON ? ' is-on' : ' gl-chip--soft'}`} aria-pressed={cat === COMMON} onClick={() => setCat(COMMON)}>נפוצים</button>
            {tree.map((t) => <button key={t.category.id} type="button" className={`gl-chip${cat === t.category.id ? ' is-on' : ' gl-chip--soft'}`} aria-pressed={cat === t.category.id} onClick={() => setCat(t.category.id)}>{t.category.name}</button>)}
          </div>
          {shown ? (
            <>
              {shown.items.length > 0 && <ul className="gl-surf stk-list">{shown.items.map(itemRow)}</ul>}
              {shown.groups.filter((g) => g.items.length).map((g) => (
                <section key={g.category.id} className="stk-group" aria-label={g.category.name}>
                  <h2 className="gl-label">{g.category.name}</h2>
                  <ul className="gl-surf stk-list">{g.items.map(itemRow)}</ul>
                </section>
              ))}
              {!shown.items.length && !shown.groups.some((g) => g.items.length) && <p className="gl-note">אין עדיין פריטים בקטגוריה הזו. אפשר להקליד את שם הפריט בחיפוש.</p>}
            </>
          ) : <ul className="gl-surf stk-list" data-common="">{popularStock(catalog).map(itemRow)}</ul>}
        </>
      )}

      {here && !typed && (
        <section className="stk-group" aria-labelledby={`${uid}-open`}>
          <h2 id={`${uid}-open`} className="gl-label">כבר דווח ב{here.name}{reports.length > 0 && <> <Pill tiny>{reports.length}</Pill></>}</h2>
          {reports.length === 0 ? (
            <div className="gl-surf stk-empty"><CheckCircle2 size={24} className="gl-tone-ok" aria-hidden="true" /><strong>לא חסר כלום</strong><small>כשמישהו ידווח על חוסר בסניף, הוא יופיע כאן.</small></div>
          ) : (
            <div className="gl-surf stk-list">
              {reports.map((r) => (
                <div key={r.id} className="stk-report">
                  <div className="stk-report__top"><strong>{r.name}</strong>{r.status === 'ordered' ? <Pill tiny tone="ok">הוזמן</Pill> : <Pill tiny tone={r.level === 'out' ? 'bad' : undefined}>{LEVEL_LABEL[r.level]}</Pill>}</div>
                  <p className="stk-report__meta">{r.lastBy} · {agoHe(r.lastAt)}{r.times > 1 && ` · דווח ${r.times} פעמים`}</p>
                  {r.note && <p className="stk-report__note">{r.note}</p>}
                  {r.mine && <div className="stk-actions"><button type="button" className="gl-chip gl-chip--soft" disabled={busy} onClick={() => void takeBack(r)}>ביטול הדיווח שלי</button></div>}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {lines.length > 0 && (
        <>
          <div className="stk-spacer" aria-hidden="true" />
          <div className="gl-savebar" role="region" aria-label="הרשימה לשליחה">
            <button type="button" className="stk-tray" onClick={() => setTray(true)} aria-haspopup="dialog">
              <strong>{lines.length === 1 ? 'פריט אחד' : `${lines.length} פריטים`} · עריכה</strong>
              <small>{lines.map((l) => l.name).join(', ')}</small>
            </button>
            <button type="button" className="stk-send press" disabled={busy || !here} onClick={() => void send()}>{busy ? 'שולח…' : here ? `שליחה ל${here.name}` : 'בחרו סניף למעלה'}</button>
          </div>
        </>
      )}

      <SheetShell open={tray && lines.length > 0} onClose={() => setTray(false)} labelledBy={`${uid}-tray`} className="gl-sheet">
        <div className="stk-sheet">
          <h2 id={`${uid}-tray`}>מה נשלח{here ? ` ל${here.name}` : ''}</h2>
          {lines.map((l) => (
            <div key={l.key} className="stk-line">
              <div className="stk-line__top"><strong>{l.name}</strong><button type="button" className="stk-icon" aria-label={`הסרת ${l.name}`} onClick={() => drop(l.key)}><Trash2 size={19} aria-hidden="true" /></button></div>
              <Seg fill label={`מצב: ${l.name}`} value={l.level} onChange={(v) => edit(l.key, { level: v as StockLevel })} items={[{ value: 'out', label: LEVEL_LABEL.out }, { value: 'low', label: LEVEL_LABEL.low }]} />
              <input className="ki-input" value={l.note} maxLength={MAX_NOTE} onChange={(e) => edit(l.key, { note: e.target.value })} placeholder="הערה, אם צריך" aria-label={`הערה: ${l.name}`} />
            </div>
          ))}
          <button type="button" className="stk-send stk-send--wide press" disabled={busy || !here} onClick={() => void send()}>{busy ? 'שולח…' : here ? `שליחה ל${here.name}` : 'קודם בוחרים סניף'}</button>
        </div>
      </SheetShell>
    </div>
  )
}
