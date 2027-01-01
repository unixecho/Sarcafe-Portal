import { detectNativeApp } from '@/lib/staff/gate-rules'

// Client-side Web Push mechanics for the customer order-tracking page.
// Kept separate from NotificationPrimer.tsx's UI/state so the "how" (SW
// registration, VAPID key conversion, subscribe/unsubscribe requests) is
// testable and readable independent of the "when do we ask" UX policy.

/** iOS/iPadOS Safari is the one browser where Web Push exists ONLY inside
 *  a home-screen-installed (standalone) PWA — not in a regular tab, even
 *  on iOS 16.4+ which otherwise supports the Push API. Detecting this
 *  explicitly (rather than only feature-detecting PushManager, which can
 *  be falsely absent OR present-but-non-functional depending on iOS
 *  version) is what makes the onboarding actually correct on iPhone
 *  instead of silently failing after a confident-looking "Enable"
 *  button. iPadOS 13+ reports as "Macintosh" in its UA unless "Request
 *  Desktop Website" is off, so touch support is the tell there. */
export function isIosDevice(): boolean {
  if (typeof navigator === 'undefined') return false
  const ua = navigator.userAgent || ''
  const isIphoneOrIpod = /iPhone|iPod/.test(ua)
  const isIpad = /iPad/.test(ua) || (/Macintosh/.test(ua) && typeof document !== 'undefined' && 'ontouchend' in document)
  return isIphoneOrIpod || isIpad
}

/** Our own store app (native/): Web Push does not exist there, and there is nothing to install. */
export function isNativeApp(): boolean {
  return typeof navigator !== 'undefined' && detectNativeApp(navigator.userAgent || '')
}

export function isStandaloneDisplay(): boolean {
  if (typeof window === 'undefined') return false
  const nav = window.navigator as Navigator & { standalone?: boolean }
  return window.matchMedia?.('(display-mode: standalone)').matches === true || nav.standalone === true
}

export function isPushSupported(): boolean {
  return typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window
}

/** VAPID applicationServerKey must be a Uint8Array, but the key is
 *  distributed (and env-configured) as a URL-safe base64 string — this
 *  is the standard conversion every Web Push guide includes verbatim. */
function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = '='.repeat((4 - (base64String.length % 4)) % 4)
  const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/')
  const rawData = atob(base64)
  const outputArray = new Uint8Array(rawData.length)
  for (let i = 0; i < rawData.length; i++) outputArray[i] = rawData.charCodeAt(i)
  return outputArray
}

export async function registerOrderServiceWorker(): Promise<ServiceWorkerRegistration | null> {
  try {
    const registration = await navigator.serviceWorker.register('/sw.js')
    // pushManager.subscribe() needs an ACTIVE worker; on a first visit the worker is still installing, so wait for it, but never
    // forever: a worker that cannot start must not hang the screen that is waiting for it (the caller just gets no subscription).
    await Promise.race([navigator.serviceWorker.ready, new Promise((resolve) => setTimeout(resolve, 8000))])
    return registration
  } catch (err) {
    console.error('Service worker registration failed:', err)
    return null
  }
}

/** A PushSubscription's applicationServerKey is fixed for the life of the
 *  subscription — it's whatever key was passed to subscribe() at creation
 *  time, regardless of what the server is configured with today. If the
 *  server's VAPID key ever changes (rotated, or fixing a corrupted key
 *  that was pasted in wrong), a browser that subscribed against the OLD
 *  key keeps silently failing forever: getSubscription() still returns a
 *  live-looking subscription, so naive code never re-subscribes. This is
 *  what lets a single bad key produce a permanent "granted but nothing
 *  ever arrives" state that no amount of toggling permission fixes. */
function subscriptionMatchesKey(subscription: PushSubscription, desiredKey: Uint8Array): boolean {
  const existing = subscription.options.applicationServerKey
  if (!existing) return false
  const existingBytes = new Uint8Array(existing)
  if (existingBytes.length !== desiredKey.length) return false
  return existingBytes.every((byte, i) => byte === desiredKey[i])
}

