// Hebrew-aware text matching shared by the tool finder (lib/tools/search.ts) and the shortages search (lib/stock/search.ts). PURE.
// Niqqud and quotes are dropped, final letters fold to regular ones (ם→מ), case is ignored.

const FINAL: Record<string, string> = { 'ך': 'כ', 'ם': 'מ', 'ן': 'נ', 'ף': 'פ', 'ץ': 'צ' }
/** Length-preserving fold, used to highlight matches in the original text. */
export const fold = (s: string) => s.toLowerCase().replace(/[ךםןףץ]/g, (c) => FINAL[c] ?? c)
export const norm = (s: string) =>
  fold(s).replace(/[\u0591-\u05c7]/g, '').replace(/["'׳״`’‘“”]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
export const words = (s: string) => norm(s).split(' ').filter(Boolean)

/** Optimal string alignment distance (insert, delete, replace, swap two letters), stopping early past `cap`. */
export function distance(a: string, b: string, cap = 3): number {
  if (Math.abs(a.length - b.length) > cap) return cap + 1
  const d: number[][] = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array<number>(b.length).fill(0)])
  for (let j = 1; j <= b.length; j++) d[0]![j] = j
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
    const cost = a[i - 1] === b[j - 1] ? 0 : 1
    d[i]![j] = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost)
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i]![j] = Math.min(d[i]![j]!, d[i - 2]![j - 2]! + 1)
  }
  return d[a.length]![b.length]!
}

/** Splits a label into plain and matched parts for highlighting. */
export function highlight(text: string, q: string): { t: string; m: boolean }[] {
  const f = fold(text)
  const ranges: [number, number][] = []
  for (const w of fold(q).split(/\s+/).filter(Boolean)) {
    const clean = w.replace(/["'׳״]/g, '')
    if (!clean) continue
    let from = 0
    for (;;) {
      const i = f.indexOf(clean, from)
      if (i < 0 || ranges.length > 6) break
      ranges.push([i, i + clean.length])
      from = i + clean.length
    }
  }
  if (!ranges.length) return [{ t: text, m: false }]
  ranges.sort((a, b) => a[0] - b[0])
  const merged: [number, number][] = []
  for (const r of ranges) {
    const last = merged[merged.length - 1]
    if (last && r[0] <= last[1]) last[1] = Math.max(last[1], r[1])
    else merged.push([r[0], r[1]])
  }
  const parts: { t: string; m: boolean }[] = []
  let at = 0
  for (const [a, b] of merged) {
    if (a > at) parts.push({ t: text.slice(at, a), m: false })
    parts.push({ t: text.slice(a, b), m: true })
    at = b
  }
  if (at < text.length) parts.push({ t: text.slice(at), m: false })
  return parts
}

/** "לפני 5 דק׳". The server and the phone may be a minute apart: the element that shows it needs suppressHydrationWarning. */
export function agoHe(iso: string, now = Date.now()): string {
  const minutes = Math.max(0, Math.round((now - Date.parse(iso)) / 60000))
  if (!Number.isFinite(minutes)) return ''
  if (minutes < 1) return 'עכשיו'
  if (minutes < 60) return `לפני ${minutes} דק׳`
  const hours = Math.round(minutes / 60)
  if (hours < 24) return hours === 1 ? 'לפני שעה' : hours === 2 ? 'לפני שעתיים' : `לפני ${hours} שעות`
  const days = Math.round(hours / 24)
  return days === 1 ? 'אתמול' : days === 2 ? 'לפני יומיים' : `לפני ${days} ימים`
}
