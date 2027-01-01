-- 20270101120000_stock_shortages_staff_feedback
--
-- The employee app's revamp (owner, 2027-01-01, docs/SARCAFE_SHORTAGES.md):
--
--   1. stock_categories / stock_items: the catalog employees report from (category -> sub-category -> item). The owner, the general
--      manager and the developer add and remove entries; removing hides (active = false), so old reports keep their item.
--   2. stock_reports: "this ran out at this branch". One OPEN row per item per branch: a second employee reporting the same item
--      raises the same row's counter instead of making a duplicate. open -> ordered -> resolved (or cancelled by the reporter).
--   3. staff_feedback: an employee's request / feedback / problem, read by the owners and the developer only.
--   4. branches.public_listed: a branch can exist for the staff before customers see it on the portal.
--   5. The third branch, Talmei Elazar, hidden from customers until its menu is ready, with the checklists off.
--   6. app_settings.staff_features: which parts of the staff app employees see. Schedule and checklists start OFF.
--
-- Additive and idempotent. Nothing here is reachable from a browser role: RLS on, grants revoked, service role only
-- (staff_features is a public setting row: two booleans, no data).

-- -- 1. catalog --------------------------------------------------------------------------------------------------------
create table if not exists public.stock_categories (
  id          uuid primary key default gen_random_uuid(),
  parent_id   uuid references public.stock_categories(id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 40),
  sort_order  integer not null default 0,
  active      boolean not null default true,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  updated_by  uuid references public.staff(id) on delete set null,
  check (parent_id is null or parent_id <> id)
);
create index if not exists stock_categories_parent_idx on public.stock_categories (parent_id, sort_order);

create table if not exists public.stock_items (
  id            uuid primary key default gen_random_uuid(),
  category_id   uuid not null references public.stock_categories(id) on delete cascade,
  name          text not null check (char_length(btrim(name)) between 1 and 60),
  -- other words people type for it ("קולה" for "קוקה קולה"), searched but never shown
  keywords      text[] not null default '{}' check (coalesce(array_length(keywords, 1), 0) <= 12),
  sort_order    integer not null default 0,
  -- how likely it is to be what someone means before there is any history (0-100); report_count is what the branches taught it
  popularity    integer not null default 10 check (popularity between 0 and 100),
  report_count  integer not null default 0 check (report_count >= 0),
  active        boolean not null default true,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  updated_by    uuid references public.staff(id) on delete set null
);
create index if not exists stock_items_category_idx on public.stock_items (category_id, sort_order);
-- The same item cannot be in the catalog twice (a removed one may be brought back).
create unique index if not exists stock_items_active_name_key on public.stock_items (lower(btrim(name))) where active;

-- -- 2. reports --------------------------------------------------------------------------------------------------------
create table if not exists public.stock_reports (
  id                uuid primary key default gen_random_uuid(),
  branch_id         uuid not null references public.branches(id) on delete cascade,
  item_id           uuid references public.stock_items(id) on delete set null,
  -- snapshots: a report still reads right after the item is renamed or removed; item_id null = typed by hand
  item_name         text not null check (char_length(btrim(item_name)) between 1 and 60),
  category_name     text,
  level             text not null default 'out' check (level in ('out', 'low')),
  note              text check (note is null or char_length(note) <= 200),
  status            text not null default 'open' check (status in ('open', 'ordered', 'resolved', 'cancelled')),
  reported_by       uuid references public.staff(id) on delete set null,
  reported_by_name  text,
  last_reported_by  uuid references public.staff(id) on delete set null,
  last_reported_by_name text,
  times_reported    integer not null default 1 check (times_reported >= 1),
  created_at        timestamptz not null default now(),
  last_reported_at  timestamptz not null default now(),
  ordered_at        timestamptz,
  ordered_by        uuid references public.staff(id) on delete set null,
  closed_at         timestamptz,
  closed_by         uuid references public.staff(id) on delete set null
);
create unique index if not exists stock_reports_open_item_key on public.stock_reports (branch_id, item_id) where status in ('open', 'ordered') and item_id is not null;
create unique index if not exists stock_reports_open_text_key on public.stock_reports (branch_id, lower(btrim(item_name))) where status in ('open', 'ordered') and item_id is null;
create index if not exists stock_reports_branch_idx on public.stock_reports (branch_id, status, last_reported_at desc);
create index if not exists stock_reports_recent_idx on public.stock_reports (created_at desc);