/** The browser-level push subscription for this origin, created if needed. A browser has ONE per
 *  service worker, so the customer order page and the staff app on the same phone share it: each
 *  just tells the server which order / which person it belongs to. Returns null when push cannot
 *  be set up (no key configured, worker failed, permission not granted). Never throws. */
async function getBrowserSubscription(): Promise<PushSubscription | null> {
  const publicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY
  if (!publicKey) return null

  try {
    const registration = await registerOrderServiceWorker()
    if (!registration) return null

    const desiredKey = urlBase64ToUint8Array(publicKey)
    let subscription = await registration.pushManager.getSubscription()

    // Self-heal a subscription tied to a stale/mismatched key (see
    // subscriptionMatchesKey's header) instead of reusing it as-is —
    // otherwise a server-side VAPID key fix never reaches browsers that
    // already "succeeded" against the old one.
    if (subscription && !subscriptionMatchesKey(subscription, desiredKey)) {
      await subscription.unsubscribe()
      subscription = null
    }

    if (!subscription) {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        // Cast: TS's lib.dom BufferSource type and Uint8Array's own
        // generic ArrayBufferLike parameter disagree under current
        // TypeScript/lib versions even though this is exactly the shape
        // every browser's subscribe() expects at runtime.
        applicationServerKey: desiredKey as BufferSource,
      })
    }
    return subscription
  } catch (err) {
    console.error('Push subscribe failed:', err)
    return null
  }
}

/** Subscribes this browser to push and reports it to the server against
 *  `token`. Returns whether it fully succeeded — every failure mode
 *  (permission denied elsewhere in the flow, subscribe() throwing, the
 *  server rejecting it) is the caller's responsibility to surface, this
 *  just does the mechanics and never throws. */
export async function subscribeToOrderPush(token: string, pageUrl: string): Promise<boolean> {
  try {
    const subscription = await getBrowserSubscription()
    if (!subscription) return false

    const res = await fetch('/api/order/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, pageUrl, subscription: subscription.toJSON() }),
    })
    return res.ok
  } catch (err) {
    console.error('Push subscribe failed:', err)
    return false
  }
}

export async function unsubscribeFromOrderPush(token: string): Promise<void> {
  try {
    if (!('serviceWorker' in navigator)) return
    const registration = await navigator.serviceWorker.getRegistration('/sw.js')
    const subscription = await registration?.pushManager.getSubscription()
    if (!subscription) return

    // Only the SERVER row is removed. The browser subscription is shared with the staff app on this
    // phone (see getBrowserSubscription), and once no row points at it nothing is ever sent to it.
    const endpoint = subscription.endpoint
    await fetch('/api/order/unsubscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token, endpoint }),
    }).catch(() => {})
  } catch (err) {
    console.error('Push unsubscribe failed:', err)
  }
}

// ---------------------------------------------------------------------------------------------
// Staff app: the same mechanics, reported against the signed-in PERSON instead of an order.
// ---------------------------------------------------------------------------------------------

async function staffPushRequest(payload: Record<string, unknown>): Promise<Response | null> {
  try {
    return await fetch('/api/staff/push', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(payload) })
  } catch {
    return null
  }
}

/** Subscribes this phone to the signed-in person's alerts. Call only after permission is granted. */
export async function subscribeStaffPush(): Promise<boolean> {
  const subscription = await getBrowserSubscription()
  if (!subscription) return false
  const res = await staffPushRequest({ action: 'subscribe', subscription: subscription.toJSON() })
  return res?.ok === true
}

/** True only when this browser holds a subscription AND the server has it filed under the signed-in person. */
export async function isStaffPushActive(): Promise<boolean> {
  try {
    if (!isPushSupported() || Notification.permission !== 'granted') return false
    const registration = await navigator.serviceWorker.getRegistration('/sw.js')
    const subscription = await registration?.pushManager.getSubscription()
    if (!subscription) return false
    const res = await staffPushRequest({ action: 'status', endpoint: subscription.endpoint })
    if (!res?.ok) return false
    return ((await res.json()) as { subscribed?: boolean }).subscribed === true
  } catch {
    return false
  }
}

