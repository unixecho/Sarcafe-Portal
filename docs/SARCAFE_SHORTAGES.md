# Shortages (חוסרים), the team's messages and the owner's switches (2027-01-01)

The staff app is now built around one job: saying what ran out. Owner's request, 2027-01-01.

## What each person can do
| | Employee | General manager | Owner | Developer |
|---|---|---|---|---|
| Report a shortage | own branch | own branch | every branch (picks it) | own branch, or every branch if tied to none |
| Follow shortages, mark הוזמן / הגיע | no | own branch | every branch | every branch |
| Change the item list | no | yes (one list for all branches) | yes | yes |
| Write a request / feedback / problem | yes | yes | yes | yes |
| Read what the team wrote | own only | own only | yes | yes |
| Turn the schedule / checklists on or off | no | no | yes | no (sees the page) |

Rules in code: `src/lib/stock/access.ts`, `src/lib/stock/guard.ts`, `src/lib/features/rules.ts`. The same rules are checked in the database function.

## Screens
- `/staff/shortages` report, for people who are not good with phones: picture tiles, the six most common items first, then every category at once (nothing scrolls sideways) and "משהו אחר". A category opens in place to all its items, grouped; the phone's own back closes it (`useOpenCategory` in `components/stock/tiles.tsx`). Typing searches. A tap or Enter adds to the list; "נגמר" or "עומד להיגמר" and a note are optional; one button sends, and it names the branch.
- **First-time guide** (`components/stock/ShortageGuide.tsx`, steps in `src/lib/stock/guide.ts`): opens by itself once per person per phone (remembered in the browser only), three steps, or four for someone who chooses a branch; "איך מדווחים?" opens it again. It waits for the opening screen and for any other sheet.
- `/owner/shortages` what is missing now in every branch, an order list to copy, and the history with what runs out most.
- `/owner/shortages/catalog` the same tiles the employees see. One big "הוספת פריט חדש": type a name, the place is suggested (`guessPlace`), a name that exists is pointed out. Tap an item to rename, move or remove it; a removal can be undone for 12 seconds (adding the name again brings the row back). Removing a category asks first and says how many items go with it. Search words and how common an item is are folded under "אפשרויות נוספות". A sub-category is called "קבוצה" on screen.
- **Kinds of an item (owner, 2027-01-02)**: "עוגיות" can have kinds (שוקולד, חמאה…). The owner, manager or developer opens the item in the list and types them one after the other under "סוגים של עוגיות"; each opens for a rename or removal. An employee who taps "עוגיות" (or picks it in the search) gets "מה בדיוק נגמר?": one or more kinds, or "הכול נגמר" (also for "I don't know which"). Reports, alerts and the order list say the full name, "עוגיות שוקולד". A kind shows its item's photo. Renaming, moving, removing or bringing back the item takes its kinds along; an item that was already on the list under the same full name moves in as a kind.
- **Going back from a category** is instant: the categories stay on the page, hidden (`useOpenCategory`, the `hidden` block), and a browser "back" that stays on the same page never starts the page slide (`PageTransitions.tsx`).
- **Pictures** (`src/lib/stock/picture.ts`, pure): chosen from the name, then the search words, then the category. Nobody picks or uploads one, and nothing is stored in the database. They are real photos (owner, 2027-01-01) in `public/stock/*.webp`, 320 px square, all public domain or CC0; `public/stock/SOURCES.md` says where each came from. To change one, replace the file and its line in `SOURCES.md`; to add one, also a line in `RULES` (the first that fits wins). The emoji in `RULES` shows only when a photo cannot load.
- `/staff/feedback`, `/owner/staff-feedback`, `/staff/settings`, `/owner/app` (the two switches).

**A branch customers do not see yet** (`public_listed = false`): the owner's home shows a flag, whichever branch is chosen, until the branch is listed: first "prepare a menu" (opens the editor on that branch), and once a menu with items is published, "show it to customers" (`readHiddenBranches` in `src/lib/owner/signals.ts`).

## Search (`src/lib/stock/search.ts`, pure)
Typing "ח" suggests חלב first. Order = how well the text matches + `popularity` (0–100, set in the list) + how often the item was reported in the last 60 days. Spelling is folded (final letters, geresh, niqqud), English words work through `keywords`. Something not in the list can be sent as free text.

## Data (migration `20270101120000_stock_shortages_staff_feedback.sql`)
- `stock_categories`, `stock_items` (removed = hidden, never deleted, so old reports keep their name), `stock_reports`, `staff_feedback`. RLS on, no browser access; the server uses the service role.
- `stock_report_submit`: one open row per item and branch. A second report raises the count and can raise "עומד להיגמר" to "נגמר".
- `stock_items.parent_item_id` (migration `20270102120000_stock_item_kinds.sql`): this item is a kind of that one; one level, same category, full name stored. The functions did not change.
- `stock_category_remove`: hides a category with what is under it.
- The migration also adds the branch **תלמי אלעזר** (`talmei-elazar`) with `branches.public_listed = false`: the team uses it, customers do not see it until the owner turns on "הסניף מוצג ללקוחות" in the branch's details.
- `app_settings.staff_features = {"schedule": false, "checklists": false}`.

**The migrations go first, then the code.** Without the tables, or without `parent_item_id`, these screens answer 503.

## Alerts
`stock.report` → the owners, the developer and that branch's general manager, on **every** report (owner, 2027-01-01), also when they sent it themselves and when the item was already waiting ("חלב (שוב)"). Only the same person repeating the same item within ten minutes is silent. A phone alert needs notifications allowed on that person's phone; the bell always has it. `stock.resolved` → whoever reported it. `staff.feedback` → the owners and the developer. `feedback.handled` → the writer. While a part is off, its own alerts are not sent or shown.

## The switches
Off hides the part from everyone's menus, home, search, tour and alerts, and closes its employee pages and APIs. Nothing is deleted. Owners and the developer can still open and prepare it from `/owner/app`. A missing or broken setting counts as off.

## Tests
`npm run verify:stock-sql` (the real migration in PGlite), QA unit `feature-rules`, `stock-search`, `stock-kinds`, `stock-pictures`, `stock-access`; QA features `stock-*`, `feedback-flow`, `switches`, `branch-listed`; QA ui `shortage-report`, `shortage-tiles`, `category-back`, `shortage-kinds`, `shortage-guide`, `catalog-simple`, `shortage-track`, `new-screens`, `quiet-app`, `three-branches`.
