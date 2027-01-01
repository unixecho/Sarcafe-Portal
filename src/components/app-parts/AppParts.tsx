'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { CalendarClock, ChevronLeft, ClipboardCheck } from 'lucide-react'
import { Switch } from 'glisse'
import Pill from '@/components/glass/Pill'
import { glassToast } from '@/components/glass/toast'
import { api, messageOf } from '@/components/stock/api'
import type { FeatureKey, StaffFeatures } from '@/lib/features/rules'
import '@/components/stock/stock.css'

// One switch per part, saved at once: it is a single deliberate act, and the pill says what employees see right now.
const PARTS: { key: FeatureKey; title: string; text: string; Icon: typeof CalendarClock; href: string; link: string; on: string; off: string }[] = [
  { key: 'schedule', title: 'סידור עבודה', text: 'לוח המשמרות, אילוצים, החלפות והתזכורות עליהם', Icon: CalendarClock, href: '/owner/schedule', link: 'הכנת הסידור', on: 'העובדים רואים את סידור העבודה', off: 'סידור העבודה הוסתר מהעובדים' },
  { key: 'checklists', title: 'צ׳קליסטים', text: 'טופסי פתיחה, העברה וסגירה והתזכורות עליהם', Icon: ClipboardCheck, href: '/owner/checklists', link: 'לצ׳קליסטים ולדיווחים', on: 'העובדים רואים את הצ׳קליסטים', off: 'הצ׳קליסטים הוסתרו מהעובדים' },
]

export default function AppParts({ initial }: { initial: StaffFeatures }) {
  const router = useRouter()
  const [features, setFeatures] = useState(initial)
  const [busy, setBusy] = useState<FeatureKey | null>(null)
  async function flip(key: FeatureKey, enabled: boolean) {
    if (busy) return
    const before = features
    setBusy(key)
    setFeatures({ ...features, [key]: enabled })
    try {
      setFeatures((await api<{ features: StaffFeatures }>('/api/owner/features', 'PATCH', { feature: key, enabled })).features)
      const part = PARTS.find((p) => p.key === key)!
      glassToast(enabled ? part.on : part.off, 'ok')
      router.refresh() // the bar at the bottom follows the switches
    } catch (cause) { setFeatures(before); glassToast(messageOf(cause, 'השינוי לא נשמר. נסו שוב.'), 'bad') } finally { setBusy(null) }
  }
  return (
    <div className="stk">
      {PARTS.map((p) => (
        <section key={p.key} className="gl-surf gl-card" aria-label={p.title}>
          <div className="stk-report__top">
            <span className="gl-ico gl-ico--sm" aria-hidden="true"><p.Icon size={20} /></span>
            <strong>{p.title}</strong>
            <Pill tiny tone={features[p.key] ? 'ok' : 'quiet'}>{features[p.key] ? 'מוצג לעובדים' : 'מוסתר'}</Pill>
            <Switch aria-label={`${p.title} מוצג לעובדים`} checked={features[p.key]} disabled={busy !== null} onCheckedChange={(v) => void flip(p.key, v)} />
          </div>
          <p className="gl-note">{p.text}</p>
          <div className="stk-actions"><Link href={p.href} className="gl-chip gl-chip--soft">{p.link}<ChevronLeft size={15} aria-hidden="true" /></Link></div>
        </section>
      ))}
      <p className="gl-note">כיבוי לא מוחק כלום: כל מה שהוכן נשמר וחוזר כשמפעילים. גם כשחלק כבוי, הבעלים והמפתח יכולים להיכנס ולהכין אותו מכאן.</p>
      <p className="gl-note">תמיד פתוח לעובדים: דיווח על חוסרים, סדנת הקפה, הפרופיל, ההגדרות ושליחת בקשה או משוב.</p>
    </div>
  )
}
