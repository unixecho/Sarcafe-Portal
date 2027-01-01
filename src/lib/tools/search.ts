import type { StaffFeatures } from '@/lib/features/rules'
import { distance, fold, highlight, norm, words } from '@/lib/text/fold'
import { TOOLS, toolVisible, type ToolEntry, type ToolRole } from './index'

// The tool finder's engine. PURE: no React, no DOM, no Supabase (scripts/check-tools.mjs runs it).
// Hebrew-aware: niqqud and quotes are dropped, final letters fold to regular ones (ם→מ), a leading ה/ב/ל/מ/ש/ו/כ is optional
// ("בסידור" finds "סידור"), small typos still match, English and synonyms work. Results rank by how well the text matches, how
// often and how recently THIS person opened the entry (their history follows them across devices, see /api/staff/tool-usage),
// their role, and the time of day (the opening checklist in the morning, the closing one at night).

export { distance, fold, highlight, norm }
const PREFIX = /^[והבלמשכ]/
const stripPrefix = (t: string) => (t.length > 3 && PREFIX.test(t) ? t.slice(1) : t)

type Prepared = { entry: ToolEntry; label: string; labelW: string[]; kw: string[][]; kwNorm: string[]; hintW: string[] }
const PREPARED: Prepared[] = TOOLS.filter((t) => !t.soon).map((entry) => ({
  entry, label: norm(entry.label), labelW: words(entry.label), kw: entry.keywords.map(words), kwNorm: entry.keywords.map(norm), hintW: words(entry.hint),
}))

function wordScore(q: string, list: string[]): number {
  let best = 0
  for (const raw of list) {
    const stripped = stripPrefix(raw)
    for (const t of stripped === raw ? [raw] : [raw, stripped]) {
      let s = 0
      if (t === q) s = 100
      else if (t.startsWith(q)) s = 85
      else if (q.length >= 3 && t.includes(q)) s = 45
      else if (q.length >= 4) {
        const cap = q.length >= 7 ? 2 : 1
        if (distance(q, t, cap) <= cap || distance(q, t.slice(0, q.length), 1) <= 1) s = 40
      }
      if (s > best) best = s
    }
  }
  return best
}

// ── usage
export type Usage = Record<string, { n: number; t: number }>
export type Context = { roles: readonly ToolRole[]; hour: number; usage: Usage; now?: number; /** the owner's switches; not given = everything on */ features?: StaffFeatures }
export type Reason = 'now' | 'frequent' | 'recent' | 'match'
export type Hit = { entry: ToolEntry; score: number; reason?: Reason }
const DAY = 86_400_000

function priors(e: ToolEntry, c: Context): { score: number; reason?: Reason } {
  const now = c.now ?? Date.now()
  const u = c.usage[e.id]
  let usage = 0
  let reason: Reason | undefined
  if (u) {
    usage = Math.min(28, Math.log2(1 + u.n) * 7)
    const age = now - u.t
    const recent = age < 36 * 3600e3 ? 10 : age < 7 * DAY ? 5 : 0
    usage += recent
    reason = u.n >= 8 ? 'frequent' : recent ? 'recent' : undefined
  }
  const timely = e.ctx === 'morning' ? c.hour >= 5 && c.hour < 12 : e.ctx === 'evening' ? c.hour >= 15 || c.hour < 2 : false
  if (timely) reason = 'now'
  const roleBoost = e.roles.includes(c.roles[0] ?? 'staff') ? 6 : 0
  return { score: usage + (timely ? 14 : 0) + roleBoost + (e.base ?? 0), reason }
}

function run(tokens: string[], q: string, c: Context, every: boolean): Hit[] {
  const phrase = norm(q)
  const hits: Hit[] = []
  for (const p of PREPARED) {
    if (!toolVisible(p.entry, c.roles, c.features)) continue
    let sum = 0
    let ok = true
    let matched = 0
    for (const t of tokens) {
      const inLabel = wordScore(t, p.labelW)
      let inKw = 0
      for (const k of p.kw) inKw = Math.max(inKw, wordScore(t, k))
      const best = Math.max(inLabel, inKw * 0.85, wordScore(t, p.hintW) * 0.5)
      if (best === 0) { if (every) { ok = false; break } continue }
      sum += best
      matched++
    }
    if (!ok || matched === 0) continue
    let text = sum / tokens.length
    if (p.label.startsWith(phrase)) text += 18
    else if (p.label.includes(phrase)) text += 8
    if (p.kwNorm.includes(phrase)) text += 12
    const pr = priors(p.entry, c)
    hits.push({ entry: p.entry, score: text + pr.score * 0.45, reason: pr.reason && c.usage[p.entry.id] ? pr.reason : 'match' })
  }
  return hits.sort((a, b) => b.score - a.score)
}

