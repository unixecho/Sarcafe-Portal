// The live app for the QA suite: a production build of THIS checkout, started against the stand-in Supabase, plus helpers to call it
// as anyone (signed out, owner, developer, general manager, employee) and a browser. Never touches the real project.
import fs from 'node:fs'
import { spawnSync } from 'node:child_process'
import path from 'node:path'
import { createRequire } from 'node:module'
import { startStandin, sessionCookie } from '../standin/supabase.mjs'
import { ID, seed, tokenFor, userFor } from '../standin/seed.mjs'
import { run, start } from '../lib/exec.mjs'
import { browserPath } from '../stages/checks.mjs'
import { clockEnv, clockOffset, browserClockScript, setClock as setQaClock, nowIso } from '../lib/clock.mjs'

const require = createRequire(import.meta.url)
// below 49152: Windows reserves random blocks above it (2027-01-01: 54338-54437, "listen EACCES")
export const STANDIN_PORT = 44399
export const APP_PORT = 3399
export const SECRETS = { CRON_SECRET: 'qa-cron-secret-0123456789', QA_REPORT_SECRET: 'qa-report-secret-0123456789', KIOSK_SIGNUP_KEY: 'qa-kiosk-key-0123456789' }
// GitHub's token signer, played by the stand-in (lib/qa/auth.ts reads <issuer>/.well-known/jwks): tests sign with signToken()
export const OIDC_ISSUER = `http://127.0.0.1:${STANDIN_PORT}/__qa`

const SKIP = new Set(['node_modules', '.next', '.git', 'qa', '.vercel', 'native'])
function copyTree(from, to, top = true) {
  fs.mkdirSync(to, { recursive: true })
  for (const e of fs.readdirSync(from, { withFileTypes: true })) {
    if (top && SKIP.has(e.name)) continue
    if (e.name === 'node_modules' || e.name === '.next') continue
    const a = path.join(from, e.name), b = path.join(to, e.name)
    if (e.isDirectory()) copyTree(a, b, false)
    else if (e.isFile()) fs.copyFileSync(a, b)
  }
}

function endLeftovers(work, log) {
  if (process.platform !== 'win32') return // on Linux CI every run is a fresh machine; a local run there is ended with its group
  const q = `Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -and $_.CommandLine.Contains('${work.replaceAll("'", "''")}') -and $_.ProcessId -ne $PID } | ForEach-Object { $_.ProcessId }`
  const r = spawnSync('powershell', ['-NoProfile', '-Command', q], { encoding: 'utf8', timeout: 30_000 })
  for (const pid of String(r.stdout || '').split(/\s+/).filter((x) => /^\d+$/.test(x))) {
    log(`  ending a leftover QA process from an earlier run (pid ${pid})`)
    spawnSync('taskkill', ['/pid', pid, '/T', '/F'], { stdio: 'ignore' })
  }
}

