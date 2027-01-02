import { distance, norm, words } from '@/lib/text/fold'

// The shortages catalog and its search (owner, 2027-01-01: "once they type ח we need to autocomplete to the most popular and
// reasonable item"). PURE: the employee's screen, the owner's catalog and the QA unit stage run it.

export type StockLevel = 'out' | 'low'
export type StockCategory = { id: string; parentId: string | null; name: string; order: number }
/** `parentItemId`: this item is a KIND of another one ("עוגיות שוקולד צ׳יפס" of "עוגיות"). One level only. */
export type StockItem = { id: string; categoryId: string; parentItemId?: string | null; name: string; keywords: string[]; order: number; popularity: number; reports: number }
export type StockCatalog = { categories: StockCategory[]; items: StockItem[] }

export const LEVEL_LABEL: Record<StockLevel, string> = { out: 'נגמר', low: 'עומד להיגמר' }
export const MAX_LINES = 40
export const MAX_NAME = 60
export const MAX_NOTE = 200

/** How likely an item is to be the one meant: what the owner set, plus what the branches keep reporting (levels off, so one busy
 *  month never buries everything else). */
export const weightOf = (item: StockItem): number => item.popularity + Math.min(30, Math.log2(1 + Math.max(0, item.reports)) * 5)
/** What stands on its own on the screen: not the kinds. What the branches report of its kinds counts for the item itself. */
export function mainItems(catalog: StockCatalog): StockItem[] {
  const ids = new Set(catalog.items.map((i) => i.id))
  const fromKinds = new Map<string, number>()
  for (const i of catalog.items) if (i.parentItemId) fromKinds.set(i.parentItemId, (fromKinds.get(i.parentItemId) ?? 0) + i.reports)
  return catalog.items.filter((i) => !i.parentItemId || !ids.has(i.parentItemId)).map((i) => (fromKinds.has(i.id) ? { ...i, reports: i.reports + fromKinds.get(i.id)! } : i))
}
/** Item id → its kinds, the most needed first. */
export function kindsByItem(catalog: StockCatalog): Map<string, StockItem[]> {
  const map = new Map<string, StockItem[]>()
  for (const i of [...catalog.items].sort(byWeight)) if (i.parentItemId) map.set(i.parentItemId, [...(map.get(i.parentItemId) ?? []), i])
  return map
}
/** The name a kind is stored and reported under: "שוקולד" under "עוגיות" is "עוגיות שוקולד"; what already says it ("עוגיית חמאה") stays. */
export function kindName(item: string, kind: string): string {
  const a = words(item)[0] ?? '', b = words(kind)[0] ?? ''
  let same = 0
  while (same < a.length && a[same] === b[same]) same++
  return same >= 3 && same >= a.length / 2 ? kind : `${item} ${kind}`
}
/** What is written on its tile, under the item's own title: "שוקולד". */
export const kindLabel = (item: string, full: string): string => (full.startsWith(`${item} `) ? full.slice(item.length + 1) : full)
const byWeight = (a: StockItem, b: StockItem) => weightOf(b) - weightOf(a) || a.order - b.order || a.name.localeCompare(b.name, 'he')

function tokenScore(t: string, item: { name: string[]; keys: string[][] }): number {
  let best = 0
  const against = (list: string[], exact: number, start: number, inside: number, typo: number) => {
    for (const w of list) {
      let s = 0
      if (w === t) s = exact
      else if (w.startsWith(t)) s = start
      else if (t.length >= 3 && w.includes(t)) s = inside
      else if (t.length >= 3 && distance(t, w.slice(0, Math.max(t.length, w.length - 1)), 1) <= 1) s = typo
      if (s > best) best = s
    }
  }
  against(item.name, 100, 92, 46, 38)
  for (const k of item.keys) against(k, 84, 72, 38, 30)
  return best
}

