'use client'

import { useEffect, useId, useMemo, useState, type KeyboardEvent } from 'react'
import { ArrowLeft, ArrowRight, ChevronLeft, ChevronRight, Pencil, Plus, Search, Trash2, Undo2 } from 'lucide-react'
import SheetShell from '@/components/SheetShell'
import Seg from '@/components/glass/Seg'
import { glassToast } from '@/components/glass/toast'
import { norm } from '@/lib/text/fold'
import { categoryPicture, guessPlace, itemPicture } from '@/lib/stock/picture'
import { MAX_NAME, kindLabel, kindsByItem, searchStock, stockTree, type StockCatalog, type StockCategory, type StockItem } from '@/lib/stock/search'
import { api, messageOf } from './api'
import { CategoryHead, CategoryTile, ItemTile, Pic, useOpenCategory } from './tiles'
import './stock.css'

// What employees can report, kept by the owner, a general manager or the developer. It looks like the employees' own screen (owner,
// 2027-01-01: "intuitive for people who are no tech or low tech"): the same pictures in the same places. To add: one big button, type
// the name, and the place is already suggested. To change or remove: tap the item. Removing an item can be undone. One list for every
// branch. Rare settings (search words, how common) are folded away. In words for people: a sub-category is a "קבוצה".
// An item can have kinds ("עוגיות" → chocolate, butter…): they are added one after the other in the item's own sheet.

type Tree = ReturnType<typeof stockTree>
type Sheet = { kind: 'add'; categoryId: string | null } | { kind: 'item'; item: StockItem } | { kind: 'category'; category: StockCategory } | { kind: 'new'; parent: StockCategory | null } | null
// "How common" in three words; the number in between (the seed's 82) stays as it is unless the person picks another one.
const COMMON: { value: string; label: string; at: number }[] = [{ value: 'rare', label: 'רגיל', at: 30 }, { value: 'common', label: 'נפוץ', at: 65 }, { value: 'top', label: 'הכי נפוץ', at: 95 }]
const commonOf = (n: number) => (n >= 80 ? 'top' : n >= 50 ? 'common' : 'rare')
const countHe = (n: number) => (n === 0 ? 'אין עדיין פריטים' : n === 1 ? 'פריט אחד' : `${n} פריטים`)

