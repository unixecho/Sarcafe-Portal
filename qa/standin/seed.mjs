// The QA suite's world: two branches, a published week (and a draft one that must never be messaged), an owner, a developer,
// a general manager, employees with and without notifications, an inactive one and an all-branch one switched off at one branch.
// Invented names only. Dates are relative to "today" on the Jerusalem calendar AND on the QA clock (qa/lib/clock.mjs), so the suite
// works on any day and can be run as if it were any day (qa/stages/calendar.mjs).
//
// The fixture obeys the database's own rules (owner, 2026-12-20): a shift lies inside its week (week_start .. week_start + 6, as
// sched_upsert_shift enforces), each week starts on a Sunday and there is one per branch and week. It once put "tomorrow" into this
// week's row: on a Saturday that is next week, the board (which reads by week) and the day sheet (which reads by date) disagreed, and
// the day-filling test failed every Saturday for four weeks. qa/stages/unit.mjs "fixture-rules" checks these rules on every weekday
// and on the calendar's edges.
import fs from 'node:fs'
import { createHash } from 'node:crypto'
import { fakeJwt } from './supabase.mjs'
import { nowDate, now } from '../lib/clock.mjs'

export const ID = {
  gh: '11111111-1111-4111-8111-111111111111',
  maor: '22222222-2222-4222-8222-222222222222',
  kioskTablet: '33333333-3333-4333-8333-333333333333',
  ghMenu: '44444444-4444-4444-8444-444444444444',
  owner: 'a0000000-0000-4000-8000-000000000001',
  dev: 'a0000000-0000-4000-8000-000000000002',
  gm: 'a0000000-0000-4000-8000-000000000003',
  dana: 'a0000000-0000-4000-8000-000000000004',   // GH, notifications on
  itai: 'a0000000-0000-4000-8000-000000000005',   // GH, notifications OFF
  noa: 'a0000000-0000-4000-8000-000000000006',    // Maor, notifications on
  roi: 'a0000000-0000-4000-8000-000000000007',    // GH, INACTIVE, notifications on
  shira: 'a0000000-0000-4000-8000-000000000008',  // every branch, notifications on, switched off at Maor
  talmei: '55555555-5555-4555-8555-555555555555', // the third branch: for the staff only, not listed to customers
  weekGh: 'b0000000-0000-4000-8000-000000000001',
  weekMaor: 'b0000000-0000-4000-8000-000000000002',
  weekDraft: 'b0000000-0000-4000-8000-000000000003',
  shiftTodayAm: 'c0000000-0000-4000-8000-000000000001',
  shiftTodayPm: 'c0000000-0000-4000-8000-000000000002',
  shiftTomorrowAm: 'c0000000-0000-4000-8000-000000000003',
  shiftMaorTomorrow: 'c0000000-0000-4000-8000-000000000004',
  shiftDraft: 'c0000000-0000-4000-8000-000000000005',
  shiftOld: 'c0000000-0000-4000-8000-000000000006',
  shiftFar: 'c0000000-0000-4000-8000-000000000007',
}
const AUTH = { owner: 'd0000000-0000-4000-8000-000000000001', dev: 'd0000000-0000-4000-8000-000000000002', gm: 'd0000000-0000-4000-8000-000000000003', dana: 'd0000000-0000-4000-8000-000000000004', itai: 'd0000000-0000-4000-8000-000000000005', noa: 'd0000000-0000-4000-8000-000000000006' }
export const SESSIONS = Object.fromEntries(Object.entries(AUTH).map(([who, sub]) => [who, { sub, sessionId: sub.replace(/^d/, 'e') }]))

export const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit' }).format(nowDate())
export const addDays = (iso, n) => new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10)
export const weekStart = (iso) => addDays(iso, -new Date(`${iso}T00:00:00Z`).getUTCDay())

export function userFor(who) {
  const s = SESSIONS[who]
  return { id: s.sub, aud: 'authenticated', role: 'authenticated', email: `${who}@qa.sarcafe.invalid`, app_metadata: { provider: 'google' }, user_metadata: {}, created_at: '2026-01-01T00:00:00Z' }
}
export const tokenFor = (who) => fakeJwt({ sub: SESSIONS[who].sub, session_id: SESSIONS[who].sessionId, email: `${who}@qa.sarcafe.invalid` })

