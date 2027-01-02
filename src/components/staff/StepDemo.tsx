'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { Bell, Check, ChevronLeft, Coffee, Copy, Download, EllipsisVertical, FileText, Pause, Play, Plus, Receipt, Share, SquarePlus, Star } from 'lucide-react'
import { GoogleG } from '@/components/AuthHandoff'
import LogoMark from '@/components/LogoMark'
import { haptic } from '@/lib/haptics'
import { itemPicture, photoUrl } from '@/lib/stock/picture'
import { BEAT_MS, DEMOS, LAST_BEAT_MS, type DemoId } from '@/lib/staff/step-demo'
import './step-demo.css'

// A small phone that shows how a step is done: a finger taps, the screen answers, one sentence says what happened. What is shown and
// the words are lib/staff/step-demo.ts. The picture is decoration (hidden from screen readers, who get all the sentences as a list).
// It can be paused, and a person who asked their phone for less motion gets it paused, one tap per picture.

const Tap = () => <i className="sd-tap" />

export default function StepDemo({ id, home, onEnd }: { id: DemoId; /** the tour's first picture: the home screen with the row lit */ home?: ReactNode; /** the last picture was shown */ onEnd?: () => void }) {
  const { title, beats } = DEMOS[id]
  const [beat, setBeat] = useState(0)
  const [playing, setPlaying] = useState(true)
  const last = beat === beats.length - 1
  useEffect(() => { if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) setPlaying(false) }, [])
  useEffect(() => {
    if (!playing) return
    const t = window.setTimeout(() => { if (last && onEnd) onEnd(); else setBeat(last ? 0 : beat + 1) }, last ? LAST_BEAT_MS : BEAT_MS)
    return () => window.clearTimeout(t)
  }, [playing, beat, last, onEnd])

  return (
    <div className="sd" data-demo={id} data-beat={beat}>
      <div className="sd-phone" aria-hidden="true"><div key={beat} className="sd-screen"><Scene id={id} beat={beat} home={home} /></div></div>
      <div className="sd-foot">
        <p className="sd-caption" aria-hidden="true"><b>{beat + 1}</b><span>{beats[beat]}</span></p>
        {!playing && <button type="button" className="sd-btn press" aria-label="התמונה הבאה בהדגמה" onClick={() => { haptic('select'); setBeat(last ? 0 : beat + 1) }}><ChevronLeft size={19} aria-hidden="true" /></button>}
        <button type="button" className="sd-btn press" aria-label={playing ? 'עצירת ההדגמה' : 'הפעלת ההדגמה'} onClick={() => setPlaying((on) => !on)}>{playing ? <Pause size={17} aria-hidden="true" /> : <Play size={17} aria-hidden="true" />}</button>
      </div>
      <div className="sr-only"><p>{title}:</p><ol>{beats.map((text) => <li key={text}>{text}</li>)}</ol></div>
    </div>
  )
}

const Done = ({ text, icon }: { text: string; icon?: ReactNode }) => <div className="sd-done"><span>{icon ?? <Check size={30} strokeWidth={3} />}</span><b>{text}</b></div>
const AppIcon = ({ name, mine }: { name?: string; mine?: boolean }) => <span className={`sd-app${mine ? ' sd-app--mine' : ''}`}><i>{mine && <LogoMark size={30} />}</i>{name && <small>{name}</small>}{mine && <Tap />}</span>
const HomeScreen = () => <div className="sd-apps"><AppIcon /><AppIcon /><AppIcon /><AppIcon /><AppIcon /><AppIcon name="Sarcafe" mine /></div>
const Page = () => <div className="sd-page"><LogoMark size={40} /><i /><i /></div>
const Dots = ({ label }: { label: string }) => <div className="sd-code"><b>{label}</b><span>{[0, 1, 2, 3, 4, 5].map((n) => <i key={n} style={{ animationDelay: `${300 + n * 190}ms` }} />)}</span></div>

