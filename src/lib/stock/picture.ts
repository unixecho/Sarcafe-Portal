import { norm, words } from '@/lib/text/fold'
import { weightOf, type StockCatalog, type StockCategory, type StockItem } from './search'

// A picture for every item and category, chosen from its NAME (owner, 2027-01-01: "intuitive for people who are no tech or low tech").
// Nobody picks or uploads anything: a new item called "מיץ תפוזים" gets one by itself. PURE. The first rule that fits wins, so the
// specific ones come first. The pictures are real photos kept in the app (public/stock, owner 2027-01-01: "use real images"); where each
// one came from is in public/stock/SOURCES.md.

export type Picture = { photo: string; icon: string }

// [beginnings of words, photo in public/stock, emoji shown only if the photo cannot load]; "a+b" = both words are in the name
const RULES: [string, string, string][] = [
  ['כוס+אריז', 'paper-cup', '📦'], ['אריז+פיצ קרטון+פיצ מגש+פיצ', 'pizza-box', '📦'], ['אריז+מאפ שקי+מאפ שקיות+נייר', 'paper-bag', '🛍️'], ['תבלין אורגנו זעתר בזיליקום', 'oregano', '🌿'],
  ['שקיות+זבל שקיות+אשפה זבל אשפה פח', 'bin-bags', '🗑️'], ['מכס+אייס', 'ice-lid', '⚪'], ['מכס', 'lid', '⚪'], ['כוס+אייס כוס+שייק כוס+קר', 'ice-cup', '🥤'], ['כוס', 'paper-cup', '🥤'], ['נייר+קופ גליל+קופ רול+קופ קבלות', 'till-paper', '🧾'],
  ['נייר מגבות מגבונ מפיות מפית טואלט', 'hand-paper', '🧻'],
  ['חלב+שקד', 'almond-milk', '🌰'], ['חלב+סוי סויה', 'soy-milk', '🌱'], ['חלב+שיבול שיבולת', 'oat-milk', '🌾'], ['חלב+קוקוס קוקוס', 'coconut', '🥥'], ['חלב+אורז אורז', 'rice', '🍚'], ['כדור+שוקולד', 'chocolate-balls', '🟤'], ['שוקולד נוטל', 'chocolate', '🍫'], ['שוקו אבק+שוקו', 'hot-chocolate', '🍫'], ['חלב', 'milk', '🥛'],
  ['שקד אגוז', 'almond-milk', '🌰'], ['קקאו', 'cocoa', '🍫'], ['קינמון', 'cinnamon', '🍂'],
  ['אייס+קפ אייס ברד', 'iced-coffee', '🧋'], ['שייק סמוזי', 'shake', '🍓'], ['גליד ארטיק', 'ice-cream', '🍦'], ['קרח', 'ice', '🧊'],
  ['נס נסקפה', 'instant-coffee', '🥄'], ['קפה+נטול נטול', 'decaf', '☕'], ['קפה אספרסו פולי', 'coffee-beans', '☕'],
  ['פיוז תה+קר', 'iced-tea', '🍑'], ['תה חליט', 'tea', '🍵'], ['מים+טעם מים+טעמים', 'flavoured-water', '🍏'], ['סודה', 'soda', '🍾'], ['מים', 'water', '💧'],
  ['ענב תירוש', 'grape-juice', '🍇'], ['אשכול', 'grapefruit', '🍊'], ['פאנטה פנטה', 'fanta', '🍊'], ['תפוז קלמנט', 'juice', '🍊'], ['ספרייט', 'sprite', '🍋'], ['לימון לימונד', 'lemon', '🍋'], ['תפוח', 'apple', '🍎'], ['רימון גזר', 'juice', '🧃'], ['מיץ', 'juice', '🧃'],
  ['קולה פפסי פחית פחיות משקה+אנרגיה', 'cola', '🥤'], ['בירה בירות', 'beer', '🍺'], ['יין יינות', 'wine', '🍷'],
  ['קרואסון מאפ בורקס דניש', 'pastry', '🥐'], ['עוגי', 'cookies', '🍪'], ['עוג מאפין בראוניז', 'cake', '🍰'], ['דונאט סופגני', 'donut', '🍩'], ['פרעצל', 'pretzel', '🥨'], ['בייגל', 'bagel', '🥯'], ['לחם לחמ חלה חלות באגט פיתה פיתות', 'bread', '🍞'],
  ['כריך כריכ סנדוויץ', 'sandwich', '🥪'], ['טוסט', 'toast', '🍞'], ['פיצ', 'pizza', '🍕'], ['סלט', 'salad', '🥗'], ['גבינ', 'cheese', '🧀'], ['ביצ', 'egg', '🥚'], ['חמא', 'butter', '🧈'], ['טונה דג סלמון', 'tuna', '🐟'], ['עגבני קטשופ', 'tomato', '🍅'], ['מלפפ', 'cucumber', '🥒'], ['חס חסה', 'lettuce', '🥬'], ['פרי פירות', 'fruit', '🍎'], ['ירק ירקות', 'vegetables', '🥦'], ['חטיפ ביסל במב', 'snacks', '🍿'], ['סוכרי מסטיק', 'candy', '🍬'],
  ['סוכר+חומ דמררה', 'brown-sugar', '🟫'], ['סוכרזית ממתיק סטיביה', 'sweetener', '🍬'], ['סוכר', 'white-sugar', '⬜'], ['סילאן', 'silan', '🍯'], ['דבש סירופ', 'honey', '🍯'], ['מלח פלפל', 'salt', '🧂'], ['שמן זית זיתים', 'olive-oil', '🫒'],
  ['בוחש מקלות', 'stirrer', '🥢'], ['קש קשים קשיות', 'straws', '🧃'], ['מזלג סכו כפיות', 'cutlery', '🍴'], ['צלחת צלחות', 'plates', '🍽️'],
  ['כפפ', 'gloves', '🧤'], ['מטלי סמרטוט ספוג', 'cloths', '🧽'], ['רסס ריסס ספריי סבון חומר+ניקוי אקונומיקה שמפו אלכוג', 'spray', '🧴'], ['מטאט מגב', 'broom', '🧹'], ['נקיון ניקיון ניקוי', 'spray', '🧹'],
  ['סולל', 'battery', '🔋'], ['נור', 'bulb', '💡'], ['עט עטים מדבק', 'pens', '🖊️'], ['שקי שקיות', 'paper-bag', '🛍️'], ['אריז קרטון קופס', 'box', '📦'], ['קופה', 'till-paper', '🧾'], ['פרח פרחים', 'flowers', '💐'],
  ['שתיה שתייה משק', 'cola', '🥤'], ['אוכל', 'pastry', '🥐'],
]
const COMPILED = RULES.map(([list, photo, icon]) => ({ picture: { photo, icon }, any: list.split(' ').map((rule) => rule.split('+').map((w) => norm(w))) }))