export default function CatalogManager({ initial }: { initial: StockCatalog }) {
  const uid = useId().replace(/:/g, '')
  const [catalog, setCatalog] = useState(initial)
  const [sheet, setSheet] = useState<Sheet>(null)
  const [q, setQ] = useState('')
  const [busy, setBusy] = useState(false)
  const [removed, setRemoved] = useState<StockItem | null>(null)
  const { openId, openCategory, closeCategory } = useOpenCategory()
  const tree = useMemo(() => stockTree(catalog), [catalog])
  const kinds = useMemo(() => kindsByItem(catalog), [catalog])
  const found = useMemo(() => (q.trim() ? searchStock(q, catalog, 21) : null), [q, catalog])
  const shown = tree.find((t) => t.category.id === openId)
  const title = `${uid}-title`

  useEffect(() => {
    if (!removed) return
    const t = window.setTimeout(() => setRemoved(null), 12_000)
    return () => window.clearTimeout(t)
  }, [removed])

  async function act(body: Record<string, unknown>, message: string): Promise<StockCatalog | null> {
    if (busy) return null
    setBusy(true)
    try {
      const next = (await api<{ catalog: StockCatalog }>('/api/owner/shortages/catalog', 'POST', body)).catalog
      setCatalog(next)
      if (message) glassToast(message, 'ok')
      return next
    } catch (cause) { glassToast(messageOf(cause), 'bad'); return null } finally { setBusy(false) }
  }
  const close = () => { if (!busy) setSheet(null) }
  async function remove(item: StockItem) {
    if (!(await act({ action: 'remove_item', id: item.id }, ''))) return
    setSheet(null)
    setRemoved(item)
  }
  // Adding the same name again brings the removed item back with everything it knew.
  async function bringBack(item: StockItem) {
    const again = item.parentItemId ? { action: 'add_kind', itemId: item.parentItemId, name: item.name } : { action: 'add_item', categoryId: item.categoryId, name: item.name }
    if (await act(again, `${item.name}: חזר לרשימה`)) setRemoved(null)
  }
  async function move(category: StockCategory, by: -1 | 1) {
    const next = await act({ action: 'move_category', id: category.id, by }, '')
    if (!next) return
    const row = next.categories.filter((c) => c.parentId === category.parentId).sort((a, b) => a.order - b.order)
    glassToast(`${category.name}: מקום ${row.findIndex((c) => c.id === category.id) + 1} מתוך ${row.length}`, 'ok')
  }

  const tile = (item: StockItem) => <ItemTile key={item.id} picture={itemPicture(item, catalog)} name={item.name} note={kindsNote(kinds.get(item.id)?.length ?? 0)} onClick={() => setSheet({ kind: 'item', item })} />
  const addTile = (categoryId: string, name: string) => (
    <button type="button" className="stk-tile stk-tile--add" aria-label={`הוספת פריט ל${name}`} onClick={() => setSheet({ kind: 'add', categoryId })}><Plus size={28} aria-hidden="true" /><strong>הוספה</strong></button>
  )
  const countOf = (t: Tree[number]) => t.items.length + t.groups.reduce((n, g) => n + g.items.length, 0)

  return (
    <div className="stk">
      <button type="button" className="stk-send stk-send--wide stk-send--big press" onClick={() => setSheet({ kind: 'add', categoryId: null })}><Plus size={21} aria-hidden="true" />הוספת פריט חדש</button>
      <div className="stk-search">
        <Search size={20} aria-hidden="true" />
        <input type="search" value={q} onChange={(e) => setQ(e.target.value.slice(0, 60))} placeholder="חיפוש פריט לשינוי או להסרה" aria-label="חיפוש פריט לשינוי או להסרה" autoComplete="off" />
      </div>

      {found ? (
        found.length ? <div className="stk-tiles">{found.map(tile)}</div> : <p className="gl-note" role="status">אין פריט כזה ברשימה. אפשר להוסיף אותו בכפתור למעלה.</p>
      ) : shown ? (
        <>
          <CategoryHead key={shown.category.id} picture={categoryPicture(shown.category)} name={shown.category.name} back="לכל הקטגוריות" onBack={closeCategory}>
            <button type="button" className="gl-chip" onClick={() => setSheet({ kind: 'category', category: shown.category })}><Pencil size={15} aria-hidden="true" />שינוי</button>
          </CategoryHead>
          {(shown.items.length > 0 || !shown.groups.length) && <div className="stk-tiles">{shown.items.map(tile)}{addTile(shown.category.id, shown.category.name)}</div>}
          {shown.groups.map((g) => (
            <section key={g.category.id} className="stk-group" aria-label={g.category.name}>
              <div className="stk-grouphead">
                <h3 className="gl-label">{g.category.name}</h3>
                <button type="button" className="gl-chip gl-chip--soft" aria-label={`שינוי הקבוצה ${g.category.name}`} onClick={() => setSheet({ kind: 'category', category: g.category })}><Pencil size={14} aria-hidden="true" />שינוי</button>
              </div>
              <div className="stk-tiles">{g.items.map(tile)}{addTile(g.category.id, g.category.name)}</div>
            </section>
          ))}
          <button type="button" className="gl-chip gl-chip--soft stk-newgroup" onClick={() => setSheet({ kind: 'new', parent: shown.category })}><Plus size={17} aria-hidden="true" />קבוצה חדשה ב{shown.category.name}</button>
        </>
      ) : null}
      <div className="stk" hidden={Boolean(found || shown)}>
        <section className="stk-group" aria-labelledby={`${uid}-cats`}>
          <h2 id={`${uid}-cats`} className="gl-label">לחצו על קטגוריה כדי לראות מה יש בה</h2>
          <div className="stk-catgrid">
            {tree.map((t) => <CategoryTile key={t.category.id} picture={categoryPicture(t.category)} name={t.category.name} hint={countHe(countOf(t))} onClick={() => openCategory(t.category.id)} />)}
            <button type="button" className="stk-cat stk-cat--add" onClick={() => setSheet({ kind: 'new', parent: null })}><Plus size={26} aria-hidden="true" /><span className="stk-cat__copy"><strong>קטגוריה חדשה</strong></span></button>
          </div>
        </section>
      </div>

      {removed && (
        <div className="gl-savebar" role="status">
          <span>{removed.name}: הוסר מהרשימה</span>
          <button type="button" className="stk-send press" disabled={busy} onClick={() => void bringBack(removed)}><Undo2 size={17} aria-hidden="true" />ביטול ההסרה</button>
        </div>
      )}

      <SheetShell open={sheet !== null} onClose={close} labelledBy={title} className="gl-sheet">
        {sheet?.kind === 'add' && <AddItem id={title} catalog={catalog} tree={tree} at={sheet.categoryId} busy={busy}
          onOpenItem={(item) => setSheet({ kind: 'item', item })}
          onAdd={async (name, categoryId) => { if (await act({ action: 'add_item', categoryId, name }, `${name}: נוסף. העובדים כבר יכולים לדווח עליו`)) { setSheet(null); setQ('') } }} />}
        {sheet?.kind === 'item' && <EditItem key={sheet.item.id} id={title} item={sheet.item} kinds={kinds.get(sheet.item.id) ?? []} catalog={catalog} tree={tree} busy={busy}
          onOpenItem={(item) => setSheet({ kind: 'item', item })}
          onAddKind={async (name) => (await act({ action: 'add_kind', itemId: sheet.item.id, name }, `${name}: נוסף. אפשר להוסיף עוד`)) !== null}
          onSave={async (v) => {
            const next = await act({ action: 'edit_item', id: sheet.item.id, ...v }, `${v.name}: נשמר`)
            if (!next) return
            const main = next.items.find((i) => i.id === sheet.item.parentItemId) // a kind goes back to its item
            setSheet(main ? { kind: 'item', item: main } : null)
          }}
          onRemove={() => void remove(sheet.item)} />}
        {sheet?.kind === 'category' && <EditCategory key={sheet.category.id} id={title} category={sheet.category} items={countOfCategory(tree, sheet.category.id)} busy={busy}
          onMove={(by) => void move(sheet.category, by)}
          onSave={async (name) => { if (await act({ action: 'rename_category', id: sheet.category.id, name }, `${name}: נשמר`)) setSheet(null) }}
          onRemove={async () => { if (await act({ action: 'remove_category', id: sheet.category.id }, `${sheet.category.name}: הוסרה`)) { setSheet(null); if (openId === sheet.category.id) closeCategory() } }} />}
        {sheet?.kind === 'new' && (
          <NewCategory id={title} parent={sheet.parent} busy={busy} onAdd={async (name) => {
            const parentId = sheet.parent?.id ?? null
            const next = await act({ action: 'add_category', name, parentId }, `${name}: נוספה. עכשיו אפשר להוסיף לה פריטים`)
            if (!next) return
            setSheet(null)
            const made = next.categories.find((c) => c.parentId === parentId && norm(c.name) === norm(name))
            if (!parentId && made) openCategory(made.id)
          }} />
        )}
      </SheetShell>
    </div>
  )
}

