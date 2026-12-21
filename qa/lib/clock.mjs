// The QA clock (docs/QA_BLUEPRINT.md "Dates and the calendar sweep"). Owner, 2026-12-20: the day-filling test failed every Saturday
// for four weeks (11-28 … 12-19) and passed every other day, because its fixture put "tomorrow" into this week's row; on a Saturday
// tomorrow is next week. A suite that only ever runs on the day it runs cannot see that. The QA clock makes the WHOLE run (the
// stand-in's fixture, the app server and the browser) believe it is another moment, with time still moving, so a test can be run on
// every weekday, across midnight, a month, a year and a daylight-saving switch (qa/stages/calendar.mjs), and any failure can be
// replayed on the exact moment it happened (`npm run qa -- --clock <iso> --tests <id>`).
//
// Three places read the time, all shifted by the same offset:
//   - this process (the stand-in and its fixture): now() / nowDate() below, never Date.now() for anything that means "today";
//   - the app server: `node --import qa/lib/clock-preload.mjs`, which calls qaShiftClock(QA_CLOCK_OFFSET_MS) before Next loads;
//   - the browser: qaShiftClock injected as an init script into every page (qa/live/app.mjs page()).
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

let offsetMs = 0

/** Milliseconds the QA clock is ahead of the real one (0 = the real time). */
export const clockOffset = () => offsetMs
/** The QA clock's now, in ms. */
export const now = () => Date.now() + offsetMs
export const nowDate = () => new Date(now())
export const nowIso = () => nowDate().toISOString()
/** Sets the QA clock to `at` (an ISO instant, or null for the real time). Time keeps moving from there. */
export function setClock(at) {
  if (at == null || at === '') { offsetMs = 0; return 0 }
  const t = Date.parse(at)
  if (!Number.isFinite(t)) throw new Error(`QA clock: not a date: ${at}`)
  offsetMs = t - Date.now()
  return offsetMs
}

/** Env for a child process (the app server) that must share the QA clock. */
export function clockEnv(base = process.env.NODE_OPTIONS) {
  const preload = pathToFileURL(path.join(path.dirname(fileURLToPath(import.meta.url)), 'clock-preload.mjs')).href
  return { QA_CLOCK_OFFSET_MS: String(offsetMs), NODE_OPTIONS: `${base ? `${base} ` : ''}--import=${preload}` }
}

/** The browser init script: the same shift, applied before the app's own scripts. */
export const browserClockScript = (off = offsetMs) => `(${qaShiftClock.toString()})(${Number(off) || 0});`

/**
 * Shifts this JavaScript realm's clock by `off` ms: `new Date()`, `Date()`, `Date.now()` and Intl formatting without a date. Dates
 * made from a value are untouched; `instanceof Date` and subclasses keep working (the instances are real Dates). Self-contained: it
 * is also serialised into the browser.
 */
export function qaShiftClock(off) {
  const g = globalThis
  if (!off || g.__qaClockShifted) return
  const RealDate = g.Date
  const realNow = RealDate.now.bind(RealDate)
  function QaDate(...args) {
    if (!new.target) return new RealDate(realNow() + off).toString()
    return Reflect.construct(RealDate, args.length ? args : [realNow() + off], new.target === QaDate ? RealDate : new.target)
  }
  Object.setPrototypeOf(QaDate, RealDate)
  QaDate.prototype = RealDate.prototype
  QaDate.now = () => realNow() + off
  QaDate.parse = RealDate.parse
  QaDate.UTC = RealDate.UTC
  Object.defineProperty(RealDate.prototype, 'constructor', { value: QaDate, writable: true, configurable: true })
  g.Date = QaDate
  // Intl takes "now" from the engine's own clock when no date is given: give it ours
  const proto = g.Intl?.DateTimeFormat?.prototype
  if (proto) {
    const fmt = Object.getOwnPropertyDescriptor(proto, 'format')
    if (fmt?.get) Object.defineProperty(proto, 'format', { configurable: true, get() { const f = fmt.get.call(this); return (d) => f(d === undefined ? QaDate.now() : d) } })
    for (const name of ['formatToParts']) {
      const orig = proto[name]
      if (typeof orig === 'function') proto[name] = function (d) { return orig.call(this, d === undefined ? QaDate.now() : d) }
    }
  }
  g.__qaClockShifted = off
}

