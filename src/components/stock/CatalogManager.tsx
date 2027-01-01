'use client'

import { useId, useMemo, useState, type FormEvent } from 'react'
import { ArrowDown, ArrowUp, ChevronLeft, FolderPlus, Pencil, Plus, Search } from 'lucide-react'
import SheetShell from '@/components/SheetShell'
import Seg from '@/components/glass/Seg'
import { glassToast } from '@/components/glass/toast'
import { searchStock, stockTree, type StockCatalog, type StockCategory, type StockItem } from '@/lib/stock/search'
import { api, messageOf } from './api'
import './stock.css'

// What employees can report, kept by the owner, a general manager or the developer: add an item in its place, tap one to change it,
// tap a category's pencil to rename, move or remove it. One list for every branch.

type Sheet = { kind: 'item'; item: StockItem } | { kind: 'category'; category: StockCategory } | { kind: 'new'; parent: StockCategory | null } | null
// "How common" in three words; the number in between (the seed's 82) stays as it is unless the person picks another one.
const COMMON: { value: string; label: string; at: number }[] = [{ value: 'rare', label: 'רגיל', at: 30 }, { value: 'common', label: 'נפוץ', at: 65 }, { value: 'top', label: 'הכי נפוץ', at: 95 }]
const commonOf = (n: number) => (n >= 80 ? 'top' : n >= 50 ? 'common' : 'rare')

export default function CatalogManager({ initial }: { initial: StockCatalog }) {
  const uid = useId().replace(/:/g, '')
  const [catalog, setCatalog] = useState(initial)
  const [sheet, setSheet] = useState<Sheet>(null)
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [sure, setSure] = useState(false)
  const tree = useMemo(() => stockTree(catalog), [catalog])
  const names = useMemo(() => new Map(catalog.categories.map((c) => [c.id, c.name])), [catalog])
  const found = useMemo(() => (q.trim() ? searchStock(q, catalog, 20) : null), [q, catalog])

  async function act(body: Record<string, unknown>, message: string): Promise<boolean> {
    if (busy) return false
    setBusy(true)
    try {
      setCatalog((await api<{ catalog: StockCatalog }>('/api/owner/shortages/catalog', 'POST', body)).catalog)
      glassToast(message, 'ok')
      return true
    } catch (cause) { glassToast(messageOf(cause), 'bad'); return false } finally { setBusy(false) }
  }
  const show = (next: Sheet) => { setSure(false); setSheet(next) }
  const close = () => { if (!busy) show(null) }

  async function add(event: FormEvent<HTMLFormElement>, categoryId: string) {
    event.preventDefault()
    const form = event.currentTarget
    const name = String(new FormData(form).get('name') ?? '').trim()
    if (name && (await act({ action: 'add_item', categoryId, name }, `${name}: נוסף לרשימה`))) form.reset()
  }
  const row = (item: StockItem, where = false) => (
    <button key={item.id} type="button" className="stk-row" onClick={() => show({ kind: 'item', item })}>
      <span className="stk-row__copy"><strong>{item.name}</strong>{where && <small>{names.get(item.categoryId)}</small>}</span>
      <ChevronLeft size={17} className="gl-chev" aria-hidden="true" />
    </button>
  )
  const list = (category: StockCategory, items: StockItem[]) => (
    <div className="gl-surf stk-list">
      {items.map((i) => row(i))}
      <form className="stk-add" onSubmit={(e) => void add(e, category.id)}>
        <input name="name" className="ki-input" maxLength={60} placeholder="פריט חדש" aria-label={`פריט חדש ב${category.name}`} autoComplete="off" enterKeyHint="done" />
        <button type="submit" className="gl-chip" disabled={busy}><Plus size={17} aria-hidden="true" />הוספה</button>
      </form>
    </div>
  )

  return (
    <div className="stk">
      <div className="stk-search">
        <Search size={20} aria-hidden="true" />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value.slice(0, 60))} placeholder="חיפוש פריט לעריכה" aria-label="חיפוש פריט לעריכה" autoComplete="off" />
      </div>
      {found ? (
        found.length ? <div className="gl-surf stk-list">{found.map((i) => row(i, true))}</div> : <p className="gl-note" role="status">אין פריט כזה. אפשר להוסיף אותו בקטגוריה המתאימה.</p>
      ) : tree.map((t) => (
        <section key={t.category.id} className="stk-group" aria-label={t.category.name}>
          <div className="stk-catrow"><h2>{t.category.name}</h2><button type="button" className="stk-icon" aria-label={`עריכת הקטגוריה ${t.category.name}`} onClick={() => show({ kind: 'category', category: t.category })}><Pencil size={18} aria-hidden="true" /></button></div>
          {(t.items.length > 0 || t.groups.length === 0) && list(t.category, t.items)}
          {t.groups.map((g) => (
            <div key={g.category.id} className="stk-group">
              <div className="stk-catrow"><h3>{g.category.name}</h3><button type="button" className="stk-icon" aria-label={`עריכת תת־הקטגוריה ${g.category.name}`} onClick={() => show({ kind: 'category', category: g.category })}><Pencil size={17} aria-hidden="true" /></button></div>
              {list(g.category, g.items)}
            </div>
          ))}
          <div className="stk-actions"><button type="button" className="gl-chip gl-chip--soft" onClick={() => show({ kind: 'new', parent: t.category })}><FolderPlus size={16} aria-hidden="true" />תת־קטגוריה ב{t.category.name}</button></div>
        </section>
      ))}
      {!found && <button type="button" className="gl-chip gl-chip--soft" onClick={() => show({ kind: 'new', parent: null })}><FolderPlus size={17} aria-hidden="true" />קטגוריה חדשה</button>}

      <SheetShell open={sheet !== null} onClose={close} labelledBy={`${uid}-title`} className="gl-sheet">
        {sheet?.kind === 'item' && <ItemForm key={sheet.item.id} id={`${uid}-title`} item={sheet.item} tree={tree} busy={busy} sure={sure}
          onSave={async (v) => { if (await act({ action: 'edit_item', id: sheet.item.id, ...v }, `${v.name}: נשמר`)) show(null) }}
          onRemove={async () => { if (!sure) { setSure(true); return } if (await act({ action: 'remove_item', id: sheet.item.id }, `${sheet.item.name}: הוסר מהרשימה`)) show(null) }} />}
        {sheet?.kind === 'category' && (
          <form className="stk-sheet" key={sheet.category.id} onSubmit={(e) => { e.preventDefault(); const name = String(new FormData(e.currentTarget).get('name') ?? '').trim(); if (name) void act({ action: 'rename_category', id: sheet.category.id, name }, `${name}: נשמר`).then((ok) => { if (ok) show(null) }) }}>
            <h2 id={`${uid}-title`}>{sheet.category.parentId ? 'תת־קטגוריה' : 'קטגוריה'}</h2>
            <label className="stk-field">שם<input name="name" className="ki-input" defaultValue={sheet.category.name} maxLength={40} required /></label>
            <div className="stk-actions">
              <button type="button" className="gl-chip gl-chip--soft" disabled={busy} onClick={() => void act({ action: 'move_category', id: sheet.category.id, by: -1 }, 'הסדר עודכן')}><ArrowUp size={16} aria-hidden="true" />למעלה</button>
              <button type="button" className="gl-chip gl-chip--soft" disabled={busy} onClick={() => void act({ action: 'move_category', id: sheet.category.id, by: 1 }, 'הסדר עודכן')}><ArrowDown size={16} aria-hidden="true" />למטה</button>
            </div>
            <button type="submit" className="stk-send stk-send--wide press" disabled={busy}>שמירה</button>
            <button type="button" className="stk-danger" disabled={busy} onClick={() => { if (!sure) { setSure(true); return } void act({ action: 'remove_category', id: sheet.category.id }, `${sheet.category.name}: הוסרה`).then((ok) => { if (ok) show(null) }) }}>{sure ? 'להסיר עם כל הפריטים שבתוכה? לחיצה נוספת מסירה' : 'הסרת הקטגוריה'}</button>
          </form>
        )}
        {sheet?.kind === 'new' && (
          <form className="stk-sheet" onSubmit={(e) => { e.preventDefault(); const name = String(new FormData(e.currentTarget).get('name') ?? '').trim(); if (name) void act({ action: 'add_category', name, parentId: sheet.parent?.id ?? null }, `${name}: נוספה`).then((ok) => { if (ok) show(null) }) }}>
            <h2 id={`${uid}-title`}>{sheet.parent ? `תת־קטגוריה חדשה ב${sheet.parent.name}` : 'קטגוריה חדשה'}</h2>
            <label className="stk-field">שם<input name="name" className="ki-input" maxLength={40} required autoComplete="off" /></label>
            <button type="submit" className="stk-send stk-send--wide press" disabled={busy}>הוספה</button>
          </form>
        )}
      </SheetShell>
    </div>
  )
}