-- -- 3. staff feedback ------------------------------------------------------------------------------------------------
create table if not exists public.staff_feedback (
  id           uuid primary key default gen_random_uuid(),
  staff_id     uuid references public.staff(id) on delete set null,
  staff_name   text,
  branch_id    uuid references public.branches(id) on delete set null,
  kind         text not null check (kind in ('request', 'feedback', 'problem')),
  message      text not null check (char_length(btrim(message)) between 2 and 1000),
  status       text not null default 'new' check (status in ('new', 'seen', 'done')),
  created_at   timestamptz not null default now(),
  handled_at   timestamptz,
  handled_by   uuid references public.staff(id) on delete set null
);
create index if not exists staff_feedback_recent_idx on public.staff_feedback (created_at desc);
create index if not exists staff_feedback_staff_idx on public.staff_feedback (staff_id, created_at desc);

alter table public.stock_categories enable row level security;
alter table public.stock_items enable row level security;
alter table public.stock_reports enable row level security;
alter table public.staff_feedback enable row level security;
revoke all on public.stock_categories, public.stock_items, public.stock_reports, public.staff_feedback from public, anon, authenticated;
grant all on public.stock_categories, public.stock_items, public.stock_reports, public.staff_feedback to service_role;

-- One submission from one employee at one branch, all or nothing. p_items: [{"item_id": uuid|null, "name": text, "level": "out"|"low",
-- "note": text}], at most 40. An item that is already open there is raised, not duplicated: the newest level wins towards 'out', and
-- the counter goes up (not when the same person sends it again within ten minutes: a double tap or a retry after a lost answer).
-- Returns one entry per line: {"id", "name", "level", "status", "is_new", "times"}.
create or replace function public.stock_report_submit(p_branch_id uuid, p_staff_id uuid, p_items jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_line      jsonb;
  v_item      uuid;
  v_name      text;
  v_category  text;
  v_level     text;
  v_note      text;
  v_reporter  text;
  v_row       public.stock_reports%rowtype;
  v_new       boolean;
  v_out       jsonb := '[]'::jsonb;
begin
  if p_branch_id is null or p_staff_id is null or p_items is null or jsonb_typeof(p_items) <> 'array'
     or jsonb_array_length(p_items) < 1 or jsonb_array_length(p_items) > 40 then
    raise exception 'invalid stock report' using errcode = '22023';
  end if;
  select coalesce(nullif(btrim(s.display_name), ''), nullif(btrim(concat_ws(' ', s.first_name, s.last_name)), ''), 'עובד/ת')
    into v_reporter
    from public.staff s
   where s.id = p_staff_id and s.active and (s.branch_id is null or s.branch_id = p_branch_id or s.role = 'owner' or s.badge = 'owner');
  if v_reporter is null then
    raise exception 'staff cannot report here' using errcode = '42501';
  end if;
  if not exists (select 1 from public.branches b where b.id = p_branch_id and b.active) then
    raise exception 'unknown branch' using errcode = '22023';
  end if;

  for v_line in select value from jsonb_array_elements(p_items) loop
    v_item := nullif(v_line ->> 'item_id', '')::uuid;
    v_level := coalesce(nullif(v_line ->> 'level', ''), 'out');
    v_note := nullif(left(btrim(coalesce(v_line ->> 'note', '')), 200), '');
    v_category := null;
    if v_level not in ('out', 'low') then
      raise exception 'invalid level' using errcode = '22023';
    end if;
    if v_item is not null then
      select i.name, c.name into v_name, v_category
        from public.stock_items i join public.stock_categories c on c.id = i.category_id
       where i.id = v_item and i.active;
      if v_name is null then
        raise exception 'unknown item' using errcode = '22023';
      end if;
    else
      v_name := left(btrim(regexp_replace(coalesce(v_line ->> 'name', ''), '\s+', ' ', 'g')), 60);
      if v_name = '' then
        raise exception 'item without a name' using errcode = '22023';
      end if;
      -- typed by hand, but it is in the catalog: report the catalog's item
      select i.id, i.name, c.name into v_item, v_name, v_category
        from public.stock_items i join public.stock_categories c on c.id = i.category_id
       where i.active and lower(btrim(i.name)) = lower(v_name);
      if v_item is null then
        v_name := left(btrim(regexp_replace(coalesce(v_line ->> 'name', ''), '\s+', ' ', 'g')), 60);
      end if;
    end if;

    -- Two people reporting the same item at once meet on this lock, so the second raises the first one's row.
    perform pg_advisory_xact_lock(hashtextextended('stock_report:' || p_branch_id::text || ':' || coalesce(v_item::text, lower(v_name)), 0));
    select * into v_row from public.stock_reports r
     where r.branch_id = p_branch_id and r.status in ('open', 'ordered')
       and ((v_item is not null and r.item_id = v_item) or (v_item is null and r.item_id is null and lower(btrim(r.item_name)) = lower(v_name)))
     for update;
    v_new := not found;
    if v_new then
      insert into public.stock_reports (branch_id, item_id, item_name, category_name, level, note, reported_by, reported_by_name, last_reported_by, last_reported_by_name)
      values (p_branch_id, v_item, v_name, v_category, v_level, v_note, p_staff_id, v_reporter, p_staff_id, v_reporter)
      returning * into v_row;
      if v_item is not null then
        update public.stock_items set report_count = report_count + 1 where id = v_item;
      end if;
    else
      update public.stock_reports r
         set level = case when r.level = 'out' or v_level = 'out' then 'out' else 'low' end,
             note = coalesce(v_note, r.note),
             times_reported = r.times_reported + case when r.last_reported_by = p_staff_id and r.last_reported_at > now() - interval '10 minutes' then 0 else 1 end,
             last_reported_at = now(), last_reported_by = p_staff_id, last_reported_by_name = v_reporter
       where r.id = v_row.id
      returning * into v_row;
    end if;
    v_out := v_out || jsonb_build_array(jsonb_build_object('id', v_row.id, 'name', v_row.item_name, 'level', v_row.level, 'status', v_row.status, 'is_new', v_new, 'times', v_row.times_reported));
  end loop;
  return v_out;
end;
$$;
revoke all on function public.stock_report_submit(uuid, uuid, jsonb) from public, anon, authenticated;
grant execute on function public.stock_report_submit(uuid, uuid, jsonb) to service_role;

-- Removing a category removes what is in it (its sub-categories and their items), together or not at all. Returns how many items.
create or replace function public.stock_category_remove(p_category_id uuid, p_staff_id uuid)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_items integer;
begin
  if not exists (select 1 from public.stock_categories where id = p_category_id and active) then
    raise exception 'unknown category' using errcode = '22023';
  end if;
  update public.stock_items set active = false, updated_at = now(), updated_by = p_staff_id
   where active and category_id in (select id from public.stock_categories where id = p_category_id or parent_id = p_category_id);
  get diagnostics v_items = row_count;
  update public.stock_categories set active = false, updated_at = now(), updated_by = p_staff_id
   where active and (id = p_category_id or parent_id = p_category_id);
  return v_items;
end;
$$;
revoke all on function public.stock_category_remove(uuid, uuid) from public, anon, authenticated;
grant execute on function public.stock_category_remove(uuid, uuid) to service_role;

-- -- The catalog the owner dictated (2027-01-01). Ids come from the key, so running this again never adds a second copy and never
--    brings back what was renamed or removed.
insert into public.stock_categories (id, parent_id, name, sort_order)
select md5('sarcafe-stock:cat:' || k)::uuid, case when parent is null then null else md5('sarcafe-stock:cat:' || parent)::uuid end, n, s
from (values
  ('drinks', null, 'שתייה קרה', 10), ('milk', null, 'חלב', 20), ('food', null, 'אוכל ומאפים', 30), ('coffee', null, 'קפה ומשקאות', 40),
  ('packaging', null, 'כוסות ואריזות', 50), ('sugar', null, 'סוכר ותבלינים', 60), ('cleaning', null, 'ניקיון וציוד', 70)
) as t(k, parent, n, s)
on conflict do nothing;

insert into public.stock_categories (id, parent_id, name, sort_order)
select md5('sarcafe-stock:cat:' || k)::uuid, md5('sarcafe-stock:cat:' || parent)::uuid, n, s
from (values
  ('drinks.cans', 'drinks', 'פחיות', 10), ('drinks.water', 'drinks', 'מים וסודה', 20), ('drinks.juice', 'drinks', 'מיצים ותה קר', 30),
  ('milk.regular', 'milk', 'חלב רגיל', 10), ('milk.special', 'milk', 'חלב צמחי', 20),
  ('food.pastry', 'food', 'מאפים ומתוקים', 10), ('food.savory', 'food', 'כריכים, טוסטים ופיצות', 20),
  ('coffee.beans', 'coffee', 'קפה ואבקות', 10), ('coffee.ice', 'coffee', 'אייסים, שייקים וקרח', 20),
  ('packaging.cups', 'packaging', 'כוסות ומכסים', 10), ('packaging.boxes', 'packaging', 'אריזות', 20), ('packaging.serving', 'packaging', 'הגשה', 30),
  ('sugar.sweet', 'sugar', 'סוכר וממתיקים', 10), ('sugar.spice', 'sugar', 'תבלינים ושמן', 20),
  ('cleaning.clean', 'cleaning', 'ניקיון', 10), ('cleaning.till', 'cleaning', 'קופה', 20)
) as t(k, parent, n, s)
on conflict do nothing;

insert into public.stock_items (id, category_id, name, keywords, sort_order, popularity)
select md5('sarcafe-stock:item:' || k)::uuid, md5('sarcafe-stock:cat:' || cat)::uuid, n, kw, s, p
from (values
  ('coke', 'drinks.cans', 'קוקה קולה', array['קולה','פחית','coke','cola'], 10, 70),
  ('sprite', 'drinks.cans', 'ספרייט', array['פחית','sprite'], 20, 55),
  ('fanta', 'drinks.cans', 'פאנטה', array['פנטה','פחית','fanta'], 30, 50),
  ('water', 'drinks.water', 'מים', array['בקבוקי מים','מים מינרליים','water'], 10, 75),
  ('soda', 'drinks.water', 'סודה', array['soda'], 20, 60),
  ('flavoured-water', 'drinks.water', 'מים בטעמים', array['מים בטעם','נביעות','flavoured water'], 30, 45),
  ('grape-juice', 'drinks.juice', 'מיץ ענבים', array['ענבים','תירוש','grape juice'], 10, 45),
  ('grapefruit-juice', 'drinks.juice', 'מיץ אשכוליות טבעי', array['אשכוליות','מיץ טבעי','grapefruit'], 20, 40),
  ('fuze-tea', 'drinks.juice', 'פיוז טי', array['פיוז','תה קר','fuze tea','fuse tea'], 30, 50),
  ('milk', 'milk.regular', 'חלב', array['חלב רגיל','חלב פרה','milk'], 10, 100),
  ('almond-milk', 'milk.special', 'חלב שקדים', array['שקדים','almond'], 10, 80),
  ('soy-milk', 'milk.special', 'חלב סויה', array['סויה','soy'], 20, 78),
  ('oat-milk', 'milk.special', 'חלב שיבולת שועל', array['שיבולת','שיבולת שועל','oat','oatly'], 30, 82),
  ('pastries', 'food.pastry', 'מאפים', array['קרואסון','בורקס','מאפה','pastry'], 10, 80),
  ('cookies', 'food.pastry', 'עוגיות', array['עוגייה','cookies'], 20, 65),
  ('chocolate-balls', 'food.pastry', 'כדורי שוקולד', array['כדור שוקולד','שוקולד'], 30, 50),
  ('sandwiches', 'food.savory', 'כריכים', array['כריך','סנדוויץ','סנדוויצים','sandwich'], 10, 70),
  ('toasts', 'food.savory', 'טוסטים', array['טוסט','toast'], 20, 68),
  ('pretzels', 'food.savory', 'פרעצלים', array['פרעצל','בייגל','pretzel'], 30, 50),
  ('pizzas', 'food.savory', 'פיצות', array['פיצה','pizza'], 40, 62),
  ('salads', 'food.savory', 'סלטים', array['סלט','salad'], 50, 52),
  ('coffee-beans', 'coffee.beans', 'פולי קפה', array['קפה','פולים','אספרסו','beans'], 10, 92),
  ('decaf', 'coffee.beans', 'קפה נטול קפאין', array['נטול','נטול קפאין','decaf'], 20, 60),
  ('instant-coffee', 'coffee.beans', 'נס קפה', array['נס','נסקפה','instant'], 30, 48),
  ('hot-chocolate', 'coffee.beans', 'אבקה לשוקו', array['שוקו','אבקת שוקו','hot chocolate'], 40, 58),
  ('iced', 'coffee.ice', 'אייסים', array['אייס','אייס קפה','ברד','iced coffee'], 10, 64),
  ('shakes', 'coffee.ice', 'שייקים', array['שייק','shake'], 20, 54),
  ('ice', 'coffee.ice', 'קרח לשתייה', array['קרח','קוביות קרח','ice'], 30, 66),
  ('cups-small', 'packaging.cups', 'כוסות חד״פ קטנות', array['כוסות','כוס קטנה','כוסות קטנות','חדפ','cups'], 10, 76),
  ('cups-large', 'packaging.cups', 'כוסות חד״פ גדולות', array['כוסות','כוס גדולה','כוסות גדולות','חדפ','cups'], 20, 74),
  ('lids-small', 'packaging.cups', 'מכסים קטנים', array['מכסה','מכסה קטן','lids'], 30, 64),
  ('lids-large', 'packaging.cups', 'מכסים גדולים', array['מכסה','מכסה גדול','lids'], 40, 62),
  ('ice-cups', 'packaging.cups', 'כוסות לאייסים', array['כוסות אייס','כוס לאייס'], 50, 56),
  ('ice-lids', 'packaging.cups', 'מכסים לאייסים', array['מכסים אייס','מכסה לאייס'], 60, 50),
  ('pizza-boxes', 'packaging.boxes', 'אריזות לפיצה', array['קרטון פיצה','מגש פיצה','אריזה'], 10, 44),
  ('pastry-bags', 'packaging.boxes', 'אריזות למאפים', array['שקיות למאפים','אריזה'], 20, 46),
  ('stirrers', 'packaging.serving', 'בוחשנים', array['בוחשן','מקלות ערבוב','stirrers'], 10, 42),
  ('straws', 'packaging.serving', 'קשים', array['קש','קשיות','straws'], 20, 52),
  ('brown-sugar', 'sugar.sweet', 'סוכר חום', array['סוכר','דמררה','brown sugar'], 10, 54),
  ('white-sugar', 'sugar.sweet', 'סוכר לבן', array['סוכר','sugar'], 20, 60),
  ('sweetener', 'sugar.sweet', 'סוכרזית', array['ממתיק','סוכרלוז','sweetener'], 30, 46),
  ('silan', 'sugar.sweet', 'סילאן', array['דבש תמרים','silan'], 40, 30),
  ('pizza-spice', 'sugar.spice', 'תבלין לפיצה', array['אורגנו','תבלין'], 10, 30),
  ('cocoa', 'sugar.spice', 'קקאו', array['אבקת קקאו','cocoa'], 20, 40),
  ('cinnamon', 'sugar.spice', 'קינמון', array['cinnamon'], 30, 42),
  ('olive-oil', 'sugar.spice', 'שמן זית', array['שמן','olive oil'], 40, 34),
  ('bin-bags', 'cleaning.clean', 'שקיות זבל', array['שקיות אשפה','אשפה','זבל'], 10, 62),
  ('hand-paper', 'cleaning.clean', 'נייר לניגוב ידיים', array['נייר ידיים','מגבות נייר','נייר'], 20, 58),
  ('spray', 'cleaning.clean', 'רסס נגב', array['ספריי','ריסס נגב','חומר ניקוי','מוצרי ניקוי','spray'], 30, 50),
  ('cloths', 'cleaning.clean', 'מטליות', array['מטלית','סמרטוט','סמרטוטים'], 40, 44),
  ('gloves', 'cleaning.clean', 'כפפות', array['כפפה','gloves'], 50, 48),
  ('till-paper', 'cleaning.till', 'נייר לקופה', array['גליל קופה','נייר','קבלות','רול'], 10, 54)
) as t(k, cat, n, kw, s, p)
on conflict do nothing;

-- -- 4. a branch the customers do not see yet -----------------------------------------------------------------------------
alter table public.branches add column if not exists public_listed boolean not null default true;
comment on column public.branches.public_listed is 'false: staff work with the branch, but the customer portal does not list it (its menu is not ready)';

-- -- 5. Talmei Elazar -----------------------------------------------------------------------------------------------------
do $$
begin
  if not exists (select 1 from public.branches where slug = 'talmei-elazar') then
    perform public.create_branch_with_menu('talmei-elazar', '{"he":"תלמי אלעזר","en":"Talmei Elazar","ar":"تلمي إلعازار"}'::jsonb);
    update public.branches set public_listed = false where slug = 'talmei-elazar';
  end if;
end;
$$;
insert into public.checklist_branch_settings (branch_id, kind, enabled)
select b.id, k.kind, false from public.branches b cross join (values ('opening'), ('handover'), ('closing')) as k(kind)
where b.slug = 'talmei-elazar'
on conflict (branch_id, kind) do nothing;

-- -- 6. what employees see ----------------------------------------------------------------------------------------------
insert into public.app_settings (key, value, is_public) values ('staff_features', '{"schedule": false, "checklists": false}'::jsonb, true)
on conflict (key) do nothing;

do $$
begin
  if (select count(*) from public.stock_items) < 50 then raise exception 'verify: the catalog is not seeded'; end if;
  if not exists (select 1 from public.branches where slug = 'talmei-elazar' and active) then raise exception 'verify: Talmei Elazar is missing'; end if;
  if has_function_privilege('anon', 'public.stock_report_submit(uuid, uuid, jsonb)', 'execute')
     or has_function_privilege('authenticated', 'public.stock_report_submit(uuid, uuid, jsonb)', 'execute')
     or has_table_privilege('authenticated', 'public.stock_reports', 'select')
     or has_table_privilege('anon', 'public.staff_feedback', 'select') then
    raise exception 'verify: a browser role can reach the shortages';
  end if;
  if not has_function_privilege('service_role', 'public.stock_report_submit(uuid, uuid, jsonb)', 'execute') then
    raise exception 'verify: the server cannot submit a report';
  end if;
end;
$$;