/** The typed letters on an English keyboard ("jkc") as the Hebrew ones under the same keys ("חלב"). */
const KEYS: Record<string, string> = { t: 'א', c: 'ב', d: 'ג', s: 'ד', v: 'ה', u: 'ו', z: 'ז', j: 'ח', y: 'ט', h: 'י', f: 'כ', k: 'ל', n: 'מ', b: 'נ', x: 'ס', g: 'ע', p: 'פ', m: 'צ', e: 'ק', r: 'ר', a: 'ש', ',': 'ת', l: 'ך', o: 'ם', i: 'ן', ';': 'ף', '.': 'ץ' }
export const hebrewKeys = (q: string) => q.toLowerCase().split('').map((c) => KEYS[c] ?? c).join('')

function rank(q: string, items: StockItem[], limit: number): StockItem[] {
  const tokens = words(q)
  if (!tokens.length) return []
  const phrase = norm(q)
  const hits: { item: StockItem; score: number }[] = []
  for (const item of items) {
    const prepared = { name: words(item.name), keys: item.keywords.map(words) }
    let sum = 0
    for (const t of tokens) {
      const s = tokenScore(t, prepared)
      if (!s) { sum = 0; break }
      sum += s
    }
    if (!sum) continue
    const full = norm(item.name)
    // the whole name typed: that item and no other; otherwise a name that STARTS with the text is a little
    // ahead of one that has it further in, not ahead of a far more common one ("קפה" is פולי קפה, not the decaf)
    const start = full === phrase ? 90 : full.startsWith(phrase) ? 10 : 0
    hits.push({ item, score: sum / tokens.length + start + weightOf(item) * 0.4 })
  }
  return hits.sort((a, b) => b.score - a.score || byWeight(a.item, b.item)).slice(0, limit).map((h) => h.item)
}

/** Best first. Nothing found and the text is Latin letters: read it as a Hebrew word typed on the wrong keyboard. */
export function searchStock(q: string, catalog: StockCatalog, limit = 8): StockItem[] {
  const found = rank(q, catalog.items, limit)
  if (found.length || !/[a-z]/i.test(q)) return found
  return rank(hebrewKeys(q), catalog.items, limit)
}

/** What people report most, for the screen before anything is typed. */
export const popularStock = (catalog: StockCatalog, limit = 12): StockItem[] => mainItems(catalog).sort(byWeight).slice(0, limit)

export type StockGroup = { category: StockCategory; items: StockItem[] }
export type StockBranchOfTree = { category: StockCategory; items: StockItem[]; groups: StockGroup[] }
/** Category → sub-categories → items, in the owner's order; items by how often they are needed. */
export function stockTree(catalog: StockCatalog): StockBranchOfTree[] {
  const inOrder = (a: StockCategory, b: StockCategory) => a.order - b.order || a.name.localeCompare(b.name, 'he')
  const main = mainItems(catalog)
  const of = (id: string) => main.filter((i) => i.categoryId === id).sort(byWeight)
  return catalog.categories.filter((c) => !c.parentId).sort(inOrder).map((category) => ({
    category,
    items: of(category.id),
    groups: catalog.categories.filter((c) => c.parentId === category.id).sort(inOrder).map((sub) => ({ category: sub, items: of(sub.id) })),
  }))
}

/** A name or a note as it is stored: no control or direction-override characters, single spaces. */
export const cleanText = (value: string, max: number) => value.replace(/[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max)

/** "נגמר: חלב, מים · עומד להיגמר: סוכר לבן" — one line for the alert and for the copied order list. */
export function summarizeLines(lines: { name: string; level: StockLevel }[], max = 6): string {
  const part = (level: StockLevel) => {
    const names = lines.filter((l) => l.level === level).map((l) => l.name)
    if (!names.length) return ''
    const more = names.length - max
    return `${LEVEL_LABEL[level]}: ${names.slice(0, max).join(', ')}${more > 0 ? ` ועוד ${more}` : ''}`
  }
  return [part('out'), part('low')].filter(Boolean).join(' · ')
}
