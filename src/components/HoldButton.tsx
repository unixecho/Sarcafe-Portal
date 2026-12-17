'use client'

import { useCallback, useEffect, useId, useRef, useState, type CSSProperties, type MutableRefObject, type ReactNode } from 'react'
import { haptic } from '@/lib/haptics'

// "Hold to confirm" (owner, 2026-12-17): a destructive action is a deliberate press-and-HOLD. The button fills while it is held and
// fires when full; letting go early drains it and nothing happens (so a stray tap can never delete anything).
//   · pointer: press and hold (touch, mouse, pen); sliding off does not cancel, lifting does
//   · keyboard: hold Enter or Space; releasing (or leaving the button) cancels
//   · assistive tech that sends a bare "click" with no press before it (a screen reader's activate, a switch) confirms at once: the
//     hold exists to stop accidents, and a screen-reader user cannot make one this way
// The fill is CSS (globals.css, ".hold"): this file only moves --hold from 0 to 1 while the press lasts.
export const HOLD_MS = 650

export default function HoldButton({
  onConfirm, children, hint = 'החזיקו לחיצה לאישור', holdMs = HOLD_MS, className = '', style, disabled, buttonRef,
}: {
  onConfirm: () => void
  children: ReactNode
  hint?: string | null
  holdMs?: number
  className?: string
  style?: CSSProperties
  disabled?: boolean
  buttonRef?: MutableRefObject<HTMLButtonElement | null>
}) {
  const ref = useRef<HTMLButtonElement | null>(null)
  const raf = useRef(0)
  const started = useRef(0)
  const fired = useRef(false)
  const pressed = useRef(false)
  const latest = useRef(onConfirm)
  latest.current = onConfirm
  const hintId = useId()
  const [phase, setPhase] = useState<'idle' | 'holding' | 'done'>('idle')

  const progress = (p: number) => ref.current?.style.setProperty('--hold', String(p))
  const cancel = useCallback(() => {
    if (raf.current) cancelAnimationFrame(raf.current)
    raf.current = 0
    if (!fired.current) { setPhase('idle'); progress(0) }
  }, [])
  useEffect(() => () => { if (raf.current) cancelAnimationFrame(raf.current) }, [])

  const begin = () => {
    if (disabled || raf.current || fired.current) return
    started.current = performance.now()
    setPhase('holding')
    haptic('tick')
    const tick = (now: number) => {
      const p = Math.min(1, (now - started.current) / holdMs)
      progress(p)
      if (p >= 1) {
        raf.current = 0
        fired.current = true
        setPhase('done')
        haptic('impact')
        latest.current()
        return
      }
      raf.current = requestAnimationFrame(tick)
    }
    raf.current = requestAnimationFrame(tick)
  }
  const release = () => { cancel(); window.setTimeout(() => { pressed.current = false }, 60) }

  return (
    <button
      ref={(el) => { ref.current = el; if (buttonRef) buttonRef.current = el }}
      type="button"
      disabled={disabled}
      className={`hold press ${phase === 'holding' ? 'is-holding' : ''} ${phase === 'done' ? 'is-done' : ''} ${className}`.trim()}
      style={style}
      aria-describedby={hint ? hintId : undefined}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        pressed.current = true
        try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* not capturable: lifting still cancels */ }
        begin()
      }}
      onPointerUp={release}
      onPointerCancel={release}
      onContextMenu={(e) => e.preventDefault()}
      onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); if (!e.repeat) begin() } }}
      onKeyUp={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); cancel() } }}
      onBlur={cancel}
      onClick={(e) => {
        e.preventDefault()
        if (pressed.current) return // the tail of a press we already judged
        if (fired.current || disabled) return
        fired.current = true
        setPhase('done')
        latest.current()
      }}
    >
      {children}
      {hint && <span id={hintId} className="hold__hint">{hint}</span>}
    </button>
  )
}
