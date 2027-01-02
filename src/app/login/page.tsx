'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { ArrowRight, ChevronDown } from 'lucide-react'
import AuthHandoff, { GoogleG } from '@/components/AuthHandoff'
import { isNativeApp } from '@/lib/push/client'
import PublicBackdrop from '@/components/PublicBackdrop'
import LogoMark from '@/components/LogoMark'
import QuickLogin from '@/components/auth/QuickLogin'
import { isStaffChecklistPath } from '@/lib/checklists/links'
import { useT } from '@/lib/pos/useT'

// Same open-redirect rule as app/auth/callback's safeNext(), tightened to plain path
// characters because this value is placed UNENCODED in the OAuth redirect URL (so
// Supabase's wildcard allow-list matches it) and so must not carry a query or fragment.
function safeNext(raw: string | null): string | null {
  if (!raw) return null
  if (!raw.startsWith('/') || raw.startsWith('//') || raw.includes('://')) return null
  return /^\/[A-Za-z0-9/_-]*$/.test(raw) ? raw : null
}

// Structurally mirrors AyekaBar's /login: a two-step reveal (this page,
// then the AuthHandoff interstitial) rather than firing OAuth straight off
// a single button. /owner, /staff, and (later) /customer all funnel here —
// there is no separate staff login route and no email/password form
// anywhere; Google is the only door, and the destination after sign-in is
// resolved server-side by role (see app/auth/callback/route.ts).
export default function LoginPage() {
  const [handoffOpen, setHandoffOpen] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [quickOpen, setQuickOpen] = useState(false)
  const [native, setNative] = useState(false)
  useEffect(() => { if (isNativeApp()) { setNative(true); setQuickOpen(true) } }, [])
  const [next, setNext] = useState<string | null>(null)
  const t = useT()

  useEffect(() => {
    document.title = 'Sarcafe | כניסה'
    const params = new URLSearchParams(window.location.search)
    if (params.get('error') || params.get('error_code')) {
      setError('ההתחברות בוטלה או שפג תוקפה. נסה/י שוב.')
    }
    setNext(safeNext(params.get('next')))
    if (params.get('quick') === '1') setQuickOpen(true)
  }, [])

  return (
    <PublicBackdrop>
      <main id="main" tabIndex={-1}
        style={{
          minHeight: '100dvh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          padding: 20,
          position: 'relative',
        }}
      >
        <section
          className="rise"
          style={{
            width: '100%',
            maxWidth: 360,
            background: 'var(--glass-strong)',
            backdropFilter: 'blur(24px)',
            border: '1px solid var(--line)',
            borderRadius: 20,
            padding: '32px 24px',
            display: 'flex',
            flexDirection: 'column',
            gap: 20,
            textAlign: 'center',
          }}
        >
          <header>
            <div style={{ display: 'flex', justifyContent: 'center', marginBottom: 12 }}>
              <LogoMark size={64} />
            </div>
            <h1 style={{ margin: 0, fontSize: '1.7rem', fontWeight: 800 }}>Sarcafe</h1>
            <p style={{ margin: '4px 0 0', color: 'var(--text-faint)', fontSize: '0.85rem' }}>כניסה</p>
          </header>

          {/* Google refuses to sign in inside an app's own web view: the store app opens with the personal code. */}
          {!native && (
          <button
            type="button"
            className="press"
            onClick={() => setHandoffOpen(true)}
            style={{
              width: '100%',
              minHeight: 'var(--tap-min)',
              borderRadius: 999,
              border: 'none',
              background: '#fff',
              color: '#1a1c1e',
              fontWeight: 700,
              fontSize: '0.95rem',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 10,
              cursor: 'pointer',
            }}
          >
            <GoogleG />
            המשך עם Google
          </button>
          )}

          {error && !handoffOpen && (
            <p role="alert" style={{ margin: 0, color: 'var(--danger)', fontSize: '0.85rem' }}>
              {error}
            </p>
          )}

          {/* The installed app can open here before the person ever used their link: this continues the joining where it stopped. */}
          {next?.startsWith('/staff') && (
            <Link href="/staff/onboarding" className="press" style={{ minHeight: 'var(--tap-min)', display: 'grid', placeItems: 'center', color: 'var(--text)', fontSize: '0.9rem', fontWeight: 600 }}>עובדים חדשים? להמשך עם קישור ההצטרפות</Link>
          )}

          {/* An OPTION for a shared station tablet; the Google door above stays the default. */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <button
              type="button"
              className="press"
              aria-expanded={quickOpen}
              aria-controls="quick-login-panel"
              onClick={() => setQuickOpen((open) => !open)}
              style={{
                alignSelf: 'center',
                minHeight: 'var(--tap-min)',
                padding: '0 16px',
                background: 'transparent',
                border: 'none',
                color: 'var(--text-dim)',
                fontSize: '0.88rem',
                fontWeight: 600,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                cursor: 'pointer',
              }}
            >
              {t('me.quick.login.toggle')}
              <ChevronDown
                size={16}
                aria-hidden="true"
                style={{ transform: quickOpen ? 'rotate(180deg)' : 'none', transition: 'transform 0.2s var(--ease)' }}
              />
            </button>
            {quickOpen && (
              <div id="quick-login-panel">
                <QuickLogin next={next === '/pos' ? '/pos' : next === '/staff/checklists' ? '/staff/checklists' : isStaffChecklistPath(next) ? next : '/staff'} />
              </div>
            )}
          </div>

          <p style={{ margin: 0, color: 'var(--text-faint)', fontSize: '0.78rem' }}>
            המערכת תיקח אותך לאזור המתאים לך אוטומטית לפי ההרשאה שלך.
          </p>

          <Link
            href="/"
            className="press"
            style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center', gap: 4, color: 'var(--text-dim)', fontSize: '0.85rem' }}
          >
            <ArrowRight size={15} aria-hidden="true" />
            חזרה
          </Link>
        </section>

        <AuthHandoff
          open={handoffOpen}
          onClose={() => setHandoffOpen(false)}
          lang="he"
          redirectPath={next ? `/auth/callback?next=${next}` : '/auth/callback'}
        />
      </main>
    </PublicBackdrop>
  )
}
