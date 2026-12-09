import type { Metadata, Viewport } from 'next'
import PageTransitions from '@/components/PageTransitions'
import StandaloneLaunchGuard from '@/components/StandaloneLaunchGuard'
import IntroGate from '@/components/intro/IntroGate'
import StaffAppIntro from '@/components/staff/StaffAppIntro'
import StaffWarmup from '@/components/staff/StaffWarmup'
import PublicA11yWidget from '@/components/PublicA11yWidget'
import SkipLink from '@/components/SkipLink'
import './globals.css'

export const metadata: Metadata = {
  title: 'Sarcafe',
  description: 'Sarcafe — פורטל, תפריט וניהול.',
  manifest: '/manifest.json',
  icons: {
    // Without an explicit apple-touch-icon, iOS falls back to a
    // screenshot of the page as the home-screen icon — the single most
    // visible "this isn't a real app" tell there is.
    apple: '/sarcafe-logo.png',
  },
  appleWebApp: {
    // Lets a customer's "Add to Home Screen" (the one prerequisite iOS
    // Safari has for Web Push at all — see lib/push/client.ts's
    // isIosDevice()) launch as a standalone app pointed at /order,
    // rather than defaulting to whatever page they happened to add it
    // from.
    capable: true,
    title: 'SarCafe',
    statusBarStyle: 'black-translucent',
  },
}

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  viewportFit: 'cover',
  themeColor: '#150f0c',
}

// Default language is Hebrew/RTL, matching the current site and the
// truck's primary market; English/Arabic are runtime-switchable (ported in
// a later step, same localStorage-backed approach as the current site).
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="he" dir="rtl">
      <body>
        {/* First focusable element in the document — WCAG 2.4.1 (Level A).
            It sits ahead of PageTransitions and the a11y-scope wrapper so
            nothing can get in front of it in the tab order. Its target is
            the <main id="main" tabIndex={-1}> that every route renders;
            the tabIndex is what makes this MOVE focus rather than merely
            scroll, without which the link is decorative. Customer pages only
            (lib/a11y-scope.ts): the dashboards do not render it. */}
        <SkipLink />
        <PageTransitions />
        <StandaloneLaunchGuard />
        {/* Everything except fixed/portalled chrome lives inside this
            wrapper — the accessibility widget's contrast/grayscale/invert
            modes apply a `filter` here, never to <html>/<body>, so fixed
            overlays (sheets, dialogs, the widget itself) are never
            repositioned or recolored by a visitor's own display
            preferences. See github.com/unixecho/a11y-widget's README
            ("Integration contract"). */}
        <div id="a11y-scope">{children}</div>
        {/* The portal's opening screen (docs/SARCAFE_INTRO.md). A sibling of
            #a11y-scope and never inside it: the widget's contrast/grayscale
            `filter` there would become the containing block for the overlay's
            `position: fixed` and size it to the page instead of the screen.
            <IntroGate> is the owner's on/off (/owner/intro) and decides on the
            server whether the overlay exists at all, so there is no dark flash
            for an owner who turned it off. It sits one notch under the a11y
            widget below (z-index), so it can never hide the way into it. */}
        <IntroGate />
        {/* The staff app's own opening screen (the jokes while it "works out who you are"). Installed app only, once per
            launch; in the root layout for the same reason as the intro above. components/staff/StaffAppIntro.tsx. */}
        <StaffAppIntro />
        {/* while it plays, visits each tab once so the whole app is loaded when it ends (see the file) */}
        <StaffWarmup />
        {/* The shared accessibility widget (github.com/unixecho/a11y-widget)
            — extracted 2026-09-24 from this file's own former in-house build
            (src/components/a11y, src/lib/a11y) once this copy had already
            drifted from AyekaBar's independently-maintained one. Both apps
            and any future one now depend on the same package instead of
            re-implementing it. `storageKey` is this app's PRE-EXISTING
            localStorage key, passed through deliberately so migrating onto
            the package did not reset visitors' already-saved preferences.
            Outside the scope on purpose — see the paragraph above. */}
        <PublicA11yWidget />
      </body>
    </html>
  )
}
