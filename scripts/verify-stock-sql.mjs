// The shortages, staff feedback and third-branch migration (20270101120000) against a real Postgres (PGlite): merging, limits, who may
// report where, the catalog seed, running it twice, and that no browser role reaches any of it.
import { PGlite } from '@electric-sql/pglite'
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const db = new PGlite({ extensions: { pgcrypto } })
let passed = 0
const failed = []
const check = (name, okay) => { if (okay) { passed++; console.log(`  ✓ ${name}`) } else { failed.push(name); console.log(`  ✗ ${name}`) } }
const one = async (sql, params = []) => (await db.query(sql, params)).rows[0]
const fails = async (fn) => { try { await fn(); return false } catch { return true } }
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin;
  create schema auth; create schema storage;
  create table storage.buckets(id text primary key, name text, public boolean, file_size_limit bigint, allowed_mime_types text[]);
  create table storage.objects(id uuid primary key default gen_random_uuid(), bucket_id text);
  alter table storage.objects enable row level security;
  create table auth.users(id uuid primary key default gen_random_uuid(), email text, email_confirmed_at timestamptz, raw_user_meta_data jsonb default '{}'::jsonb, raw_app_meta_data jsonb default '{}'::jsonb);
  create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  create function auth.jwt() returns jsonb language sql stable as $$ select '{"session_id":"10000000-0000-4000-8000-000000000001"}'::jsonb $$;
  create publication supabase_realtime;
  grant usage on schema public, auth to anon, authenticated, service_role;
`)
const dir = fileURLToPath(new URL('../supabase/migrations/', import.meta.url))
const MIGRATION = '20270101120000_stock_shortages_staff_feedback.sql'
for (const file of readdirSync(dir).filter((n) => n.endsWith('.sql')).sort()) await db.exec(readFileSync(dir + file, 'utf8'))
check('all migrations apply in order', true)

// ── the third branch
const branches = (await db.query(`select id, slug, name, public_listed, kind from public.branches order by created_at, slug`)).rows
const talmei = branches.find((b) => b.slug === 'talmei-elazar')
const maor = branches.find((b) => b.slug === 'maor')
const gh = branches.find((b) => b.slug === 'givat-haviva')
check('Talmei Elazar exists with its Hebrew and English names', talmei?.name?.he === 'תלמי אלעזר' && talmei?.name?.en === 'Talmei Elazar' && talmei.kind === 'permanent')
check('customers do not see it yet, and still see the other two', talmei?.public_listed === false && maor.public_listed === true && gh.public_listed === true)
check('it has its own (empty) menu', (await one(`select count(*)::int n from public.menus where branch_id=$1`, [talmei.id])).n === 1)
check('all three checklists are off there', (await one(`select count(*)::int n from public.checklist_branch_settings where branch_id=$1 and enabled=false`, [talmei.id])).n === 3)
const features = await one(`select value, is_public from public.app_settings where key='staff_features'`)
check('schedule and checklists start switched off for employees', features.value.schedule === false && features.value.checklists === false && features.is_public === true)

// ── the catalog
const tree = (await db.query(`select i.name item, c.name sub, p.name top from public.stock_items i join public.stock_categories c on c.id=i.category_id left join public.stock_categories p on p.id=c.parent_id`)).rows
check('every item sits in a sub-category of a category', tree.length === 52 && tree.every((r) => r.top && r.sub))
for (const name of ['חלב', 'חלב שקדים', 'חלב סויה', 'חלב שיבולת שועל', 'סודה', 'מים', 'מיץ ענבים', 'פיוז טי', 'מים בטעמים', 'ספרייט', 'קוקה קולה', 'פאנטה', 'מאפים', 'עוגיות', 'אייסים', 'טוסטים', 'כריכים', 'פרעצלים', 'שייקים', 'קרח לשתייה', 'פולי קפה', 'קפה נטול קפאין', 'פיצות', 'אבקה לשוקו', 'כוסות חד״פ קטנות', 'כוסות חד״פ גדולות', 'מכסים קטנים', 'מכסים גדולים', 'כוסות לאייסים', 'מכסים לאייסים', 'אריזות לפיצה', 'אריזות למאפים', 'כפפות', 'בוחשנים', 'סוכר חום', 'סוכר לבן', 'סוכרזית', 'תבלין לפיצה', 'קקאו', 'קינמון', 'נס קפה', 'שמן זית', 'סילאן', 'שקיות זבל', 'נייר לניגוב ידיים', 'רסס נגב', 'מטליות', 'קשים', 'נייר לקופה', 'כדורי שוקולד', 'סלטים']) {
  if (!tree.some((r) => r.item === name)) check(`the owner's list has "${name}"`, false)
}
check("the owner's whole list is there", true)