export async function startLive(root, { log = console.log, reuseBuild = false } = {}) {
  const work = path.join(root, 'qa/.work/app')
  const env = {
    NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${STANDIN_PORT}`,
    NEXT_PUBLIC_SUPABASE_ANON_KEY: 'qa-anon-key',
    SUPABASE_SERVICE_ROLE_KEY: 'qa-service-role-key',
    QA_OIDC_ISSUER: OIDC_ISSUER,
    RATE_LIMIT_KEY_SECRET: 'qa-rate-limit-secret',
    NEXT_TELEMETRY_DISABLED: '1',
    ...SECRETS,
  }
  const standin = await startStandin({ port: STANDIN_PORT, seed })
  // A run that was killed (Ctrl+C, a closed terminal) leaves its app server running out of this folder, holding the port and the
  // files, and the next run cannot even delete the folder (EBUSY on Windows; 2026-12-20). The folder is QA's own scratch copy, so
  // anything still running from it is a leftover of an earlier run: end it first.
  endLeftovers(work, log)
  const built = reuseBuild && fs.existsSync(path.join(work, '.next/BUILD_ID'))
  if (!built) {
    log('  building the app against the stand-in (production build)…')
    fs.rmSync(work, { recursive: true, force: true })
    copyTree(root, work)
    fs.mkdirSync(path.join(work, 'qa/reports'), { recursive: true })
    for (const f of ['latest.json', 'kiosk-latest.json']) fs.copyFileSync(path.join(root, 'qa/reports', f), path.join(work, 'qa/reports', f))
    fs.symlinkSync(path.join(root, 'node_modules'), path.join(work, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir') // a junction needs no admin rights on Windows
    // the carousel's own browser check needs its throwaway fixture page: only ever in this scratch copy
    await run('node', [path.join(root, 'scripts/check-shift-scroller.mjs'), '--write-fixture', work], { cwd: root, timeout: 30_000 })
    // --profile: a production build whose React <Profiler> still reports renders (check:shift-scroller counts renders per swipe;
    // in a plain production build onRender never fires and the count reads NaN). Everything else is the real production build.
    const b = await run('npx', ['next', 'build', '--profile'], { cwd: work, env, timeout: 900_000 })
    if (b.code !== 0) { await standin.close(); throw new Error(`next build failed:\n${b.output.slice(-3000)}`) }
  }
  // The app server shares the QA clock (qa/lib/clock.mjs): `node --import clock-preload.mjs` shifts its Date before Next loads.
  const base = `http://127.0.0.1:${APP_PORT}`
  const launch = async () => {
    const s = start('npx', ['next', 'start', '-p', String(APP_PORT), '-H', '127.0.0.1'], { cwd: work, env: { ...env, ...clockEnv(), NODE_ENV: 'production' }, readyRe: /Ready in|started server|Local:/i, timeout: 120_000 })
    await s.ready
    // warm up: the first request compiles nothing in production, but it opens the route cache
    await fetch(`${base}/login`).catch(() => null)
    return s
  }
  let server = await launch()

  const { chromium } = require('playwright')
  const executablePath = browserPath()
  const browser = await chromium.launch({ headless: true, ...(executablePath ? { executablePath } : {}) })

  const cookieFor = (who) => (who ? sessionCookie(standin.url, tokenFor(who), userFor(who), `refresh-${who}`) : null)
  /** fetch the app as someone. opts: { as, method, body, origin (true = same site), headers } */
  async function call(pathname, opts = {}) {
    const headers = { ...(opts.headers ?? {}) }
    const c = cookieFor(opts.as)
    if (c) headers.cookie = `${c.name}=${c.value}`
    if (opts.body !== undefined) { headers['content-type'] ??= 'application/json'; }
    if (opts.origin === true) headers.origin = base
    else if (typeof opts.origin === 'string') headers.origin = opts.origin
    const res = await fetch(base + pathname, { method: opts.method ?? 'GET', headers, body: opts.body === undefined ? undefined : typeof opts.body === 'string' ? opts.body : JSON.stringify(opts.body), redirect: 'manual' })
    const text = await res.text()
    let json = null
    try { json = JSON.parse(text) } catch { /* not JSON */ }
    return { status: res.status, headers: res.headers, text, json }
  }
  /** A browser page as someone. `askBranch: true` keeps the once-per-login "which branch?" sheet; by default it was already answered. */
  // `iphone: true` gives the page an iPhone's safe areas (59 px under the status bar and notch, 34 px over the home indicator), as
  // on a real phone with viewport-fit=cover. Plain Chromium has none, which is how a top bar sitting 59 px over the first card was missed.
  async function page(who, { width = 390, height = 844, theme, reducedMotion = 'no-preference', askBranch = false, guide = false, iphone = false, userAgent } = {}) {
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 1, locale: 'he-IL', timezoneId: 'Asia/Jerusalem', reducedMotion, ...(userAgent ? { userAgent } : {}) })
    // the browser keeps the QA clock too (the server renders "today" and the page hydrates it: both must agree)
    if (clockOffset()) await context.addInitScript({ content: browserClockScript() })
    // The install sheet ("add to the home screen", shown once in a plain browser) is marked as seen, so it does not cover the screen under test.
    await context.addInitScript(() => { try { localStorage.setItem('sarcafe:staff-install-intro:v1', 'seen') } catch { /* private */ } })
    // So is the first-time guide of the shortages screen; `guide: true` is a person who has never seen it.
    if (!guide) await context.addInitScript((ids) => { try { for (const id of ids) localStorage.setItem(`sarcafe.stock-guide:${id}`, '1') } catch { /* private */ } }, Object.values(ID))
    if (!askBranch) await context.addInitScript(() => { try { sessionStorage.setItem('sarcafe:dashboard-branch-confirmed', '1') } catch { /* private */ } })
    const c = cookieFor(who)
    const cookies = c ? [{ name: c.name, value: c.value, domain: '127.0.0.1', path: '/' }] : []
    if (theme) cookies.push({ name: 'sarcafe_staff_theme', value: theme, domain: '127.0.0.1', path: '/' })
    if (cookies.length) await context.addCookies(cookies)
    const p = await context.newPage()
    if (iphone) await (await context.newCDPSession(p)).send('Emulation.setSafeAreaInsetsOverride', { insets: { top: 59, bottom: 34, left: 0, right: 0 } })
    const errors = []
    p.on('pageerror', (e) => errors.push(String(e).slice(0, 300)))
    p.on('console', (msg) => { if (msg.type() === 'error' && !/favicon|fonts\.g|ERR_|net::|Failed to load resource|hydrat/i.test(msg.text())) errors.push(msg.text().slice(0, 300)) })
    return { page: p, context, errors, close: () => context.close() }
  }
  const control = async (pathname, body) => (await fetch(standin.url + pathname, { method: body === undefined ? 'GET' : 'POST', body: body === undefined ? undefined : JSON.stringify(body) })).json()

  return {
    base, standin, browser, call, page, control,
    db: (table) => standin.db[table] ?? [],
    reset: () => standin.reset(),
    /** The QA clock's current instant (what "now" is for the fixture, the server and the browser). */
    now: () => nowIso(),
    /**
     * Moves the whole world to another moment (qa/lib/clock.mjs): the app server restarts with the new clock, the fixture is rebuilt
     * for that day, new pages get the browser clock. `null` = the real time. Used by the calendar sweep and by `--clock`.
     */
    async setClock(at) {
      setQaClock(at)
      await server.stop({ wait: true })
      server = await launch()
      standin.reset()
    },
    async stop() { await browser.close().catch(() => null); await server.stop({ wait: true }); await standin.close().catch(() => null) },
    logs: () => server.logs(),
  }
}
