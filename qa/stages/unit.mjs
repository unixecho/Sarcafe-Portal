// Stage 3 — unit: the pure rules behind the glass dashboards, run as the real TypeScript (transpiled, like scripts/check-*.mjs).
import fs from 'node:fs'
import path from 'node:path'
import { createRequire } from 'node:module'
import ts from 'typescript'
import { createStage, assert, startChecks } from '../lib/harness.mjs'
import { buildReport } from '../lib/report.mjs'
import { seed, stockSeed, ID, fillWeekStart, weekStart, addDays } from '../standin/seed.mjs'
import { qaShiftClock, sweepMoments, jerusalemDate, jerusalemInstant, nextDstSwitch } from '../lib/clock.mjs'
import { createStage as createProbeStage } from '../lib/harness.mjs'
import vm from 'node:vm'

const MODULES = ['src/lib/text/fold.ts', 'src/lib/features/rules.ts', 'src/lib/stock/search.ts', 'src/lib/stock/picture.ts', 'src/lib/stock/access.ts', 'src/lib/tools/index.ts', 'src/lib/tools/search.ts', 'src/lib/tools/badges.ts', 'src/lib/team-message/rules.ts', 'src/lib/push/notice-tone.ts', 'src/lib/qa/report.ts', 'src/lib/staff/access.ts', 'src/lib/checklists/developer.ts', 'src/lib/nav/dock.ts', 'src/lib/kiosk/device-settings.ts', 'src/lib/kiosk/remote-rules.ts', 'src/lib/kiosk/pin-record.ts', 'src/lib/kiosk/stock.ts', 'src/lib/kiosk/enroll.ts', 'src/lib/kiosk/menu-edit.ts', 'src/lib/qa/digest.ts']

function load(root) {
  const out = path.join(root, 'qa/.cache/unit')
  fs.rmSync(out, { recursive: true, force: true })
  for (const rel of MODULES) {
    const src = fs.readFileSync(path.join(root, rel), 'utf8')
    // the app's "@/…" path alias, resolved inside this cache (only modules listed above can be required)
    const js = ts.transpileModule(src, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2020, esModuleInterop: true } }).outputText
      .replace(/require\("@\/([^"]+)"\)/g, (_, rel) => `require(${JSON.stringify(path.join(out, 'src', rel))})`)
    const dest = path.join(out, rel.replace(/\.ts$/, '.js'))
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.writeFileSync(dest, js)
  }
  const req = createRequire(path.join(out, 'x.js'))
  const get = (rel) => req(`./${rel.replace(/\.ts$/, '.js')}`)
  return { tools: get('src/lib/tools/index.ts'), search: get('src/lib/tools/search.ts'), badges: get('src/lib/tools/badges.ts'), rules: get('src/lib/team-message/rules.ts'), tone: get('src/lib/push/notice-tone.ts'), report: get('src/lib/qa/report.ts'), dock: get('src/lib/nav/dock.ts'), features: get('src/lib/features/rules.ts'), shortages: { ...get('src/lib/stock/search.ts'), ...get('src/lib/stock/access.ts'), ...get('src/lib/stock/picture.ts') }, remote: { ...get('src/lib/kiosk/remote-rules.ts'), ...get('src/lib/kiosk/pin-record.ts') }, digest: get('src/lib/qa/digest.ts'), stock: get('src/lib/kiosk/stock.ts'), enroll: get('src/lib/kiosk/enroll.ts'), menuEdit: get('src/lib/kiosk/menu-edit.ts') }
}

