import Link from 'next/link'
import { ChevronRight } from 'lucide-react'
import './stock.css'

/** The heading of a glass inner page: the way back, always there (a six-digit-code sign-in has no bottom bar), a name, one sentence. */
export default function PageHead({ title, sub, back }: { title: string; sub?: string; back: { href: string; label: string } }) {
  return (
    <div className="stk-head gl-surf">
      <Link href={back.href} className="stk-head__back press" aria-label={back.label}><ChevronRight size={22} aria-hidden="true" /></Link>
      <div className="stk-head__copy"><h1>{title}</h1>{sub && <p>{sub}</p>}</div>
    </div>
  )
}