/** The Sunday of the week the day-filling test fills (two weeks ahead: a week the fixture leaves empty but for one draft shift). */
export const fillWeekStart = (t = today()) => addDays(weekStart(t), 14)

/** opts.today (YYYY-MM-DD) builds the fixture for another day (the unit stage checks it on every weekday); default: the QA clock's. */
// The catalog employees report from, read from the migration itself (20270101120000), so the tests run on the owner's real list.
const stockId = (kind, key) => { const h = createHash('md5').update(`sarcafe-stock:${kind}:${key}`).digest('hex'); return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}` }
export const stockItemId = (key) => stockId('item', key)
export function stockSeed() {
  const sql = fs.readFileSync(new URL('../../supabase/migrations/20270101120000_stock_shortages_staff_feedback.sql', import.meta.url), 'utf8')
  const stamp = { active: true, created_at: '2026-01-01T00:00:00Z', updated_at: '2026-01-01T00:00:00Z' }
  const items = [...sql.matchAll(/\('([\w-]+)', '([\w.]+)', '([^']+)', array\[([^\]]*)\], (\d+), (\d+)\)/g)].map(([, k, cat, name, kw, order, pop]) => ({ id: stockId('item', k), category_id: stockId('cat', cat), name, keywords: [...kw.matchAll(/'([^']+)'/g)].map((x) => x[1]), sort_order: Number(order), popularity: Number(pop), report_count: 0, ...stamp }))
  const categories = [...sql.matchAll(/\('([\w.]+)', (null|'[\w]+'), '([^']+)', (\d+)\)/g)].map(([, k, parent, name, order]) => ({ id: stockId('cat', k), parent_id: parent === 'null' ? null : stockId('cat', parent.slice(1, -1)), name, sort_order: Number(order), ...stamp }))
  return { categories, items }
}

export function seed(opts = {}) {
  const t = opts.today ?? today()
  const nowMs = opts.today ? Date.parse(`${t}T08:00:00Z`) : now()
  const ago = (ms) => new Date(nowMs - ms).toISOString()
  const staff = (id, first, extra) => ({ id, auth_user_id: null, role: 'employee', badge: null, branch_id: ID.gh, active: true, email: `${first}@qa.sarcafe.invalid`, display_name: first, first_name: first, last_name: 'בדיקה', employee_no: null, employee_code: null, push_gate_exempt: true, onboarding_done_at: '2026-01-01T00:00:00Z', ui_theme: 'glass', avatar_emoji: null, created_at: '2026-01-01T00:00:00Z', ...extra })
  // Weeks: this week (published, stable ids), two weeks ahead (a draft, stable id) and any other week a shift falls in (published,
  // id from the branch and date). A shift's week is ALWAYS the one containing its date.
  const weeks = [
    { id: ID.weekGh, branch_id: ID.gh, week_start: weekStart(t), status: 'published', published_snapshot: {} },
    { id: ID.weekMaor, branch_id: ID.maor, week_start: weekStart(t), status: 'published', published_snapshot: {} },
    { id: ID.weekDraft, branch_id: ID.gh, week_start: fillWeekStart(t), status: 'draft', published_snapshot: null },
  ]
  const weekFor = (branch, date) => {
    const ws = weekStart(date)
    let w = weeks.find((x) => x.branch_id === branch && x.week_start === ws)
    if (!w) { w = { id: `b${branch === ID.gh ? 1 : 2}000000-0000-4000-8000-${ws.replace(/-/g, '').padStart(12, '0')}`, branch_id: branch, week_start: ws, status: 'published', published_snapshot: {} }; weeks.push(w) }
    return w.id
  }
  const shift = (id, branch, date, start, end) => ({ id, week_id: weekFor(branch, date), branch_id: branch, shift_date: date, start_time: start, end_time: end, preset_id: null, station_id: null, requirements: [], note: null })
  const assign = (shift_id, staff_id, name, branch = ID.gh) => ({ id: crypto.randomUUID(), branch_id: branch, shift_id, staff_id, staff_name: name, role_id: null, status: 'assigned' })
  const tokens = {}
  for (const who of Object.keys(AUTH)) tokens[tokenFor(who)] = { ...userFor(who), __refresh: `refresh-${who}` }
  return {
    __tokens: tokens,
    branches: [
      { id: ID.gh, slug: 'givat-haviva', name: { he: 'גבעת חביבה', en: 'Givat Haviva' }, kind: 'permanent', timezone: 'Asia/Jerusalem', active: true, created_at: '2026-01-01T00:00:00Z', hours: null },
      { id: ID.maor, slug: 'maor', name: { he: 'מאור', en: 'Maor' }, kind: 'permanent', timezone: 'Asia/Jerusalem', active: true, created_at: '2026-01-02T00:00:00Z', hours: null },
      ...(opts.third ? [{ id: ID.talmei, slug: 'talmei-elazar', name: { he: 'תלמי אלעזר', en: 'Talmei Elazar' }, kind: 'permanent', timezone: 'Asia/Jerusalem', active: true, public_listed: false, created_at: '2027-01-01T00:00:00Z', hours: null }] : []),
    ],
    staff: [
      staff(ID.owner, 'אורית', { role: 'owner', branch_id: null, auth_user_id: AUTH.owner }),
      staff(ID.dev, 'דב', { role: 'owner', badge: 'developer', branch_id: null, auth_user_id: AUTH.dev }),
      staff(ID.gm, 'גלית', { badge: 'general_manager', auth_user_id: AUTH.gm }),
      staff(ID.dana, 'דנה', { auth_user_id: AUTH.dana }),
      staff(ID.itai, 'איתי', { auth_user_id: AUTH.itai }),
      staff(ID.noa, 'נועה', { branch_id: ID.maor, auth_user_id: AUTH.noa }),
      staff(ID.roi, 'רועי', { active: false }),
      staff(ID.shira, 'שירה', { branch_id: null }),
    ],
    // both parts on: most of the suite tests the schedule and the checklists. The tests of the switches turn them off (features.switches).
    app_settings: [{ key: 'staff_features', value: { schedule: true, checklists: true }, is_public: true }],
    stock_categories: stockSeed().categories,
    stock_items: stockSeed().items,
    stock_reports: [],
    staff_feedback: [],
    schedule_members: [{ branch_id: ID.maor, staff_id: ID.shira, schedulable: false }],
    staff_push_subscriptions: [ID.owner, ID.dev, ID.gm, ID.dana, ID.noa, ID.roi, ID.shira].map((id, i) => ({ id: crypto.randomUUID(), staff_id: id, endpoint: `https://fcm.googleapis.com/fcm/send/qa-${i}`, p256dh: 'qa', auth: 'qa', created_at: '2026-01-01T00:00:00Z', last_seen_at: '2026-01-01T00:00:00Z' })),
    shifts: [
      shift(ID.shiftTodayAm, ID.gh, t, '00:00', '23:59'),
      shift(ID.shiftTodayPm, ID.gh, t, '14:00', '22:00'),
      shift(ID.shiftTomorrowAm, ID.gh, addDays(t, 1), '07:00', '14:00'),
      shift(ID.shiftMaorTomorrow, ID.maor, addDays(t, 1), '08:00', '15:00'),
      // the draft: Monday of the fill week (never messaged; the day sheet's "next day" after the Sunday it fills)
      shift(ID.shiftDraft, ID.gh, addDays(fillWeekStart(t), 1), '07:00', '14:00'),
      shift(ID.shiftOld, ID.gh, addDays(t, -5), '07:00', '14:00'),
      shift(ID.shiftFar, ID.gh, addDays(t, 30), '07:00', '14:00'),
    ],
    schedule_weeks: weeks,
    shift_assignments: [
      assign(ID.shiftTodayAm, ID.dana, 'דנה'), assign(ID.shiftTodayAm, ID.itai, 'איתי'),
      assign(ID.shiftTodayPm, ID.dana, 'דנה'),
      assign(ID.shiftTomorrowAm, ID.dana, 'דנה'), assign(ID.shiftTomorrowAm, ID.itai, 'איתי'), assign(ID.shiftTomorrowAm, ID.roi, 'רועי'), assign(ID.shiftTomorrowAm, ID.gm, 'גלית'),
      assign(ID.shiftMaorTomorrow, ID.noa, 'נועה', ID.maor),
      assign(ID.shiftDraft, ID.itai, 'איתי'), assign(ID.shiftOld, ID.dana, 'דנה'), assign(ID.shiftFar, ID.dana, 'דנה'),
    ],
    shift_settings: [{ branch_id: ID.gh, stations: [], presets: [] }, { branch_id: ID.maor, stations: [], presets: [] }],
    shift_swaps: [{ id: crypto.randomUUID(), branch_id: ID.gh, status: 'peer_accepted' }],
    shift_requests: [{ id: crypto.randomUUID(), branch_id: ID.gh, status: 'pending' }],
    schedule_notifications: [
      { id: crypto.randomUUID(), branch_id: ID.gh, staff_id: ID.owner, kind: 'schedule.published', title: 'הסידור לשבוע הבא פורסם', body: 'גבעת חביבה, 07:00–14:00', link: {}, created_at: ago(600000), read_at: null, push_sent_at: ago(0) },
      { id: crypto.randomUUID(), branch_id: ID.gh, staff_id: ID.owner, kind: 'swap.declined', title: 'בקשת ההחלפה נדחתה', body: 'משמרת יום ה׳', link: {}, created_at: ago(3600000), read_at: null, push_sent_at: ago(0) },
      { id: crypto.randomUUID(), branch_id: ID.gh, staff_id: ID.owner, kind: 'issues.digest', title: '3 דברים לטיפול', body: 'חלב, מכונה', link: {}, created_at: ago(7200000), read_at: ago(0), push_sent_at: ago(0) },
    ],
    pos_quick_sessions: [],
    staff_employee_sessions: [],
    staff_tool_usage: [],
    staff_tool_searches: [],
    staff_messages: [],
    qa_runs: [],
    qa_digests: [],
    // the kiosk: one tablet at Givat Haviva, reporting a moment ago (the kiosk suite, qa/kiosk/)
    kiosk_devices: [{ id: ID.kioskTablet, slug: 'givat-haviva-1', name: 'קיוסק גבעת חביבה', branch_id: ID.gh, active: true, settings: {}, settings_updated_at: ago(86_400_000), settings_updated_by: null, last_seen_at: ago(120_000), battery_level: 41, battery_charging: true, battery_reported_at: ago(120_000), battery_alert_armed: true, battery_alert_step: null, app_version: 3, web_version: 'fb9352034d3229cb', pending_command: null, pin_reset_applied_at: null, created_at: ago(7 * 86_400_000), updated_at: ago(0) }],
    kiosk_pin_resets: [],
    kiosk_settings: [],
    kiosk_ads: [],
    kiosk_feedback_options: [],
    // Givat Haviva's menu, shaped like the real one: the live-stock categories (liveOnTablet) and one that is not
    menus: [{ id: ID.ghMenu, slug: 'givat-haviva', branch_id: ID.gh, draft: ghMenu(), published: ghMenu(), updated_at: '2026-01-01T00:00:00Z' }],
    menu_audit: [],
    kiosk_enrollments: [],
    kiosk_pairings: [],
  }
}

