// Loaded with `node --import` into the app server under QA (qa/live/app.mjs): shifts its clock to the QA clock before Next starts.
// See qa/lib/clock.mjs. With QA_CLOCK_OFFSET_MS unset or 0 it does nothing.
import { qaShiftClock } from './clock.mjs'

const off = Number(process.env.QA_CLOCK_OFFSET_MS || 0)
if (Number.isFinite(off) && off !== 0) {
  qaShiftClock(off)
  // Next compares a cleared cache tag (stamped with Date.now()) with performance.timeOrigin + performance.now(). With only Date moved
  // ahead, clearing the cache never took effect and a setting stayed old until its 60 s ran out (2027-01-01, features.switches).
  const origin = performance.timeOrigin
  Object.defineProperty(performance, 'timeOrigin', { configurable: true, get: () => origin + off })
  // the calendar stage's probe reads this line from the server's output: the preload really ran in the app server
  console.log(`[qa-clock] app server clock: ${new Date().toISOString()}`)
}