function Scene({ id, beat, home }: { id: DemoId; beat: number; home?: ReactNode }) {
  if (home && beat === 0) return <>{home}</>
  switch (id) {
    case 'install-ios':
      if (beat === 0) return <><Page /><div className="sd-bar"><ChevronLeft size={18} /><span className="sd-hit"><Share size={20} /><Tap /></span><Copy size={18} /></div></>
      if (beat === 1) return <><Page /><div className="sd-sheet"><span><Copy size={16} />העתקה</span><span><Star size={16} />הוספה למועדפים</span><span className="sd-lit"><SquarePlus size={16} />הוספה למסך הבית<Tap /></span></div></>
      if (beat === 2) return <div className="sd-card"><span className="sd-card__row"><LogoMark size={34} /><b>Sarcafe</b></span><span className="sd-cta sd-hit">הוספה<Tap /></span></div>
      return <HomeScreen />
    case 'install-android':
      if (beat === 0) return <><div className="sd-top"><i /><span className="sd-hit"><EllipsisVertical size={20} /><Tap /></span></div><Page /></>
      if (beat === 1) return <><div className="sd-top"><i /><EllipsisVertical size={20} /></div><div className="sd-menu"><span><Plus size={16} />כרטיסייה חדשה</span><span className="sd-lit"><Download size={16} />התקנת אפליקציה<Tap /></span><span><Share size={16} />שיתוף</span></div></>
      return <HomeScreen />
    case 'alerts':
      if (beat === 0) return <div className="sd-card"><Bell size={30} className="sd-accent" /><span className="sd-cta sd-hit">הפעלת התראות<Tap /></span></div>
      if (beat === 1) return <div className="sd-card"><b>‏Sarcafe רוצה לשלוח לך התראות</b><span className="sd-two"><span>לא עכשיו</span><span className="sd-lit">אפשר<Tap /></span></span></div>
      return <div className="sd-lock"><b>09:41</b><span className="sd-banner"><LogoMark size={26} /><span><b>Sarcafe</b><small>החלב שדיווחתם עליו הגיע</small></span></span></div>
    case 'code':
      return beat === 0 ? <Dots label="קוד אישי" /> : beat === 1 ? <Dots label="אותו קוד, שוב" /> : <Done text="הקוד נשמר" />
    case 'google':
      if (beat === 0) return <div className="sd-card"><span className="sd-google sd-hit"><GoogleG />קישור חשבון Google<Tap /></span></div>
      if (beat === 1) return <div className="sd-card"><GoogleG /><span className="sd-row sd-lit"><i className="sd-face" />החשבון שלי<Tap /></span><span className="sd-row"><Plus size={16} />חשבון אחר</span></div>
      return <Done text="החשבון מחובר" />
    case 'shortages':
      if (beat === 3) return <Done text="הדיווח נשלח" />
      return <div className="sd-order"><div className="sd-tiles">{['חלב', 'כוסות גדולות', 'עוגיות'].map((name, i) => (
        // eslint-disable-next-line @next/next/no-img-element -- a small file of our own, already the right size
        <span key={name} className={i === 0 ? 'sd-lit' : undefined}><img src={photoUrl(itemPicture({ name }).photo)} alt="" width={64} height={64} /><small>{name}</small>{i === 0 && <em><Check size={12} strokeWidth={3.4} /></em>}{i === 0 && beat === 1 && <Tap />}</span>
      ))}</div>{beat === 2 && <span className="sd-cta sd-hit">שליחה<Tap /></span>}</div>
    case 'workshop':
      return <div className="sd-card sd-slide"><Coffee size={42} className="sd-accent" /><i /><i /><span className="sd-cta sd-hit">הבא<Tap /></span></div>
    case 'feedback':
      return beat === 1
        ? <div className="sd-card"><span className="sd-typed">אפשר עוד מגבות?</span><span className="sd-cta sd-hit">שליחה<Tap /></span></div>
        : <div className="sd-card"><span className="sd-typed">אפשר עוד מגבות?</span><span className="sd-ok"><Check size={15} strokeWidth={3} />ההנהלה קראה</span></div>
    case 'profile':
      return beat === 1
        ? <div className="sd-card"><span className="sd-row sd-lit"><FileText size={16} />תלושי שכר<Tap /></span><span className="sd-row"><Bell size={16} />התראות</span></div>
        : <div className="sd-doc"><Receipt size={22} /><b>תלוש שכר</b><i /><i /><i /></div>
    case 'checklists':
      if (beat === 1) return <div className="sd-card"><span className="sd-row sd-lit">פתיחה<Tap /></span><span className="sd-row">החלפת משמרת</span><span className="sd-row">סגירה</span></div>
      if (beat === 2) return <div className="sd-card">{['מכונת הקפה דולקת', 'החלב במקרר', 'השולחנות נקיים'].map((t, i) => <span key={t} className="sd-row sd-check" style={{ animationDelay: `${i * 450}ms` }}><em style={{ animationDelay: `${350 + i * 450}ms` }}><Check size={12} strokeWidth={3.4} /></em>{t}</span>)}</div>
      return <Done text="הצ׳קליסט נשלח" />
    case 'schedule':
      return beat === 1
        ? <div className="sd-card"><b>יום שלישי</b><span className="sd-row">לא יכול/ה בוקר</span><span className="sd-row">לא יכול/ה ערב</span><span className="sd-row sd-lit">יום חופש<Tap /></span></div>
        : <Done text="הבקשה נשלחה" />
  }
}
