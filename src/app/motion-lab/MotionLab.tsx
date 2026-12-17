'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { SearchField } from 'glisse'
import Switch from '@/components/Switch'
import ConfirmSheet, { type ConfirmRequest } from '@/components/ConfirmSheet'
import ProgressButton from '@/components/ProgressButton'
import SheetShell from '@/components/SheetShell'
import Seg from '@/components/glass/Seg'
import Pill from '@/components/glass/Pill'
import { glassToast } from '@/components/glass/toast'

// The test bench for the motion pass: one card per interaction, each using the real component.
function Card({ n, title, how, children }: { n: number; title: string; how: string; children: React.ReactNode }) {
  return (
    <section className="gl-surf" style={{ padding: 16, display: 'grid', gap: 12 }}>
      <div><strong style={{ fontSize: '1.02rem' }}>{n} · {title}</strong><p style={{ margin: '4px 0 0', color: 'var(--text-dim)', fontSize: '0.84rem' }}>{how}</p></div>
      {children}
    </section>
  )
}

function ToggleRow({ label, initial }: { label: string; initial: boolean }) {
  const [on, setOn] = useState(initial)
  return (
    <button type="button" role="switch" aria-checked={on} onClick={() => setOn(!on)} className="press" style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 52, padding: '0 6px', background: 'none', border: 0, color: 'inherit', font: 'inherit', cursor: 'pointer' }}>
      <span>{label}</span><Switch on={on} />
    </button>
  )
}