const kindsNote = (n: number) => (n ? <small>{n === 1 ? 'סוג אחד' : `${n} סוגים`}</small> : undefined)
const countOfCategory = (tree: Tree, id: string) => {
  const top = tree.find((t) => t.category.id === id)
  return top ? top.items.length + top.groups.reduce((n, g) => n + g.items.length, 0) : tree.flatMap((t) => t.groups).find((g) => g.category.id === id)?.items.length ?? 0
}
const placeOf = (tree: Tree, id: string | null) => {
  for (const t of tree) {
    if (t.category.id === id) return { top: t, name: t.category.name }
    const g = t.groups.find((x) => x.category.id === id)
    if (g) return { top: t, name: `${t.category.name} › ${g.category.name}` }
  }
  return null
}

/** Where an item is kept: one line that says it, and "שינוי" opens the same picture tiles. */
function Place({ tree, value, onChange, suggested }: { tree: Tree; value: string | null; onChange: (id: string) => void; suggested?: boolean }) {
  const place = placeOf(tree, value)
  const [open, setOpen] = useState(false)
  const choosing = open || !place
  return (
    <div className="stk-field">
      <span>איפה הוא נמצא?</span>
      {place && (
        <div className="stk-place"><Pic of={categoryPicture(place.top.category)} /><strong>{place.name}</strong>{!open && <button type="button" className="gl-chip" aria-label="שינוי המקום" onClick={() => setOpen(true)}>שינוי</button>}</div>
      )}
      {place && suggested && !open && <small>בחרנו לפי השם. לא נכון? לחצו ״שינוי״.</small>}
      {choosing && (
        <div className="stk-catgrid" role="group" aria-label="קטגוריות">
          {tree.map((t) => (
            <button key={t.category.id} type="button" className={`stk-cat stk-cat--pick${place?.top === t ? ' is-on' : ''}`} aria-pressed={place?.top === t} onClick={() => { onChange(!t.items.length && t.groups.length ? t.groups[0]!.category.id : t.category.id); setOpen(true) }}>
              <Pic of={categoryPicture(t.category)} /><span className="stk-cat__copy"><strong>{t.category.name}</strong></span>
            </button>
          ))}
        </div>
      )}
      {open && place && place.top.groups.length > 0 && (
        <div className="stk-field"><span>באיזו קבוצה?</span>
          <div className="stk-branches">
            {[...(place.top.items.length ? [place.top.category] : []), ...place.top.groups.map((g) => g.category)].map((c) => (
              <button key={c.id} type="button" className={`gl-chip${value === c.id ? ' is-on' : ''}`} aria-pressed={value === c.id} onClick={() => onChange(c.id)}>{c.id === place.top.category.id ? 'כללי' : c.name}</button>
            ))}
          </div>
        </div>
      )}
    </div>
  )
}

