'use client'

import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react'

// "Button to progress" (owner, 2026-12-17): a button that does something slow turns into its own progress indicator while it works
// (label out, ring in, a bar crawling along its edge), then answers in the same place: a green check for good news, red for bad,
// and back to its label. The size never changes (no layout jump), the click never fires twice (it is disabled while busy) and the
// words are still there for screen readers (aria-busy + a live "busyLabel").
//   busy    the caller's own in-flight flag (what it already had: `saving`, `busy`, …)
//   result  'ok' | 'bad' | undefined, read when busy turns false. Leave it out when the caller cannot tell (the button just goes back
//           to its label); never send 'ok' for something that did not happen: green is only ever true news (docs/SARCAFE_GLASS_UI.md).
// All the visuals are CSS (globals.css, ".pbtn").
type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, 'children'> & {
  busy: boolean
  busyLabel?: string
  result?: 'ok' | 'bad' | null
  children: ReactNode
}

export default function ProgressButton({ busy, busyLabel = 'רגע…', result, children, className = '', disabled, ...rest }: Props) {
  const [phase, setPhase] = useState<'idle' | 'busy' | 'ok' | 'bad'>('idle')
  const was = useRef(false)
  const latest = useRef(result)
  latest.current = result
  useEffect(() => {
    if (busy) { was.current = true; setPhase('busy'); return }
    if (!was.current) return
    was.current = false
    const r = latest.current
    if (r !== 'ok' && r !== 'bad') { setPhase('idle'); return }
    setPhase(r)
    const t = window.setTimeout(() => setPhase('idle'), 1100)
    return () => window.clearTimeout(t)
  }, [busy])
  return (
    <button {...rest} type={rest.type ?? 'button'} disabled={disabled || busy} aria-busy={busy || undefined} className={`pbtn ${className}`.trim()} data-state={phase}>
      <span className="pbtn__label">{children}</span>
      <span className="pbtn__live" aria-hidden="true">
        {phase === 'busy' && <svg viewBox="0 0 24 24" width="22" height="22" className="pbtn__ring"><circle cx="12" cy="12" r="9" fill="none" strokeWidth="3" strokeLinecap="round" /></svg>}
        {phase === 'ok' && <svg viewBox="0 0 24 24" width="24" height="24" className="pbtn__tick"><path d="M5 12.5l4.5 4.5L19 7.5" fill="none" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" /></svg>}
        {phase === 'bad' && <svg viewBox="0 0 24 24" width="22" height="22" className="pbtn__tick"><path d="M6 6l12 12M18 6L6 18" fill="none" strokeWidth="3" strokeLinecap="round" /></svg>}
      </span>
      <span className="sr-only" role="status">{phase === 'busy' ? busyLabel : phase === 'ok' ? 'בוצע' : phase === 'bad' ? 'לא הצליח' : ''}</span>
    </button>
  )
}