/** Stops alerts to this phone for the signed-in person. */
export async function unsubscribeStaffPush(): Promise<void> {
  try {
    const registration = await navigator.serviceWorker.getRegistration('/sw.js')
    const subscription = await registration?.pushManager.getSubscription()
    if (!subscription) return
    await staffPushRequest({ action: 'unsubscribe', endpoint: subscription.endpoint })
  } catch (err) {
    console.error('Staff push unsubscribe failed:', err)
  }
}

export type StaffPushTest = { configured: boolean; subscriptions: number; sent: number; error: { statusCode: number | null; detail: string } | null }

export async function sendStaffPushTest(): Promise<StaffPushTest | null> {
  const res = await staffPushRequest({ action: 'test' })
  if (!res?.ok) return null
  return (await res.json()) as StaffPushTest
}

// ---------------------------------------------------------------------------------------------
// The notifications GATE (lib/staff/gate-rules.ts): enabling and re-checking, for a person who is signed in (the session
// registrar) OR who only holds an invite link (the invite registrar, used by the onboarding wizard before the code exists).
// ---------------------------------------------------------------------------------------------

export type PushRegistrar = {
  /** File this phone's subscription under the person. true only when the server confirmed it. */
  register(subscription: PushSubscriptionJSON): Promise<boolean>
  /** true = the server has it, false = the server says it does not, null = it could not be asked (offline, error, no session). */
  check(endpoint: string): Promise<boolean | null>
}

export const sessionPushRegistrar: PushRegistrar = {
  async register(subscription) {
    const res = await staffPushRequest({ action: 'subscribe', subscription })
    return res?.ok === true
  },
  async check(endpoint) {
    const res = await staffPushRequest({ action: 'status', endpoint })
    if (!res || !res.ok) return null
    try { return ((await res.json()) as { subscribed?: boolean }).subscribed === true } catch { return null }
  },
}

/** Before the personal code exists the invite link is the identity: the server maps the link to the person. */
export function invitePushRegistrar(token: string): PushRegistrar {
  const call = async (payload: Record<string, unknown>) => {
    try { return await fetch('/api/staff/onboarding', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...payload, token }) }) } catch { return null }
  }
  return {
    async register(subscription) { return (await call({ action: 'push', subscription }))?.ok === true },
    async check(endpoint) {
      const res = await call({ action: 'push_status', endpoint })
      if (!res || !res.ok) return null
      try { return ((await res.json()) as { subscribed?: boolean }).subscribed === true } catch { return null }
    },
  }
}

/** Asks for permission (call from a tap) and files the subscription. 'error' = the phone said yes but this could not be completed. */
export async function enablePush(registrar: PushRegistrar): Promise<'ok' | 'denied' | 'unsupported' | 'error'> {
  try {
    if (!isPushSupported()) return 'unsupported'
    const permission = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission()
    if (permission === 'denied') return 'denied'
    if (permission !== 'granted') return 'error'
    const subscription = await getBrowserSubscription()
    if (!subscription) return 'error'
    return (await registrar.register(subscription.toJSON())) ? 'ok' : 'error'
  } catch (err) {
    console.error('enablePush failed:', err)
    return 'error'
  }
}

/** With permission already granted: make sure a subscription exists here and the server has it. Never prompts, never throws.
 *  'unknown' (the server could not be asked) is NOT a failure: the gate must not lock anyone out because of a network. */
export async function reconcilePush(registrar: PushRegistrar): Promise<'yes' | 'no' | 'unknown'> {
  try {
    if (!isPushSupported() || Notification.permission !== 'granted') return 'no'
    const subscription = await getBrowserSubscription()
    if (!subscription) return 'no'
    const filed = await registrar.check(subscription.endpoint)
    if (filed === true) return 'yes'
    if (filed === null) return 'unknown'
    return (await registrar.register(subscription.toJSON())) ? 'yes' : 'unknown'
  } catch {
    return 'unknown'
  }
}
