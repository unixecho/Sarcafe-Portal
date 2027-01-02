'use client'

import { useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { Check, ChevronRight, Pencil } from 'lucide-react'
import { photoUrl, type Picture } from '@/lib/stock/picture'

// The picture tiles of the shortages: the same ones where an employee reports and where the list is kept, so whoever keeps the list
// sees what the team sees. A category opens in place, and the phone's own "back" closes it.

/** A real photo of the thing. If it cannot load (no signal), the emoji stands in, so a tile is never empty. */
export function Pic({ of, big = false }: { of: Picture; big?: boolean }) {
  const [failed, setFailed] = useState<string | null>(null)
  const img = useRef<HTMLImageElement>(null)
  // a photo that failed before the page came alive never tells onError
  useEffect(() => { if (img.current?.complete && !img.current.naturalWidth) setFailed(of.photo) }, [of.photo])
  return (
    <span className={`stk-pic${big ? ' stk-pic--big' : ''}`} aria-hidden="true">
      {failed === of.photo ? of.icon
        // eslint-disable-next-line @next/next/no-img-element -- a small file of our own, already the right size
        : <img ref={img} src={photoUrl(of.photo)} alt="" width={320} height={320} decoding="sync" draggable={false} onError={() => setFailed(of.photo)} />}
    </span>
  )
}

/** `opens`: the tap opens the item's kinds instead of picking it. */
export function ItemTile({ picture, name, on, note, opens, onClick }: { picture: Picture; name: string; on?: boolean; note?: ReactNode; opens?: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`gl-surf stk-tile${on ? ' is-on' : ''}`} aria-pressed={opens ? undefined : on} aria-haspopup={opens ? 'dialog' : undefined} onClick={onClick}>
      <Pic of={picture} />
      <strong>{name}</strong>
      {note}
      {on && <span className="stk-tile__check" aria-hidden="true"><Check size={17} strokeWidth={3.2} /></span>}
    </button>
  )
}

/** No picture = "something else": a pencil, because there you write. */
export function CategoryTile({ picture, name, hint, badge, onClick }: { picture: Picture | null; name: string; hint?: string; badge?: ReactNode; onClick: () => void }) {
  return (
    <button type="button" className="gl-surf stk-cat" onClick={onClick}>
      {picture ? <Pic of={picture} /> : <span className="stk-pic stk-pic--write" aria-hidden="true"><Pencil size={26} /></span>}
      <span className="stk-cat__copy"><strong>{name}</strong>{hint && <small>{hint}</small>}</span>
      {badge}
    </button>
  )
}

export function CategoryHead({ picture, name, back, onBack, children }: { picture: Picture; name: string; back: string; onBack: () => void; children?: ReactNode }) {
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => { title.current?.focus({ preventScroll: true }) }, [])
  return (
    <div className="gl-surf stk-open">
      <button type="button" className="stk-open__back press" onClick={onBack}><ChevronRight size={20} aria-hidden="true" />{back}</button>
      <div className="stk-open__title"><Pic of={picture} /><h2 ref={title} tabIndex={-1}>{name}</h2>{children}</div>
    </div>
  )
}

const idIn = (state: unknown): string | null => { const id = (state as { stkCategory?: unknown } | null)?.stkCategory; return typeof id === 'string' ? id : null }
/** Which category is open. The categories stay on the page, hidden, so going back never has to load or decode their photos again. Opening one adds a step to the browser's history, so "back" returns to the categories, not to the home screen. */
export function useOpenCategory(): { openId: string | null; openCategory: (id: string) => void; closeCategory: () => void } {
  const [openId, setOpenId] = useState<string | null>(null)
  const from = useRef(0)
  const last = useRef<string | null>(null)
  // Before the new view is painted: a category opens at its top, and the categories come back exactly where they were left.
  useLayoutEffect(() => {
    if (last.current === openId) return
    last.current = openId
    window.scrollTo(0, openId ? 0 : from.current)
  }, [openId])
  useEffect(() => {
    setOpenId(idIn(window.history.state))
    const onPop = (e: PopStateEvent) => setOpenId(idIn(e.state))
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  const openCategory = useCallback((id: string) => {
    from.current = window.scrollY
    window.history.pushState({ ...window.history.state, stkCategory: id }, '')
    setOpenId(id)
  }, [])
  const closeCategory = useCallback(() => { if (idIn(window.history.state)) window.history.back(); else setOpenId(null) }, [])
  return { openId, openCategory, closeCategory }
}
