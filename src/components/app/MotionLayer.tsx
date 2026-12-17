'use client'

import { useEffect } from 'react'

// The pointer- and scroll-driven parts of the "motion pass" (owner, 2026-12-17), mounted once in the /owner and /staff layouts:
//   · magnetic buttons   a primary button leans toward a mouse pointer that is close to it (mouse only: a finger has no hover)
//   · origin-aware pops  a sheet or popover that opens remembers WHERE the tap was and grows from there (CSS reads --ox / --oy)
//   · velocity tilt      glass cards lean back a few degrees in proportion to how fast the page is being scrolled, then settle
// Nothing here is the only signal for anything, every part is skipped for reduced motion, and none of it can throw into the page.
// The visuals are CSS (globals.css "Motion pass", glass.css); this file only measures and writes custom properties.

const MAGNETIC = '.sch-btn--primary, .sch-btn--ok, .app-main-link, .lg-button[data-variant="filled"], [data-magnetic]'
const POPS = '.sheet-panel, .gl-pop'
const TILT_MAX = 3.4 // degrees at a hard flick
const TILT_PER_PX_MS = 1.5 // degrees per (px/ms) of scroll speed

export default function MotionLayer() {
  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)')
    if (reduced.matches) return
    const fine = window.matchMedia('(hover: hover) and (pointer: fine)').matches
    const cleanups: Array<() => void> = []

    // ── magnetic ──────────────────────────────────────────────────────────────────────────────────────────────────
    if (fine) {
      let current: HTMLElement | null = null
      let frame = 0
      let last: PointerEvent | null = null
      const release = () => {
        if (!current) return
        // glide back to rest (the attribute carries the transition), then let go of the element
        const el = current
        el.style.setProperty('--mx', '0px')
        el.style.setProperty('--my', '0px')
        window.setTimeout(() => { if (el !== current) { el.removeAttribute('data-mag'); el.style.removeProperty('--mx'); el.style.removeProperty('--my') } }, 260)
        current = null
      }
      const apply = () => {
        frame = 0
        const e = last
        if (!e) return
        const hit = (e.target as Element | null)?.closest?.(MAGNETIC) as HTMLElement | null
        if (hit !== current) release()
        if (!hit || (hit as HTMLButtonElement).disabled || hit.getAttribute('aria-disabled') === 'true') return
        current = hit
        const r = hit.getBoundingClientRect()
        // the pull is a fraction of the pointer's distance from the centre, capped: it leans, it never runs away
        const dx = Math.max(-7, Math.min(7, (e.clientX - (r.left + r.width / 2)) * 0.16))
        const dy = Math.max(-5, Math.min(5, (e.clientY - (r.top + r.height / 2)) * 0.22))
        hit.setAttribute('data-mag', '')
        hit.style.setProperty('--mx', `${dx.toFixed(1)}px`)
        hit.style.setProperty('--my', `${dy.toFixed(1)}px`)
      }
      const onMove = (e: PointerEvent) => {
        if (e.pointerType !== 'mouse') return
        last = e
        if (!frame) frame = requestAnimationFrame(apply)
      }
      const onDown = () => release()
      document.addEventListener('pointermove', onMove, { passive: true })
      document.addEventListener('pointerdown', onDown, { passive: true, capture: true })
      document.addEventListener('pointerleave', release)
      window.addEventListener('blur', release)
      cleanups.push(() => {
        document.removeEventListener('pointermove', onMove)
        document.removeEventListener('pointerdown', onDown, { capture: true })
        document.removeEventListener('pointerleave', release)
        window.removeEventListener('blur', release)
        if (frame) cancelAnimationFrame(frame)
        release()
      })
    }

    // ── origin-aware pops ─────────────────────────────────────────────────────────────────────────────────────────
    {
      let origin: { x: number; y: number } | null = null
      let at = 0
      const remember = (x: number, y: number, el: Element | null) => {
        const ctl = el?.closest?.('button, a, [role="button"], [role="menuitem"], input, summary')
        if (ctl) { const r = ctl.getBoundingClientRect(); origin = { x: r.left + r.width / 2, y: r.top + r.height / 2 } }
        else origin = { x, y }
        at = performance.now()
      }
      const onDown = (e: PointerEvent) => remember(e.clientX, e.clientY, e.target as Element | null)
      const onKey = (e: KeyboardEvent) => {
        if (e.key !== 'Enter' && e.key !== ' ') return
        const el = document.activeElement
        if (el) { const r = el.getBoundingClientRect(); origin = { x: r.left + r.width / 2, y: r.top + r.height / 2 }; at = performance.now() }
      }
      const place = (el: HTMLElement) => {
        // only a pop that opens right after a tap (not one that appears on its own, e.g. a toast or a reload)
        if (!origin || performance.now() - at > 900) return
        const r = el.getBoundingClientRect()
        el.style.setProperty('--ox', `${Math.round(origin.x - r.left)}px`)
        el.style.setProperty('--oy', `${Math.round(origin.y - r.top)}px`)
      }
      const mo = new MutationObserver((records) => {
        for (const rec of records) {
          rec.addedNodes.forEach((n) => {
            if (!(n instanceof HTMLElement)) return
            if (n.matches(POPS)) place(n)
            n.querySelectorAll?.(POPS).forEach((el) => place(el as HTMLElement))
          })
        }
      })
      mo.observe(document.body, { childList: true, subtree: true })
      document.addEventListener('pointerdown', onDown, { passive: true, capture: true })
      document.addEventListener('keydown', onKey, { passive: true, capture: true })
      cleanups.push(() => {
        mo.disconnect()
        document.removeEventListener('pointerdown', onDown, { capture: true })
        document.removeEventListener('keydown', onKey, { capture: true })
      })
    }

    // ── velocity tilt ─────────────────────────────────────────────────────────────────────────────────────────────
    {
      const CARD = '.gl-main .gl-surf'
      const seen = new Set<HTMLElement>()
      const visible = new Set<HTMLElement>()
      const io = new IntersectionObserver((entries) => {
        for (const en of entries) {
          const el = en.target as HTMLElement
          if (en.isIntersecting) visible.add(el)
          else { visible.delete(el); el.style.removeProperty('--tilt') }
        }
      }, { rootMargin: '10% 0px' })
      const scan = () => {
        document.querySelectorAll<HTMLElement>(CARD).forEach((el) => {
          if (seen.has(el) || el.parentElement?.closest('.gl-surf')) return // a card inside a card leans with its parent
          seen.add(el)
          el.classList.add('gl-tilt')
          io.observe(el)
        })
      }
      let scanTimer = 0
      const mo = new MutationObserver(() => { window.clearTimeout(scanTimer); scanTimer = window.setTimeout(scan, 160) })
      mo.observe(document.body, { childList: true, subtree: true })
      scan()

      let lastY = window.scrollY
      let lastT = performance.now()
      let target = 0
      let shown = 0
      let frame = 0
      const tick = () => {
        frame = 0
        const now = performance.now()
        // the target decays on its own when no scroll event arrives (the finger lifted, the page stopped)
        if (now - lastT > 60) target *= 0.7
        shown += (target - shown) * 0.2
        if (Math.abs(shown) < 0.02 && Math.abs(target) < 0.02) { shown = 0; target = 0 }
        const v = shown === 0 ? '' : `${shown.toFixed(2)}deg`
        visible.forEach((el) => { if (v) el.style.setProperty('--tilt', v); else el.style.removeProperty('--tilt') })
        if (shown !== 0 || target !== 0) frame = requestAnimationFrame(tick)
      }
      const onScroll = () => {
        const now = performance.now()
        const dt = Math.max(1, now - lastT)
        const vel = (window.scrollY - lastY) / dt // px per ms, + = moving down the page
        lastY = window.scrollY
        lastT = now
        const next = Math.max(-TILT_MAX, Math.min(TILT_MAX, vel * TILT_PER_PX_MS))
        target = Math.abs(next) > Math.abs(target) ? next : target * 0.8 + next * 0.2
        if (!frame) frame = requestAnimationFrame(tick)
      }
      window.addEventListener('scroll', onScroll, { passive: true })
      cleanups.push(() => {
        window.removeEventListener('scroll', onScroll)
        mo.disconnect()
        io.disconnect()
        window.clearTimeout(scanTimer)
        if (frame) cancelAnimationFrame(frame)
        seen.forEach((el) => { el.style.removeProperty('--tilt'); el.classList.remove('gl-tilt') })
      })
    }

    return () => cleanups.forEach((fn) => { try { fn() } catch { /* never into the page */ } })
  }, [])
  return null
}
