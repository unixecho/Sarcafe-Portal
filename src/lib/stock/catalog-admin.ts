import 'server-only'

import { z } from 'zod'
import { ApiError, BadRequest, NotFound } from '@/lib/http/errors'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { norm } from '@/lib/text/fold'
import { cleanText, MAX_NAME } from './search'

// Adding, renaming, moving and removing what employees can report (owner, general manager, developer). Removing hides: old reports
// keep their item, and adding the same name again brings the old entry back with what it learned.

type Service = ReturnType<typeof createServiceRoleClient>
const categoryName = z.string().transform((v) => cleanText(v, 40)).pipe(z.string().min(1))
const itemName = z.string().transform((v) => cleanText(v, MAX_NAME)).pipe(z.string().min(1))
const keywords = z.array(z.string().transform((v) => cleanText(v, 40))).max(12).transform((list) => [...new Set(list.filter(Boolean))])
const popularity = z.number().int().min(0).max(100)

export const catalogAction = z.discriminatedUnion('action', [
  z.object({ action: z.literal('add_category'), name: categoryName, parentId: z.guid().nullable() }),
  z.object({ action: z.literal('rename_category'), id: z.guid(), name: categoryName }),
  z.object({ action: z.literal('move_category'), id: z.guid(), by: z.union([z.literal(-1), z.literal(1)]) }),
  z.object({ action: z.literal('remove_category'), id: z.guid() }),
  z.object({ action: z.literal('add_item'), categoryId: z.guid(), name: itemName }),
  z.object({ action: z.literal('edit_item'), id: z.guid(), name: itemName, categoryId: z.guid(), keywords, popularity }),
  z.object({ action: z.literal('remove_item'), id: z.guid() }),
])
export type CatalogAction = z.infer<typeof catalogAction>

const failed = () => new ApiError(503, 'unavailable', 'השינוי לא נשמר. נסו שוב.')
const taken = (name: string) => new ApiError(409, 'name_taken', `״${name}״ כבר נמצא ברשימה.`)

async function activeCategory(service: Service, id: string): Promise<{ id: string; parent_id: string | null }> {
  const { data, error } = await service.from('stock_categories').select('id, parent_id').eq('id', id).eq('active', true).maybeSingle()
  if (error) throw failed()
  if (!data) throw NotFound('הקטגוריה לא נמצאה')
  return data as { id: string; parent_id: string | null }
}
async function siblings(service: Service, parentId: string | null) {
  const base = service.from('stock_categories').select('id, name, sort_order').eq('active', true)
  const { data, error } = await (parentId ? base.eq('parent_id', parentId) : base.is('parent_id', null)).order('sort_order')
  if (error) throw failed()
  return (data ?? []) as { id: string; name: string; sort_order: number }[]
}

export async function applyCatalogAction(service: Service, staffId: string, a: CatalogAction): Promise<void> {
  const stamp = { updated_at: new Date().toISOString(), updated_by: staffId }
  switch (a.action) {
    case 'add_category': {
      if (a.parentId && (await activeCategory(service, a.parentId)).parent_id) throw BadRequest('אפשר להוסיף תת־קטגוריה רק לקטגוריה ראשית.')
      const list = await siblings(service, a.parentId)
      if (list.some((c) => norm(c.name) === norm(a.name))) throw taken(a.name)
      const { error } = await service.from('stock_categories').insert({ name: a.name, parent_id: a.parentId, sort_order: Math.max(0, ...list.map((c) => c.sort_order)) + 10, updated_by: staffId })
      if (error) throw failed()
      return
    }
    case 'rename_category': {
      const row = await activeCategory(service, a.id)
      if ((await siblings(service, row.parent_id)).some((c) => c.id !== a.id && norm(c.name) === norm(a.name))) throw taken(a.name)
      const { error } = await service.from('stock_categories').update({ name: a.name, ...stamp }).eq('id', a.id)
      if (error) throw failed()
      return
    }
    case 'move_category': {
      const row = await activeCategory(service, a.id)
      const list = await siblings(service, row.parent_id)
      const at = list.findIndex((c) => c.id === a.id)
      const to = at + a.by
      if (to < 0 || to >= list.length) return
      const [moved] = list.splice(at, 1)
      list.splice(to, 0, moved!)
      // rewrite only the numbers that changed
      const writes = await Promise.all(list.map((c, i) => ((i + 1) * 10 === c.sort_order ? null : service.from('stock_categories').update({ sort_order: (i + 1) * 10, ...stamp }).eq('id', c.id))))
      if (writes.some((w) => w?.error)) throw failed()
      return
    }
    case 'remove_category': {
      const { error } = await service.rpc('stock_category_remove', { p_category_id: a.id, p_staff_id: staffId })
      if (error) throw error.code === '22023' ? NotFound('הקטגוריה לא נמצאה') : failed()
      return
    }
    case 'add_item': {
      await activeCategory(service, a.categoryId)
      const same = await service.from('stock_items').select('id, name, active').ilike('name', a.name.replace(/[\\%_]/g, (c) => `\\${c}`)).limit(5)
      if (same.error) throw failed()
      const rows = (same.data ?? []) as { id: string; active: boolean }[]
      if (rows.some((r) => r.active)) throw taken(a.name)
      const { error } = rows[0]
        ? await service.from('stock_items').update({ active: true, name: a.name, category_id: a.categoryId, ...stamp }).eq('id', rows[0].id)
        : await service.from('stock_items').insert({ name: a.name, category_id: a.categoryId, sort_order: 1000, popularity: 30, updated_by: staffId })
      if (error) throw error.code === '23505' ? taken(a.name) : failed()
      return
    }
    case 'edit_item': {
      await activeCategory(service, a.categoryId)
      const { data, error } = await service.from('stock_items').update({ name: a.name, category_id: a.categoryId, keywords: a.keywords, popularity: a.popularity, ...stamp }).eq('id', a.id).eq('active', true).select('id')
      if (error) throw error.code === '23505' ? taken(a.name) : failed()
      if (!data?.length) throw NotFound('הפריט לא נמצא')
      return
    }
    case 'remove_item': {
      const { data, error } = await service.from('stock_items').update({ active: false, ...stamp }).eq('id', a.id).eq('active', true).select('id')
      if (error) throw failed()
      if (!data?.length) throw NotFound('הפריט לא נמצא')
    }
  }
}