// ── moments on the Jerusalem calendar (the cafés' time zone; the app's "today" is Jerusalem's)
const TZ = 'Asia/Jerusalem'
const partsAt = (ms) => Object.fromEntries(new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(ms).filter((p) => p.type !== 'literal').map((p) => [p.type, Number(p.value)]))
/** Jerusalem's calendar date (YYYY-MM-DD) at an instant. */
export const jerusalemDate = (ms) => { const p = partsAt(ms); return `${p.year}-${String(p.month).padStart(2, '0')}-${String(p.day).padStart(2, '0')}` }
/** The instant (ms) of a wall-clock time in Jerusalem. */
export function jerusalemInstant(isoDate, hh = 0, mm = 0) {
  const [y, m, d] = isoDate.split('-').map(Number)
  const want = Date.UTC(y, m - 1, d, hh, mm)
  let t = want - 2 * 3600_000
  for (let i = 0; i < 3; i++) { const p = partsAt(t); t += want - Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) }
  return t
}
export const addDaysIso = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10)
const dow = (iso) => new Date(`${iso}T00:00:00Z`).getUTCDay()
const HE_DAY = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת']
const label = (ms) => { const p = partsAt(ms); return `יום ${HE_DAY[dow(jerusalemDate(ms))]} ${String(p.day).padStart(2, '0')}/${String(p.month).padStart(2, '0')}/${p.year} ${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}` }

/** The next day (after `fromIso`) on which Jerusalem's UTC offset changes, within ~14 months. */
export function nextDstSwitch(fromIso) {
  const off = (iso) => { const t = jerusalemInstant(iso, 12); const p = partsAt(t); return Date.UTC(p.year, p.month - 1, p.day, p.hour, p.minute) - t }
  let prev = off(fromIso)
  for (let i = 1; i < 430; i++) { const d = addDaysIso(fromIso, i); const o = off(d); if (o !== prev) return d; prev = o }
  return null
}

/**
 * The moments the calendar sweep runs the date-sensitive tests on (all in the future, so nothing in the fixture is "from the future").
 * quick: next Friday and Saturday (where "tomorrow" and "+2 days" cross into next week) and Sunday 00:30 (the week turns while UTC is
 * still on Saturday). full: every weekday at 10:00, Sunday 00:30, the 1st of next month 00:30 (UTC still on the old month), 1 January
 * 00:30 (the year and a week that spans it) and the next daylight-saving switch.
 */
export function sweepMoments(mode = 'full', realNowMs = Date.now()) {
  const today = jerusalemDate(realNowMs)
  const nextDow = (want) => { for (let i = 1; i <= 7; i++) { const d = addDaysIso(today, i); if (dow(d) === want) return d } }
  const out = []
  const add = (key, ms, why) => { if (!out.some((m) => m.at === new Date(ms).toISOString())) out.push({ key, at: new Date(ms).toISOString(), label: label(ms), why }) }
  if (mode === 'quick') {
    add('fri', jerusalemInstant(nextDow(5), 10), 'שישי: בעוד יומיים כבר השבוע הבא')
    add('sat', jerusalemInstant(nextDow(6), 10), 'שבת: מחר כבר השבוע הבא')
    add('sun-0030', jerusalemInstant(nextDow(0), 0, 30), 'חצות של מוצאי שבת: השבוע מתחלף כשב־UTC עדיין שבת')
    return out
  }
  for (let i = 1; i <= 7; i++) { const d = addDaysIso(today, i); if (dow(d) !== dow(today)) add(`dow${dow(d)}`, jerusalemInstant(d, 10), `יום ${HE_DAY[dow(d)]}`) }
  add('sun-0030', jerusalemInstant(nextDow(0), 0, 30), 'חצות של מוצאי שבת: השבוע מתחלף כשב־UTC עדיין שבת')
  const [y, m] = today.split('-').map(Number)
  const firstNext = `${m === 12 ? y + 1 : y}-${String(m === 12 ? 1 : m + 1).padStart(2, '0')}-01`
  add('month', jerusalemInstant(firstNext, 0, 30), 'תחילת חודש: ב־UTC עדיין החודש הקודם')
  add('year', jerusalemInstant(`${y + 1}-01-01`, 0, 30), 'תחילת שנה: שבוע שחוצה שנים, וב־UTC עדיין 31/12')
  const dst = nextDstSwitch(today)
  if (dst) add('dst', jerusalemInstant(dst, 12), 'יום מעבר שעון קיץ/חורף: יום של 23 או 25 שעות')
  return out
}