function AddItem({ id, catalog, tree, at, busy, onAdd, onOpenItem }: { id: string; catalog: StockCatalog; tree: Tree; at: string | null; busy: boolean; onAdd: (name: string, categoryId: string) => void; onOpenItem: (item: StockItem) => void }) {
  const [name, setName] = useState('')
  const [chosen, setChosen] = useState<string | null>(at)
  const clean = name.trim()
  const guess = useMemo(() => (clean.length >= 2 ? guessPlace(clean, catalog) : null), [clean, catalog])
  const place = chosen ?? guess
  const same = clean ? catalog.items.find((i) => norm(i.name) === norm(clean)) : undefined
  return (
    <form className="stk-sheet" onSubmit={(e) => { e.preventDefault(); if (clean && place && !same) onAdd(clean, place) }}>
      <h2 id={id}>פריט חדש</h2>
      <div className="stk-namerow">
        <Pic big of={itemPicture({ name: clean, categoryId: place ?? undefined }, catalog)} />
        <label className="stk-field">איך קוראים לו?<input className="ki-input" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} placeholder="למשל: קולה זירו" autoComplete="off" enterKeyHint="done" /></label>
      </div>
      {same ? (
        <div className="stk-place" role="status"><strong>{same.name} כבר נמצא ברשימה</strong><button type="button" className="gl-chip" onClick={() => onOpenItem(same)}>פתיחה</button></div>
      ) : (at || clean.length >= 2) && <Place tree={tree} value={place} onChange={setChosen} suggested={!chosen && Boolean(guess)} />}
      <button type="submit" className="stk-send stk-send--wide press" disabled={busy || !clean || !place || Boolean(same)}>{busy ? 'מוסיף…' : !clean ? 'קודם כותבים שם' : !place && !same ? 'עכשיו בוחרים איפה' : 'הוספה לרשימה'}</button>
    </form>
  )
}

