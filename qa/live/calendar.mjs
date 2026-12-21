// Stage — calendar (docs/QA_BLUEPRINT.md "Dates and the calendar sweep"). Owner, 2026-12-20: the day-filling test failed every
// Saturday for four weeks and passed every other day; the suite only ever ran on the day it ran. This stage moves the whole world (the
// fixture, the app server, the browser: qa/lib/clock.mjs) to other moments and runs every test of the features and ui stages again
// there, except the few that say why they leave (`sweep: false, sweepReason`: timing, pixels, performance).
//
// Moments: `quick` (local runs) = next Friday and Saturday 10:00 and Sunday 00:30; `full` (GitHub Actions) = every other weekday at
// 10:00, Sunday 00:30, the 1st of next month 00:30, 1 January 00:30 and the next daylight-saving switch. One line per moment in the
// report; a failure names the tests that failed there and carries the command that replays them on that moment.
import { sweepMoments, clockOffset, jerusalemDate } from '../lib/clock.mjs'
import { fillWeekStart, ID } from '../standin/seed.mjs'

export function calendarStage(get, { mode = 'full', stages }) {
  const id = 'calendar'
  const title = mode === 'full' ? 'תאריכים: כל הבדיקות התלויות בתאריך, בכל יום בשבוע ובקצוות הלוח' : 'תאריכים: שישי, שבת וחצות מוצאי שבת'
  return {
    id, title,
    async run({ log = console.log } = {}) {
      const started = Date.now()
      const tests = []
      const baseOffset = clockOffset()
      const moments = sweepMoments(mode, Date.now() + baseOffset) // real clock: the moments are counted from the run's own start moment
      try {
        for (const m of moments) {
          log(`  ⏱ ${m.label} — ${m.why}`)
          const t0 = Date.now()
          const sub = []
          try {
            await get().setClock(m.at)
            sub.push(await clockProbe(get, m))
            for (const make of stages) {
              const stage = make()
              const r = await stage.run({ log: (line) => log(`    ${line}`), filter: (t) => t.sweep !== false })
              sub.push(...r.tests)
            }
          } catch (err) {
            sub.push({ id: `${id}.${m.key}.start`, title: 'הזזת השעון והפעלת האפליקציה מחדש', status: 'fail', category: 'regression', detail: String(err?.message ?? err).replace(/\s+/g, ' ').slice(0, 400) })
          }
          tests.push(summarise(m, sub, Date.now() - t0))
        }
      } finally {
        // back to the run's own moment for whatever runs next
        await get().setClock(baseOffset ? new Date(Date.now() + baseOffset).toISOString() /* real clock: back to the run's own moment */ : null).catch((err) => log(`  ! could not restore the clock: ${err?.message ?? err}`))
      }
      const failed = tests.some((t) => t.status === 'fail')
      return { id, title, status: failed ? 'fail' : tests.some((t) => t.status === 'flaky') ? 'warn' : 'pass', durationMs: Date.now() - started, tests }
    },
  }
}

/** The world really moved: the fixture's "today", the app server (its preload says so) and a browser page all agree on the moment. */
async function clockProbe(get, m) {
  const want = Date.parse(m.at)
  const checks = []
  const check = (what, expected, actual, ok) => checks.push({ what, expected: String(expected).slice(0, 160), actual: String(actual).slice(0, 200), ok })
  const live = get()
  const fixtureToday = live.db('shifts').find((x) => x.id === ID.shiftTodayAm)?.shift_date
  check('the fixture\'s today', jerusalemDate(want), fixtureToday, fixtureToday === jerusalemDate(want))
  const said = (live.logs().match(/\[qa-clock\] app server clock: (\S+)/g) ?? []).pop()?.split(': ')[1]
  check('the app server\'s clock (its preload)', m.at, said ?? 'nothing printed', !!said && Math.abs(Date.parse(said) - want) < 10 * 60_000)
  const s = await live.page(null)
  let browserNow = NaN
  try { browserNow = await s.page.evaluate(() => Date.now()) /* real clock: runs IN the browser, which is shifted */ } finally { await s.close() }
  check('the browser\'s clock', m.at, Number.isFinite(browserNow) ? new Date(browserNow).toISOString() : 'none', Math.abs(browserNow - want) < 10 * 60_000)
  check('the fill week is still ahead', `after ${jerusalemDate(want)}`, fillWeekStart(jerusalemDate(want)), fillWeekStart(jerusalemDate(want)) > jerusalemDate(want))
  const bad = checks.filter((c) => !c.ok)
  return { id: `clock-probe`, title: 'השעון זז: הנתונים, השרת והדפדפן על אותו רגע', status: bad.length ? 'fail' : 'pass', category: 'regression', durationMs: 0, ...(bad.length ? { detail: bad.map((c) => `${c.what}: expected ${c.expected}, got ${c.actual}`).join(' · ') } : {}), checks }
}

function summarise(m, sub, ms) {
  const failed = sub.filter((t) => t.status === 'fail')
  const flaky = sub.filter((t) => t.status === 'flaky')
  const counted = sub.filter((t) => t.status !== 'skip')
  const passed = counted.filter((t) => t.status === 'pass').length
  const status = failed.length ? 'fail' : flaky.length ? 'flaky' : 'pass'
  const bad = [...failed, ...flaky]
  const checks = bad.flatMap((t) => (t.checks ?? []).filter((c) => !c.ok).map((c) => ({ ...c, what: `${t.title.slice(0, 60)} · ${c.what}`.slice(0, 160) })))
  const good = sub.filter((t) => t.status === 'pass').slice(0, 2).map((t) => ({ what: t.title.slice(0, 160), expected: 'עוברת', actual: 'עברה', ok: true }))
  const retestIds = bad.map((t) => t.id).filter((x) => !x.startsWith('calendar.') && x !== 'clock-probe')
  return {
    id: `calendar.${m.key}`,
    title: `כאילו עכשיו ${m.label} (${m.why}): ${passed}/${counted.length}`.slice(0, 240),
    status, category: 'regression', durationMs: ms, at: m.at,
    ...(bad.length ? { detail: bad.map((t) => `${t.id}: ${t.detail ?? t.status}`).join(' · ').slice(0, 580) } : {}),
    checks: [...checks.slice(0, 10), ...good].slice(0, 12),
    // the replay: the same moment, only the tests that failed there (qa/run.mjs reads `retestIds`)
    ...(bad.length ? { retestIds: retestIds.length ? retestIds : null, retestOnly: 'features,ui' } : {}),
  }
}