export default function MotionLab({ theme, looks }: { theme: string; looks: string[] }) {
  const [confirm, setConfirm] = useState<(ConfirmRequest & { id: string }) | null>(null)
  const [log, setLog] = useState('עוד לא אושר כלום')
  const [seg, setSeg] = useState('week')
  const [loaded, setLoaded] = useState(true)
  const [saving, setSaving] = useState<'ok' | 'bad' | null>(null)
  const [result, setResult] = useState<'ok' | 'bad' | null>(null)
  const [pop, setPop] = useState<string | null>(null)
  const [wide, setWide] = useState(false)
  const [q, setQ] = useState('')
  const timer = useRef(0)

  useEffect(() => () => window.clearTimeout(timer.current), [])
  const runSave = (outcome: 'ok' | 'bad') => {
    setResult(null)
    setSaving(outcome)
    timer.current = window.setTimeout(() => { setResult(outcome); setSaving(null); if (outcome === 'ok') glassToast('נשמר', 'ok') }, 1800)
  }
  const reload = () => { setLoaded(false); window.setTimeout(() => setLoaded(true), 1400) }
  const tools = ['הודעה לצוות', 'סידור עבודה', 'צ׳קליסטים', 'תלושי שכר', 'מלאי חי', 'חוסרים ופערים'].filter((t) => !q || t.includes(q))

  return (
    <>
      <header className="gl-top"><div className="gl-top__bar gl-surf"><span className="gl-top__title">מעבדת תנועה · {theme}</span></div></header>
      <main id="main" tabIndex={-1} className="gl-main">
        <section className="gl-surf" style={{ padding: 14, display: 'grid', gap: 8 }}>
          <strong>בדיקת תנועה לפני העלאה</strong>
          <span style={{ color: 'var(--text-dim)', fontSize: '0.84rem' }}>כל כרטיס הוא אינטראקציה אחת, עם הרכיב האמיתי. מראות:</span>
          <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
            {looks.map((l) => <Link key={l} href={`/motion-lab?look=${l}`} className={`gl-chip gl-chip--soft${l === theme ? ' is-on' : ''}`} prefetch={false}>{l}</Link>)}
          </div>
        </section>

        <Card n={1} title="מתגים שנדחסים" how="לחצו והחזיקו קצת: הכפתור מתרחב. שחררו: הוא נמתח תוך כדי תנועה ונרגע.">
          <ToggleRow label="התראות על משמרת" initial />
          <ToggleRow label="סיכום יומי בבוקר" initial={false} />
          <ToggleRow label="הודעות מהצוות" initial />
        </Card>

        <Card n={2} title="החזקה לאישור" how="פעולה הרסנית: מחזיקים את הכפתור עד שהוא מתמלא. שחרור באמצע מבטל. אותו כפתור במקלדת: Enter או רווח לחוץ.">
          <button type="button" className="sch-btn sch-btn--danger press" onClick={() => setConfirm({ id: 'del', title: 'למחוק את המשמרת?', body: 'אי אפשר לבטל את המחיקה.', confirmLabel: 'מחיקת המשמרת', danger: true })}>מחיקת משמרת (דמו)</button>
          <button type="button" className="sch-btn press" onClick={() => setConfirm({ id: 'exit', title: 'לצאת בלי לשמור?', body: 'השינויים שלא נשמרו יימחקו.', confirmLabel: 'יציאה בלי לשמור', cancelLabel: 'להישאר', danger: true, hold: false })}>יציאה בלי לשמור (לחיצה רגילה, בכוונה)</button>
          <span role="status" style={{ fontSize: '0.84rem', color: 'var(--text-dim)' }}>{log}</span>
        </Card>

        <Card n={3} title="כפתור מגנטי" how="במחשב עם עכבר: התקרבו לכפתור והוא נמשך אליכם. בטלפון אין ריחוף, ולכן אין אפקט (בכוונה).">
          <button type="button" className="sch-btn sch-btn--primary press" onClick={() => glassToast('נלחץ', 'neutral')}>שמירת השינויים</button>
        </Card>

        <Card n={4} title="גלישת הכדור" how="הקישו בין הלשוניות: הכדור גולש אל הלשונית שנבחרה (אותו רכיב כמו התפריט התחתון).">
          <Seg label="תצוגה" value={seg} onChange={setSeg} fill items={[{ value: 'day', label: 'יום' }, { value: 'week', label: 'שבוע' }, { value: 'month', label: 'חודש' }]} />
        </Card>

        <Card n={5} title="מסירה מהשלד לתוכן" how="הקישו ״טעינה מחדש״: ריבועי הטעינה מוחלפים בכרטיסים שעולים ונכנסים אחד אחרי השני.">
          <button type="button" className="sch-btn sch-btn--sm press" onClick={reload}>טעינה מחדש</button>
          <div style={{ display: 'grid', gap: 10 }}>
            <div className="gl-handoff-stage" style={{ display: 'grid', gap: 10 }} key={loaded ? 'real' : 'skel'}>
              {loaded ? (
                <div className="gl-main" style={{ padding: 0, gap: 10 }}>
                  <div className="gl-surf" style={{ padding: 14 }}><strong>המשמרת שלך היום</strong><br />07:00–14:00 · קפה סר</div>
                  <div className="gl-surf" style={{ padding: 14 }}><strong>3 בקשות ממתינות</strong><br /><Pill>3</Pill></div>
                  <div className="gl-surf" style={{ padding: 14 }}><strong>צ׳קליסט פתיחה</strong><br />5 מתוך 8</div>
                </div>
              ) : (
                <div className="gl-main" aria-busy="true" style={{ padding: 0, gap: 10 }}>
                  {[0, 1, 2].map((i) => <div key={i} className="gl-surf gl-sk-card" style={{ padding: 14, display: 'grid', gap: 8 }}><span className="sk gl-sk-line gl-sk-line--title" /><span className="sk gl-sk-line gl-sk-line--short" /></div>)}
                </div>
              )}
            </div>
          </div>
        </Card>

        <Card n={6} title="כפתור שהופך להתקדמות" how="הקישו: הכיתוב הופך לטבעת וקו מתקדם, ואז וי ירוק (או X אדום בכישלון) ובחזרה.">
          <div style={{ display: 'flex', gap: 10 }}>
            <ProgressButton busy={saving === 'ok'} result={result === 'ok' ? 'ok' : undefined} busyLabel="שומר…" className="sch-btn sch-btn--primary press" style={{ flex: 1 }} onClick={() => runSave('ok')}>שמירה (מצליח)</ProgressButton>
            <ProgressButton busy={saving === 'bad'} result={result === 'bad' ? 'bad' : undefined} busyLabel="שומר…" className="sch-btn press" style={{ flex: 1 }} onClick={() => runSave('bad')}>שמירה (נכשל)</ProgressButton>
          </div>
        </Card>

        <Card n={7} title="תפריט שנפתח מהמקום שלחצתם" how="הקישו על כל אחד משלושת הכפתורים: החלון גדל מהנקודה שלחצתם. החלון הרחב (במחשב) גדל מהכפתור; בטלפון גיליון תחתון נשאר עולה מלמטה.">
          <div style={{ display: 'flex', justifyContent: 'space-between', position: 'relative' }}>
            {['right', 'center', 'left'].map((where) => (
              <div key={where} style={{ position: 'relative' }}>
                <button type="button" className="gl-chip press" aria-expanded={pop === where} onClick={() => setPop(pop === where ? null : where)}>תפריט {where === 'right' ? 'ימני' : where === 'left' ? 'שמאלי' : 'אמצעי'}</button>
                {pop === where && (
                  <div className="gl-pop" style={{ position: 'absolute', top: 'calc(100% + 8px)', insetInlineStart: where === 'right' ? 0 : where === 'center' ? '-30px' : 'auto', insetInlineEnd: where === 'left' ? 0 : 'auto', width: 190, zIndex: 20 }}>
                    {['הודעה לצוות', 'הוספת משמרת', 'ייצוא'].map((t) => <button key={t} type="button" className="lg-menu-item" style={{ width: '100%' }} onClick={() => setPop(null)}>{t}</button>)}
                  </div>
                )}
              </div>
            ))}
          </div>
          <button type="button" className="sch-btn sch-btn--sm press" onClick={() => setWide(true)}>פתיחת חלון</button>
        </Card>

        <Card n={8} title="חיפוש שנפתח" how="בהתחלה שדה קטן. הקישו עליו: הוא מתרחב לרוחב המלא והתוצאות נפתחות מתחתיו.">
          <div className="gl-finder" data-has={q ? '' : undefined}>
            <SearchField aria-label="חיפוש כלי" placeholder="חיפוש כלי…" autoComplete="off" value={q} onValueChange={setQ} onFocus={() => setPop('search')} />
            {pop === 'search' && (
              <div className="gl-pop gl-finder__pop">
                {tools.map((t) => <button key={t} type="button" className="lg-menu-item gl-finder__opt" onClick={() => { setQ(''); setPop(null) }}>{t}</button>)}
              </div>
            )}
          </div>
        </Card>

        <Card n={9} title="הטיה לפי מהירות" how="גללו מהר למטה ולמעלה: הכרטיסים נוטים לאחור לפי מהירות הגלילה וחוזרים ישר כשעוצרים.">
          <span style={{ color: 'var(--text-dim)', fontSize: '0.84rem' }}>הכרטיסים שמתחת (וכל הכרטיסים בדף הזה) נוטים בגלילה.</span>
        </Card>
        {[1, 2, 3, 4, 5, 6].map((i) => <section key={i} className="gl-surf" style={{ padding: 18, minHeight: 120 }}><strong>כרטיס {i}</strong><p style={{ color: 'var(--text-dim)', margin: '6px 0 0' }}>גללו מהר ועצרו פתאום.</p></section>)}
      </main>

      <ConfirmSheet request={confirm} onCancel={() => setConfirm(null)} onConfirm={() => { setLog(`אושר: ${confirm?.title}`); setConfirm(null) }} />
      <SheetShell open={wide} onClose={() => setWide(false)} labelledBy="lab-wide"><h2 id="lab-wide" style={{ margin: 0 }}>חלון לדוגמה</h2><p>במסך רחב (מחשב) החלון גדל מהכפתור שפתח אותו.</p><button type="button" className="sch-btn press" onClick={() => setWide(false)}>סגירה</button></SheetShell>
    </>
  )
}