/** The item's kinds, and one line to add the next: type, Enter, type, Enter. */
function Kinds({ item, kinds, busy, onAdd, onOpen }: { item: StockItem; kinds: StockItem[]; busy: boolean; onAdd: (name: string) => Promise<boolean>; onOpen: (kind: StockItem) => void }) {
  const [name, setName] = useState('')
  const clean = name.trim()
  // emptied at once, for the next name; what was refused comes back unless something else was typed meanwhile
  const add = async () => { if (!clean || busy) return; setName(''); if (!(await onAdd(clean))) setName((now) => now || clean) }
  // inside the item's own form: Enter adds the kind, it does not save and close the item
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => { if (e.key === 'Enter') { e.preventDefault(); void add() } }
  return (
    <div className="stk-field stk-kinds" role="group" aria-label={`סוגים של ${item.name}`}>
      <span>סוגים של {item.name}</span>
      <small>{kinds.length ? 'העובדים בוחרים מהם מה בדיוק נגמר. לחיצה על סוג: שינוי או הסרה.' : 'יש כמה סוגים? הוסיפו אותם כאן אחד אחד, והעובדים יבחרו מה בדיוק נגמר.'}</small>
      {kinds.length > 0 && <div className="stk-branches">{kinds.map((k) => <button key={k.id} type="button" className="gl-chip" disabled={busy} onClick={() => onOpen(k)}>{kindLabel(item.name, k.name)}<ChevronLeft size={15} aria-hidden="true" /></button>)}</div>}
      <div className="stk-kinds__add">
        <input className="ki-input" value={name} maxLength={Math.max(10, MAX_NAME - item.name.length - 1)} onChange={(e) => setName(e.target.value)} onKeyDown={onKeyDown} placeholder="למשל: שוקולד" aria-label={`סוג חדש של ${item.name}`} autoComplete="off" enterKeyHint="done" />
        <button type="button" className="gl-chip" aria-label="הוספת הסוג" disabled={busy || !clean} onClick={() => void add()}><Plus size={17} aria-hidden="true" />הוספה</button>
      </div>
    </div>
  )
}

function EditItem({ id, item, kinds, catalog, tree, busy, onSave, onRemove, onAddKind, onOpenItem }: { id: string; item: StockItem; kinds: StockItem[]; catalog: StockCatalog; tree: Tree; busy: boolean; onAddKind: (name: string) => Promise<boolean>; onOpenItem: (item: StockItem) => void; onSave: (v: { name: string; categoryId: string; keywords: string[]; popularity: number }) => void; onRemove: () => void }) {
  const [name, setName] = useState(item.name)
  const [words, setWords] = useState(item.keywords.join(', '))
  const [categoryId, setCategoryId] = useState(item.categoryId)
  const main = catalog.items.find((i) => i.id === item.parentItemId) // this one is a kind of…
  const [common, setCommon] = useState(commonOf(item.popularity))
  const popularity = common === commonOf(item.popularity) ? item.popularity : COMMON.find((c) => c.value === common)!.at
  return (
    <form className="stk-sheet" onSubmit={(e) => { e.preventDefault(); if (name.trim()) onSave({ name: name.trim(), categoryId, keywords: words.split(',').map((w) => w.trim()).filter(Boolean).slice(0, 12), popularity }) }}>
      {main && <button type="button" className="stk-open__back press" onClick={() => onOpenItem(main)}><ChevronRight size={20} aria-hidden="true" />חזרה ל{main.name}</button>}
      <h2 id={id}>{item.name}</h2>
      <div className="stk-namerow">
        <Pic big of={itemPicture({ ...item, name, categoryId }, catalog)} />
        <label className="stk-field">שם<input className="ki-input" value={name} maxLength={60} required onChange={(e) => setName(e.target.value)} /></label>
      </div>
      {!main && <Kinds item={item} kinds={kinds} busy={busy} onAdd={onAddKind} onOpen={onOpenItem} />}
      {!main && <Place tree={tree} value={categoryId} onChange={setCategoryId} />}
      <details className="stk-more">
        <summary>אפשרויות נוספות</summary>
        <label className="stk-field">עוד מילים לחיפוש<input className="ki-input" value={words} maxLength={300} onChange={(e) => setWords(e.target.value)} placeholder="למשל: קולה, פחית" /><small>איך עוד קוראים לו, עם פסיקים בין המילים</small></label>
        <div className="stk-field"><span>כמה הוא נפוץ</span><Seg fill label="כמה הפריט נפוץ" value={common} onChange={setCommon} items={COMMON.map(({ value, label }) => ({ value, label }))} /><small>פריט נפוץ מופיע ראשון. מה שמדווחים עליו הרבה עולה לבד.</small></div>
      </details>
      <button type="submit" className="stk-send stk-send--wide press" disabled={busy}>{busy ? 'שומר…' : 'שמירה'}</button>
      <button type="button" className="stk-danger" disabled={busy} onClick={onRemove}><Trash2 size={17} aria-hidden="true" />{kinds.length ? 'הסרה מהרשימה, עם כל הסוגים' : 'הסרה מהרשימה'}</button>
    </form>
  )
}

