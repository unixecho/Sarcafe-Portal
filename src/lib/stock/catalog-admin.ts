import 'server-only'

import { z } from 'zod'
import { ApiError, BadRequest, NotFound } from '@/lib/http/errors'
import { createServiceRoleClient } from '@/lib/supabase/server'
import { norm } from '@/lib/text/fold'
import { cleanText, kindName, MAX_NAME } from './search'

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
  z.object({ action: z.literal('add_kind'), itemId: z.guid(), name: itemName }),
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

type ItemRow = { id: string; name: string; category_id: string; parent_item_id: string | null; active: boolean; updated_at: string }
const ITEM = 'id, name, category_id, parent_item_id, active, updated_at'
async function activeItem(service: Service, id: string): Promise<ItemRow> {
  const { data, error } = await service.from('stock_items').select(ITEM).eq('id', id).eq('active', true).maybeSingle()
  if (error) throw failed()
  if (!data) throw NotFound('הפריט לא נמצא')
  return data as ItemRow
}
/** Every row with this name, the removed ones included. */
async function named(service: Service, name: string): Promise<ItemRow[]> {
  const { data, error } = await service.from('stock_items').select(ITEM).ilike('name', name.replace(/[\\%_]/g, (c) => `\\${c}`)).limit(5)
  if (error) throw failed()
  return (data ?? []) as ItemRow[]
}
async function activeKinds(service: Service, itemId: string): Promise<{ id: string; name: string }[]> {
  const { data, error } = await service.from('stock_items').select('id, name').eq('parent_item_id', itemId).eq('active', true).limit(200)
  if (error) throw failed()
  return (data ?? []) as { id: string; name: string }[]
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
      const rows = await named(service, a.name)
      if (rows.some((r) => r.active)) throw taken(a.name)
      const old = rows[0]
      const { error } = old
        ? await service.from('stock_items').update({ active: true, name: a.name, category_id: a.categoryId, parent_item_id: null, ...stamp }).eq('id', old.id)
        : await service.from('stock_items').insert({ name: a.name, category_id: a.categoryId, sort_order: 1000, popularity: 30, updated_by: staffId })
      if (error) throw error.code === '23505' ? taken(a.name) : failed()
      // the kinds that were removed together with it (the same write, so the same time) come back with it; one removed earlier does not
      if (old) {
        const kinds = await service.from('stock_items').update({ active: true, category_id: a.categoryId, ...stamp }).eq('parent_item_id', old.id).eq('active', false).eq('updated_at', old.updated_at)
        if (kinds.error) throw failed()
      }
      return
    }
    case 'add_kind': {
      const item = await activeItem(service, a.itemId)
      if (item.parent_item_id) throw BadRequest('אפשר להוסיף סוגים רק לפריט עצמו.')
      const name = kindName(item.name, a.name)
      if (name.length > MAX_NAME) throw BadRequest('השם ארוך מדי. נסו שם קצר יותר.')
      const rows = await named(service, name)
      const live = rows.find((r) => r.active)
      // already on the list as an item of its own: it moves under this one. Already a kind, or an item with kinds: it stays where it is.
      if (live && (live.id === item.id || live.parent_item_id || (await activeKinds(service, live.id)).length)) throw taken(name)
      const row = live ?? rows[0]
      const place = { name, category_id: item.category_id, parent_item_id: item.id }
      const { error } = row
        ? await service.from('stock_items').update({ active: true, ...place, ...stamp }).eq('id', row.id)
        : await service.from('stock_items').insert({ ...place, sort_order: 1000, popularity: 10, updated_by: staffId })
      if (error) throw error.code === '23505' ? taken(name) : failed()
      return
    }
    case 'edit_item': {
      const item = await activeItem(service, a.id)
      const categoryId = item.parent_item_id ? item.category_id : a.categoryId // a kind stays with its item
      await activeCategory(service, categoryId)
      // Renamed: "עוגיות שוקולד" follows "עוגיות". The kinds go first, so a try that stopped half way is finished by saving again.
      if (!item.parent_item_id && item.name !== a.name) {
        const follow = (await activeKinds(service, item.id)).filter((k) => k.name.startsWith(`${item.name} `)).map((k) => ({ id: k.id, name: a.name + k.name.slice(item.name.length) }))
        if (follow.some((k) => k.name.length > MAX_NAME)) throw BadRequest('השם ארוך מדי יחד עם שמות הסוגים. נסו שם קצר יותר.')
        const writes = await Promise.all(follow.map((k) => service.from('stock_items').update({ name: k.name, ...stamp }).eq('id', k.id)))
        const bad = writes.findIndex((w) => w.error)
        if (bad >= 0) throw writes[bad]!.error!.code === '23505' ? taken(follow[bad]!.name) : failed()
      }
      const { data, error } = await service.from('stock_items').update({ name: a.name, category_id: categoryId, keywords: a.keywords, popularity: a.popularity, ...stamp }).eq('id', a.id).eq('active', true).select('id')
      if (error) throw error.code === '23505' ? taken(a.name) : failed()
      if (!data?.length) throw NotFound('הפריט לא נמצא')
      if (categoryId !== item.category_id) {
        const moved = await service.from('stock_items').update({ category_id: categoryId, ...stamp }).eq('parent_item_id', item.id).eq('active', true)
        if (moved.error) throw failed()
      }
      return
    }
    case 'remove_item': {
      // with its kinds, in one write
      const { data, error } = await service.from('stock_items').update({ active: false, ...stamp }).or(`id.eq.${a.id},parent_item_id.eq.${a.id}`).eq('active', true).select('id')
      if (error) throw failed()
      if (!data?.some((r) => r.id === a.id)) throw NotFound('הפריט לא נמצא')
    }
  }
}