function ItemForm({ id, item, tree, busy, sure, onSave, onRemove }: { id: string; item: StockItem; tree: ReturnType<typeof stockTree>; busy: boolean; sure: boolean; onSave: (v: { name: string; categoryId: string; keywords: string[]; popularity: number }) => void; onRemove: () => void }) {
  const [name, setName] = useState(item.name)
  const [words, setWords] = useState(item.keywords.join(', '))
  const [categoryId, setCategoryId] = useState(item.categoryId)
  const [common, setCommon] = useState(commonOf(item.popularity))
  const popularity = common === commonOf(item.popularity) ? item.popularity : COMMON.find((c) => c.value === common)!.at
  return (
    <form className="stk-sheet" onSubmit={(e) => { e.preventDefault(); if (name.trim()) onSave({ name: name.trim(), categoryId, keywords: words.split(',').map((w) => w.trim()).filter(Boolean).slice(0, 12), popularity }) }}>
      <h2 id={id}>{item.name}</h2>
      <label className="stk-field">שם<input className="ki-input" value={name} maxLength={60} required onChange={(e) => setName(e.target.value)} /></label>
      <label className="stk-field">קטגוריה
        <select className="ki-input" value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
          {tree.map((t) => <optgroup key={t.category.id} label={t.category.name}>{(t.items.length > 0 || !t.groups.length) && <option value={t.category.id}>{t.category.name}</option>}{t.groups.map((g) => <option key={g.category.id} value={g.category.id}>{g.category.name}</option>)}</optgroup>)}
        </select>
      </label>
      <label className="stk-field">עוד מילים לחיפוש<input className="ki-input" value={words} maxLength={300} onChange={(e) => setWords(e.target.value)} placeholder="למשל: קולה, פחית" /><small>מה שאנשים מקלידים כשהם מתכוונים לפריט הזה, עם פסיקים ביניהם</small></label>
      <div className="stk-field"><span>כמה הוא נפוץ</span><Seg fill label="כמה הפריט נפוץ" value={common} onChange={setCommon} items={COMMON.map(({ value, label }) => ({ value, label }))} /><small>נפוצים מופיעים ראשונים בחיפוש. גם מה שמדווחים עליו הרבה עולה מעצמו.</small></div>
      <button type="submit" className="stk-send stk-send--wide press" disabled={busy}>שמירה</button>
      <button type="button" className="stk-danger" disabled={busy} onClick={onRemove}>{sure ? 'להסיר מהרשימה? לחיצה נוספת מסירה' : 'הסרת הפריט'}</button>
    </form>
  )
}
