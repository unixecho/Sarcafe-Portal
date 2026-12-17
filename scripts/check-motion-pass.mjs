// Checks for the motion pass (owner, 2026-12-17): toggle squash, hold to confirm, magnetic button, tap pill glide, skeleton handoff,
// button to progress, origin-aware pops, search expand, velocity tilt. The rules that must stay true so none of it can hurt:
// every destructive confirm is a HOLD, every motion has a reduced-motion version, nothing is the only signal, the layouts mount it.
//
//   node scripts/check-motion-pass.mjs

import { readFileSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

const ROOT = fileURLToPath(new URL('../', import.meta.url))
const read = (p) => readFileSync(join(ROOT, p), 'utf8')
let pass = 0
const failures = []
const check = (name, ok, detail = '') => {
  if (ok) { pass++; console.log(`  ✓ ${name}`) } else { failures.push(name); console.log(`  ✗ ${name}${detail ? ` — ${detail}` : ''}`) }
}
const section = (t) => console.log(`\n${t}`)
const walk = (d) => readdirSync(d).flatMap((n) => { const f = join(d, n); return statSync(f).isDirectory() ? walk(f) : [f] })

const css = read('src/app/globals.css')
const glass = read('src/components/glass/glass.css')
const block = (src, start) => { const i = src.indexOf(start); return i < 0 ? '' : src.slice(i) }

section('1 · toggle squash')
const sw = read('src/components/Switch.tsx')
check('the switch is a class-based knob (no inline travel maths)', /className="sw"/.test(sw) && /className="sw-knob"/.test(sw) && !/translateX\(16px\)/.test(sw))
check('it animates only on a CHANGE (compared with the previous value, so it never plays on first paint or in React dev double-effects)', /prev\.current === on/.test(sw))
check('the knob stays flush to the track edge whatever its width (the travel is 34px minus its width)', /translateX\(calc\(34px - var\(--sw-w\)\)\)/.test(css))
check('the squash has a reduced-motion version', /prefers-reduced-motion: reduce\) \{\s*\.sw-knob/.test(css))
check('the knob keeps its 2px ring (WCAG 1.4.11) and direction: ltr', /\.sw-knob \{[^}]*border: 2px solid var\(--bg\)/.test(css) && /\.sw \{[^}]*direction: ltr/.test(css))

section('2 · hold to confirm')
const confirm = read('src/components/ConfirmSheet.tsx')
const hold = read('src/components/HoldButton.tsx')
check('a destructive confirm is a HoldButton (hold defaults to danger)', /shown\.hold \?\? shown\.danger/.test(confirm) && /<HoldButton/.test(confirm))
check('the hold works with a pointer, with Enter / Space, and an assistive-tech click confirms at once', /onPointerDown/.test(hold) && /e\.key === 'Enter' \|\| e\.key === ' '/.test(hold) && /assistive/.test(hold))
check('letting go early drains the fill and fires nothing', /onPointerUp=\{release\}/.test(hold) && /onPointerCancel=\{release\}/.test(hold) && /onBlur=\{cancel\}/.test(hold))
check('the hint says how to confirm (visible and read by screen readers)', /aria-describedby/.test(hold) && /החזיקו לחיצה לאישור/.test(hold))
// every confirm that says danger: true is a hold unless it only discards UNSAVED WORK (hold: false on purpose)
const OPT_OUT = ['DayFillSheet.tsx', 'ShiftSheet.tsx', 'StaffCard.tsx', 'SettingsDraft.tsx']
const holdFalse = walk(join(ROOT, 'src')).filter((f) => /hold: false/.test(readFileSync(f, 'utf8'))).map((f) => f.split(/[\\/]/).pop()).filter((n) => n !== 'MotionLab.tsx').sort()
check('only the four "leave without saving" confirms opt out of the hold', JSON.stringify(holdFalse) === JSON.stringify([...OPT_OUT].sort()), holdFalse.join(', '))
for (const f of OPT_OUT) {
  const t = readFileSync(walk(join(ROOT, 'src')).find((x) => /[\\/]/.test(x.slice(-f.length - 1, -f.length)) && x.endsWith(f)), 'utf8')
  check(`${f}: hold: false sits right on the "leave without saving" confirm`, /(יציאה בלי לשמור|ביטול השינויים)[^]{0,300}hold: false/.test(t))
}
check('the fill is CSS and has a reduced-motion version', /\.hold::before/.test(css) && /\.hold\.is-holding \{ animation: none; \}/.test(css))

section('3 · magnetic button')
const layer = read('src/components/app/MotionLayer.tsx')
check('only a mouse (hover + fine pointer) gets it, never touch', /hover: hover\) and \(pointer: fine\)/.test(layer) && /pointerType !== 'mouse'/.test(layer))
check('it uses the individual translate property so it never fights .press:active', /\[data-mag\] \{ translate:/.test(css))
check('the pull is capped', /Math\.max\(-7, Math\.min\(7/.test(layer))

section('4 · tap pill glide')
const dock = read('src/components/glass/GlassDock.tsx')
check('the dock lights the tapped tab at once (the glisse spring then glides the pill)', /flushSync\(\(\) => setPending/.test(dock))

section('5 · skeleton handoff')
check('real content fades up after a loading screen (aria-busy skeletons do not animate)', /\.gl-main:not\(\[aria-busy\]\) > \*/.test(glass) && /@keyframes gl-handoff/.test(glass))
check('nothing is held afterwards ("backwards" fill), so card transforms are never overridden', /gl-handoff 0\.34s[^;]*backwards/.test(glass))

section('6 · button to progress')
const pb = read('src/components/ProgressButton.tsx')
check('the button never changes size and cannot fire twice while busy', /disabled=\{disabled \|\| busy\}/.test(pb) && !/width/.test(pb.replace(/width="\d+"/g, '')))
check('screen readers hear the state (aria-busy + a live status)', /aria-busy/.test(pb) && /role="status"/.test(pb))
check('green only on a true result: the check shows only when the caller says result="ok"', /r !== 'ok' && r !== 'bad'/.test(pb))
check('light looks keep the answer readable (white ink on their dark --ok / --danger)', /staff-theme='crema'\], \[data-staff-theme='latte'\]\) \.pbtn/.test(css))
const used = walk(join(ROOT, 'src/components')).filter((f) => /ProgressButton/.test(readFileSync(f, 'utf8')) && !f.endsWith('ProgressButton.tsx')).length
check('the main Save / Send buttons use it', used >= 8, `${used} files`)

section('7 · origin-aware pops')
check('a pop remembers where the tap was (only for a pop that opens right after a tap)', /--ox/.test(layer) && /900/.test(layer))
check('the pop surface grows from that point; toasts keep their own animation', /gl-pop-from/.test(glass) && /\.gl-toast[^}]*gl-pop-in|animation: gl-pop-in 0\.18s/.test(glass))
check('a phone keeps its bottom sheets sliding up (the origin scale is wide screens only)', /@media \(min-width: 720px\) \{\s*\.sheet-panel \{ transform-origin/.test(css))

section('8 · search expand')
const finder = read('src/components/glass/tools/ToolFinder.tsx')
check('the finder is a compact pill that opens on focus or text', /data-has=\{q/.test(finder) && /\.gl-finder:focus-within \.lg-input/.test(glass))
check('the open curve has no overshoot (it cannot poke past the edge)', /width 0\.42s cubic-bezier\(0\.22, 1, 0\.36, 1\)/.test(glass))

section('9 · velocity tilt')
check('the tilt is capped and decays by itself', /TILT_MAX = 3\.4/.test(layer) && /target \*= 0\.7/.test(layer))
check('the tilt only exists on a card while it is being tilted (no permanent transform)', /\.gl-tilt\[style\*='--tilt'\] \{ transform: perspective/.test(css))
check('it only touches cards in view', /IntersectionObserver/.test(layer))

section('all of it')
check('every motion block is skipped for reduced motion in MotionLayer', /reduced\.matches\) return/.test(layer))
check('the /owner and /staff layouts mount MotionLayer', /<MotionLayer \/>/.test(read('src/app/owner/layout.tsx')) && /<MotionLayer \/>/.test(read('src/app/staff/layout.tsx')))
check('the motion lab is a temporary page and says so', /TEMPORARY/.test(read('src/app/motion-lab/page.tsx')))

console.log(`\n${failures.length ? '✗' : '✓'} ${pass} passed, ${failures.length} failed`)
process.exit(failures.length ? 1 : 0)
