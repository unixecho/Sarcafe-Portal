'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import StepDemo from '@/components/staff/StepDemo'
import { haptic } from '@/lib/haptics'
import { DEMOS, type DemoId } from '@/lib/staff/step-demo'

/** The first thing a new employee sees when they open their link: every step they are about to do, shown one after the other. It plays by
 *  itself; "הבא" moves on sooner. There is no way around it, and the last scene opens the first real step (owner, 2027-01-02). */
export default function JoinFilm({ who, scenes, onDone }: { who: string; scenes: readonly DemoId[]; onDone: () => void }) {
  const [at, setAt] = useState(0)
  const heading = useRef<HTMLHeadingElement>(null)
  const last = at === scenes.length - 1
  const id = scenes[at]!
  const moved = useRef(false)
  // only when the person pressed the button: moving the focus each time the film advances would interrupt a screen reader
  useEffect(() => { if (moved.current) heading.current?.focus({ preventScroll: true }); moved.current = false }, [at])
  const forward = useCallback(() => setAt((n) => Math.min(n + 1, scenes.length - 1)), [scenes.length])
  return (
    <section className="ob-film" aria-labelledby="film-h">
      <p className="ob-kicker">{`היי ${who}, ככה מצטרפים · ${at + 1} מתוך ${scenes.length}`}</p>
      <h1 id="film-h" ref={heading} tabIndex={-1}>{DEMOS[id].title}</h1>
      <StepDemo key={id} id={id} onEnd={last ? undefined : forward} />
      <div className="ob-dots" aria-hidden="true">{scenes.map((s, k) => <span key={s} className={`ob-dot${k === at ? ' ob-dot--now' : ''}${k <= at ? ' ob-dot--done' : ''}`} />)}</div>
      <div className="ob-actions">
        {at > 0 && <button type="button" className="sch-btn press" onClick={() => { haptic('select'); moved.current = true; setAt(at - 1) }}>הקודם</button>}
        <button type="button" className="sch-btn sch-btn--primary press" style={{ flex: 1 }} onClick={() => { haptic('select'); if (last) onDone(); else { moved.current = true; forward() } }}>{last ? 'הבנתי, מתחילים' : 'הבא'}</button>
      </div>
    </section>
  )
}