function EditCategory({ id, category, items, busy, onSave, onMove, onRemove }: { id: string; category: StockCategory; items: number; busy: boolean; onSave: (name: string) => void; onMove: (by: -1 | 1) => void; onRemove: () => void }) {
  const [name, setName] = useState(category.name)
  const [asking, setAsking] = useState(false)
  const kind = category.parentId ? 'הקבוצה' : 'הקטגוריה'
  if (asking) return (
    <div className="stk-sheet" role="alert">
      <h2 id={id}>להסיר את ״{category.name}״?</h2>
      <p>{items ? `יחד איתה יוסרו ${countHe(items)}. העובדים לא יוכלו לדווח עליהם.` : 'היא ריקה, אז שום פריט לא יוסר.'}</p>
      <button type="button" className="stk-send stk-send--wide press" disabled={busy} onClick={() => setAsking(false)}>לא, להשאיר</button>
      <button type="button" className="stk-danger" disabled={busy} onClick={onRemove}><Trash2 size={17} aria-hidden="true" />כן, להסיר</button>
    </div>
  )
  return (
    <form className="stk-sheet" onSubmit={(e) => { e.preventDefault(); if (name.trim()) onSave(name.trim()) }}>
      <h2 id={id}>{category.name}</h2>
      <label className="stk-field">שם {kind}<input className="ki-input" value={name} maxLength={40} required onChange={(e) => setName(e.target.value)} /></label>
      <div className="stk-field"><span>המקום שלה על המסך</span>
        <div className="stk-pair">
          <button type="button" className="gl-chip" disabled={busy} onClick={() => onMove(-1)}><ArrowRight size={16} aria-hidden="true" />להקדים</button>
          <button type="button" className="gl-chip" disabled={busy} onClick={() => onMove(1)}>לאחר<ArrowLeft size={16} aria-hidden="true" /></button>
        </div>
      </div>
      <button type="submit" className="stk-send stk-send--wide press" disabled={busy}>שמירה</button>
      <button type="button" className="stk-danger" disabled={busy} onClick={() => setAsking(true)}><Trash2 size={17} aria-hidden="true" />הסרת {kind}</button>
    </form>
  )
}

function NewCategory({ id, parent, busy, onAdd }: { id: string; parent: StockCategory | null; busy: boolean; onAdd: (name: string) => void }) {
  const [name, setName] = useState('')
  return (
    <form className="stk-sheet" onSubmit={(e) => { e.preventDefault(); if (name.trim()) onAdd(name.trim()) }}>
      <h2 id={id}>{parent ? `קבוצה חדשה ב${parent.name}` : 'קטגוריה חדשה'}</h2>
      <div className="stk-namerow">
        <Pic big of={categoryPicture({ name }, parent ?? undefined)} />
        <label className="stk-field">איך קוראים לה?<input className="ki-input" value={name} maxLength={40} required onChange={(e) => setName(e.target.value)} placeholder={parent ? 'למשל: בקבוקים גדולים' : 'למשל: גלידות'} autoComplete="off" /></label>
      </div>
      <button type="submit" className="stk-send stk-send--wide press" disabled={busy || !name.trim()}>{busy ? 'מוסיף…' : 'הוספה'}</button>
    </form>
  )
}