function ghMenu() {
  return {
    categories: [
      { id: 'hot', title: { he: 'קפה חם' }, items: [{ uid: 'coffee-1', he: 'הפוך קטן', price: 12 }] },
      { id: 'sandwiches', title: { he: 'כריכים וטוסטים' }, liveOnTablet: true, items: [
        { uid: 'toasts', he: 'טוסטים', types: [{ uid: 'toast-caprese', he: 'קפרזה' }, { uid: 'toast-cheddar', he: "מוצרלה וצ'דר", available: false }] },
        { uid: 'sandwiches', he: 'כריכים', quantity: 4 },
      ] },
      { id: 'pastries', title: { he: 'מאפים' }, liveOnTablet: true, items: [
        { uid: 'pastry', he: 'מאפה רגיל', types: [{ uid: 'pastry-cheese', he: 'גבינית', quantity: 1 }, { uid: 'pastry-cinnamon', he: 'דניש קינמון', quantity: 3 }] },
      ] },
      { id: 'shakes', title: { he: 'שייק פירות טבעי' }, liveOnTablet: true, items: [
        { uid: 'shake', he: 'שייק', types: [{ uid: 'shake-berry', he: 'תות, אוכמניות, דובדבן ורכז תפוח' }, { uid: 'shake-banana', he: 'בננה תמר' }] },
      ] },
    ],
  }
}