// ── people
const person = async (first, branchId, extra = {}) => (await one(`insert into public.staff(first_name,last_name,branch_id,role,badge) values($1,'Fixture',$2,coalesce($3,'staff'),$4) returning id`, [first, branchId, extra.role ?? null, extra.badge ?? null])).id
const roaming = await person('Roam', null)
const scoped = await person('Scoped', maor.id)
const owner = await person('Owner', maor.id, { role: 'owner', badge: 'owner' })
const gone = await person('Gone', null)
await db.query(`update public.staff set active=false where id=$1`, [gone])
const item = async (name) => (await one(`select id from public.stock_items where name=$1`, [name])).id
const milk = await item('חלב')
const straws = await item('קשים')
const submit = async (branchId, staffId, items) => (await one(`select public.stock_report_submit($1,$2,$3::jsonb) r`, [branchId, staffId, JSON.stringify(items)])).r

// ── reporting
const first = await submit(maor.id, scoped, [{ item_id: milk, level: 'low' }, { item_id: straws }])
check('two items in one submission', first.length === 2 && first.every((r) => r.is_new && r.status === 'open' && r.times === 1))
const again = await submit(maor.id, scoped, [{ item_id: milk, level: 'low' }])
check('the same person again within ten minutes changes nothing (double tap)', again[0].is_new === false && again[0].times === 1)
const second = await submit(maor.id, roaming, [{ item_id: milk, level: 'out', note: 'נשאר חצי קרטון' }])
check('another employee raises the same report instead of duplicating it', second[0].id === first[0].id && second[0].times === 2 && second[0].level === 'out')
const soft = await submit(maor.id, scoped, [{ item_id: milk, level: 'low' }])
check('"running low" never downgrades "ran out"', soft[0].level === 'out')
check('the same item at another branch is its own report', (await submit(talmei.id, roaming, [{ item_id: milk }]))[0].id !== first[0].id)
const row = await one(`select * from public.stock_reports where id=$1`, [first[0].id])
check('the report keeps who reported, the category and the note', row.reported_by_name === 'Scoped Fixture' && row.category_name === 'חלב רגיל' && row.note === 'נשאר חצי קרטון')
check('only new reports teach the search what is popular', (await one(`select report_count c from public.stock_items where id=$1`, [milk])).c === 2)

const typed = await submit(maor.id, scoped, [{ name: '  מסננים   לקפה ' }])
check('something that is not in the catalog can be typed', typed[0].name === 'מסננים לקפה' && typed[0].is_new)
check('typing it again raises it', (await submit(maor.id, roaming, [{ name: 'מסננים לקפה' }]))[0].id === typed[0].id)
const typedCatalog = await submit(maor.id, owner, [{ name: 'חלב' }])
check('typing a catalog name reports the catalog item', typedCatalog[0].id === first[0].id)

// ── ordered, arrived, missing again
await db.query(`update public.stock_reports set status='ordered', ordered_at=now() where id=$1`, [first[0].id])
check('reporting an ordered item keeps it ordered', (await submit(maor.id, owner, [{ item_id: milk }]))[0].status === 'ordered')
await db.query(`update public.stock_reports set status='resolved', closed_at=now() where id=$1`, [first[0].id])
const fresh = await submit(maor.id, scoped, [{ item_id: milk }])
check('once it arrived, running out again opens a new report', fresh[0].is_new && fresh[0].id !== first[0].id)

// ── refusals
check('a branch-scoped employee cannot report for another branch', await fails(() => submit(talmei.id, scoped, [{ item_id: milk }])))
check('an owner can report anywhere', (await submit(talmei.id, owner, [{ item_id: straws }]))[0].is_new)
check('a deactivated employee cannot report', await fails(() => submit(maor.id, gone, [{ item_id: milk }])))
check('an empty submission is refused', await fails(() => submit(maor.id, scoped, [])))
check('more than 40 lines are refused', await fails(() => submit(maor.id, scoped, Array.from({ length: 41 }, () => ({ item_id: milk })))))
check('an unknown level is refused', await fails(() => submit(maor.id, scoped, [{ item_id: milk, level: 'gone' }])))
check('an unknown branch is refused', await fails(() => submit('00000000-0000-4000-8000-000000000000', owner, [{ item_id: milk }])))
const before = (await one(`select count(*)::int n from public.stock_reports`)).n
check('one bad line refuses the whole submission', await fails(() => submit(maor.id, scoped, [{ item_id: await0(), level: 'out' }, { item_id: milk, level: 'x' }])) && (await one(`select count(*)::int n from public.stock_reports`)).n === before)
function await0() { return straws }

