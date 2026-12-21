import { z } from 'zod'

// The QA report contract (docs/QA_BLUEPRINT.md): written by qa/run.mjs, posted by the GitHub Actions workflow to /api/qa/report,
// stored in qa_runs, read by the developer's morning review (/staff/dev/qa). PURE: no server-only imports.
// Every string and list is bounded: a report is data from CI, never trusted to be small.

const text = (max: number) => z.string().max(max)
const status = z.enum(['pass', 'warn', 'fail'])
const testStatus = z.enum(['pass', 'fail', 'skip', 'flaky'])
export const QA_CATEGORIES = ['static', 'unit', 'sql', 'security', 'e2e', 'regression', 'survival', 'recovery', 'a11y', 'perf'] as const

/** One check inside a test: what was looked at, what was expected, what actually happened (qa/lib/harness.mjs). */
export const QaCheck = z.object({ what: text(160), expected: text(160), actual: text(200), ok: z.boolean() }).strict()

export const QaTest = z.object({
  id: text(120),
  title: text(240),
  status: testStatus,
  category: z.enum(QA_CATEGORIES),
  durationMs: z.number().int().min(0).max(3_600_000),
  detail: text(600).optional(),
  checks: z.array(QaCheck).max(12).optional(),
  /** A failing or flaky test's replay: the command that runs it again on the same QA-clock moment (qa/run.mjs, qa/lib/clock.mjs). */
  retest: text(300).optional(),
}).strict()

export const QaStage = z.object({
  id: text(60),
  title: text(120),
  status,
  durationMs: z.number().int().min(0).max(7_200_000),
  tests: z.array(QaTest).max(800),
}).strict()

export const QaReview = z.object({
  headline: text(200),
  verdict: text(400),
  highlights: z.array(text(300)).max(12),
  risks: z.array(text(300)).max(12),
  changes: z.object({ newlyFailing: z.array(text(240)).max(40), fixed: z.array(text(240)).max(40), newTests: z.number().int().min(0).max(5000) }).strict(),
  next: z.array(text(300)).max(10),
}).strict()

/** Two reports per run (owner, 2026-11-05): the portal ("לוח הבקרה") and the kiosk (the tablet: its page, APIs and app). */
export const QA_SUITES = ['dashboard', 'kiosk'] as const
export type QaSuite = (typeof QA_SUITES)[number]
export const SUITE_LABELS: Record<QaSuite, string> = { dashboard: 'לוח הבקרה', kiosk: 'הקיוסק' }

export const QaReport = z.object({
  version: z.literal(1),
  /** Reports from before the kiosk suite have none: they are the dashboard's. */
  suite: z.enum(QA_SUITES).default('dashboard'),
  run: z.object({
    startedAt: z.string().datetime(),
    finishedAt: z.string().datetime(),
    durationMs: z.number().int().min(0).max(7_200_000),
    source: z.enum(['schedule', 'push', 'manual', 'local']),
    commit: z.string().regex(/^[0-9a-f]{7,40}$/).nullable(),
    ref: text(120).nullable(),
    host: text(60),
  }).strict(),
  status,
  totals: z.object({ tests: z.number().int().min(0), passed: z.number().int().min(0), failed: z.number().int().min(0), flaky: z.number().int().min(0), skipped: z.number().int().min(0) }).strict(),
  stages: z.array(QaStage).max(20),
  metrics: z.object({
    audit: z.object({ critical: z.number().int().min(0), high: z.number().int().min(0), moderate: z.number().int().min(0), low: z.number().int().min(0) }).strict().nullable(),
    perf: z.record(text(60), z.number()).nullable(),
    contrastLowest: z.number().nullable(),
  }).strict(),
  review: QaReview,
}).strict()

export type QaTest = z.infer<typeof QaTest>
export type QaStage = z.infer<typeof QaStage>
export type QaReview = z.infer<typeof QaReview>
export type QaReport = z.infer<typeof QaReport>
export type QaRunSummary = { id: string; createdAt: string; status: 'pass' | 'warn' | 'fail'; passed: number; tests: number; failed: number; commit: string | null }

export const passRate = (t: QaReport['totals']) => (t.tests ? Math.round((t.passed / Math.max(1, t.tests - t.skipped)) * 1000) / 10 : 0)

const HE_WEEKDAY = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת']
export type RecurringFailure = { id: string; title: string; failures: number; runs: number; weekdays: string[]; sameWeekday: boolean; passingNow: boolean; retest: string | null }

/**
 * Tests that failed in more than one of the recent runs (owner, 2026-12-20: the day-filling test failed on four Saturdays in a row
 * and each morning's review showed it as just "a failure"). Newest first; `sameWeekday` marks a test that only ever failed on one
 * day of the week in Jerusalem — almost always a test that depends on the date; `passingNow`: it passed in the newest run (it may
 * still fail again on its day). PURE.
 */
export function recurringFailures(runs: { createdAt: string; report: QaReport }[], minFailures = 2): RecurringFailure[] {
  const day = (iso: string) => new Intl.DateTimeFormat('en-US', { timeZone: 'Asia/Jerusalem', weekday: 'short' }).format(new Date(iso))
  const order = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
  const seen = new Map<string, { title: string; days: string[]; failures: number; retest: string | null }>()
  for (const run of runs) {
    for (const t of run.report.stages.flatMap((st) => st.tests)) {
      if (t.status !== 'fail') continue
      const e = seen.get(t.id) ?? { title: t.title, days: [], failures: 0, retest: t.retest ?? null }
      e.failures += 1
      e.days.push(day(run.createdAt))
      seen.set(t.id, e)
    }
  }
  const newest = new Map((runs[0]?.report.stages ?? []).flatMap((st) => st.tests).map((t) => [t.id, t.status]))
  return [...seen.entries()]
    .filter(([, e]) => e.failures >= minFailures)
    .map(([id, e]) => {
      const distinct = [...new Set(e.days)].sort((a, b) => order.indexOf(a) - order.indexOf(b))
      return { id, title: e.title, failures: e.failures, runs: runs.length, weekdays: distinct.map((d) => HE_WEEKDAY[order.indexOf(d)] ?? d), sameWeekday: distinct.length === 1 && e.failures >= 2 && runs.some((r) => day(r.createdAt) !== distinct[0]), passingNow: newest.get(id) === 'pass', retest: e.retest }
    })
    .sort((a, b) => b.failures - a.failures)
}