export function unitStage(root) {
  const stage = createStage('unit', 'לוגיקה: החיפוש, ההודעות, הצבעים והדוח')
  let m
  const ctx = (roles, hour = 9, usage = {}) => ({ roles, hour, usage })
  const top = (q, roles, usage) => m.search.searchTools(q, ctx(roles, 9, usage))[0]?.entry.id

  stage.test('load', 'המודולים נטענים כקוד TypeScript אמיתי', 'unit', async () => { m = load(root); assert.ok(m.search.searchTools && m.rules.cleanMessage) }, { retry: false })

  // ── tool index ↔ access rules
  stage.test('index-unique', 'אינדקס הכלים: מזהים ייחודיים, כתובות פנימיות, קבוצות הבית קיימות', 'unit', async () => {
    const ids = m.tools.TOOLS.map((t) => t.id)
    assert.equal(new Set(ids).size, ids.length, 'duplicate ids')
    assert.deepEqual(m.tools.TOOLS.filter((t) => !t.href.startsWith('/') || t.href.startsWith('//')).map((t) => t.id), [], 'external href:')
    const missing = Object.values(m.tools.HOME_TOOL_GROUPS).flat().flatMap((g) => g.ids).filter((id) => !m.tools.toolById(id))
    assert.deepEqual(missing, [], 'home groups name unknown tools:')
  })
  stage.test('index-access', 'החיפוש לא מציע לאף אחד עמוד שהשרת יחסום בפניו (מול proxy.ts)', 'security', async () => {
    const mw = fs.readFileSync(path.join(root, 'src/proxy.ts'), 'utf8')
    const list = (name) => [...(mw.match(new RegExp(`const ${name} = \\[([\\s\\S]*?)\\]`))?.[1] ?? '').matchAll(/'([^']+)'/g)].map((x) => x[1])
    const opOnly = list('OP_ONLY_PREFIXES')
    assert.ok(opOnly.length > 3, 'could not read OP_ONLY_PREFIXES')
    const under = (href, prefixes) => prefixes.some((p) => href.split(/[?#]/)[0] === p || href.startsWith(`${p}/`))
    const leaks = m.tools.TOOLS.filter((t) => !t.soon && under(t.href, opOnly) && t.roles.some((r) => r !== 'op' && r !== 'dev')).map((t) => `${t.id} → ${t.href} (${t.roles})`)
    assert.deepEqual(leaks, [], 'owner-only page offered to non-owners:')
    const staffSees = m.tools.TOOLS.filter((t) => m.tools.toolVisible(t, ['staff']) && t.href.startsWith('/owner/'))
    assert.deepEqual(staffSees.map((t) => t.id), [], 'employee offered an /owner page:')
    assert.ok(!m.tools.TOOLS.filter((t) => m.tools.toolVisible(t, ['manager', 'staff'])).some((t) => t.roles.length === 1 && t.roles[0] === 'dev'), 'dev tools leak')
  })
  // The dock lives in the layouts (DockHost) and shows on tab roots only; src/lib/nav/dock.ts decides who gets which tabs.
  stage.test('dock-plan', 'הסרגל התחתון: כל אחד מקבל את הלשוניות שלו, רק בעמודי הלשוניות, ואף לשונית של עובד/ת לא מובילה לעמוד בעלים', 'security', async () => {
    const d = m.dock
    const ON = { schedule: true, checklists: true }
    const pick = (plan) => plan && { kind: plan.kind, home: plan.home }
    const owner = { role: 'owner', badge: null, via: 'google', quick: false }
    const gm = { role: 'staff', badge: 'general_manager', via: 'google', quick: false }
    const emp = { role: 'staff', badge: null, via: 'google', quick: false }
    const dev = { role: 'owner', badge: 'developer', via: 'google', quick: false }
    assert.equal(d.dockPlanFor(null, 'staff', ON), null, 'signed out')
    assert.equal(d.dockPlanFor({ ...emp, via: 'employee_code', quick: true }, 'staff', ON), null, 'a six-digit-code sign-in has no dock')
    assert.equal(d.dockPlanFor({ ...owner, quick: true }, 'owner', ON), null, 'a quick session has no dock')
    assert.deepEqual(pick(d.dockPlanFor(owner, 'owner', ON)), { kind: 'manager', home: '/owner/dashboard' })
    assert.equal(d.dockPlanFor(owner, 'staff', ON), null, 'an owner visiting a /staff page gets no employee dock')
    assert.deepEqual(pick(d.dockPlanFor(gm, 'staff', ON)), { kind: 'employee', home: '/staff' })
    assert.equal(d.dockPlanFor(gm, 'owner', ON), null, 'a general manager on an /owner page gets no owner dock')
    assert.deepEqual(pick(d.dockPlanFor(emp, 'staff', ON)), { kind: 'employee', home: '/staff' })
    assert.deepEqual(pick(d.dockPlanFor(dev, 'staff', ON)), { kind: 'manager', home: '/staff/dev' })
    const ep = d.dockPlanFor(emp, 'staff', ON)
    for (const p of ['/staff', '/staff/schedule', '/staff/checklists', '/staff/profile']) assert.ok(d.onDockRoot(ep, p), `employee dock on ${p}`)
    for (const p of ['/staff/onboarding', '/staff/checklists/abc', '/staff/schedule/givat-haviva', '/staff/pos', '/staff/dev', '/owner/dashboard']) assert.ok(!d.onDockRoot(ep, p), `no employee dock on ${p}`)
    const op = d.dockPlanFor(owner, 'owner', ON)
    for (const p of ['/owner/dashboard', '/owner/schedule', '/owner/staff', '/owner/checklists', '/owner/kiosk/control']) assert.ok(d.onDockRoot(op, p), `owner dock on ${p}`)
    for (const p of ['/owner/kiosk', '/owner/schedule/print', '/owner/checklists/x', '/owner/editor']) assert.ok(!d.onDockRoot(op, p), `no owner dock on ${p}`)
    // with both parts off (how the business runs now, 2027-01-01): no tab leads to the schedule or the checklists
    const OFF = { schedule: false, checklists: false }
    const offEmp = d.dockPlanFor(emp, 'staff', OFF)
    assert.deepEqual(offEmp.tabs, ['home', 'shortages', 'workshop', 'feedback', 'profile'], 'employee tabs while off')
    for (const p of ['/staff/schedule', '/staff/checklists']) assert.ok(!d.onDockRoot(offEmp, p), `${p} has no dock while off`)
    assert.ok(d.onDockRoot(offEmp, '/staff/shortages'), 'dock on the shortages')
    assert.deepEqual(d.dockPlanFor(owner, 'owner', OFF).tabs, ['home', 'shortages', 'staff', 'feedback', 'more'], 'owner tabs while off')
    // the employee tabs never lead to an owner-only page (the middleware's list)
    const mw = fs.readFileSync(path.join(root, 'src/proxy.ts'), 'utf8')
    const opOnly = [...(mw.match(/const OP_ONLY_PREFIXES = \[([\s\S]*?)\]/)?.[1] ?? '').matchAll(/'([^']+)'/g)].map((x) => x[1])
    assert.ok(opOnly.length > 3, 'could not read OP_ONLY_PREFIXES')
    const roots = ep.roots.map((re) => re.replace(/^\^|\$$/g, ''))
    assert.deepEqual(roots.filter((r) => opOnly.some((pfx) => r === pfx || r.startsWith(`${pfx}/`))), [], 'employee tab on an owner-only page')
  })
  stage.test('feature-rules', 'הבעלים מכבה חלק באפליקציה: עובדים לא רואים אותו בשום מקום, וערך חסר או מקולקל נחשב כבוי', 'security', async () => {
    const f = m.features
    for (const odd of [null, undefined, 'x', [], { schedule: 'true' }, { schedule: 1 }]) assert.deepEqual(f.normalizeStaffFeatures(odd), { schedule: false, checklists: false }, JSON.stringify(odd) ?? 'undefined')
    assert.deepEqual(f.normalizeStaffFeatures({ schedule: true }), { schedule: true, checklists: false })
    const off = { schedule: false, checklists: false }
    assert.deepEqual(f.visibleFeatures(off, { op: false, developer: false }), off, 'an employee')
    assert.deepEqual(f.visibleFeatures(off, { op: true, developer: false }), { schedule: true, checklists: true }, 'an owner prepares it')
    for (const role of [['staff'], ['manager', 'staff'], ['op']]) {
      const offered = m.tools.TOOLS.filter((t) => m.tools.toolVisible(t, role, off)).filter((t) => /schedule|checklist|owner\/issues/.test(t.href))
      assert.deepEqual(offered.map((t) => t.id), [], `${role}: a tool of a part that is off`)
    }
    assert.ok(!m.search.searchTools('משמרת', { roles: ['staff'], hour: 9, usage: {}, features: off }).some((x) => x.entry.feature), 'search offers a part that is off')
    assert.equal(m.search.searchTools('נגמר החלב', { roles: ['staff'], hour: 9, usage: {}, features: off })[0]?.entry.id, 'shortages-report')
  })
  // The owner's words: "once they type ח we need to autocomplete to the most popular and reasonable item". On the real catalog.
  stage.test('stock-search', 'חיפוש חוסרים: "ח" מציע חלב ראשון, ואות אחת, שגיאת כתיב, מילה נרדפת ומקלדת באנגלית מוצאות את הפריט', 'unit', async () => {
    const q = m.shortages
    const raw = stockSeed()
    assert.equal(raw.items.length, 52, 'items read from the migration')
    assert.equal(raw.categories.length, 23, 'categories read from the migration')
    const catalog = { categories: raw.categories.map((c) => ({ id: c.id, parentId: c.parent_id, name: c.name, order: c.sort_order })), items: raw.items.map((i) => ({ id: i.id, categoryId: i.category_id, name: i.name, keywords: i.keywords, order: i.sort_order, popularity: i.popularity, reports: 0 })) }
    const first = (text, c = catalog) => q.searchStock(text, c)[0]?.name
    const wanted = { ח: 'חלב', חל: 'חלב', חלב: 'חלב', 'חלב ש': 'חלב שיבולת שועל', שקד: 'חלב שקדים', סויה: 'חלב סויה', קפה: 'פולי קפה', נטול: 'קפה נטול קפאין', קולה: 'קוקה קולה', coke: 'קוקה קולה', milk: 'חלב', כוס: 'כוסות חד״פ קטנות', 'כוסות גדולות': 'כוסות חד״פ גדולות', סוכר: 'סוכר לבן', זבל: 'שקיות זבל', קרח: 'קרח לשתייה', קרואסון: 'מאפים', פנטה: 'פאנטה', jkc: 'חלב' }
    const wrong = Object.entries(wanted).filter(([text, name]) => first(text) !== name).map(([text, name]) => `${text}: wanted ${name}, got ${first(text)}`)
    assert.deepEqual(wrong, [], 'first suggestion:')
    assert.deepEqual(q.searchStock('', catalog), [], 'nothing typed')
    assert.deepEqual(q.searchStock('!!!', catalog), [], 'only signs')
    // every letter that starts an item's name finds something at once
    for (const letter of new Set(catalog.items.map((i) => i.name[0]))) assert.ok(q.searchStock(letter, catalog).length, `nothing for ${letter}`)
    // what the branches keep reporting climbs by itself
    const busy = { ...catalog, items: catalog.items.map((i) => (i.name === 'סוכר חום' ? { ...i, reports: 60 } : i)) }
    assert.equal(first('סוכר', busy), 'סוכר חום', 'a much-reported item')
    assert.equal(q.popularStock(catalog)[0].name, 'חלב')
    // a big catalog stays instant
    const many = { ...catalog, items: Array.from({ length: 1000 }, (_, i) => ({ ...catalog.items[i % 52], id: String(i), name: `${catalog.items[i % 52].name} ${i}` })) }
    const t0 = performance.now(); for (let i = 0; i < 20; i++) q.searchStock('חלב ש', many)
    assert.ok((performance.now() - t0) / 20 < 40, 'slower than 40 ms on 1,000 items')
  })
  stage.test('stock-kinds', 'סוגים של פריט: השם המלא בדיווח, השם הקצר על התמונה, הסוגים לא מציפים את המסך, והחיפוש מוצא אותם', 'unit', async () => {
    const q = m.shortages
    const raw = stockSeed()
    const items = raw.items.map((i) => ({ id: i.id, categoryId: i.category_id, parentItemId: null, name: i.name, keywords: i.keywords, order: i.sort_order, popularity: i.popularity, reports: 0 }))
    const cookies = items.find((i) => i.name === 'עוגיות')
    const names = { שוקולד: 'עוגיות שוקולד', 'שוקולד צ׳יפס': 'עוגיות שוקולד צ׳יפס', 'עוגיות שיבולת שועל': 'עוגיות שיבולת שועל', 'עוגיית חמאה': 'עוגיית חמאה', עדינות: 'עוגיות עדינות' }
    for (const [typed, full] of Object.entries(names)) assert.equal(q.kindName('עוגיות', typed), full)
    assert.deepEqual(Object.values(names).map((n) => q.kindLabel('עוגיות', n)), ['שוקולד', 'שוקולד צ׳יפס', 'שיבולת שועל', 'עוגיית חמאה', 'עדינות'])
    const kinds = ['שוקולד', 'חמאה', 'טחינה'].map((n, i) => ({ ...cookies, id: `k${i}`, parentItemId: cookies.id, name: q.kindName('עוגיות', n), keywords: [], popularity: 10, reports: n === 'חמאה' ? 40 : 0 }))
    const catalog = { categories: raw.categories.map((c) => ({ id: c.id, parentId: c.parent_id, name: c.name, order: c.sort_order })), items: [...items, ...kinds] }
    const shown = q.stockTree(catalog).flatMap((t) => [...t.items, ...t.groups.flatMap((g) => g.items)])
    assert.equal(shown.length, 52, 'the kinds are inside their item, not next to it')
    assert.equal(shown.find((i) => i.id === cookies.id).reports, 40, 'reports of its kinds count for the item')
    assert.ok(!q.popularStock(catalog, 60).some((i) => i.parentItemId), 'a kind among the common items')
    assert.deepEqual(q.kindsByItem(catalog).get(cookies.id).map((k) => k.name)[0], 'עוגיות חמאה', 'the most reported kind first')
    assert.equal(q.searchStock('עוגיות', catalog)[0].name, 'עוגיות')
    assert.equal(q.searchStock('טחינה', catalog)[0].name, 'עוגיות טחינה')
    assert.equal(q.itemPicture(kinds[0], catalog).photo, 'cookies', 'looks like a cookie, not like chocolate')
    // its item is gone from the list: it is still there to report
    assert.ok(q.mainItems({ ...catalog, items: kinds }).length === 3)
  })
  stage.test('stock-pictures', 'לכל פריט וקטגוריה יש תמונה לפי השם, ופריט חדש מקבל הצעה נכונה למקום שלו', 'unit', async () => {
    const q = m.shortages
    const raw = stockSeed()
    const catalog = { categories: raw.categories.map((c) => ({ id: c.id, parentId: c.parent_id, name: c.name, order: c.sort_order })), items: raw.items.map((i) => ({ id: i.id, categoryId: i.category_id, name: i.name, keywords: i.keywords, order: i.sort_order, popularity: i.popularity, reports: 0 })) }
    const pic = (name) => q.itemPicture({ name }, catalog).photo
    const plain = catalog.items.filter((i) => q.itemPicture(i, catalog).photo === 'box').map((i) => i.name)
    assert.deepEqual(plain, [], 'items with only the plain box:')
    assert.deepEqual(catalog.categories.filter((c) => !c.parentId && q.categoryPicture(c).photo === 'box').map((c) => c.name), [], 'categories with only the plain box:')
    const wanted = { חלב: 'milk', 'חלב שקדים': 'almond-milk', מים: 'water', עוגיות: 'cookies', פיצות: 'pizza', 'אריזות לפיצה': 'pizza-box', 'שקיות זבל': 'bin-bags', כפפות: 'gloves', קשים: 'straws', 'קולה זירו': 'cola', 'מיץ תפוזים': 'juice', 'מיץ טבעי גרופר': 'juice', 'גלידת וניל': 'ice-cream', 'כוסות לאייסים': 'ice-cup', 'מכסים לאייסים': 'ice-lid', 'קפה נטול קפאין': 'decaf', 'כדורי שוקולד': 'chocolate-balls', 'אבקה לשוקו': 'hot-chocolate', 'שוקולד מריר': 'chocolate', 'פולי קפה': 'coffee-beans', 'שלט לדלת': 'box' }
    assert.deepEqual(Object.entries(wanted).filter(([n, i]) => pic(n) !== i).map(([n, i]) => `${n}: wanted ${i}, got ${pic(n)}`), [], 'pictures:')
    // two things on the list never look the same, not even the small and large cups
    const seen = new Map()
    for (const i of catalog.items) { const p = q.itemPicture(i, catalog), k = p.photo; seen.set(k, [...(seen.get(k) ?? []), i.name]) }
    assert.deepEqual([...seen.values()].filter((l) => l.length > 1), [], 'items that share a photo:')
    // every photo is in the app, is a real WebP and is small enough for a phone on a weak signal
    const photos = q.PHOTOS.map((name) => { const file = path.join(root, 'public', 'stock', `${name}.webp`); return { name, bytes: fs.existsSync(file) ? fs.readFileSync(file) : null } })
    assert.deepEqual(photos.filter((f) => !f.bytes || f.bytes.subarray(8, 12).toString() !== 'WEBP' || f.bytes.length > 40_000).map((f) => f.name), [], 'photos missing, broken or too heavy:')
    const sources = fs.readFileSync(path.join(root, 'public', 'stock', 'SOURCES.md'), 'utf8')
    assert.deepEqual(q.PHOTOS.filter((name) => !sources.includes(`| ${name} |`)), [], 'photos without a recorded source:')
    assert.deepEqual(['כוסות קטנות', 'כוסות גדולות', 'כוסות'].map((n) => q.itemPicture({ name: n }).photo), ['paper-cup-small', 'paper-cup', 'paper-cup'])
    const where = (name) => catalog.categories.find((c) => c.id === q.guessPlace(name, catalog))?.name ?? null
    const places = { 'קולה זירו': 'פחיות', 'מיץ תפוזים': 'מיצים ותה קר', 'חלב קוקוס': 'חלב רגיל', 'כוסות לשייק': 'כוסות ומכסים', 'סוכר קנים': 'סוכר וממתיקים', 'פיצה אישית': 'כריכים, טוסטים ופיצות', 'חלה לשבת': null, 'ברגים': null, '': null }
    assert.deepEqual(Object.entries(places).filter(([n, p]) => where(n) !== p).map(([n, p]) => `${n}: wanted ${p}, got ${where(n)}`), [], 'suggested places:')
  })
  stage.test('stock-access', 'חוסרים: עובד/ת מדווח/ת בסניף שלו/ה, מנהל/ת עוקב/ת בסניף שלו/ה, בעלים ומפתח/ת בכולם; פניות: בעלים ומפתח/ת בלבד', 'security', async () => {
    const a = m.shortages
    const owner = { role: 'owner', badge: null, branch_id: null }, gm = { role: 'employee', badge: 'general_manager', branch_id: 'x' }, emp = { role: 'employee', badge: null, branch_id: 'x' }, roam = { role: 'employee', badge: null, branch_id: null }, dev = { role: 'employee', badge: 'developer', branch_id: 'x' }
    assert.deepEqual([owner, gm, emp, roam, dev].map((p) => a.canReportAt(p, 'y')), [true, false, false, true, false], 'report at another branch')
    assert.deepEqual([owner, gm, emp, roam, dev].map((p) => a.canTrackBranch(p, 'x')), [true, true, false, false, true], 'follow a branch')
    assert.equal(a.canTrackBranch(gm, 'y'), false, 'a manager follows another branch')
    assert.deepEqual([owner, gm, emp, dev].map((p) => a.canManageStock(p)), [true, true, false, true], 'keep the catalog')
    assert.deepEqual([owner, gm, emp, dev].map((p) => a.canReadStaffFeedback(p)), [true, false, false, true], 'read the team messages')
  })
  stage.test('kiosk-pin-rules', 'קוד צוות לקיוסק מלוח הבקרה: רק 6–8 ספרות שאי אפשר לנחש, ונשמר רק כרשומה של האפליקציה', 'security', async () => {
    const r = m.remote
    for (const bad of ['12345', '123456789', '12a456', '111111', '123456', '654321', '890123', '', '000000']) assert.ok(r.pinProblem(bad), `${bad} refused`)
    for (const good of ['583917', '1029384', '90817263']) assert.equal(r.pinProblem(good), null, `${good} accepted`)
    const rec = r.pinRecord('583917')
    assert.ok(r.PIN_RECORD.test(rec) && !rec.includes('583917'), 'the app\'s record format, without the PIN')
    assert.ok(r.pinMatches(rec, '583917') && !r.pinMatches(rec, '583918'), 'opens with that PIN only')
    assert.ok(r.pinRecord('583917') !== rec, 'a new salt every time')
    assert.ok(!r.remoteActionSchema.safeParse({ action: 'command', slug: 'givat-haviva-1', kind: 'shell' }).success, 'unknown command refused')
    assert.ok(!r.remoteActionSchema.safeParse({ action: 'pin', slug: '../x', pin: '583917', confirm: '583917' }).success, 'bad tablet name refused')
    assert.equal(r.readCommand({ id: 'x', kind: 'reload', at: 'now' })?.kind, 'reload')
    assert.equal(r.readCommand({ id: 'x', kind: 'rm', at: 'now' }), null, 'a stored unknown kind is ignored')
  })
  stage.test('kiosk-stock-rules', 'מלאי מהקיוסק: רק הקטגוריות של המלאי החי, מצב כל סוג (כמות 0 = אזל), ורק פריט מהרשימה ניתן לעדכון', 'unit', async () => {
    const s = m.stock
    const doc = { categories: [
      { id: 'hot', title: { he: 'קפה חם' }, items: [{ uid: 'c1', he: 'הפוך' }] },
      { id: 'p', title: { he: 'מאפים' }, liveOnTablet: true, items: [{ uid: 'p1', he: 'מאפה', types: [{ uid: 't1', he: 'גבינית', quantity: 0 }, { uid: 't2', he: 'שקדים', available: false }, { uid: 't3', he: 'קינמון', quantity: 2 }] }, { he: 'בלי מזהה' }] },
    ] }
    const view = s.stockView(doc)
    assert.deepEqual(view.map((c) => c.name), ['מאפים'], 'only live categories')
    assert.equal(view[0].items.length, 1, 'an item without a uid is left out')
    assert.deepEqual(view[0].items[0].types.map((t) => [t.available, t.quantity]), [[false, 0], [false, null], [true, 2]], 'count 0 and the flag both mean sold out')
    assert.equal(s.stockLabel(doc, 'p1', 't3'), 'מאפה — קינמון')
    assert.equal(s.stockLabel(doc, 'c1', null), null, 'a non-live item cannot be written')
    assert.equal(s.stockLabel(doc, 'p1', 'nope'), null)
    assert.deepEqual(s.stockView(null), [])
    const ok = (b) => s.kioskStockWriteSchema.safeParse(b).success
    assert.ok(ok({ itemUid: 'p1', typeUid: 't1', quantity: 3 }) && ok({ itemUid: 'p1', available: false }))
    assert.ok(!ok({ itemUid: 'p1' }) && !ok({ itemUid: 'p1', quantity: -1 }) && !ok({ itemUid: 'p1', quantity: 1000 }) && !ok({ itemUid: 'a b', available: true }) && !ok({ itemUid: 'p1', available: true, menu: 'x' }), 'bad input refused')
  })
  stage.test('kiosk-install-rules', 'אשף ההתקנה: ה־QR ש־Android קורא (רכיב, הורדה, טביעת התעודה בפורמט הנכון, Wi‑Fi), וקלט לא תקין נדחה', 'unit', async () => {
    const e = m.enroll
    assert.equal(e.certChecksum('00'.repeat(31) + 'ff'), Buffer.from('00'.repeat(31) + 'ff', 'hex').toString('base64url'), 'URL-safe base64, no padding')
    assert.equal(e.certChecksum('nothex'), null)
    const q = JSON.parse(e.provisioningPayload({ apkUrl: 'https://x/a.apk', certSha256: 'ab'.repeat(32), code: 'c'.repeat(43), portal: 'https://x', wifi: { ssid: 'n', security: 'NONE', password: 'ignored' } }))
    assert.equal(q['android.app.extra.PROVISIONING_DEVICE_ADMIN_COMPONENT_NAME'], 'il.co.sarcafe.kiosk/.KioskAdminReceiver')
    assert.equal(q['android.app.extra.PROVISIONING_LEAVE_ALL_SYSTEM_APPS_ENABLED'], true)
    assert.equal(q['android.app.extra.PROVISIONING_WIFI_PASSWORD'], undefined, 'an open network carries no password')
    assert.deepEqual(q['android.app.extra.PROVISIONING_ADMIN_EXTRAS_BUNDLE'], { enroll: 'c'.repeat(43), portal: 'https://x' })
    let threw = false; try { e.provisioningPayload({ apkUrl: 'x', certSha256: 'bad', code: 'c', portal: 'x' }) } catch { threw = true }
    assert.ok(threw, 'a bad certificate digest is refused')
    const ok = (b) => e.installRequestSchema.safeParse(b).success
    const base = { branchId: '123e4567-e89b-42d3-a456-426614174000', slug: 'gh-2', name: 'קיוסק', pin: '583917', confirm: '583917' }
    assert.ok(ok(base) && ok({ ...base, wifi: { ssid: 'a', password: 'b' } }))
    assert.ok(!ok({ ...base, slug: 'A B' }) && !ok({ ...base, extra: 1 }) && !ok({ ...base, wifi: { ssid: 'x'.repeat(33) } }), 'bad input refused')
    assert.ok(e.enrollRequestSchema.safeParse({ code: 'a'.repeat(43) }).success && !e.enrollRequestSchema.safeParse({ code: 'a'.repeat(42) }).success)
  })
  stage.test('kiosk-menu-edit-rules', 'עורך התפריט בקיוסק: עץ התפריט, מציאת פריט/סוג, ומה מותר לשלוח (שם, מחיר, פעולות)', 'unit', async () => {
    const e = m.menuEdit
    const doc = { categories: [{ id: 'p', title: { he: 'מאפים' }, items: [{ uid: 'a', he: 'מאפה', price: 12, types: [{ uid: 't', he: 'גבינית', priceDelta: 2 }] }, { he: 'בלי מזהה' }] }] }
    const tree = e.menuTree(doc)
    assert.deepEqual(tree[0].items.map((i) => [i.name, i.price, i.types.length]), [['מאפה', '12', 1]], 'items without an id are left out; prices as text')
    assert.deepEqual(e.findEntry(doc, 'a', 't'), { label: 'מאפה — גבינית', hasTypes: true })
    assert.equal(e.findEntry(doc, 'nope'), null)
    assert.equal(e.itemOfType(doc, 't'), 'a')
    const ok = (b) => e.menuEditSchema.safeParse(b).success
    assert.ok(ok({ op: 'update', itemUid: 'a', price: '14.5' }) && ok({ op: 'update', itemUid: 'a', price: '20/24' }) && ok({ op: 'add_item', categoryId: 'p', name: 'x' }))
    assert.ok(!ok({ op: 'update', itemUid: 'a', price: '-1' }) && !ok({ op: 'update', itemUid: 'a', price: '₪14' }) && !ok({ op: 'add_item', categoryId: 'p', name: '   ' }) && !ok({ op: 'nuke' }), 'bad input refused')
    assert.ok(e.isEmptyEdit(e.menuEditSchema.parse({ op: 'update', itemUid: 'a' })) && !e.isEmptyEdit(e.menuEditSchema.parse({ op: 'update', itemUid: 'a', name: 'b' })))
  })
  stage.test('qa-digest', 'הודעת 07:00: הודעה אחת, שני דוחות, עבר/נכשל, וקישור לבעיות כשמשהו נכשל; דוח שלא הגיע = כישלון', 'unit', async () => {
    const d = m.digest
    const pass = { id: 'a', status: 'pass', passed: 100, tests: 101, failed: 0, skipped: 1 }
    const fail = { id: 'b', status: 'fail', passed: 40, tests: 43, failed: 3, skipped: 0 }
    const ok = d.composeDigest({ dashboard: pass, kiosk: { ...pass, id: 'c' } })
    assert.equal(ok.status, 'pass'); assert.equal(ok.kind, 'dev.qa_digest_pass'); assert.equal(ok.url, '/staff/dev/qa')
    assert.ok(ok.body.includes('לוח הבקרה: עבר 100/100') && ok.body.includes('הקיוסק: עבר'), ok.body)
    const k = d.composeDigest({ dashboard: pass, kiosk: fail })
    assert.equal(k.status, 'fail'); assert.equal(k.kind, 'dev.qa_digest_fail')
    assert.equal(k.url, '/staff/dev/qa?suite=kiosk&focus=problems', 'opens the failing suite at its problems')
    assert.ok(k.title.includes('הקיוסק נכשל') && k.body.includes('3 בדיקות'), `${k.title} / ${k.body}`)
    const missing = d.composeDigest({ dashboard: null, kiosk: pass })
    assert.equal(missing.status, 'fail', 'a report that did not arrive is a failure')
    assert.ok(missing.body.includes('הדוח לא הגיע'))
    assert.ok(/^\/(?!\/)[A-Za-z0-9/_\-?=&%.]*$/.test(k.url), 'the link survives the push link filter (no #)')
    assert.equal(d.israelDay(new Date('2026-11-05T23:30:00Z')), '2026-11-06', 'the day is Israel\'s')
  })
  stage.test('roles-for', 'תפקידים לפי מי שמחובר: בעלים, מנהל/ת סניף, עובד/ת, מפתח', 'unit', async () => {
    assert.deepEqual(m.tools.toolRolesFor({ op: true, manager: true, developer: false }), ['op', 'manager'])
    assert.deepEqual(m.tools.toolRolesFor({ op: false, manager: true, developer: false }), ['manager', 'staff'])
    assert.deepEqual(m.tools.toolRolesFor({ op: false, manager: false, developer: true }), ['staff', 'dev'])
  })

  // ── search engine
  stage.test('search-hebrew', 'חיפוש בעברית: התאמה, תחילית ה/ב/ל, שגיאות כתיב, אנגלית ומילים נרדפות', 'unit', async () => {
    const owner = ['op', 'manager']
    assert.equal(top('סידור', owner), 'schedule-manage')
    assert.equal(top('בסידור', owner), 'schedule-manage', 'prefix ב')
    assert.equal(top('סדיור', owner), 'schedule-manage', 'typo')
    assert.equal(top('menu', owner), 'menu-editor', 'english')
    assert.equal(top('משלוח חלב', owner), 'compose', 'partial words')
    assert.equal(top('תלוש', ['staff']), 'payslip')
    assert.equal(top('תלוש', owner), 'staff-list')
    assert.ok(!m.search.searchTools('תלוש', ctx(owner)).some((r) => r.entry.id === 'payslip'), 'an owner is not offered employee-only tools')
    assert.ok(m.search.searchTools('תלוש', ctx(['manager', 'staff'])).some((r) => r.entry.id === 'payslip'), 'a general manager keeps their own tools')
    assert.equal(top('החלפה', ['staff']), 'swap')
    assert.equal(m.search.searchTools('xqzw', ctx(owner)).length, 0, 'nonsense finds nothing')
  })
  stage.test('search-complete', 'השלמה אוטומטית והצעה "התכוונת ל"', 'unit', async () => {
    assert.equal(m.search.completeTools('סיד', ctx(['op', 'manager']))[0], 'סידור עבודה')
    assert.equal(m.search.didYouMean('סדור עבדה', ctx(['op', 'manager'])), 'סידור עבודה')
    assert.equal(m.search.didYouMean('zzzz', ctx(['op'])), null)
  })
  stage.test('search-context', 'הצעות לפי שעה, תפקיד והיסטוריה (צ׳קליסט פתיחה בבוקר, סגירה בערב)', 'unit', async () => {
    assert.equal(m.search.suggestTools(ctx(['staff'], 8))[0].entry.id, 'checklist-open')
    assert.equal(m.search.suggestTools(ctx(['staff'], 21))[0].entry.id, 'checklist-close')
    const usage = { workshop: { n: 40, t: Date.now() - 60_000 } }
    assert.ok(m.search.suggestTools(ctx(['staff'], 13, usage)).slice(0, 2).some((h) => h.entry.id === 'workshop'), 'heavy use rises')
    assert.ok(!m.search.suggestTools(ctx(['staff'], 13)).some((h) => h.entry.roles.every((r) => r === 'op')), 'employees never get owner tools')
  })
  stage.test('search-clean', 'מה שנשמר מחיפוש מנוקה (תווי כיוון ובקרה, אורך)', 'security', async () => {
    assert.equal(m.search.cleanQuery('‮סידור\u0000'), 'סידור')
    assert.equal(m.search.cleanQuery('א'), null)
    assert.equal(m.search.cleanQuery('x'.repeat(200)).length, 60)
    assert.equal(m.search.cleanQuery(42), null)
  })

  // ── team message rules
  stage.test('message-clean', 'הודעה לצוות: מנוקה מתווים מוסתרים וזיוף כיוון, עד 280 תווים', 'security', async () => {
    const c = m.rules.cleanMessage
    assert.equal(c('  מגיע   משלוח\nחלב  '), 'מגיע משלוח חלב')
    assert.equal(c('שלום‮םלוש'), 'שלוםםלוש', 'RTL override removed')
    assert.equal(c('a​b﻿c'), 'abc', 'zero-width removed')
    assert.equal(c('   '), null)
    assert.equal(c('x'.repeat(281)), null)
    assert.equal(c('x'.repeat(280))?.length, 280)
    assert.equal(c('☕ קפה ✓'), '☕ קפה ✓', 'emoji kept')
    assert.equal(c(null), null)
  })
  stage.test('message-title', 'כותרת ההודעה: שם השולח בלבד, בלי תווים מוסתרים', 'unit', async () => {
    assert.equal(m.rules.messageTitle('גלית'), 'הודעה מגלית')
    assert.equal(m.rules.messageTitle(null), 'הודעה מההנהלה')
    assert.equal(m.rules.messageTitle('‮גלית​'), 'הודעה מגלית')
  })
  stage.test('message-window', 'אפשר לכוון למשמרת מאתמול ועד שבועיים קדימה בלבד', 'unit', async () => {
    const t = '2026-11-05'
    assert.ok(m.rules.shiftDateAllowed('2026-11-04', t))
    assert.ok(!m.rules.shiftDateAllowed('2026-11-03', t))
    assert.ok(m.rules.shiftDateAllowed('2026-11-19', t))
    assert.ok(!m.rules.shiftDateAllowed('2026-11-20', t))
  })
  stage.test('message-team', '"כל הצוות": עובדי הסניף ועובדי כל הסניפים, בלי מי שכובה בסניף ובלי לא פעילים', 'unit', async () => {
    const off = new Set(['x'])
    assert.ok(m.rules.inBranchTeam({ branch_id: 'b', active: true }, 'b', off, 'a'))
    assert.ok(m.rules.inBranchTeam({ branch_id: null, active: true }, 'b', off, 'a'))
    assert.ok(!m.rules.inBranchTeam({ branch_id: 'c', active: true }, 'b', off, 'a'))
    assert.ok(!m.rules.inBranchTeam({ branch_id: null, active: true }, 'b', off, 'x'), 'switched off')
    assert.ok(!m.rules.inBranchTeam({ branch_id: 'b', active: false }, 'b', off, 'a'), 'inactive')
  })
  stage.test('message-summary', 'השורה "יישלח ל…" אומרת בדיוק מי יקבל ומי לא', 'unit', async () => {
    const s = m.rules.summaryLine
    assert.match(s({ audience: 'all', branchName: 'מאור', reachable: 3, total: 5 }), /ל־3 עובדים במאור .*2 לא הפעילו התראות/)
    assert.match(s({ audience: 'shift', branchName: 'x', reachable: 0, total: 2, shiftName: 'm' }), /אף אחד/)
    assert.match(s({ audience: 'one', branchName: 'x', reachable: 1, total: 1, person: 'דנה' }), /רק ל־דנה/)
  })

  // ── tones and pills
  stage.test('tones', 'התראות חיוביות בירוק ושליליות באדום (לפי סוג, ואם אין — לפי הכותרת)', 'unit', async () => {
    const t = m.tone.noticeTone
    assert.equal(t('schedule.published', ''), 'ok')
    assert.equal(t('swap.declined', ''), 'bad')
    assert.equal(t('timeoff.decided', 'יום החופש אושר'), 'ok')
    assert.equal(t('timeoff.decided', 'בקשת יום החופש נדחתה'), 'bad')
    assert.equal(t('staff.message', 'הודעה מגלית'), 'neutral')
    assert.equal(t('checklist.late', ''), 'bad')
  })
  stage.test('badges', 'הגלולות ("2 בקשות") מוצגות רק כשיש מספר אמיתי', 'unit', async () => {
    const b = m.badges.toolBadges
    const stats = { outOfStockCount: { known: true, value: 2 }, hasUnpublishedChanges: { known: true, value: true }, categoryCount: { known: true, value: 4 } }
    const out = b({ stats, shortages: 3, requests: 2 })
    assert.equal(out['schedule-manage'], '2 בקשות')
    assert.equal(out.issues, '3 לטיפול')
    assert.equal(out['tablet-avail'], '2 אזלו')
    assert.deepEqual(b({ stats: { outOfStockCount: { known: false, value: 0 }, hasUnpublishedChanges: { known: false, value: false } }, shortages: null, requests: 0 }), {}, 'unknown numbers make no pill')
  })
  stage.test('expected-actual', 'הדוח: כל בדיקה כותבת מה היה צפוי ומה קרה בפועל; כישלון מוצג קודם, גם שגיאה שאינה בדיקה; והדוח עומד בחוזה', 'unit', async () => {
    const inner = createStage('demo', 'demo')
    inner.test('ok', 'עוברת', 'unit', async () => { assert.status({ status: 401 }, 401, 'בלי חיבור'); assert.equal(3, 3, 'כמות') })
    inner.test('bad', 'נכשלת', 'unit', async () => { assert.equal('a', 'a', 'שם'); assert.equal(2, 5, 'כמות') }, { retry: false })
    inner.test('crash', 'קורסת', 'unit', async () => { throw new Error('boom') }, { retry: false })
    const r = await inner.run({ log: () => {} })
    startChecks() // the demo stage used the same recorder; this test's own checks start here
    const [ok, bad, crash] = r.tests
    assert.deepEqual(ok.checks.map((c) => [c.what, c.expected, c.actual, c.ok]), [['בלי חיבור', 'HTTP 401', 'HTTP 401', true], ['כמות', '3', '3', true]], 'a passing test keeps its checks')
    assert.deepEqual([bad.checks[0].what, bad.checks[0].expected, bad.checks[0].actual, bad.checks[0].ok], ['כמות', '5', '2', false], 'the failing check comes first')
    assert.equal(crash.checks[0].actual, 'boom', 'an error that is not a check is shown as one')
    const report = buildReport({ suite: 'dashboard', stages: [r], startedAt: new Date().toISOString(), source: 'local', commit: null, ref: null, host: 'local', metrics: {}, previous: null })
    const parsed = m.report.QaReport.safeParse(report)
    assert.ok(parsed.success, `the report with checks fits the contract ${parsed.success ? '' : JSON.stringify(parsed.error.issues[0])}`)
  })
  stage.test('report-contract', 'חוזה הדוח: הדוח שנשלח עם הקוד תקין, ושדה לא מוכר נדחה', 'unit', async () => {
    const shipped = JSON.parse(fs.readFileSync(path.join(root, 'qa/reports/latest.json'), 'utf8'))
    const ok = m.report.QaReport.safeParse(shipped)
    assert.ok(ok.success, ok.success ? '' : JSON.stringify(ok.error.issues.slice(0, 3)))
    assert.ok(!m.report.QaReport.safeParse({ ...shipped, extra: 1 }).success, 'unknown key accepted')
    const huge = structuredClone(shipped); huge.review.headline = 'x'.repeat(5000)
    assert.ok(!m.report.QaReport.safeParse(huge).success, 'oversize accepted')
    // a failing test carries the command that replays it (qa/run.mjs retest), bounded like every other string
    // the first stage that has a test: a focused run (--tests) can leave a stage empty
    const si = shipped.stages.findIndex((st) => st.tests?.length)
    assert.ok(si >= 0, 'the shipped report has at least one test')
    const withRetest = structuredClone(shipped); withRetest.stages[si].tests[0].retest = 'npm run qa -- --clock 2026-12-19T05:13:38.000Z --tests ui.day-fill --only ui --reuse-build'
    assert.ok(m.report.QaReport.safeParse(withRetest).success, 'a retest command is accepted')
    const longRetest = structuredClone(withRetest); longRetest.stages[si].tests[0].retest = 'x'.repeat(400)
    assert.ok(!m.report.QaReport.safeParse(longRetest).success, 'an oversize retest command is refused')
  })

  // ── Dates (owner, 2026-12-20): the day-filling test failed every Saturday for four weeks because the fixture broke a rule the
  // database enforces. These run without the app, in a second, on every weekday and on the calendar's edges.
  const fixtureDays = () => {
    const days = []
    for (let i = 0; i < 7; i++) days.push(addDays('2026-12-13', i)) // one whole week, Sunday … Saturday
    days.push('2026-12-31', '2027-01-01', '2027-02-28', '2028-02-29', '2027-03-26', '2027-10-31', '2027-12-25')
    for (let i = 0; i < 60; i++) days.push(addDays('2026-01-01', i * 13)) // spread over two years
    for (const mm of sweepMoments('full', Date.parse('2026-12-19T05:13:38Z'))) days.push(jerusalemDate(Date.parse(mm.at)))
    return [...new Set(days)]
  }
  stage.test('fixture-rules', 'הנתונים המדומים עומדים בכללי מסד הנתונים בכל יום בשבוע ובקצוות הלוח: משמרת בתוך השבוע שלה, שבוע מתחיל בראשון, שבוע אחד לסניף', 'regression', async () => {
    const broken = []
    for (const day of fixtureDays()) {
      const db = seed({ today: day })
      const weeks = new Map(db.schedule_weeks.map((w) => [w.id, w]))
      const dow = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay()
      for (const w of db.schedule_weeks) if (dow(w.week_start) !== 0) broken.push(`${day}: week ${w.week_start} does not start on Sunday`)
      const keys = db.schedule_weeks.map((w) => `${w.branch_id}|${w.week_start}`)
      if (new Set(keys).size !== keys.length) broken.push(`${day}: two weeks for one branch and week`)
      if (new Set(db.schedule_weeks.map((w) => w.id)).size !== db.schedule_weeks.length) broken.push(`${day}: duplicate week ids`)
      for (const sh of db.shifts) {
        const w = weeks.get(sh.week_id)
        if (!w) { broken.push(`${day}: shift ${sh.id} has no week`); continue }
        if (w.branch_id !== sh.branch_id) broken.push(`${day}: shift ${sh.id} in another branch's week`)
        // supabase/migrations/024_scheduling_overhaul.sql sched_save_shift: bad_date
        if (sh.shift_date < w.week_start || sh.shift_date > addDays(w.week_start, 6)) broken.push(`${day}: shift ${sh.shift_date} outside its week ${w.week_start}`)
      }
      const shiftIds = new Set(db.shifts.map((x) => x.id)), staffIds = new Set(db.staff.map((x) => x.id))
      for (const a of db.shift_assignments) if (!shiftIds.has(a.shift_id) || !staffIds.has(a.staff_id)) broken.push(`${day}: assignment to a missing shift or person`)
      // what the tests lean on, true on every day
      const shiftOf = (id) => db.shifts.find((x) => x.id === id)
      const weekOf = (id) => weeks.get(shiftOf(id)?.week_id)
      if (shiftOf(ID.shiftTodayAm)?.shift_date !== day) broken.push(`${day}: today's shift is not today`)
      if (shiftOf(ID.shiftTomorrowAm)?.shift_date !== addDays(day, 1)) broken.push(`${day}: tomorrow's shift is not tomorrow`)
      for (const id of [ID.shiftTodayAm, ID.shiftTodayPm, ID.shiftTomorrowAm, ID.shiftMaorTomorrow]) if (weekOf(id)?.status !== 'published') broken.push(`${day}: shift ${id} is not in a published week`)
      if (weekOf(ID.shiftDraft)?.status !== 'draft') broken.push(`${day}: the draft shift is not in a draft week`)
      const fill = fillWeekStart(day)
      if (fill <= addDays(day, 1)) broken.push(`${day}: the fill week is not in the future`)
      if (weeks.get(ID.weekDraft)?.week_start !== fill) broken.push(`${day}: the draft week is not the fill week`)
      if (db.shifts.some((x) => x.shift_date === fill)) broken.push(`${day}: the Sunday the day-filling test fills is not empty`)
      if (fill !== addDays(weekStart(day), 14)) broken.push(`${day}: fill week is not two weeks ahead`)
    }
    assert.deepEqual(broken.slice(0, 8), [], `fixture breaks a database rule (${fixtureDays().length} days checked):`)
  }, { retry: false })

  stage.test('qa-clock', 'שעון ה־QA: כל הדפדפן והשרת זזים יחד, תאריך מערך לא זז, Intl ותתי־מחלקות של Date עובדים; רגעי הסריקה נכונים', 'regression', async () => {
    // the patch in a fresh realm, the way the browser and the server get it
    const ctx = vm.createContext({})
    const real = Date.now()
    vm.runInContext(`(${qaShiftClock.toString()})(${3 * 86_400_000})`, ctx)
    const r = vm.runInContext(`({
      now: Date.now(), made: new Date().getTime(), fixed: new Date(0).getTime(), parsed: new Date('2026-01-01T00:00:00Z').getTime(),
      inst: new Date() instanceof Date, str: typeof Date(), sub: (() => { class X extends Date { k() { return 1 } } const x = new X(); return x.k() === 1 && x instanceof X && x instanceof Date })(),
      intl: new Intl.DateTimeFormat('en-CA', { timeZone: 'UTC' }).format(), json: JSON.stringify(new Date(0)) })`, ctx)
    const days = (ms) => Math.round((ms - real) / 86_400_000)
    assert.equal(days(r.now), 3, 'Date.now() moved 3 days')
    assert.equal(days(r.made), 3, 'new Date() moved 3 days')
    assert.equal(r.fixed, 0, 'new Date(0) did not move')
    assert.equal(r.parsed, Date.parse('2026-01-01T00:00:00Z'), 'a parsed date did not move')
    assert.ok(r.inst && r.sub && r.str === 'string', 'instanceof, subclasses and Date() keep working')
    assert.equal(r.intl, new Date(real + 3 * 86_400_000).toISOString().slice(0, 10), 'Intl without a date uses the QA clock')
    assert.equal(r.json, '"1970-01-01T00:00:00.000Z"', 'JSON of a date')
    // the sweep's moments, from the Saturday the failure was found
    const from = Date.parse('2026-12-19T05:13:38Z')
    const quick = sweepMoments('quick', from)
    assert.deepEqual(quick.map((x) => new Date(x.at).getTime() > from), [true, true, true], 'every moment is in the future')
    const dowJ = (x) => new Date(`${jerusalemDate(Date.parse(x.at))}T00:00:00Z`).getUTCDay()
    assert.deepEqual(quick.map(dowJ), [5, 6, 0], 'quick: Friday, Saturday, Sunday (Jerusalem)')
    const midnight = quick[2]
    assert.equal(new Date(midnight.at).getUTCDay(), 6, 'Sunday 00:30 in Jerusalem is still Saturday in UTC')
    const full = sweepMoments('full', from)
    assert.deepEqual([...new Set(full.filter((x) => x.key.startsWith('dow')).map(dowJ))].sort(), [0, 1, 2, 3, 4, 5], 'full: the six other weekdays')
    assert.ok(full.some((x) => x.key === 'month') && full.some((x) => x.key === 'dst'), 'full: a new month and a daylight-saving switch')
    assert.equal(nextDstSwitch('2026-12-19'), '2027-03-26', 'Israel moves to summer time on Friday 26/03/2027')
    assert.equal(new Date(jerusalemInstant('2027-07-01', 0, 30)).toISOString(), '2027-06-30T21:30:00.000Z', 'summer: 00:30 Jerusalem is 21:30 UTC the day before')
  }, { retry: false })

  // The sweep's own first find (2026-12-20): qa-auth minted GitHub's token with the REAL clock while the app judged it by the QA
  // clock, so on "next Friday" the token was already expired. A test or the stand-in that means "now" must read the QA clock
  // (qa/lib/clock.mjs now()/nowIso()); the real clock is only for durations (t0, started) or with a "real clock:" note saying why.
  stage.test('clock-reads', 'בדיקות האפליקציה והנתונים המדומים קוראים את שעון ה־QA, לא את השעון האמיתי (מלבד מדידת זמן)', 'regression', async () => {
    const offenders = []
    for (const dir of ['qa/live', 'qa/standin']) {
      for (const f of fs.readdirSync(path.join(root, dir)).filter((n) => n.endsWith('.mjs'))) {
        fs.readFileSync(path.join(root, dir, f), 'utf8').split(/\r?\n/).forEach((line, i) => {
          if (!/Date\.now\(\)|new Date\(\)/.test(line) || /^\s*\/\//.test(line)) return
          if (/\b(t0|started)\b|real clock:/.test(line)) return
          offenders.push(`${dir}/${f}:${i + 1}: ${line.trim().slice(0, 120)}`)
        })
      }
    }
    assert.deepEqual(offenders, [], `reads the real clock where it means "now" (use now()/nowIso() from qa/lib/clock.mjs):\n${offenders.join('\n')}`)
  })
  stage.test('sweep-optout', 'בדיקה שיוצאת מסריקת התאריכים חייבת לכתוב למה; בלי סיבה הסוויטה נעצרת', 'regression', async () => {
    const probe = createProbeStage('probe', 'probe')
    let threw = null
    try { probe.test('x', 'x', 'unit', async () => {}, { sweep: false }) } catch (err) { threw = String(err.message) }
    assert.match(threw ?? '', /without a sweepReason/, 'leaving the sweep without a reason stops the suite')
    probe.test('y', 'y', 'unit', async () => {}, { sweep: false, sweepReason: 'timing' })
    probe.test('z', 'z', 'unit', async () => {})
    assert.deepEqual(probe.list().map((t) => [t.id, t.sweep]), [['probe.y', false], ['probe.z', true]], 'tests are in the sweep unless they say otherwise')
  }, { retry: false })
  return stage
}
