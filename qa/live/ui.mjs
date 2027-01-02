// Stage — the glass screens in a real browser (Chromium through Playwright), as each kind of person, in every look.
import { createStage, assert } from '../lib/harness.mjs'
import { ID, fillWeekStart, today } from '../standin/seed.mjs'
import { auditScreen } from './contrast.mjs'
import { run } from '../lib/exec.mjs'
import { browserPath } from '../stages/checks.mjs'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import fs from 'node:fs'
import { now as qaNow, nowIso } from '../lib/clock.mjs'

const LOOKS = ['neon', 'glass', 'pass', 'crema', 'latte']
const setLook = (live, who, look) => { const row = live().db('staff').find((s) => s.id === ID[who]); if (row) row.ui_theme = look }

export function uiStage(live, metrics) {
  const stage = createStage('ui', 'המסכים בדפדפן אמיתי: לוחות, תפריטים, הודעה, חיפוש וקריאוּת')
  // Every page slides in (.page-enter, 0.32 s from translateX(∓3%)). A measurement taken during that slide saw the page 5 px off
  // to the side (ui.widths, flaky once at 768 px, 2026-11-05), so tests measure the settled page: finite animations are awaited (2 s cap).
  const settled = (page) => page.evaluate(() => Promise.race([
    Promise.all(document.getAnimations().filter((a) => { const t = a.effect?.getTiming?.(); return t && t.iterations !== Infinity }).map((a) => a.finished.catch(() => null))),
    new Promise((resolve) => setTimeout(resolve, 2000)),
  ])).catch(() => null)
  const open = async (who, url, opts) => {
    const s = await live().page(who, opts)
    const res = await s.page.goto(live().base + url, { waitUntil: 'networkidle' })
    await settled(s.page)
    return { ...s, status: res?.status() }
  }
  const overflowX = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)

  stage.test('reset', 'מתחילים ממצב נקי', 'e2e', async () => { live().reset() }, { retry: false })

  stage.test('owner-home', 'לוח הבעלים: שורה עליונה עם סניפים, פעמון וחשבון; הודעה לצוות; חיפוש; סרגל תחתון', 'e2e', async () => {
    const s = await open('owner', '/owner/dashboard')
    try {
      assert.equal(s.status, 200)
      const p = s.page
      assert.ok(await p.locator('.gl-top__bar').isVisible(), 'top bar')
      assert.equal(await p.locator('.gl-top__branch .lg-tab').count(), 2, 'branch switch')
      assert.ok(await p.getByRole('button', { name: /^התראות/ }).isVisible(), 'bell')
      assert.ok(await p.getByRole('button', { name: 'החשבון שלי' }).isVisible(), 'account')
      assert.ok(await p.locator('#team-message').isVisible(), 'team message')
      assert.ok(await p.locator('#tool-finder').count(), 'finder')
      assert.equal(await p.locator('.gl-dock .lg-tab').count(), 5, 'dock tabs')
      assert.match(await p.locator('.gl-short').innerText(), /סידור עבודה/, 'shortcuts')
      assert.match(await p.locator('body').innerText(), /2 בקשות/, 'the "2 בקשות" pill from real pending requests')
      assert.ok((await overflowX(p)) <= 0, 'horizontal overflow')
      assert.deepEqual(s.errors, [], 'page errors:')
    } finally { await s.close() }
  })

  stage.test('branch-sheet', 'בכניסה הראשונה: "איזה סניף?" עם מתג הזכוכית, ונסגר בבחירה', 'e2e', async () => {
    const s = await open('owner', '/owner/dashboard', { askBranch: true })
    try {
      const sheet = s.page.getByRole('dialog', { name: /איזה סניף/ })
      await sheet.waitFor({ timeout: 8000 })
      assert.match(await sheet.innerText(), /איזה סניף/)
      await sheet.getByRole('button', { name: /המשך ל/ }).click()
      await s.page.waitForTimeout(600)
      assert.equal(await s.page.getByRole('dialog', { name: /איזה סניף/ }).count(), 0, 'sheet closed')
    } finally { await s.close() }
  })

  stage.test('notifications', 'פעמון ההתראות נפתח כתפריט הזכוכית; חיובי בירוק, שלילי באדום; "סימון הכול כנקרא" עובד', 'e2e', async () => {
    const s = await open('owner', '/owner/dashboard')
    try {
      const p = s.page
      await p.getByRole('button', { name: /^התראות/ }).click()
      await p.waitForTimeout(900)
      assert.ok(await p.locator('.gl-notif .lg-menu-card').isVisible(), 'menu open')
      assert.ok(await p.locator('.gl-nt--ok').count() >= 1, 'green item')
      assert.ok(await p.locator('.gl-nt--bad').count() >= 1, 'red item')
      const green = await p.locator('.gl-nt--ok strong').first().evaluate((e) => getComputedStyle(e).color)
      const red = await p.locator('.gl-nt--bad strong').first().evaluate((e) => getComputedStyle(e).color)
      assert.ok(/rgb\((\d+), (\d+), (\d+)\)/.test(green) && Number(green.match(/\d+/g)[1]) > Number(green.match(/\d+/g)[0]), `green is green: ${green}`)
      assert.ok(Number(red.match(/\d+/g)[0]) > Number(red.match(/\d+/g)[1]), `red is red: ${red}`)
      await p.getByRole('menuitem', { name: /סימון הכול כנקרא/ }).click().catch(async () => p.locator('.lg-menu-item', { hasText: 'סימון הכול כנקרא' }).click())
      await p.waitForTimeout(700)
      assert.ok(live().db('schedule_notifications').filter((n) => n.staff_id === ID.owner).every((n) => n.read_at), 'all read in the database')
      assert.equal(await p.locator('.gl-top__dot').count(), 0, 'badge gone')
      assert.ok(await p.locator('.gl-toast--ok').isVisible(), 'green confirmation toast')
    } finally { await s.close() }
  })

  // The owner's iPhone, 2026-11-05: with a long list every row was squeezed to 32 px and the text of each notification ran over the
  // next one. The seed's three notifications never filled the menu, so this test gives the owner a realistic long list.
  stage.test('notifications-long', 'רשימת התראות ארוכה: כל שורה בגובה שלה, בלי טקסט על טקסט, נגללת באצבע ולא נפתחת בטעות', 'e2e', async () => {
    const rows = live().db('schedule_notifications')
    const kinds = ['waitlist.signup', 'kiosk.poll', 'dev.kiosk_battery', 'schedule.published', 'schedule.window_closing', 'shift.today', 'shift.next']
    const added = Array.from({ length: 24 }, (_, i) => ({
      id: crypto.randomUUID(), branch_id: ID.gh, staff_id: ID.owner, kind: kinds[i % kinds.length],
      title: `בעלים · התעניינות חדשה במועדון שרקפה, לקוח מספר ${i + 1} מהקיוסק בגבעת חביבה`,
      body: 'לקוח חדש הצטרף לרשימת המתעניינים במועדון הלקוחות הדיגיטלי, בהסכמה, מהקיוסק שליד העגלה. גבעת חביבה · 08:00–13:00',
      link: {}, created_at: new Date(qaNow() - (i + 3) * 3_600_000).toISOString(), read_at: i < 2 ? null : nowIso(), push_sent_at: nowIso(),
    }))
    rows.push(...added)
    try {
      for (const width of [320, 390]) {
        const s = await open('owner', '/owner/dashboard', { width, height: 700 })
        try {
          const p = s.page
          await p.getByRole('button', { name: /^התראות/ }).click()
          await p.waitForTimeout(900)
          const m = await p.evaluate(() => {
            const items = [...document.querySelectorAll('.gl-notif .lg-menu-content > .lg-menu-item')]
            const bad = []
            items.forEach((el, i) => {
              const r = el.getBoundingClientRect()
              if (el.scrollHeight > el.clientHeight + 1) bad.push(`row ${i} spills (${el.scrollHeight} > ${el.clientHeight})`)
              for (const t of el.querySelectorAll('strong, small')) {
                const tr = t.getBoundingClientRect()
                if (tr.height && (tr.top < r.top - 0.5 || tr.bottom > r.bottom + 0.5)) { bad.push(`row ${i}: text outside its row`); break }
              }
              const title = el.querySelector('.gl-nt__top strong')
              if (title && title.getBoundingClientRect().height > parseFloat(getComputedStyle(title).lineHeight) * 2 + 2) bad.push(`row ${i}: title over two lines`)
              const next = items[i + 1]
              if (next && r.bottom > next.getBoundingClientRect().top + 0.5) bad.push(`rows ${i}/${i + 1} overlap`)
            })
            const list = document.querySelector('.gl-notif .lg-menu-content')
            const lr = list.getBoundingClientRect()
            return { n: items.length, bad, scrollable: list.scrollHeight - list.clientHeight, at: { x: Math.round(lr.left + lr.width / 2), top: Math.round(lr.top), bottom: Math.round(lr.bottom) } }
          })
          assert.ok(m.n >= 15, `${width}px: ${m.n} rows`)
          assert.deepEqual(m.bad.slice(0, 4), [], `${width}px`)
          assert.ok(m.scrollable > 200, `${width}px: the list scrolls (${m.scrollable})`)
          // a finger swipe up scrolls the list, and lifting the finger opens nothing (glisse menus select on release)
          const cdp = await s.context.newCDPSession(p)
          await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
          const url = p.url()
          const x = m.at.x, y0 = m.at.bottom - 40, y1 = m.at.top + 60
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y: y0 }] })
          for (let i = 1; i <= 12; i++) { await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y0 + ((y1 - y0) * i) / 12 }] }); await p.waitForTimeout(16) }
          await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
          await p.waitForTimeout(700)
          const top = await p.evaluate(() => document.querySelector('.gl-notif .lg-menu-content')?.scrollTop ?? -1)
          assert.ok(top > 60, `${width}px: a finger swipe scrolled the list (${top})`)
          assert.equal(p.url(), url, `${width}px: the swipe opened nothing`)
          assert.ok(await p.locator('.gl-notif .lg-menu-card').isVisible(), `${width}px: the menu is still open after the swipe`)
          assert.deepEqual(s.errors, [], `${width}px: page errors`)
        } finally { await s.close() }
      }
    } finally {
      for (const row of added) { const i = rows.indexOf(row); if (i >= 0) rows.splice(i, 1) }
    }
  })

  // The owner's iPhone, 2026-11-05: the top bar sat 59 px down on the first card (the status bar's room was not reserved) and the
  // dock floated 46 px up with the page showing under it. Plain Chromium has no notch: `iphone: true` gives the page an iPhone's
  // safe areas (59 top, 34 bottom).
  const isOpaque = (c) => /^rgb\([^,/]+,[^,/]+,[^,/)]+\)$/.test(c) || /^rgba\(.*,\s*1\)$/.test(c) || /\/\s*1\)$/.test(c)
  stage.test('iphone-edges', 'באייפון: השורה העליונה לא מכסה את הכרטיס הראשון, והסרגל התחתון צמוד לתחתית בלי טקסט מתחתיו, גם בגלילה', 'e2e', async () => {
    for (const [who, url] of [['owner', '/owner/dashboard'], ['dana', '/staff'], ['dev', '/staff/dev/qa']]) {
      const s = await open(who, url, { width: 430, height: 932, iphone: true })
      try {
        const p = s.page
        await p.waitForTimeout(400)
        const at = () => p.evaluate(() => {
          const bar = document.querySelector('.gl-top__bar').getBoundingClientRect()
          const first = document.querySelector('.gl-main > *').getBoundingClientRect()
          const dock = document.querySelector('.gl-dock')
          const pill = dock.querySelector('.lg-tab-bar').getBoundingClientRect()
          const stops = getComputedStyle(dock).backgroundImage.match(/rgba?\([^)]*\)|color\([^)]*\)|oklab\([^)]*\)/g) ?? []
          return { barTop: bar.top, barBottom: bar.bottom, firstTop: first.top, dockBottom: dock.getBoundingClientRect().bottom, gap: innerHeight - pill.bottom, last: stops.at(-1) ?? '', vh: innerHeight }
        })
        const a = await at()
        assert.ok(a.barBottom <= a.firstTop + 0.5, `${url}: the top bar covers the first card by ${Math.round(a.barBottom - a.firstTop)} px`)
        assert.ok(a.barTop >= 59, `${url}: the top bar sits under the status bar (top ${Math.round(a.barTop)})`)
        assert.ok(a.gap >= 8 && a.gap <= 26, `${url}: the dock sits ${Math.round(a.gap)} px above the bottom (8–26)`)
        assert.ok(Math.abs(a.dockBottom - a.vh) < 1, `${url}: the band under the dock reaches the bottom`)
        assert.ok(isOpaque(a.last), `${url}: the band under the dock ends opaque (${a.last})`)
        await p.evaluate(() => window.scrollTo(0, 500))
        await p.waitForTimeout(300)
        const b = await at()
        assert.ok(Math.abs(b.barTop - a.barTop) < 1, `${url}: the top bar stays put while scrolling (${Math.round(a.barTop)} → ${Math.round(b.barTop)})`)
        assert.ok(Math.abs(b.gap - a.gap) < 1, `${url}: the dock stays put while scrolling`)
        assert.deepEqual(s.errors, [], `${url}: page errors`)
      } finally { await s.close() }
    }
  })

  // The owner's iPhone, 2026-11-05: the kiosk page's save bar (sticky to the end of the editor) was left stuck at the editor's TOP,
  // over the content, after scrolling down and back up. It is fixed to the screen now, while the editor is on screen.
  stage.test('kiosk-save-bar', 'תוכן הקיוסק: פס השמירה צמוד לתחתית המסך כל עוד העורך על המסך, בגלילה למטה ובחזרה למעלה, ולא מכסה את הסוף', 'e2e', async () => {
    const s = await open('owner', '/owner/kiosk', { width: 430, height: 932, iphone: true })
    try {
      const p = s.page
      assert.equal(await p.locator('[data-kiosk-save-bar]').count(), 1, 'the editor and its save bar are on the page')
      const read = () => p.evaluate(() => {
        const el = document.querySelector('[data-kiosk-save-bar]')
        const r = el.getBoundingClientRect(), ed = el.parentElement.getBoundingClientRect(), cs = getComputedStyle(el)
        const last = el.previousElementSibling?.getBoundingClientRect()
        return { gap: innerHeight - r.bottom, top: r.top, shown: cs.visibility === 'visible', editorOn: ed.top < innerHeight - 96 && ed.bottom > 0, lastBottom: last?.bottom ?? 0, atEnd: Math.ceil(scrollY + innerHeight) >= document.documentElement.scrollHeight - 1 }
      })
      const max = await p.evaluate(() => document.documentElement.scrollHeight - innerHeight)
      const stops = [max, ...Array.from({ length: Math.ceil(max / 280) }, (_, i) => Math.max(0, max - (i + 1) * 280))]
      let checked = 0
      for (const y of stops) {
        await p.evaluate((yy) => window.scrollTo(0, yy), y)
        await p.waitForTimeout(260)
        const m = await read()
        if (m.editorOn) {
          assert.ok(m.shown, `scroll ${y}: the bar is shown while the editor is on screen`)
          assert.ok(m.gap >= 8 && m.gap <= 30, `scroll ${y}: the bar sits at the bottom of the screen (${Math.round(m.gap)} px up)`)
          if (m.atEnd) assert.ok(m.lastBottom <= m.top + 0.5, `at the end the bar covers the last section by ${Math.round(m.lastBottom - m.top)} px`)
          checked++
        } else {
          assert.ok(!m.shown, `scroll ${y}: the bar is hidden while only the tablets card is on screen`)
        }
      }
      assert.ok(checked >= 2, `checked ${checked} positions with the editor on screen`)
      assert.deepEqual(s.errors, [], 'page errors')
    } finally { await s.close() }
  })

  // Owner, 2026-11-05: "make sure the bottom nav bar is constant and the pages don't need to load to switch content". The dock is
  // drawn by the /owner and /staff layouts (DockHost), so moving between its tabs keeps the SAME element on screen, with no full page
  // load; the tapped tab lights at once; a quick second tap wins; the destination's skeleton is on screen while the server works.
  const settle = async (p, from) => {
    await p.waitForFunction((prev) => location.pathname !== prev, from, { timeout: 15000 })
    await p.waitForFunction(() => !document.querySelector('[data-glass-skeleton], .app-loading-content') && document.documentElement.dataset.vt !== 'running', null, { timeout: 15000 })
  }
  stage.test('dock-constant', 'הסרגל התחתון קבוע: אותו סרגל בין הלשוניות, בלי טעינה מחדש של הדף, הלשונית נדלקת מיד ולחיצה מהירה שנייה מנצחת', 'e2e', async () => {
    for (const [who, start, tabs] of [
      ['owner', '/owner/dashboard', [['סידור', '/owner/schedule'], ['צוות', '/owner/staff'], ['צ׳קליסטים', '/owner/checklists'], ['בית', '/owner/dashboard']]],
      ['dana', '/staff', [['משמרות', '/staff/schedule'], ['פרופיל', '/staff/profile'], ['צ׳קליסט', '/staff/checklists'], ['בית', '/staff']]],
    ]) {
      const s = await open(who, start)
      try {
        const p = s.page
        await p.evaluate(() => { window.__sameDocument = true; document.querySelector('.gl-dock').__sameDock = true })
        for (const [label, path] of tabs) {
          const from = await p.evaluate(() => location.pathname)
          await p.locator('.gl-dock .lg-tab', { hasText: label }).first().click()
          // lit at once (before the page arrives)
          const lit = await p.evaluate(() => document.querySelector('.gl-dock .lg-tab[data-selected]')?.textContent?.trim())
          assert.equal(lit, label, `${who}: "${label}" lights at the tap`)
          await settle(p, from)
          const m = await p.evaluate(() => ({ path: location.pathname, same: window.__sameDocument === true, dock: document.querySelector('.gl-dock')?.__sameDock === true, n: document.querySelectorAll('.gl-dock').length }))
          assert.equal(m.path, path, `${who}: "${label}" opens ${path}`)
          assert.ok(m.same, `${who}: "${label}" reloaded the whole page`)
          assert.ok(m.dock && m.n === 1, `${who}: "${label}" replaced or doubled the dock`)
        }
        // two quick taps: the second one is where you end up
        const [a, b] = tabs
        const from = await p.evaluate(() => location.pathname)
        await p.locator('.gl-dock .lg-tab', { hasText: a[0] }).first().click()
        await p.waitForTimeout(80)
        await p.locator('.gl-dock .lg-tab', { hasText: b[0] }).first().click()
        await settle(p, from)
        await p.waitForTimeout(400)
        assert.equal(await p.evaluate(() => location.pathname), b[1], `${who}: a quick second tap wins`)
        assert.ok(await p.evaluate(() => window.__sameDocument === true && document.querySelector('.gl-dock')?.__sameDock === true), `${who}: quick taps kept the page and the dock`)
        // the page knows the dock is there (bars at the bottom move above it), and a task that owns the screen (a checklist being
        // filled sets html[data-task]) makes it step aside
        assert.equal(await p.evaluate(() => document.documentElement.dataset.dock), '1', `${who}: html[data-dock] while the dock is shown`)
        const hidden = await p.evaluate(async () => {
          document.documentElement.dataset.task = 'checklist'
          await new Promise((r) => requestAnimationFrame(r))
          const gone = getComputedStyle(document.querySelector('.gl-dock')).display === 'none'
          delete document.documentElement.dataset.task
          await new Promise((r) => requestAnimationFrame(r))
          return gone && getComputedStyle(document.querySelector('.gl-dock')).display !== 'none'
        })
        assert.ok(hidden, `${who}: the dock steps aside for a task and comes back after it`)
        assert.deepEqual(s.errors, [], `${who}: page errors`)
      } finally { await s.close() }
    }
  }, { timeout: 120_000, sweep: false, sweepReason: 'navigation between tabs keeps the dock: the same on every day (the sweep checks every screen it opens for page errors)' })

  // Owner, 2026-11-26: the owner once picked two people for one shift by mistake and stopped using the scheduler. The guided day
  // sheet asks one shift at a time, one tap = one person, then moves on; אישור saves the day and opens the next one.
  // 2026-12-20: it took "the first empty day of next week", which on a Saturday was tomorrow (the fixture had put tomorrow's full
  // shift into THIS week's row, so the board showed the day empty and the sheet found it full): it failed every Saturday for four
  // weeks. It now fills the Sunday of the fill week (two weeks ahead: empty on every day of the week, qa/standin/seed.mjs), names
  // that day, and checks the board and the sheet agree before it starts. The calendar sweep runs it on every weekday.
  stage.test('day-fill', 'שיבוץ יום: המשמרת הראשונה נבחרת לבד, לחיצה על שם משבצת וממשיכה, "אישור" שומר ועובר ליום הבא; מי שלא יקבל הודעות מסומן באדום', 'e2e', async () => {
    live().reset()
    const sunday = fillWeekStart(today())
    const s = await open('owner', '/owner/schedule', { width: 390, height: 844 })
    try {
      const p = s.page
      // that Sunday as the app writes it: "3.1" on the board's button, "3/1" in the sheet's title
      const dayLabel = `0?${Number(sunday.slice(8, 10))}[./]0?${Number(sunday.slice(5, 7))}`
      for (let i = 0; i < 2; i++) { await p.getByRole('button', { name: 'השבוע הבא' }).click(); await p.waitForTimeout(700) }
      const fill = p.locator('.sch-fillday', { hasText: 'שיבוץ עובדים ליום הזה' }).first()
      assert.match(await fill.getAttribute('aria-label') ?? '', new RegExp(`יום ראשון ${dayLabel}$`), `the board offers to fill Sunday ${sunday} (the empty fill week)`)
      const before = live().db('shift_assignments').length
      assert.equal(live().db('shifts').filter((x) => x.shift_date === sunday).length, 0, `no shift on ${sunday} in the fixture`)
      await fill.click()
      const sheet = p.getByRole('dialog', { name: /^שיבוץ/ })
      await sheet.waitFor({ timeout: 8000 })
      await p.waitForTimeout(500)
      const opened = await sheet.innerText()
      assert.match(opened, new RegExp(`^שיבוץ יום ראשון ${dayLabel}\\s+0 מתוך`), 'the sheet opens on the same day, as empty as the board showed it')
      assert.match(opened, /מי עובד\/ת במשמרת הזו\?/, 'the first shift is selected and asks who works')
      assert.match(await sheet.locator('.dfs-person', { hasText: 'איתי' }).innerText(), /לא יקבל\/ת הודעה/, 'איתי (notifications off) is marked in the picker')
      await sheet.locator('.dfs-person', { hasText: 'איתי' }).click()
      await p.waitForTimeout(400)
      assert.match(await sheet.locator('.dfs-placed').innerText(), /איתי ב/, 'the green confirmation names him')
      const asked = await sheet.innerText()
      if (/מי עובד\/ת במשמרת הזו\?/.test(asked)) {
        // the next shift of the day is selected by itself, and איתי cannot be put on a shift that overlaps his
        await sheet.getByRole('button', { name: 'לסיכום' }).click()
        await p.waitForTimeout(300)
      }
      assert.match(await sheet.innerText(), /סיכום|מלא ✓/, 'the day summary')
      assert.equal(live().db('shift_assignments').length, before, 'nothing saved before אישור')
      await sheet.getByRole('button', { name: /^אישור ומעבר ל/ }).click()
      await p.waitForTimeout(1500)
      assert.equal(live().db('shift_assignments').length, before + 1, 'one person saved')
      assert.ok(live().db('shift_assignments').some((a) => a.staff_id === ID.itai && live().db('shifts').find((x) => x.id === a.shift_id)?.shift_date === sunday), `איתי on a new shift on ${sunday}`)
      assert.equal(live().db('shifts').filter((x) => x.shift_date === sunday).every((x) => x.week_id === ID.weekDraft), true, 'the new shifts are in the week that holds their day')
      assert.match(await sheet.innerText(), /מי עובד\/ת במשמרת הזו\?|סיכום|מלא/, 'the next day opened')
      await sheet.getByRole('button', { name: 'סגירה' }).click()
      await p.waitForTimeout(900)
      assert.equal(await p.getByRole('dialog').count(), 0, 'closes without asking: nothing unsaved')
      // on the board: a red line on his chip and the card that lists who will not get alerts
      assert.ok(await p.locator('.sch-person__reach').count() >= 1, 'the red line on his chip')
      assert.match(await p.locator('.sch-card--danger').first().innerText(), /איתי/, 'the "will not get alerts" card')
      assert.ok((await overflowX(p)) <= 0, 'horizontal overflow')
      assert.deepEqual(s.errors, [], 'page errors:')
    } finally { await s.close(); live().reset() }
  }, { timeout: 90_000 })

  stage.test('skeleton-fast', 'שרת איטי: הסרגל נשאר והשלד של הדף מופיע מיד, והתוכן מחליף אותו כשהוא מגיע', 'perf', async () => {
    const s = await open('owner', '/owner/schedule')
    try {
      const p = s.page
      await p.waitForTimeout(800) // the dock's links prefetch their loading screens
      await live().control('/__qa/fault', { mode: 'slow', ms: 2500, tables: ['branches'] })
      const t0 = Date.now()
      await p.locator('.gl-dock .lg-tab', { hasText: 'בית' }).first().click()
      await p.waitForSelector('[data-glass-skeleton]', { timeout: 4000 })
      const shown = Date.now() - t0
      assert.ok(shown < 1200, `the skeleton took ${shown} ms (server answering in 2.5 s)`)
      assert.equal(await p.locator('.gl-dock').count(), 1, 'the dock stays while the page loads')
      await p.waitForSelector('[data-glass-skeleton]', { state: 'detached', timeout: 20000 })
      assert.ok(await p.locator('.gl-welcome').first().isVisible(), 'the real dashboard replaced the skeleton')
    } finally { await live().control('/__qa/fault', { mode: 'none' }); await s.close() }
  }, { sweep: false, sweepReason: 'how fast a skeleton appears while the server is slow: timing, not dates' })

  // Owner, 2026-11-05: "make revisited tabs instant and only skeleton load the fields that will need to be updated". Pages seen in
  // the last 3 minutes come from the router's cache (next.config staleTimes); their live parts re-read only their own numbers; after
  // a save the next page shown asks the server once (RouterFreshness). First visits stream: the page first, the fields after.
  const watchRevisit = (p) => p.evaluate(() => {
    window.__sawSkeleton = false
    new MutationObserver(() => { if (document.querySelector('[data-glass-skeleton], .app-loading-content, [data-live-skeleton], [data-shift-skeleton]')) window.__sawSkeleton = true }).observe(document.body, { childList: true, subtree: true })
  })
  const pageRequests = (p, path) => { const seen = []; p.on('request', (r) => { const u = new URL(r.url()); if (u.pathname === path && r.headers()['rsc'] === '1') seen.push(Date.now()) /* real clock: request timing */ }); return seen }
  stage.test('revisit-instant', 'חזרה ללשונית שכבר ביקרתם בה: מוצגת מיד, בלי שלד ובלי בקשה לשרת', 'perf', async () => {
    for (const [who, home, other] of [['owner', '/owner/dashboard', ['סידור', '/owner/schedule']], ['dana', '/staff', ['פרופיל', '/staff/profile']]]) {
      const s = await open(who, home)
      try {
        const p = s.page
        await p.locator('.gl-dock .lg-tab', { hasText: other[0] }).first().click()
        await settle(p, home)
        await watchRevisit(p)
        const asked = pageRequests(p, home)
        const t0 = Date.now()
        await p.locator('.gl-dock .lg-tab', { hasText: 'בית' }).first().click()
        await p.waitForFunction((h) => location.pathname === h && !!document.querySelector('.gl-welcome:not(.gl-sk-card)'), home, { timeout: 5000 })
        const ms = Date.now() - t0
        await p.waitForTimeout(600)
        assert.ok(!(await p.evaluate(() => window.__sawSkeleton)), `${who}: a skeleton appeared on a revisit`)
        assert.equal(asked.length, 0, `${who}: the revisit asked the server for the page`)
        assert.ok(ms < 1200, `${who}: the revisit took ${ms} ms`)
      } finally { await s.close() }
    }
  }, { sweep: false, sweepReason: 'the router cache on a second visit: timing, not dates' })
  stage.test('revisit-numbers', 'חזרה אחרי יותר מ־10 שניות: רק המספרים של הלוח נקראים מחדש, במקום, בלי שלד', 'perf', async () => {
    const s = await open('owner', '/owner/dashboard')
    try {
      const p = s.page
      await p.locator('.gl-dock .lg-tab', { hasText: 'סידור' }).first().click()
      await settle(p, '/owner/dashboard')
      await p.waitForTimeout(10_500)
      await watchRevisit(p)
      const numbers = []; p.on('request', (r) => { if (r.url().includes('/api/owner/dashboard')) numbers.push(r.url()) })
      await p.locator('.gl-dock .lg-tab', { hasText: 'בית' }).first().click()
      await p.waitForFunction(() => location.pathname === '/owner/dashboard', null, { timeout: 5000 })
      await p.waitForTimeout(2000)
      assert.ok(numbers.length >= 1, 'the live numbers were not re-read on a revisit of an older copy')
      assert.ok(!(await p.evaluate(() => window.__sawSkeleton)), 'a skeleton appeared while only the numbers refreshed')
    } finally { await s.close() }
  }, { timeout: 60_000 })
  stage.test('refresh-after-save', 'אחרי שמירה: הדף הבא שמוצג נקרא מהשרת פעם אחת (לא מוצג מצב ישן)', 'e2e', async () => {
    const s = await open('owner', '/owner/dashboard')
    try {
      const p = s.page
      await p.locator('.gl-dock .lg-tab', { hasText: 'סידור' }).first().click()
      await settle(p, '/owner/dashboard')
      const id = live().db('schedule_notifications').find((n) => n.staff_id === ID.owner)?.id
      assert.ok(id, 'a notification to mark as read')
      const status = await p.evaluate(async (nid) => (await fetch('/api/staff/notifications', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ids: [nid] }) })).status, id)
      assert.equal(status, 200, 'the save itself')
      const asked = pageRequests(p, '/owner/dashboard')
      await p.locator('.gl-dock .lg-tab', { hasText: 'בית' }).first().click()
      await p.waitForFunction(() => location.pathname === '/owner/dashboard', null, { timeout: 5000 })
      await p.waitForTimeout(2000)
      assert.ok(asked.length >= 1, 'after a save, the page shown next was not read again from the server')
    } finally { await s.close() }
  })
  stage.test('fields-stream', 'כניסה ראשונה עם מסד נתונים איטי: הדף מופיע, ורק השדות של המספרים מנצנצים עד שהם מגיעים', 'perf', async () => {
    const s = await live().page('owner')
    try {
      const p = s.page
      await live().control('/__qa/fault', { mode: 'slow', ms: 3000, tables: ['shift_requests'] })
      await p.goto(live().base + '/owner/dashboard', { waitUntil: 'commit' })
      await p.waitForSelector('.gl-welcome:not(.gl-sk-card)', { timeout: 8000 })
      assert.ok(await p.locator('[data-live-skeleton]').count() === 1, 'the page was shown before its numbers, with the numbers shimmering')
      assert.ok(await p.locator('.gl-dock').count() === 1, 'the dock is there while the numbers load')
      await p.waitForSelector('[data-live-skeleton]', { state: 'detached', timeout: 15000 })
      assert.ok(await p.locator('.gl-stats .gl-stat').count() >= 3, 'the numbers arrived')
    } finally { await live().control('/__qa/fault', { mode: 'none' }); await s.close() }
  }, { sweep: false, sweepReason: 'streaming order (page first, fields after): timing, not dates' })

  // Owner, 2026-11-05: "the borders don't look good" — a square dark box behind the two rounded "coming soon" tiles.
  stage.test('soon-tiles', 'כרטיסי "בקרוב" בבית העובד/ת: שני כרטיסים מעוגלים בלי מלבן כהה מאחוריהם, בכל המראות', 'e2e', async () => {
    for (const look of LOOKS) {
      setLook(live, 'dana', look)
      const s = await open('dana', '/staff', { theme: look })
      try {
        const m = await s.page.evaluate(() => {
          const group = document.querySelector('.app-group:has(> .app-row--soon)')
          if (!group) return null
          const g = getComputedStyle(group)
          const tiles = [...group.querySelectorAll(':scope > .app-row--soon')].map((t) => { const c = getComputedStyle(t); return { radius: parseFloat(c.borderTopLeftRadius), bg: c.backgroundColor } })
          return { grid: g.display === 'grid', bg: g.backgroundColor, radius: parseFloat(g.borderTopLeftRadius), filter: g.backdropFilter, tiles }
        })
        assert.ok(m, `${look}: the coming-soon group is on the page`)
        if (m.grid) {
          // the bento looks: the group is only a grid, the tiles are the cards
          assert.ok(/rgba\(0, 0, 0, 0\)|transparent/.test(m.bg) && (m.filter === 'none' || !m.filter), `${look}: no box behind the tiles (${m.bg}, ${m.filter})`)
          for (const t of m.tiles) {
            assert.ok(t.radius >= 12, `${look}: tile radius ${t.radius}`)
            assert.ok(!/rgba\(0, 0, 0, 0\)/.test(t.bg), `${look}: the tile has its own surface`)
          }
        } else {
          assert.ok(m.radius >= 12, `${look}: the list card is rounded (${m.radius})`)
        }
      } finally { await s.close() }
    }
    setLook(live, 'dana', 'neon')
  })

  // The server work per screen: one sign-in check by the middleware and one shared by the layout and the page (React cache).
  stage.test('auth-once', 'בדיקת "מי מחובר" פעם אחת לבקשה: הפריסה והדף חולקים אותה (בלי סבב נוסף מול Supabase)', 'perf', async () => {
    for (const [who, url] of [['dana', '/staff'], ['owner', '/owner/dashboard'], ['dana', '/staff/profile']]) {
      await live().control('/__qa/stats', { clear: true })
      const r = await live().call(url, { as: who })
      assert.equal(r.status, 200, `${url} as ${who}`)
      const users = (await live().control('/__qa/stats')).byPath['/auth/v1/user'] ?? 0
      assert.ok(users <= 2, `${url}: asked the auth server ${users} times (middleware + one shared answer)`)
    }
  })

  stage.test('branch-switch', 'החלפת סניף בשורה העליונה: הנתונים, הרקע והעוגייה מתעדכנים', 'e2e', async () => {
    const s = await open('owner', '/owner/dashboard')
    try {
      const p = s.page
      const req = p.waitForRequest((r) => r.url().includes('/api/owner/dashboard?branch=maor'))
      await p.locator('.gl-top__branch .lg-tab', { hasText: 'מאור' }).click()
      await req
      await p.waitForTimeout(600)
      assert.match(await p.locator('.gl-bg').getAttribute('style'), /maor-1/, 'backdrop')
      const cookies = await s.context.cookies()
      assert.equal(cookies.find((c) => c.name === 'sarcafe_branch')?.value, 'maor', 'cookie')
    } finally { await s.close() }
  })

  stage.test('team-message-ui', 'הודעה לצוות מהמסך: בוחרים יום ועובד/ת, שולחים, מקבלים אישור ירוק', 'e2e', async () => {
    live().standin.state.limits.clear()
    const s = await open('owner', '/owner/dashboard')
    try {
      const p = s.page
      const card = p.locator('#team-message')
      await card.scrollIntoViewIfNeeded()
      await card.getByRole('radio', { name: /מחר/ }).click()
      await card.getByRole('radio', { name: /^דנה/ }).click()
      assert.match(await card.locator('.gl-summary').innerText(), /רק ל־דנה/)
      assert.ok(await card.getByRole('radio', { name: /איתי/ }).isDisabled(), 'no notifications = cannot be picked')
      await p.locator('#team-message-text').fill('מגיע משלוח חלב בבוקר')
      await card.getByRole('button', { name: /שליחה/ }).click()
      await p.locator('.gl-toast--ok').waitFor({ timeout: 8000 })
      assert.match(await p.locator('.gl-toast--ok').innerText(), /נשלחה לעובד אחד/)
      assert.equal(await p.locator('#team-message-text').inputValue(), '', 'cleared after sending')
      const rows = live().db('schedule_notifications').filter((n) => n.kind === 'staff.message')
      assert.deepEqual(rows.map((r) => r.staff_id), [ID.dana])
    } finally { await s.close() }
  })

  stage.test('team-message-errors', 'שגיאה בשרת או בלי אינטרנט: הודעה אדומה, והטקסט נשאר כדי לנסות שוב', 'survival', async () => {
    live().standin.state.limits.clear()
    const s = await open('owner', '/owner/dashboard')
    try {
      const p = s.page
      await p.locator('#team-message').scrollIntoViewIfNeeded()
      await p.locator('#team-message-text').fill('בדיקת תקלה')
      await live().control('/__qa/fault', { mode: 'error', tables: ['branches'] })
      await p.locator('#team-message').getByRole('button', { name: /שליחה/ }).click()
      await p.locator('.gl-toast--bad').waitFor({ timeout: 8000 })
      assert.equal(await p.locator('#team-message-text').inputValue(), 'בדיקת תקלה', 'text kept')
      await live().control('/__qa/fault', { mode: 'none' })
      await s.context.setOffline(true)
      await p.waitForTimeout(400)
      await p.locator('#team-message').getByRole('button', { name: /שליחה/ }).click()
      await p.waitForTimeout(600)
      assert.match(await p.locator('.gl-toast--bad').last().innerText(), /אין חיבור/)
      await s.context.setOffline(false)
      await p.locator('#team-message').getByRole('button', { name: /שליחה/ }).click()
      await p.locator('.gl-toast--ok').waitFor({ timeout: 8000 })
    } finally { await live().control('/__qa/fault', { mode: 'none' }); await s.close() }
  })

  stage.test('finder', 'החיפוש: משלים, מציע ופותח; השימוש נשמר להיסטוריה של האדם', 'e2e', async () => {
    const s = await open('owner', '/owner/dashboard')
    try {
      const p = s.page
      const input = p.locator('#tool-finder input')
      await input.click()
      await p.locator('.gl-finder__pop').waitFor()
      assert.match(await p.locator('.gl-finder__pop').innerText(), /מומלץ לך עכשיו/)
      await input.fill('סיד')
      assert.match(await p.locator('.gl-finder__row').first().innerText(), /סידור עבודה/, 'completion')
      await input.press('ArrowDown')
      await input.press('ArrowUp')
      await Promise.all([p.waitForURL(/\/owner\/schedule/, { timeout: 15000 }), input.press('Enter')])
      await p.waitForTimeout(400)
      assert.ok(live().db('staff_tool_usage').some((r) => r.staff_id === ID.owner && r.tool_id === 'schedule-manage'), 'usage stored for the person')
    } finally { await s.close() }
  })

  stage.test('employee-home', 'בית העובד/ת: בלי הודעה לצוות, בלי החלפת סניף, החיפוש לא מציע כלי בעלים', 'security', async () => {
    const s = await open('dana', '/staff')
    try {
      const p = s.page
      assert.equal(s.status, 200)
      assert.equal(await p.locator('#team-message').count(), 0, 'team message shown to an employee')
      assert.equal(await p.locator('.gl-top__branch').count(), 0, 'branch switch shown to an employee')
      const input = p.locator('#tool-finder input')
      await input.fill('עובדים')
      await p.waitForTimeout(300)
      assert.notMatch(await p.locator('.gl-finder__pop').innerText(), /העובדים שלי|נרשמים למועדון|תוכן הקיוסק/, 'owner tool offered')
      assert.deepEqual(s.errors, [], 'page errors:')
    } finally { await s.close() }
  })

  stage.test('gm-home', 'מנהל/ת סניף: הודעה לצוות לסניף שלו/ה בלבד', 'e2e', async () => {
    const s = await open('gm', '/staff')
    try {
      assert.ok(await s.page.locator('#team-message').isVisible(), 'team message for the manager')
      assert.equal(await s.page.locator('#team-message .gl-seg').filter({ hasText: 'מאור' }).count(), 0, 'another branch offered')
    } finally { await s.close() }
  })

  stage.test('dev-and-qa', 'לוח המפתח: מתג התצוגות, כרטיס ה־QA, ועמוד הסקירה נפתח', 'e2e', async () => {
    const s = await open('dev', '/staff/dev?view=dev')
    try {
      const p = s.page
      assert.ok(await p.locator('a[href="/staff/dev/qa"]').first().isVisible(), 'QA card')
      // keyboard: the lens control is a real tablist (arrows move the selection and the view)
      // (scoped by name: a developer-owner also has the top bar's branch switch, which is a .gl-seg too)
      await p.getByRole('radiogroup', { name: 'תצוגות' }).locator('.lg-tab[data-selected]').focus()
      await p.keyboard.press('ArrowLeft')
      await p.waitForTimeout(500)
      assert.match(p.url(), /view=(alerts|employee)/, 'ArrowLeft moved the view')
      await p.getByRole('radiogroup', { name: 'תצוגות' }).locator('.lg-tab', { hasText: 'מנהל' }).click()
      await p.waitForTimeout(500)
      assert.match(p.url(), /view=manager/)
      await p.goto(live().base + '/staff/dev/qa', { waitUntil: 'networkidle' })
      assert.ok(await p.locator('.qa-hero').isVisible(), 'review hero')
      assert.ok(await p.locator('.qa-ring').isVisible(), 'ring')
      assert.deepEqual(s.errors, [], 'page errors:')
    } finally { await s.close() }
  })

  stage.test('on-shift', '"מי במשמרת עכשיו": כרטיס זכוכית, מתג הקודמת/עכשיו/הבאה, הקרוסלה ממשיכה לעבוד', 'e2e', async () => {
    const s = await open('dana', '/staff/schedule')
    try {
      const p = s.page
      assert.equal(s.status, 200)
      const card = p.locator('.osn__branch').first()
      await card.waitFor()
      assert.match(await card.getAttribute('class'), /gl-surf/)
      assert.match(await card.innerText(), /דנה/)
      const dots = () => card.locator('.shs__dots span').evaluateAll((els) => els.findIndex((e) => e.classList.contains('is-on')))
      assert.equal(await dots(), 1, 'opens on now')
      await card.locator('.shs__seg .lg-tab', { hasText: 'הבאה' }).click()
      await p.waitForTimeout(800)
      assert.equal(await dots(), 2, 'switcher moved the strip')
      assert.ok(await card.locator('.shs__arrow[aria-label="המשמרת הבאה"]').isDisabled(), 'next arrow stops at the end')
      await card.locator('.shs__arrow[aria-label="המשמרת הקודמת"]').click()
      await p.waitForTimeout(800)
      assert.equal(await dots(), 1, 'arrow moved back')
      assert.ok((await overflowX(p)) <= 0, 'horizontal overflow')
    } finally { await s.close() }
  })

  stage.test('carousel', 'הקרוסלה של "מי במשמרת" עוברת את כל הבדיקה המקורית (check:shift-scroller) על העותק הבנוי', 'regression', async () => {
    const script = fileURLToPath(new URL('../../scripts/check-shift-scroller.mjs', import.meta.url))
    // ~400 s here (6 phone/tablet sizes × 7 cases); the limit leaves room for a slower CI machine
    const r = await run('node', [script, live().base], { timeout: 900_000, env: { EDGE_PATH: browserPath() ?? '' } })
    const summary = r.output.match(/(\d+) passed, (\d+) failed/)
    assert.ok(r.code === 0, `exit ${r.code}: ${r.output.split('\n').filter((l) => /✗/.test(l)).slice(0, 4).join(' | ').slice(0, 400) || r.output.slice(-300)}`)
    assert.ok(summary && Number(summary[1]) > 100, `too few checks ran: ${summary?.[0]}`)
  }, { timeout: 920_000, retry: false, sweep: false, sweepReason: 'render counts per swipe over 6 minutes: performance, not dates (the on-shift strip is in the sweep)' })

  stage.test('dock', 'הסרגל התחתון: הבחירה מיושרת לכרטיסייה בכל רוחב, ולחיצה עוברת לעמוד', 'e2e', async () => {
    for (const width of [360, 390, 768]) {
      const s = await open('owner', '/owner/dashboard', { width })
      try {
        const p = s.page
        const dx = await p.evaluate(() => {
          const sel = document.querySelector('.gl-dock .lg-tab[data-selected]')
          const lens = document.querySelector('.gl-dock .lg-tab-lens')
          if (!sel || !lens) return 999
          const a = sel.getBoundingClientRect(), b = lens.getBoundingClientRect()
          return Math.abs(a.x + a.width / 2 - (b.x + b.width / 2))
        })
        assert.ok(dx <= 6, `${width}px thumb off by ${dx}px`)
        const bar = await p.locator('.gl-dock .lg-tab-bar').boundingBox()
        const labels = await p.locator('.gl-dock .lg-tab-labels').first().boundingBox()
        assert.ok(labels.width <= bar.width + 70, `${width}px labels wider than the glass`)
        if (width === 390) {
          await Promise.all([p.waitForURL(/\/owner\/schedule/, { timeout: 15000 }), p.locator('.gl-dock .lg-tab', { hasText: 'סידור' }).click()])
        }
      } finally { await s.close() }
    }
  })

  stage.test('readable', 'קריאוּת: כל טקסט עומד ביחס ניגודיות AA מול מה שמאחוריו, בכל חמשת המראות', 'a11y', async () => {
    const problems = []
    let lowest = 21
    let measured = 0
    for (const look of LOOKS) {
      setLook(live, 'owner', look)
      const s = await open('owner', '/owner/dashboard')
      try {
        for (const y of [0, 700, 1400]) {
          await s.page.evaluate((yy) => window.scrollTo(0, yy), y)
          await s.page.waitForTimeout(450)
          const r = await auditScreen(s.page)
          measured += r.measured
          lowest = Math.min(lowest, r.lowest)
          for (const f of r.failures) problems.push(`${look} y=${y}: "${f.text}" ${f.ratio}:1`)
        }
        await s.page.evaluate(() => window.scrollTo(0, 0))
        await s.page.getByRole('button', { name: /^התראות/ }).click()
        await s.page.waitForTimeout(900)
        const menu = await auditScreen(s.page)
        lowest = Math.min(lowest, menu.lowest)
        for (const f of menu.failures) problems.push(`${look} menu: "${f.text}" ${f.ratio}:1`)
      } finally { await s.close() }
    }
    setLook(live, 'owner', 'glass')
    metrics.contrastLowest = Math.round(lowest * 100) / 100
    try { (await import('node:fs')).writeFileSync(new URL('../.cache/contrast.txt', import.meta.url), problems.join('\n') + '\n') } catch { /* local aid only */ }
    assert.deepEqual(problems.slice(0, 12), [], `${problems.length} below AA:`)
  }, { timeout: 240_000, retry: false, sweep: false, sweepReason: 'text contrast against the pixels in five looks: colours, not dates' })

  stage.test('widths', 'בלי גלילה לצדדים ובלי שגיאות בטלפון קטן, טאבלט ומחשב', 'e2e', async () => {
    // The QA review at its worst (2026-12-20): two stored runs that failed the same test on Saturdays, with an error message that is
    // one long unbroken path in the detail, the risks and the retest command. A local run's "EBUSY … C:\…\qa\.work\app" once made
    // this page 61 px wider than a 360 px phone; CI's green reports never showed it.
    const longWord = 'C:/Users/someone/Desktop/sarcafe/qa/.work/app/node_modules/.pnpm/some-package@1.2.3/node_modules/some-package/dist/index.js'
    const shipped = JSON.parse(fs.readFileSync(new URL('../reports/latest.json', import.meta.url), 'utf8'))
    const failing = structuredClone(shipped)
    failing.suite = 'dashboard'; failing.status = 'fail'
    const st = failing.stages.find((x) => x.tests?.length)
    Object.assign(st.tests[0], { status: 'fail', detail: `EBUSY: resource busy or locked, rmdir '${longWord}'`, retest: `npm run qa -- --suite dashboard --clock 2026-12-19T08:00:00.000Z --tests ${st.tests[0].id} --only ${st.id}` })
    failing.review.risks = [...failing.review.risks, `בניית האפליקציה והפעלתה: EBUSY: ${longWord}`].slice(0, 12)
    const runs = live().db('qa_runs')
    const saturdays = ['2026-12-12T08:00:00.000Z', '2026-12-19T08:00:00.000Z']
    const added = saturdays.map((at) => ({ id: randomUUID(), created_at: at, suite: 'dashboard', status: 'fail', source: 'schedule', commit_sha: null, ref: 'main', review: failing.review, report: failing, totals: failing.totals }))
    runs.push(...added)
    try {
    for (const [who, url] of [['owner', '/owner/dashboard'], ['dana', '/staff'], ['dev', '/staff/dev/qa']]) {
      for (const width of [360, 768, 1280]) {
        const s = await open(who, url, { width, height: 900 })
        try {
          const over = await overflowX(s.page)
          // name what sticks out (a flaky run once said only "@768"): the widest elements past either edge
          const culprits = over > 0 ? await s.page.evaluate(() => [...document.querySelectorAll('body *')].map((el) => ({ el, r: el.getBoundingClientRect() }))
            .filter(({ r }) => r.width && (r.right > innerWidth + 0.5 || r.left < -0.5)).sort((a, b) => Math.max(b.r.right - innerWidth, -b.r.left) - Math.max(a.r.right - innerWidth, -a.r.left)).slice(0, 3)
            .map(({ el, r }) => `${el.tagName.toLowerCase()}.${String(el.className).split(' ').slice(0, 2).join('.')} [${Math.round(r.left)}..${Math.round(r.right)}]`).join(', ')) : ''
          assert.ok(over <= 0, `${who} ${url} @${width}: ${over} px sideways; ${culprits}`)
          assert.deepEqual(s.errors, [], `${who} ${url} @${width} errors:`)
        } finally { await s.close() }
      }
    }
    } finally { for (const r of added) runs.splice(runs.indexOf(r), 1) }
  }, { timeout: 180_000, sweep: false, sweepReason: 'sideways scroll at three widths: layout, not dates (day-fill checks it at 390 px in the sweep)' })

  stage.test('smooth', 'גלילה חלקה בלוח הבעלים (מעבד מואט פי 4)', 'perf', async () => {
    const s = await open('owner', '/owner/dashboard')
    try {
      const p = s.page
      const cdp = await s.context.newCDPSession(p)
      await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 })
      await p.evaluate(() => { window.__f = []; let l = performance.now(); const t = (n) => { window.__f.push(n - l); l = n; requestAnimationFrame(t) }; requestAnimationFrame(t) })
      for (let i = 0; i < 14; i++) { await p.mouse.wheel(0, 240); await p.waitForTimeout(60) }
      await p.waitForTimeout(500)
      const frames = (await p.evaluate(() => window.__f.slice(1))).sort((a, b) => a - b)
      const worst = frames.at(-1) ?? 0
      const p95 = frames[Math.floor(frames.length * 0.95)] ?? 0
      metrics.perf = { scrollWorstMs: Math.round(worst), scrollP95Ms: Math.round(p95), scrollFrames: frames.length }
      assert.ok(worst < 600, `worst frame ${Math.round(worst)} ms`)
    } finally { await s.close() }
  }, { retry: false, sweep: false, sweepReason: 'frame times under 4x CPU slowdown: performance, not dates' })

  // ── the shortages and the quiet app (owner, 2027-01-01)
  stage.test('shortage-report', 'דיווח בשלוש פעולות: "ח" מציע חלב, Enter מוסיף, שליחה; והסל, ההערה והרמה עובדים', 'e2e', async () => {
    const s = await open('dana', '/staff/shortages')
    try {
      const p = s.page
      assert.equal(s.status, 200)
      const input = p.getByRole('combobox')
      await input.fill('ח')
      assert.equal(await p.getByRole('option').first().locator('strong').innerText(), 'חלב', 'first suggestion for ח')
      await input.press('Enter')
      assert.equal(await input.inputValue(), '', 'ready for the next item')
      await input.fill('כוסות גד')
      await p.getByRole('option').first().click()
      await input.fill('ברגים למדף')
      await p.getByRole('option', { name: /הוספת/ }).click()
      const bar = p.getByRole('region', { name: 'הרשימה לשליחה' })
      assert.match(await bar.innerText(), /3 פריטים/)
      assert.match(await bar.innerText(), /שליחה לגבעת חביבה/, 'the button names the branch')
      await bar.getByRole('button', { name: /עריכה/ }).click()
      const sheet = p.getByRole('dialog')
      await sheet.getByLabel('הערה: חלב').fill('נשאר קרטון אחד')
      await sheet.getByRole('button', { name: 'הסרת ברגים למדף' }).click()
      await sheet.getByRole('button', { name: /שליחה/ }).click()
      await p.locator('.gl-toast--ok').waitFor({ timeout: 8000 })
      const mine = live().db('stock_reports').filter((r) => r.reported_by === ID.dana && r.status === 'open').map((r) => r.item_name)
      assert.ok(mine.includes('חלב') && mine.includes('כוסות חד״פ גדולות') && !mine.includes('ברגים למדף'), `stored: ${mine}`)
      assert.match(await p.locator('main').innerText(), /נשאר קרטון אחד/, 'the report is listed')
      assert.ok((await overflowX(p)) <= 0, 'horizontal overflow')
      assert.deepEqual(s.errors, [], 'page errors:')
    } finally { await s.close() }
  })
  stage.test('shortage-tiles', 'דיווח בלי להקליד: תמונות, כל הקטגוריות על המסך, קטגוריה נפתחת ונסגרת גם ב״חזרה״ של הטלפון, והבחירה נשמרת', 'e2e', async () => {
    const s = await open('dana', '/staff/shortages', { width: 360 })
    try {
      const p = s.page
      const tile = (name) => p.locator('.stk-tile:visible', { has: p.getByText(name, { exact: true }) })
      const cats = p.locator('.stk-catgrid .stk-cat')
      assert.equal(await cats.count(), 8, 'seven categories and "something else"')
      assert.ok(await cats.evaluateAll((list) => list.every((el) => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.right <= innerWidth && r.height >= 60 })), 'every category is on the screen, and large')
      const noPhoto = () => p.locator('.stk-tile, .stk-cat').evaluateAll(async (list) => {
        const bad = []
        for (const el of list) { const img = el.querySelector('.stk-pic img'); if (img) await img.decode().catch(() => {}); if (!(img ? img.naturalWidth : el.querySelector('.stk-pic--write'))) bad.push(el.textContent) }
        return bad
      })
      assert.deepEqual(await noPhoto(), [], 'tiles without a real photo:')
      await cats.filter({ hasText: 'שתייה קרה' }).click()
      await p.getByRole('heading', { name: 'שתייה קרה' }).waitFor()
      assert.deepEqual(await noPhoto(), [], 'items without a real photo:')
      assert.deepEqual((await auditScreen(p)).failures.map((f) => `${f.text} ${f.ratio}`), [], 'contrast in an open category:')
      await tile('סודה').click()
      assert.equal(await tile('סודה').getAttribute('aria-pressed'), 'true')
      await p.goBack()
      await cats.first().waitFor()
      assert.match(p.url(), /\/staff\/shortages$/, 'back stays on the page')
      assert.match(await cats.filter({ hasText: 'שתייה קרה' }).innerText(), /1/, 'the category shows that something in it was picked')
      await cats.filter({ hasText: 'ניקיון וציוד' }).click()
      await tile('כפפות').click()
      await p.getByRole('button', { name: 'לכל הקטגוריות' }).click()
      await cats.first().waitFor()
      // a long list scrolls inside its sheet: the send button can always be reached
      for (let i = 0; i < 6; i++) { const t = p.locator('.stk-tiles:visible .stk-tile[aria-pressed="false"]').first(); if (await t.count()) await t.click() }
      await p.getByRole('region', { name: 'הרשימה לשליחה' }).getByRole('button', { name: /עריכה/ }).click()
      const sheet = p.getByRole('dialog')
      await sheet.getByRole('button', { name: /^שליחה/ }).waitFor()
      await p.waitForTimeout(500)
      await sheet.getByRole('button', { name: /^שליחה/ }).scrollIntoViewIfNeeded()
      assert.ok(await sheet.getByRole('button', { name: /^שליחה/ }).evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight }), 'the send button of a long list is out of reach')
      await p.keyboard.press('Escape')
      await sheet.waitFor({ state: 'detached', timeout: 8000 })
      await p.getByRole('region', { name: 'הרשימה לשליחה' }).getByRole('button', { name: /שליחה/ }).click()
      await p.locator('.gl-toast--ok').waitFor({ timeout: 8000 })
      const mine = live().db('stock_reports').filter((r) => r.reported_by === ID.dana && r.status === 'open').map((r) => r.item_name)
      assert.ok(mine.includes('סודה') && mine.includes('כפפות'), `stored: ${mine}`)
      await cats.filter({ hasText: 'משהו אחר' }).click()
      assert.ok(await p.getByRole('combobox').evaluate((el) => el === document.activeElement), '"something else" goes to the text box')
      assert.ok((await overflowX(p)) <= 0, 'horizontal overflow')
      assert.deepEqual(s.errors, [], 'page errors:')
    } finally { await s.close() }
  })
  // The owner's recording, 2027-01-02: back from a category froze the screen for 0.7 s, then slid the same list over itself.
  stage.test('category-back', 'חזרה מקטגוריה: מיד, בלי הבהוב ובלי החלקה, בדיוק למקום שבו היינו; מעבר בין עמודים עדיין מחליק', 'e2e', async () => {
    for (const [who, url] of [['dana', '/staff/shortages'], ['owner', '/owner/shortages/catalog']]) {
      const s = await open(who, url, { width: 390, height: 600 })
      try {
        const p = s.page
        await p.evaluate(() => {
          window.__slides = 0
          const real = document.startViewTransition?.bind(document)
          if (real) document.startViewTransition = (cb) => { window.__slides++; return real(cb) }
        })
        // what each painted frame showed from the moment of going back
        const back = (how) => p.evaluate(async (how) => {
          const frames = []
          const look = () => frames.push({ open: !!document.querySelector('.stk-open'), y: Math.round(scrollY), blank: [...document.querySelectorAll('.stk-catgrid .stk-pic img')].filter((i) => !i.complete || !i.naturalWidth).length })
          if (how === 'button') document.querySelector('.stk-open__back').click(); else history.back()
          const t0 = performance.now()
          await new Promise((done) => { const tick = () => { look(); if (performance.now() - t0 > 900) done(); else requestAnimationFrame(tick) }; requestAnimationFrame(tick) })
          return frames
        }, how)
        for (const how of ['button', 'phone']) {
          const cat = p.locator('.stk-cat', { hasText: 'ניקיון וציוד' })
          await cat.scrollIntoViewIfNeeded()
          await p.evaluate(() => window.scrollBy(0, 60))
          const y = await p.evaluate(() => Math.round(scrollY))
          assert.ok(y > 0, 'scrolled down before opening')
          await cat.evaluate((el) => el.click()) // no scrolling by the test itself
          await p.locator('.stk-open').waitFor()
          assert.equal(await p.evaluate(() => scrollY), 0, 'the category opens at its top')
          const frames = (await back(how)).filter((f) => !f.open)
          assert.ok(frames.length > 5, `${url} ${how}: the categories are back`)
          assert.deepEqual(frames.filter((f) => Math.abs(f.y - y) > 1 || f.blank).slice(0, 3), [], `${url} ${how}: a frame at another place or without its photos (was at ${y}):`)
          assert.equal(await p.evaluate(() => window.__slides), 0, `${url} ${how}: a page slide played`)
        }
        assert.deepEqual(s.errors, [], 'page errors:')
        // a real page change still slides, forward and back
        if (who === 'dana' && await p.evaluate(() => 'startViewTransition' in document)) {
          await p.evaluate(() => { const a = document.createElement('a'); a.href = '/staff/settings'; document.body.append(a); a.click(); a.remove() })
          await p.waitForURL('**/staff/settings')
          await p.waitForTimeout(900)
          assert.equal(await p.evaluate(() => window.__slides), 1, 'forward to another page')
          await p.goBack()
          await p.waitForURL('**/staff/shortages')
          await p.waitForTimeout(900)
          assert.equal(await p.evaluate(() => window.__slides), 2, 'back to another page')
        }
      } finally { await s.close() }
    }
  })
  stage.test('shortage-kinds', 'סוגים: הבעלים מוסיפים סוגי עוגיות ברצף, והעובדים בוחרים בדיוק מה נגמר, או ״הכול״', 'e2e', async () => {
    const tileOf = (p, name) => p.locator('.stk-tile:visible', { has: (p.page?.() ?? p).getByText(name, { exact: true }) })
    const o = await open('owner', '/owner/shortages/catalog', { width: 360 })
    try {
      const p = o.page, sheet = p.getByRole('dialog')
      await p.locator('.stk-cat', { hasText: 'אוכל ומאפים' }).click()
      await tileOf(p, 'עוגיות').click()
      const line = sheet.getByLabel('סוג חדש של עוגיות')
      for (const name of ['שוקולד צ׳יפס', 'חמאה', 'טחינה']) {
        await line.fill(name)
        await line.press('Enter')
        await sheet.getByRole('button', { name, exact: true }).waitFor({ timeout: 8000 })
        assert.equal(await line.inputValue(), '', 'ready for the next one')
      }
      await p.waitForTimeout(900)
      assert.deepEqual((await auditScreen(p)).failures.map((f) => `${f.text} ${f.ratio}`), [], 'contrast in the item sheet:')
      await sheet.getByText('אפשרויות נוספות').click()
      await sheet.getByLabel('עוד מילים לחיפוש').scrollIntoViewIfNeeded()
      await p.waitForTimeout(300)
      assert.deepEqual((await auditScreen(p)).failures.map((f) => `${f.text} ${f.ratio}`), [], 'contrast with "more options" open:')
      await sheet.getByText('אפשרויות נוספות').click()
      assert.ok((await overflowX(p)) <= 0, 'horizontal overflow')
      await sheet.getByRole('button', { name: 'טחינה', exact: true }).click()
      await sheet.getByLabel('שם', { exact: true }).fill('עוגיות טחינה ושומשום')
      await sheet.getByRole('button', { name: 'שמירה' }).click()
      await sheet.getByRole('button', { name: 'טחינה ושומשום', exact: true }).waitFor({ timeout: 8000 }) // back at the cookies
      await sheet.getByRole('button', { name: 'שמירה' }).click()
      await sheet.waitFor({ state: 'detached', timeout: 8000 })
      assert.match(await tileOf(p, 'עוגיות').innerText(), /3 סוגים/)
      assert.deepEqual(o.errors, [], 'page errors:')
    } finally { await o.close() }
    const s = await open('dana', '/staff/shortages', { width: 360 })
    try {
      const p = s.page, sheet = p.getByRole('dialog')
      await p.locator('.stk-cat', { hasText: 'אוכל ומאפים' }).click()
      await tileOf(p, 'עוגיות').click()
      await sheet.getByRole('heading', { name: 'עוגיות: מה בדיוק נגמר?' }).waitFor()
      await p.waitForTimeout(900)
      assert.deepEqual((await auditScreen(p)).failures.map((f) => `${f.text} ${f.ratio}`), [], 'contrast in the kinds sheet:')
      const all = sheet.getByRole('button', { name: /הכול נגמר/ })
      await all.click()
      assert.equal(await all.getAttribute('aria-pressed'), 'true')
      await tileOf(sheet, 'חמאה').click()
      assert.equal(await all.getAttribute('aria-pressed'), 'false', 'one kind replaces "all of them"')
      await tileOf(sheet, 'שוקולד צ׳יפס').click()
      await sheet.getByRole('button', { name: 'המשך' }).click()
      await sheet.waitFor({ state: 'detached', timeout: 8000 })
      assert.match(await tileOf(p, 'עוגיות').innerText(), /נבחרו 2/)
      // the search opens the same choice, and finds a kind by its own name
      const box = p.getByRole('combobox')
      await box.fill('עוגיות')
      await p.getByRole('option').first().waitFor()
      await box.press('Enter')
      await sheet.getByRole('heading', { name: 'עוגיות: מה בדיוק נגמר?' }).waitFor()
      await sheet.getByRole('button', { name: 'המשך' }).click()
      await sheet.waitFor({ state: 'detached', timeout: 8000 })
      await box.fill('שומשום')
      assert.match(await p.getByRole('option').first().innerText(), /עוגיות טחינה ושומשום/)
      await box.fill('')
      await p.getByRole('region', { name: 'הרשימה לשליחה' }).getByRole('button', { name: /שליחה/ }).click()
      await p.locator('.gl-toast--ok').waitFor({ timeout: 8000 })
      const mine = live().db('stock_reports').filter((r) => r.reported_by === ID.dana && r.status === 'open' && /עוגי/.test(r.item_name)).map((r) => r.item_name).sort()
      assert.deepEqual(mine, ['עוגיות חמאה', 'עוגיות שוקולד צ׳יפס'])
      assert.ok((await overflowX(p)) <= 0, 'horizontal overflow')
      assert.deepEqual(s.errors, [], 'page errors:')
    } finally { await s.close() }
    // both sheets are readable in all five looks, the green "הוזמן" on a kind included
    live().db('stock_reports').find((r) => r.status === 'open' && r.item_name === 'עוגיות חמאה').status = 'ordered'
    try {
      for (const look of LOOKS) for (const [who, url] of [['dana', '/staff/shortages'], ['owner', '/owner/shortages/catalog']]) {
        setLook(live, who, look)
        const t = await open(who, url, { width: 360, theme: look })
        try {
          await t.page.locator('.stk-cat', { hasText: 'אוכל ומאפים' }).click()
          await tileOf(t.page, 'עוגיות').click()
          const first = t.page.getByRole('dialog').getByRole('button', { name: /חמאה/ })
          await first.waitFor()
          if (who === 'dana') await first.click()
          await t.page.waitForTimeout(900)
          assert.deepEqual((await auditScreen(t.page)).failures.map((f) => `${f.text} ${f.ratio}`), [], `contrast, ${look}, ${url}:`)
        } finally { await t.close() }
      }
    } finally { for (const who of ['dana', 'owner']) setLook(live, who, 'glass') }
  }, { retry: false })
  stage.test('catalog-simple', 'ניהול הרשימה בלי ידע טכני: שם בלבד והמקום מוצע, אין כפילויות, הסרה עם ביטול, והסרת קטגוריה שואלת קודם', 'e2e', async () => {
    const s = await open('owner', '/owner/shortages/catalog', { width: 360 })
    try {
      const p = s.page
      const sheet = p.getByRole('dialog')
      const tile = (name) => p.locator('.stk-tile:visible', { has: p.getByText(name, { exact: true }) })
      const closed = () => sheet.waitFor({ state: 'detached', timeout: 8000 })
      const item = (name) => live().db('stock_items').find((i) => i.name === name)
      await p.getByRole('button', { name: 'הוספת פריט חדש' }).click()
      await sheet.getByLabel('איך קוראים לו?').fill('חלב')
      await sheet.getByText('חלב כבר נמצא ברשימה').waitFor()
      await sheet.getByLabel('איך קוראים לו?').fill('קולה זירו')
      await sheet.getByText('שתייה קרה › פחיות').waitFor()
      await p.waitForTimeout(900) // the sheet has finished sliding up: text is measured against the pixels behind it
      assert.deepEqual((await auditScreen(p)).failures.map((f) => `${f.text} ${f.ratio}`), [], 'contrast in the sheet:')
      await sheet.getByRole('button', { name: 'הוספה לרשימה' }).click()
      await closed()
      assert.equal(live().db('stock_categories').find((c) => c.id === item('קולה זירו').category_id).name, 'פחיות')
      await p.locator('.stk-cat', { hasText: 'שתייה קרה' }).click()
      await tile('קולה זירו').click()
      await sheet.getByRole('button', { name: 'שינוי המקום' }).click()
      await sheet.getByRole('button', { name: 'ניקיון וציוד' }).click()
      await sheet.getByRole('button', { name: 'קופה', exact: true }).click()
      await sheet.getByRole('button', { name: 'שמירה' }).click()
      await closed()
      assert.equal(live().db('stock_categories').find((c) => c.id === item('קולה זירו').category_id).name, 'קופה', 'moved')
      await tile('סודה').click()
      await sheet.getByRole('button', { name: 'הסרה מהרשימה' }).click()
      await closed()
      assert.equal(item('סודה').active, false)
      await p.getByRole('button', { name: 'ביטול ההסרה' }).click()
      await tile('סודה').waitFor({ timeout: 8000 })
      assert.equal(item('סודה').active, true, 'back in the list')
      await p.getByRole('button', { name: 'לכל הקטגוריות' }).click()
      await p.getByRole('button', { name: 'קטגוריה חדשה' }).click()
      await sheet.getByLabel('איך קוראים לה?').fill('גלידות')
      await sheet.getByRole('button', { name: 'הוספה', exact: true }).click()
      await closed()
      await p.getByRole('heading', { name: 'גלידות' }).waitFor()
      await p.getByRole('button', { name: 'שינוי', exact: true }).click()
      await sheet.getByRole('button', { name: 'הסרת הקטגוריה' }).click()
      await sheet.getByText('להסיר את ״גלידות״?').waitFor()
      assert.ok(live().db('stock_categories').find((c) => c.name === 'גלידות').active, 'nothing removed before the answer')
      await sheet.getByRole('button', { name: 'כן, להסיר' }).click()
      await closed()
      await p.locator('.stk-cat', { hasText: 'שתייה קרה' }).waitFor()
      assert.equal(live().db('stock_categories').find((c) => c.name === 'גלידות').active, false)
      assert.ok((await overflowX(p)) <= 0, 'horizontal overflow')
      assert.deepEqual(s.errors, [], 'page errors:')
    } finally { await s.close() }
  }, { retry: false })
  stage.test('three-branches', 'שלושה סניפים: השורה העליונה נשארת בתוך המסך, והחלפת סניף נפתחת כתפריט ועובדת', 'e2e', async () => {
    const branches = live().db('branches')
    const third = { ...branches.find((b) => b.slug === 'maor'), id: ID.talmei, slug: 'talmei-elazar', name: { he: 'תלמי אלעזר', en: 'Talmei Elazar' }, public_listed: false, created_at: '2027-01-01T00:00:00Z' }
    branches.push(third)
    try {
      for (const width of [360, 390]) {
        const s = await open('owner', '/owner/dashboard', { width })
        try {
          const p = s.page
          const boxes = await p.evaluate(() => [...document.querySelector('.gl-top__bar').children].map((el) => { const r = el.getBoundingClientRect(); return [r.left, r.right] }).sort((a, b) => a[0] - b[0]))
          for (let i = 1; i < boxes.length; i++) assert.ok(boxes[i][0] >= boxes[i - 1][1] - 1, `${width}px: parts of the top bar overlap`)
          assert.ok((await overflowX(p)) <= 0, 'horizontal overflow')
          if (width === 390) {
            await p.locator('.gl-top__pick').click()
            await p.waitForTimeout(600)
            const card = await p.locator('.gl-top__branch .lg-menu-card').boundingBox()
            assert.ok(card && card.x >= 0 && card.x + card.width <= width, `the branch menu leaves the screen: ${JSON.stringify(card)}`)
            await p.getByRole('menuitem', { name: 'תלמי אלעזר' }).click()
            await p.locator('.gl-top__pick', { hasText: 'תלמי אלעזר' }).waitFor({ timeout: 8000 })
          }
          assert.deepEqual(s.errors, [], 'page errors:')
        } finally { await s.close() }
      }
    } finally { branches.splice(branches.indexOf(third), 1) }
  })
  stage.test('shortage-guide', 'הדרכה בכניסה הראשונה לדיווח: נפתחת לבד פעם אחת, נקראת בכל המראות, ונפתחת שוב מהכפתור', 'e2e', async () => {
    const problems = []
    await Promise.all([['dana', 3], ['owner', 4]].map(async ([who, count]) => {
      const s = await live().page(who, { width: 360, height: 640, guide: true })
      try {
        const p = s.page, sheet = p.getByRole('dialog')
        await p.goto(live().base + '/staff/shortages', { waitUntil: 'networkidle' })
        await sheet.getByText(`שלב 1 מתוך ${count}`).waitFor({ timeout: 8000 })
        for (let i = 1; i <= count; i++) {
          await sheet.getByText(`שלב ${i} מתוך ${count}`).waitFor()
          await p.waitForTimeout(450)
          const button = sheet.getByRole('button', { name: i === count ? 'הבנתי, מתחילים' : 'הבא' })
          const box = await button.boundingBox()
          if (!box || box.y + box.height > 640) problems.push(`${who} step ${i}: the button is off a small screen`)
          if (await sheet.locator('.stk-guide').evaluate((el) => el.scrollWidth > el.clientWidth)) problems.push(`${who} step ${i}: wider than the screen`)
          await button.click()
        }
        await sheet.waitFor({ state: 'detached' })
        await p.reload({ waitUntil: 'networkidle' })
        await p.waitForTimeout(1200)
        if (await sheet.count()) problems.push(`${who}: opened a second time by itself`)
        await p.getByRole('button', { name: 'איך מדווחים?' }).click()
        await sheet.getByText(`שלב 1 מתוך ${count}`).waitFor()
        await sheet.getByRole('button', { name: 'דילוג' }).click()
        await sheet.waitFor({ state: 'detached' })
        if (s.errors.length) problems.push(`${who}: ${s.errors[0]}`)
      } finally { await s.close() }
    }))
    for (const look of LOOKS) {
      setLook(live, 'dana', look)
      const s = await open('dana', '/staff/shortages', { width: 360, guide: true })
      try {
        const sheet = s.page.getByRole('dialog')
        for (let i = 1; i <= 3; i++) {
          await sheet.getByText(`שלב ${i} מתוך 3`).waitFor({ timeout: 8000 })
          await s.page.waitForTimeout(500)
          problems.push(...(await auditScreen(s.page)).failures.map((f) => `${look} step ${i}: ${f.text} ${f.ratio}`))
          if (i < 3) await sheet.getByRole('button', { name: 'הבא' }).click()
        }
      } finally { await s.close() }
    }
    setLook(live, 'dana', 'glass')
    assert.deepEqual(problems, [], 'problems:')
  })
  stage.test('minute-apart', 'טלפון שהשעון שלו מקדים בכמה דקות: "לפני X דק׳" לא שובר את מסכי החוסרים והפניות', 'e2e', async () => {
    live().db('staff_feedback').push({ id: randomUUID(), staff_id: ID.dana, staff_name: 'דנה', branch_id: ID.gh, kind: 'request', message: 'אפשר עוד מגבות?', status: 'new', created_at: nowIso() })
    const problems = []
    await Promise.all([['dana', '/staff/shortages'], ['dana', '/staff/feedback'], ['owner', '/owner/shortages'], ['owner', '/owner/staff-feedback']].map(async ([who, url]) => {
      const s = await live().page(who)
      try {
        await s.page.addInitScript(() => { const now = Date.now.bind(Date); Date.now = () => now() + 4 * 60_000 })
        await s.page.goto(live().base + url, { waitUntil: 'networkidle' })
        if (!(await s.page.locator('.stk-report__meta').count())) problems.push(`${url}: nothing with a time on the screen`)
        if (s.errors.length) problems.push(`${url}: ${s.errors[0]}`)
      } finally { await s.close() }
    }))
    assert.deepEqual(problems, [], 'problems:')
  })
  stage.test('shortage-track', 'הבעלים: כל הסניפים במסך אחד, הוזמן והגיע בלחיצה, וההיסטוריה נטענת', 'e2e', async () => {
    const s = await open('owner', '/owner/shortages')
    try {
      const p = s.page
      const row = p.locator('.stk-report', { hasText: 'נשאר קרטון אחד' })
      await row.getByRole('button', { name: 'הוזמן' }).click()
      await p.locator('.stk-report[data-report="ordered"]', { hasText: 'חלב' }).waitFor({ timeout: 8000 })
      await p.locator('.stk-report[data-report="ordered"]', { hasText: 'חלב' }).getByRole('button', { name: 'הגיע' }).click()
      await p.locator('.stk-report', { hasText: 'נשאר קרטון אחד' }).waitFor({ state: 'detached', timeout: 8000 })
      await p.locator('.lg-tab', { hasText: 'היסטוריה' }).click()
      await p.locator('.stk-top li').first().waitFor({ timeout: 8000 })
      assert.match(await p.locator('main').innerText(), /חלב/)
      assert.deepEqual(s.errors, [], 'page errors:')
    } finally { await s.close() }
  })
  stage.test('new-screens', 'המסכים החדשים: נפתחים לכל תפקיד, קריאים (AA) בחמשת המראות, בלי גלילה לצדדים ב־360 פיקסלים', 'a11y', async () => {
    const problems = []
    live().db('staff_feedback').push({ id: randomUUID(), staff_id: ID.dana, staff_name: 'דנה', branch_id: ID.gh, kind: 'problem', message: 'המסך נתקע', status: 'new', created_at: nowIso() })
    for (const [who, urls] of [['dana', ['/staff/shortages', '/staff/feedback', '/staff/settings']], ['owner', ['/owner/shortages', '/owner/shortages/catalog', '/owner/staff-feedback', '/owner/app']]]) {
      for (const look of LOOKS) {
        setLook(live, who, look)
        for (const url of urls) {
          const s = await open(who, url, { width: 360 })
          try {
            if (s.status !== 200) problems.push(`${who} ${url}: ${s.status}`)
            const over = await overflowX(s.page)
            if (over > 0) problems.push(`${url} ${look}: ${over} px sideways`)
            await s.page.waitForTimeout(250)
            for (const f of (await auditScreen(s.page)).failures) problems.push(`${url} ${look}: "${f.text}" ${f.ratio}:1`)
            if (s.errors.length) problems.push(`${url}: ${s.errors[0]}`)
          } finally { await s.close() }
        }
      }
      setLook(live, who, 'glass')
    }
    assert.deepEqual(problems.slice(0, 12), [], `${problems.length} problems:`)
  }, { timeout: 240_000, retry: false, sweep: false, sweepReason: 'contrast and sideways scroll in five looks: colours and layout, not dates' })
  stage.test('quiet-app', 'כשהסידור והצ׳קליסטים כבויים: בית העובד/ת פשוט, הסרגל בלי לשוניות שלהם, והבעלים מכבה ומפעיל מהמסך', 'e2e', async () => {
    const o = await open('owner', '/owner/app')
    try {
      for (const name of [/סידור עבודה/, /צ׳קליסטים/]) { await o.page.getByRole('switch', { name }).click(); await o.page.locator('.gl-toast--ok').first().waitFor({ timeout: 8000 }); await o.page.waitForTimeout(700) }
      const s = await open('dana', '/staff')
      try {
        const text = await s.page.locator('body').innerText()
        assert.match(text, /דיווח על חוסרים/)
        assert.notMatch(text, /צ׳קליסט|סידור עבודה|משמרות/, 'a part that is off is on the screen')
        const tabs = await s.page.locator('.gl-dock .lg-tab').allInnerTexts()
        assert.equal(tabs.length, 5, `dock: ${tabs}`)
        assert.deepEqual(s.errors, [], 'page errors:')
      } finally { await s.close() }
      const d = await open('owner', '/owner/dashboard')
      try {
        assert.match(await d.page.locator('main').innerText(), /חוסרים בגבעת חביבה/, 'the shortages card on the owner dashboard')
        assert.deepEqual(d.errors, [], 'page errors:')
      } finally { await d.close() }
    } finally {
      await o.close()
      for (const feature of ['schedule', 'checklists']) await live().call('/api/owner/features', { method: 'PATCH', as: 'owner', origin: true, body: { feature, enabled: true } })
    }
  })
  stage.test('native-app', 'בתוך אפליקציית iOS/Android שלנו: כניסה בקוד בלי כפתור Google, בלי הצעות התקנה, ושער ההתראות של הדפדפן לא חוסם', 'e2e', async () => {
    const ua = 'Mozilla/5.0 (Linux; Android 16; Pixel 9 Build/BP2A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/140.0.0.0 Mobile Safari/537.36'
    for (const native of [true, false]) {
      const s = await live().page(null, { width: 390, userAgent: native ? `${ua} SarcafeStaffApp/0.1` : ua.replace('; wv', '') })
      try {
        await s.page.goto(`${live().base}/login?next=/staff`, { waitUntil: 'networkidle' })
        await s.page.waitForTimeout(400)
        assert.equal(await s.page.getByRole('button', { name: 'המשך עם Google' }).count(), native ? 0 : 1, `Google button, native=${native}`)
        assert.equal(await s.page.locator('[aria-controls="quick-login-panel"]').getAttribute('aria-expanded'), String(native), `code panel, native=${native}`)
      } finally { await s.close() }
      const d = await live().page('dana', { width: 390, userAgent: native ? `${ua} SarcafeStaffApp/0.1` : ua.replace('; wv', '') })
      try {
        await d.page.goto(`${live().base}/staff/settings`, { waitUntil: 'networkidle' })
        await d.page.waitForTimeout(600)
        const text = await d.page.locator('body').innerText()
        if (native) { assert.match(text, /הגדרות/); assert.notMatch(text, /הוספה למסך הבית|התקנת אפליקציה/, 'an install hint inside the app'); assert.deepEqual(d.errors, [], 'page errors:') }
      } finally { await d.close() }
    }
  })
  // Last in the stage: these tests start from a clean database, and the shortages tests above build on each other's reports.
  // ── joining: the link, the film, the walk (owner, 2027-01-02) ──
  const IPHONE = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.7 Mobile/15E148 Safari/604.1'
  /** The owner makes a link for this person, as from the staff page. `card` is what the owner filled in before. */
  const inviteFor = async (who, card) => {
    Object.assign(live().db('staff').find((s) => s.id === ID[who]), { employee_code: '0849', employee_no: 849 }, card)
    const r = await live().call(`/api/owner/staff/${ID[who]}/invite`, { as: 'owner', method: 'POST', origin: true, body: {} })
    assert.status(r, 200)
    return new URL(r.json.invitation.url).hash
  }
  const setCode = async (p) => {
    await p.getByRole('button', { name: 'בואו נתחיל' }).click()
    await p.locator('#onboard-pin').fill('482915'); await p.locator('#onboard-pin-confirm').fill('482915')
    await p.getByRole('button', { name: 'שמירת הקוד האישי' }).click()
  }
  const noSkip = async (p, where) => assert.equal(await p.getByText('דילוג').count(), 0, `a skip on ${where}`)
  const filmThrough = async (p, count) => {
    for (let i = 1; i <= count; i++) {
      await p.getByText(`${i} מתוך ${count}`).waitFor({ timeout: 8000 })
      await noSkip(p, `film ${i}`)
      await p.getByRole('button', { name: i === count ? 'הבנתי, מתחילים' : 'הבא', exact: true }).click()
    }
  }
  const tourThrough = async (p) => {
    for (;;) {
      await p.locator('.ob-tour').waitFor({ timeout: 8000 }); await noSkip(p, 'the tour')
      const next = p.locator('.ob-tour .sch-btn--primary'), text = await next.innerText()
      if (text.startsWith('סיום')) return next
      await next.click()
    }
  }
  const FRESH = { onboarding_done_at: null, ui_theme: null, last_name: 'לוי', phone: '0501234567', avatar_emoji: '🦊' }

  stage.test('join-walk', 'עובדת חדשה: סרטון, קוד, סיור בלי דילוג, מה שהבעלים מילא לא נשאל שוב, והסיום נשמר לפני שהבית נפתח (גם ברשת איטית)', 'e2e', async () => {
    live().reset()
    const hash = await inviteFor('shira', { ...FRESH, push_gate_exempt: true })
    const s = await live().page(null, { width: 360, height: 640 })
    try {
      const p = s.page, row = () => live().db('staff').find((x) => x.id === ID.shira)
      await p.goto(`${live().base}/staff/onboarding${hash}`, { waitUntil: 'networkidle' })
      await filmThrough(p, 3)
      await setCode(p)
      await p.getByRole('button', { name: 'אחר כך, נמשיך בלי' }).click()
      await p.getByRole('heading', { name: 'איך תרצו שזה ייראה?' }).waitFor() // no "my details": the card was complete
      await noSkip(p, 'the style step')
      await p.getByRole('button', { name: 'שמירה והמשך' }).click()
      const end = await tourThrough(p)
      // the save fails: it says so next to the button and stays; then a slow save: the home opens after it, and stays open
      await p.route('**/api/staff/onboarding', (route) => route.abort())
      await end.click()
      await p.getByRole('alert').filter({ hasText: 'לא הצלחנו לשמור שסיימתם' }).waitFor({ timeout: 8000 })
      assert.equal(row().onboarding_done_at, null)
      await p.unroute('**/api/staff/onboarding')
      await p.route('**/api/staff/onboarding', async (route) => { await new Promise((r) => setTimeout(r, 1500)); await route.continue() })
      await p.locator('.ob-tour .sch-btn--primary').click()
      await p.waitForURL((u) => u.pathname === '/staff', { timeout: 10_000 })
      await p.waitForTimeout(1500)
      assert.equal(new URL(p.url()).pathname, '/staff', 'sent back into the walk')
      assert.ok(row().onboarding_done_at)
      assert.equal(row().phone, '0501234567', 'the phone the owner saved')
      // the icon of an iPhone keeps the address it was saved from: a used link opens the home, not "the link does not work"
      await p.goto(`${live().base}/staff/onboarding${hash}`)
      await p.waitForURL((u) => u.pathname === '/staff', { timeout: 10_000 })
      assert.deepEqual(s.errors, [])
    } finally { await s.close() }
  })
  stage.test('join-reset', 'קישור חדש למי שכבר עובד: לא נזרקים מהאפליקציה כשהקישור נוצר, ואחרי הקוד החדש ישר הביתה', 'e2e', async () => {
    live().reset()
    live().db('staff_invitations').push({ id: randomUUID(), staff_id: ID.dana, token_hash: 'x', consumed_at: nowIso(), revoked_at: null, created_at: nowIso(), expires_at: nowIso() })
    const hash = await inviteFor('dana', { phone: null, ui_theme: null })
    const working = await open('dana', '/staff')
    try { assert.equal(new URL(working.page.url()).pathname, '/staff', 'making a link sent a working employee to the walk') } finally { await working.close() }
    const s = await live().page(null)
    try {
      await s.page.goto(`${live().base}/staff/onboarding${hash}`, { waitUntil: 'networkidle' })
      await setCode(s.page) // no film, and after the code nothing else is asked
      await s.page.waitForURL((u) => u.pathname === '/staff', { timeout: 10_000 })
    } finally { await s.close() }
  })
  stage.test('join-details', 'חסר טלפון: הפרטים שהבעלים מילא כבר כתובים, ושמירה לא מוחקת כלום', 'e2e', async () => {
    live().reset()
    const hash = await inviteFor('shira', { ...FRESH, phone: null, push_gate_exempt: true })
    const s = await live().page(null)
    try {
      const p = s.page
      await p.goto(`${live().base}/staff/onboarding${hash}`, { waitUntil: 'networkidle' })
      await filmThrough(p, 3); await setCode(p)
      await p.getByRole('button', { name: 'אחר כך, נמשיך בלי' }).click()
      await p.getByRole('heading', { name: 'הפרטים שלי' }).waitFor()
      await noSkip(p, 'my details')
      assert.deepEqual([await p.getByLabel('שם פרטי').inputValue(), await p.getByLabel('שם משפחה').inputValue()], ['שירה', 'לוי'])
      assert.equal(await p.getByRole('radio', { name: '🦊' }).getAttribute('aria-checked'), 'true')
      live().db('staff').find((x) => x.id === ID.shira).phone = '0521111111' // the owner adds it meanwhile
      await p.getByRole('button', { name: 'שמירה והמשך' }).click()
      await p.getByRole('heading', { name: 'איך תרצו שזה ייראה?' }).waitFor()
      assert.equal(live().db('staff').find((x) => x.id === ID.shira).phone, '0521111111')
    } finally { await s.close() }
  })
  stage.test('join-iphone', 'הקישור באייפון: הסרטון מתקדם לבד, אפשר לעצור, חלון ההתקנה הכללי לא מכסה אותו, ומסך ההתקנה מדגים את השלבים', 'e2e', async () => {
    live().reset()
    const hash = await inviteFor('shira', { ...FRESH, push_gate_exempt: false })
    for (const reducedMotion of ['no-preference', 'reduce']) {
      const s = await live().page(null, { width: 375, height: 667, userAgent: IPHONE, reducedMotion })
      try {
        const p = s.page, demo = p.locator('.sd')
        await s.context.addInitScript(() => { localStorage.removeItem('sarcafe:staff-install-intro:v1') })
        await p.goto(`${live().base}/staff/onboarding${hash}`, { waitUntil: 'networkidle' })
        await p.getByText('1 מתוך 4').waitFor()
        assert.equal(await p.getByRole('dialog').count(), 0, 'a sheet over the invitation')
        if (reducedMotion === 'reduce') {
          await p.waitForTimeout(3200)
          assert.equal(await demo.getAttribute('data-beat'), '0', 'moves although the phone asked for less motion')
          await p.getByRole('button', { name: 'התמונה הבאה בהדגמה' }).click()
          assert.equal(await demo.getAttribute('data-beat'), '1')
          continue
        }
        await p.locator('.sd[data-beat="1"]').waitFor({ timeout: 5000 })
        await p.getByRole('button', { name: 'עצירת ההדגמה' }).click()
        const at = await demo.getAttribute('data-beat')
        await p.waitForTimeout(3200)
        assert.equal(await demo.getAttribute('data-beat'), at, 'moves while paused')
        await p.getByRole('button', { name: 'הפעלת ההדגמה' }).click()
        await p.getByText('2 מתוך 4').waitFor({ timeout: 15_000 }) // by itself
        for (let i = 2; i <= 4; i++) await p.getByRole('button', { name: i === 4 ? 'הבנתי, מתחילים' : 'הבא', exact: true }).click()
        await p.locator('.gate .sd[data-demo="install-ios"]').waitFor()
        await p.reload({ waitUntil: 'networkidle' }) // seen once: straight to where they stopped
        await p.locator('.gate .sd[data-demo="install-ios"]').waitFor()
        assert.ok(await overflowX(p) <= 0)
      } finally { await s.close() }
    }
  })
  const everyBeat = async (p, where, problems) => {
    const total = await p.locator('.sd .sr-only li').count()
    for (let b = 0; b < total; b++) {
      await p.waitForTimeout(150)
      const box = await p.locator('.sd-screen').evaluate((el) => ({ w: el.scrollWidth - el.clientWidth, h: el.scrollHeight - el.clientHeight }))
      if (box.w > 1 || box.h > 1) problems.push(`${where} picture ${b + 1}: cut off ${JSON.stringify(box)}`)
      problems.push(...(await auditScreen(p)).failures.map((f) => `${where} picture ${b + 1}: ${f.text} ${f.ratio}`))
      if (b < total - 1) await p.getByRole('button', { name: 'התמונה הבאה בהדגמה' }).click()
    }
  }
  // one test per tour (what is switched on decides which one people see): every look, every slide, every picture
  for (const [id, on, name] of [['join-tour', false, 'הסיור של היום (חוסרים)'], ['join-tour-schedule', true, 'הסיור כשהסידור והצ׳קליסטים פעילים']]) stage.test(id, `${name}: נקרא בכל חמשת המראות, כל תמונה ותמונה, והכפתור תמיד במסך`, 'e2e', async () => {
    live().reset()
    const problems = []
    const flip = async (enabled) => { for (const feature of ['schedule', 'checklists']) assert.status(await live().call('/api/owner/features', { method: 'PATCH', as: 'owner', origin: true, body: { feature, enabled } }), 200) }
    await flip(on)
    // Next stamps a cleared setting with Date.now() and compares it with its performance clock. The two drift apart (2 ms a minute on the
    // owner's PC, 2027-01-02), so late in a long run the first page after a flip can still be the old one, for those few ms.
    const landed = async () => new RegExp(`schedule\\\\?":${on}`).test((await live().call('/staff', { as: 'dana' })).text)
    for (let n = 0; n < 20 && !(await landed()); n++) await new Promise((r) => setTimeout(r, 100))
    assert.ok(await landed(), 'the switch never reached the page')
    try {
      for (const look of LOOKS) {
        setLook(live, 'dana', look)
        const seen = []
        const s = await open('dana', '/staff/onboarding?tour=1', { width: 360, height: 640, reducedMotion: 'reduce' })
        try {
          for (let n = 0; n < 9; n++) {
            const title = await s.page.locator('#tour-h').innerText()
            seen.push(title)
            const way = await s.page.locator('.ob-tour .ob-actions').boundingBox()
            if (way.y + way.height > 641) problems.push(`${look} / ${title}: the button is below the screen`)
            await everyBeat(s.page, `${look} / ${title}`, problems)
            const next = s.page.locator('.ob-tour button.sch-btn--primary')
            if (!(await next.count())) break
            await next.click()
          }
          assert.equal(seen.includes('נגמר משהו? מדווחים'), !on, 'the tour of what is switched on')
        } finally { await s.close() }
      }
    } finally { await flip(true); setLook(live, 'dana', 'glass'); live().reset() }
    assert.deepEqual([...new Set(problems)], [], 'problems:')
  })
  stage.test('join-readable', 'הסרטון ומסך ההתקנה נקראים, כל תמונה ותמונה, באייפון ובאנדרואיד', 'e2e', async () => {
    live().reset()
    const problems = []
    for (const userAgent of [IPHONE, IPHONE.replace(/\(iPhone[^)]*\)/, '(Linux; Android 14; Pixel 8)').replace('Version/18.7 Mobile/15E148 Safari/604.1', 'Chrome/130.0.0.0 Mobile Safari/537.36')]) {
      const hash = await inviteFor('shira', { ...FRESH, push_gate_exempt: false })
      const s = await live().page(null, { width: 360, height: 900, userAgent, reducedMotion: 'reduce' })
      try {
        await s.page.goto(`${live().base}/staff/onboarding${hash}`, { waitUntil: 'networkidle' })
        for (let i = 1; i <= 4; i++) {
          await s.page.getByText(`${i} מתוך 4`).waitFor()
          await everyBeat(s.page, `film ${i}`, problems)
          await s.page.getByRole('button', { name: i === 4 ? 'הבנתי, מתחילים' : 'הבא', exact: true }).click()
        }
        await s.page.locator('.gate .sd').waitFor()
        await s.page.waitForTimeout(600) // the step's number fades to its colour only after the phone was recognised
        await settled(s.page)
        problems.push(...(await auditScreen(s.page)).failures.map((f) => `gate: ${f.text} ${f.ratio}`))
      } finally { await s.close() }
    }
    live().reset()
    assert.deepEqual([...new Set(problems)], [], 'problems:')
  })
  return stage
}
