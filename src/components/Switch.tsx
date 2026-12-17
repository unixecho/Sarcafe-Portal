'use client'

import { useEffect, useRef, useState } from 'react'

// Purely presentational and aria-hidden — the CALLER owns the actual <button role="switch" aria-checked> semantics and click
// handling; this only renders the visual knob. Ported pattern from AyekaBar.
//
// Motion pass (owner, 2026-12-17: "toggle squash"): the knob widens under a finger (press), stretches while it travels and settles with
// a small overshoot. All of it is CSS (globals.css, "Motion pass"): this file only says WHEN the state changed (data-pop alternates a/b
// so the same animation can run twice in a row) and never on first paint. The geometry notes that used to live here as inline styles
// moved to globals.css next to the rules they explain.
export default function Switch({ on }: { on: boolean }) {
  const prev = useRef(on) // compared, not "is this the first run", so React's dev double-run of effects cannot start an animation on mount
  const [pop, setPop] = useState(0)
  useEffect(() => {
    if (prev.current === on) return
    prev.current = on
    setPop((n) => n + 1)
  }, [on])
  return (
    <span aria-hidden="true" className="sw" data-on={on ? 'true' : 'false'} data-pop={pop === 0 ? undefined : pop % 2 ? 'a' : 'b'}>
      <span className="sw-knob" />
    </span>
  )
}