/** Ranked results. Every word typed must match something; if nothing matches every word ("משלוח חלב"), entries matching some. */
export function searchTools(q: string, c: Context, limit = 7): Hit[] {
  const tokens = words(q)
  if (!tokens.length) return []
  const all = run(tokens, q, c, true)
  return (all.length || tokens.length < 2 ? all : run(tokens, q, c, false)).slice(0, limit)
}

/** Before anything is typed: timely things, then the most used, then the most recent. */
export function suggestTools(c: Context, limit = 6): Hit[] {
  return TOOLS.filter((e) => !e.soon && toolVisible(e, c.roles, c.features) && e.action !== 'signout')
    .map((entry) => ({ entry, ...priors(entry, c) }))
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
}

export function recentTools(c: Context, limit = 3): Hit[] {
  return TOOLS.filter((e) => !e.soon && toolVisible(e, c.roles, c.features) && c.usage[e.id])
    .sort((a, b) => c.usage[b.id]!.t - c.usage[a.id]!.t)
    .slice(0, limit)
    .map((entry) => ({ entry, score: 0, reason: 'recent' as Reason }))
}

/** Phrases that start with what was typed, best first: "סיד" → "סידור עבודה". Labels first, then what people call it. */
export function completeTools(q: string, c: Context, limit = 4): string[] {
  const nq = norm(q)
  if (!nq) return []
  const single = !nq.includes(' ')
  const last = nq.split(' ').pop() ?? ''
  const out: { text: string; score: number }[] = []
  for (const p of PREPARED) {
    if (!toolVisible(p.entry, c.roles, c.features)) continue
    const pr = priors(p.entry, c).score
    if (p.label.startsWith(nq)) out.push({ text: p.entry.label, score: 100 + pr })
    else if (single && last.length >= 2 && p.labelW.some((w) => w.startsWith(last))) out.push({ text: p.entry.label, score: 60 + pr })
    p.entry.keywords.forEach((k, i) => { const kn = p.kwNorm[i]!; if (kn.startsWith(nq) && kn !== nq && !/^[a-z]/.test(kn)) out.push({ text: k, score: 50 + pr * 0.5 }) })
  }
  const seen = new Set<string>()
  const res: string[] = []
  for (const o of out.sort((a, b) => b.score - a.score)) {
    const n = norm(o.text)
    if (n !== nq && !seen.has(n)) { seen.add(n); res.push(o.text) }
    if (res.length >= limit) break
  }
  return res
}

/** "Did you mean" when nothing matched: the closest label or keyword. */
export function didYouMean(q: string, c: Context): string | null {
  const t = norm(q)
  if (t.length < 3) return null
  let best: { text: string; d: number } | null = null
  for (const p of PREPARED) {
    if (!toolVisible(p.entry, c.roles, c.features)) continue
    for (const cand of [p.entry.label, ...p.entry.keywords]) {
      const d = distance(t, norm(cand), 3)
      if (d <= 3 && (!best || d < best.d)) best = { text: cand, d }
    }
  }
  return best && best.d <= Math.max(2, Math.floor(t.length / 3)) ? best.text : null
}

// ── the shape the API speaks (bounded and validated on both sides)
export const MAX_USAGE_ENTRIES = 60
export const MAX_QUERY_LENGTH = 60
export const MAX_QUERIES = 5
/** A search the person typed, cleaned: no control or direction-override characters, collapsed spaces, at most 60 characters. */
export function cleanQuery(q: unknown): string | null {
  if (typeof q !== 'string') return null
  const s = q.replace(/[\u0000-\u001f\u007f‎‏‪-‮⁦-⁩]/g, '').replace(/\s+/g, ' ').trim().slice(0, MAX_QUERY_LENGTH)
  return s.length >= 2 ? s : null
}