// A short beginning ("קש", "דג", "עט") only counts as the whole word: "קש" is a straw, "קשר" is not.
const fits = (word: string, stem: string) => word === stem || (stem.length >= 3 && word.startsWith(stem)) || (stem.length >= 3 && /^[הלב]/.test(word) && word.slice(1).startsWith(stem) && word.length > 4)
function shownFor(text: string): Picture | null {
  const list = words(text)
  if (!list.length) return null
  return COMPILED.find((r) => r.any.some((all) => all.every((stem) => list.some((w) => fits(w, stem)))))?.picture ?? null
}
// "כוסות קטנות" and "כוסות גדולות" are one thing in two sizes: the small one has its own photo
const SMALL = ['paper-cup', 'lid']
const sized = (picture: Picture, name: string): Picture => (SMALL.includes(picture.photo) && words(name).some((w) => w.startsWith('קטנ')) ? { ...picture, photo: `${picture.photo}-small` } : picture)

const FALLBACK: Picture = { photo: 'box', icon: '📦' }
/** Every photo the rules can ask for (the QA checks that each file is there). */
export const PHOTOS = [...new Set([FALLBACK.photo, ...RULES.map(([, photo]) => photo), ...SMALL.map((photo) => `${photo}-small`)])]
export const photoUrl = (photo: string) => `/stock/${photo}.webp`
export const categoryPicture = (category: Pick<StockCategory, 'name'> | undefined, parent?: Pick<StockCategory, 'name'>): Picture => (category && shownFor(category.name)) ?? (parent && shownFor(parent.name)) ?? FALLBACK
/** By the name; then by the other words people type for it; then the picture of where it is kept. */
export function itemPicture(item: Pick<StockItem, 'name'> & Partial<Pick<StockItem, 'keywords' | 'categoryId' | 'parentItemId'>>, catalog?: StockCatalog): Picture {
  // a kind looks like the thing it is a kind of: "עוגיות שוקולד" are cookies, not a bar of chocolate
  const main = item.parentItemId ? catalog?.items.find((i) => i.id === item.parentItemId) : undefined
  if (main) return itemPicture({ ...main, parentItemId: null }, catalog)
  const byWord = shownFor(item.name) ?? (item.keywords ?? []).map(shownFor).find(Boolean)
  if (byWord) return sized(byWord, item.name)
  const category = catalog?.categories.find((c) => c.id === item.categoryId)
  return sized(categoryPicture(category, catalog?.categories.find((c) => c.id === category?.parentId)), item.name)
}

/** Where a new item probably belongs: with the item that shares a word with it, the first word first ("קולה זירו" → with the cola). */
export function guessPlace(name: string, catalog: StockCatalog): string | null {
  for (const w of words(name)) {
    if (w.length < 2) continue
    const near = (other: string) => other === w || (w.length >= 3 && other.length >= 3 && (other.startsWith(w) || w.startsWith(other)))
    const best = (list: StockItem[]) => [...list].sort((a, b) => weightOf(b) - weightOf(a))[0]?.categoryId
    const found = best(catalog.items.filter((i) => words(i.name).some(near))) ?? best(catalog.items.filter((i) => i.keywords.some((k) => words(k).some(near))))
      ?? catalog.categories.find((c) => words(c.name).some(near) && !catalog.categories.some((s) => s.parentId === c.id))?.id
    if (found) return found
  }
  return null
}