// ── the catalog is editable, and history survives it
const cans = (await one(`select id from public.stock_categories where name='שתייה קרה'`)).id
const removed = (await one(`select public.stock_category_remove($1,$2) n`, [cans, owner])).n
check('removing a category removes its sub-categories and items together', removed === 9 && (await one(`select count(*)::int n from public.stock_categories where parent_id=$1 and active`, [cans])).n === 0)
await db.query(`update public.stock_items set active=false where id=$1`, [straws])
check('a removed item can no longer be reported', await fails(() => submit(maor.id, scoped, [{ item_id: straws }])))
check('its old reports stay', (await one(`select count(*)::int n from public.stock_reports where item_id=$1`, [straws])).n === 2)
check('the same active name cannot be added twice', await fails(() => db.query(`insert into public.stock_items(category_id,name) select category_id,' חלב ' from public.stock_items where id=$1`, [milk])))

// ── kinds of an item (20270102120000): "עוגיות שוקולד" under "עוגיות"
const cookies = await one(`select id, category_id from public.stock_items where name='עוגיות'`)
const kind = async (name, parent = cookies.id) => (await one(`insert into public.stock_items(category_id,parent_item_id,name) values($1,$2,$3) returning id`, [cookies.category_id, parent, name])).id
check('no item is a kind before the owner adds one', (await one(`select count(*)::int n from public.stock_items where parent_item_id is not null`)).n === 0)
const choc = await kind('עוגיות שוקולד'), butter = await kind('עוגיות חמאה')
const two = await submit(maor.id, scoped, [{ item_id: choc }, { item_id: butter, level: 'low' }])
check('two kinds are two reports, each with its full name', two.every((r) => r.is_new) && two.map((r) => r.name).join() === 'עוגיות שוקולד,עוגיות חמאה')
check('"all the cookies" is a report of its own', (await submit(maor.id, scoped, [{ item_id: cookies.id }]))[0].is_new)
check('an item cannot be a kind of itself', await fails(() => db.query(`update public.stock_items set parent_item_id=id where id=$1`, [cookies.id])))
await one(`select public.stock_category_remove($1,$2) n`, [cookies.category_id, owner])
check('removing the group removes the kinds with their item, in the same moment', (await one(`select count(*)::int n from public.stock_items where (id=$1 or parent_item_id=$1) and not active`, [cookies.id])).n === 3 && (await one(`select count(distinct updated_at)::int n from public.stock_items where id=$1 or parent_item_id=$1`, [cookies.id])).n === 1)

// ── feedback
await db.query(`insert into public.staff_feedback(staff_id,staff_name,kind,message) values($1,'x','request','אפשר סינר חדש?')`, [scoped])
check('a request is stored as new', (await one(`select status s from public.staff_feedback limit 1`)).s === 'new')
check('an unknown kind is refused', await fails(() => db.query(`insert into public.staff_feedback(kind,message) values('spam','abc')`)))

// ── running it again changes nothing
const snapshot = async () => JSON.stringify([(await one(`select count(*)::int n from public.stock_items where active`)).n, (await one(`select count(*)::int n from public.stock_categories where active`)).n, (await one(`select count(*)::int n from public.branches`)).n])
await db.query(`update public.app_settings set value='{"schedule": true, "checklists": false}' where key='staff_features'`)
await db.query(`update public.branches set public_listed=true where slug='talmei-elazar'`)
const was = await snapshot()
for (const file of [MIGRATION, '20270102120000_stock_item_kinds.sql']) await db.exec(readFileSync(dir + file, 'utf8'))
check('running the migration twice adds nothing and brings nothing back', (await snapshot()) === was)
check("the owner's own choices survive a second run", (await one(`select value from public.app_settings where key='staff_features'`)).value.schedule === true && (await one(`select public_listed p from public.branches where slug='talmei-elazar'`)).p === true)

// ── access
for (const role of ['anon', 'authenticated']) {
  for (const table of ['stock_categories', 'stock_items', 'stock_reports', 'staff_feedback']) {
    const denied = await fails(async () => { await db.exec(`set role ${role}`); try { await db.query(`select * from public.${table} limit 1`) } finally { await db.exec('reset role') } })
    if (!denied) check(`${role} cannot read ${table}`, false)
  }
  const call = await fails(async () => { await db.exec(`set role ${role}`); try { await submit(maor.id, owner, [{ item_id: milk }]) } finally { await db.exec('reset role') } })
  check(`${role} reaches neither the tables nor the submit function`, call)
}
const overloaded = (await db.query(`select proname from pg_proc p where pronamespace='public'::regnamespace and prokind='f' and not exists (select 1 from pg_depend d where d.objid=p.oid and d.deptype='e') group by proname having count(*)>1`)).rows
check('no function has two signatures', overloaded.length === 0)

console.log(`\n${passed} passed, ${failed.length} failed`)
process.exit(failed.length ? 1 : 0)
