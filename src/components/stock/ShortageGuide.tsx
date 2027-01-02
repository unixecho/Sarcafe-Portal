'use client'

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Check, HelpCircle, MapPin, Pencil, Search } from 'lucide-react'
import SheetShell from '@/components/SheetShell'
import { haptic } from '@/lib/haptics'
import { categoryPicture, itemPicture } from '@/lib/stock/picture'
import { guideKey, guideSteps, type GuideStep } from '@/lib/stock/guide'
import { Pic } from './tiles'
import './stock.css'

// "How do I report?": opens by itself the first time a person comes to the shortages, and from the button any time after. Each step is
// one sentence under a small picture of the real screen. The pictures are decoration: the words say everything, so it works read
// aloud and with motion off.

/** Something else is on the screen (the opening screen, a page still loading behind it, another sheet): wait, never cover it. */
const screenBusy = () => !!document.querySelector('.sai[data-live], [data-staff-loading], [role="dialog"]')

export default function ShortageGuide({ staffId, branchNames, sendTo }: { staffId: string; branchNames: string[]; sendTo: string }) {
  const uid = useId().replace(/:/g, '')
  const [open, setOpen] = useState(false)
  const [index, setIndex] = useState(0)
  const title = useRef<HTMLHeadingElement>(null)
  const steps = guideSteps(branchNames.length > 1)
  const step = steps[index]!
  const last = index === steps.length - 1

  useEffect(() => {
    try { if (localStorage.getItem(guideKey(staffId))) return } catch { return } // cannot be remembered: never nag on every visit
    const t = window.setInterval(() => { if (!screenBusy()) { window.clearInterval(t); setIndex(0); setOpen(true) } }, 350)
    return () => window.clearInterval(t)
  }, [staffId])
  useEffect(() => { if (open && index > 0) title.current?.focus({ preventScroll: true }) }, [open, index])

  const close = useCallback(() => { setOpen(false); try { localStorage.setItem(guideKey(staffId), '1') } catch { /* not remembered */ } }, [staffId])
  const go = (next: number) => { haptic(); setIndex(next) }

  return (
    <>
      <button type="button" className="gl-chip gl-chip--soft stk-guidebtn" aria-haspopup="dialog" onClick={() => { setIndex(0); setOpen(true) }}><HelpCircle size={17} aria-hidden="true" />איך מדווחים?</button>
      <SheetShell open={open} onClose={close} labelledBy={`${uid}-guide`} className="gl-sheet">
        <div className="stk-guide">
          <p className="stk-guide__count">{`איך מדווחים? שלב ${index + 1} מתוך ${steps.length}`}</p>
          <div key={step.key} className="stk-guide__step tutorial-slide-in">
            <div className="stk-guide__show" aria-hidden="true"><Show step={step.key} branchNames={branchNames} sendTo={sendTo} /></div>
            <h2 id={`${uid}-guide`} ref={title} tabIndex={-1}>{step.title}</h2>
            <p>{step.text}</p>
            {step.more && <p className="stk-guide__more">{step.more}</p>}
          </div>
          <button type="button" className="stk-send stk-send--wide stk-send--big press" onClick={() => (last ? close() : go(index + 1))}>{last ? 'הבנתי, מתחילים' : 'הבא'}</button>
          <div className="stk-guide__foot">
            {index > 0 && <button type="button" onClick={() => go(index - 1)}>הקודם</button>}
            {!last && <button type="button" onClick={close}>דילוג</button>}
          </div>
        </div>
      </SheetShell>
    </>
  )
}

const Finger = () => <i className="stk-guide__tap tutorial-tap" />
const tile = (name: string, on = false) => <span className={`stk-guide__tile${on ? ' is-on' : ''}`}><Pic of={itemPicture({ name })} /><b>{name}</b>{on && <><em><Check size={15} strokeWidth={3.2} /></em><Finger /></>}</span>

function Show({ step, branchNames, sendTo }: { step: GuideStep['key']; branchNames: string[]; sendTo: string }) {
  if (step === 'branch') return <div className="stk-guide__chips">{branchNames.map((name, i) => <span key={name} className={`gl-chip${i === 0 ? ' is-on' : ' gl-chip--soft'}`}><MapPin size={15} />{name}{i === 0 && <Finger />}</span>)}</div>
  if (step === 'tap') return <div className="stk-guide__tiles">{tile('חלב', true)}{tile('כוסות גדולות')}{tile('עוגיות')}</div>
  if (step === 'find') return (
    <div className="stk-guide__find">
      <span className="stk-guide__search"><Search size={18} />ח<Finger /></span>
      <span className="stk-guide__row"><Pic of={itemPicture({ name: 'חלב' })} /><b>חלב</b></span>
      <span className="stk-guide__row"><Pic of={categoryPicture({ name: 'שתייה קרה' })} /><b>שתייה קרה</b></span>
    </div>
  )
  return <div className="stk-guide__bar"><span><b>2 פריטים</b><small><Pencil size={12} />עריכה</small></span><span className="stk-guide__send">{sendTo ? `שליחה ל${sendTo}` : 'שליחה'}<Finger /></span></div>
}
