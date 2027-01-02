-- 20270102120000_stock_item_kinds
--
-- Kinds of an item (owner, 2027-01-02: "add items to subcategories like cookies so we can specify which cookies are on shortage").
-- A kind is an item of its own, under another item: "עוגיות שוקולד צ׳יפס" under "עוגיות". It keeps its full name, so reports, alerts,
-- the order list and stock_report_submit need no change. One level only (the server refuses a kind of a kind), and a kind is always in
-- its item's category.
--
-- Additive and idempotent: one nullable column and its index. Existing items stay as they are. Table grants and RLS are unchanged.
alter table public.stock_items add column if not exists parent_item_id uuid references public.stock_items(id) on delete cascade;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'stock_items_not_own_kind' and conrelid = 'public.stock_items'::regclass) then
    alter table public.stock_items add constraint stock_items_not_own_kind check (parent_item_id is null or parent_item_id <> id);
  end if;
end $$;
create index if not exists stock_items_parent_item_idx on public.stock_items (parent_item_id) where parent_item_id is not null;
