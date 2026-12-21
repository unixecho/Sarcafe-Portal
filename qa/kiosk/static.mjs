// Kiosk suite, stage 1 — what can be checked without running anything: the tablet page's scripts, the bundle the app downloads, and
// the plain-Java parts of the app (compiled and run with javac). The dashboard-side rules of the remote PIN are checked here against
// the app's own Java: a record made by the portal's code (src/lib/kiosk/pin-record.ts) must verify in StaffPin.java.
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'
import { pbkdf2Sync, randomBytes } from 'node:crypto'
import { createStage, assert, skipTest } from '../lib/harness.mjs'
import { run } from '../lib/exec.mjs'

const APP = 'prototypes/sarcafe-kiosk-app'
const JAVA_SRC = `${APP}/src/il/co/sarcafe/kiosk`

function javac() {
  for (const p of [process.env.JAVA_HOME && path.join(process.env.JAVA_HOME, 'bin', 'javac'), '/usr/bin/javac'].filter(Boolean)) if (fs.existsSync(p)) return p
  return null
}

export function kioskStaticStage(root) {
  const stage = createStage('kiosk-static', 'הקיוסק: הקוד של הדף, החבילה והאפליקציה (Java)')

  stage.test('page-scripts', 'כל הסקריפטים של דף הקיוסק תקינים (node --check)', 'static', async () => {
    const dir = path.join(root, APP, 'overrides')
    const files = fs.readdirSync(dir).filter((f) => f.endsWith('.js'))
    assert.ok(files.length >= 15, `only ${files.length} scripts`)
    const bad = []
    for (const f of files) { const r = await run('node', ['--check', path.join(dir, f)], { cwd: root, timeout: 30_000 }); if (r.code !== 0) bad.push(`${f}: ${r.output.split('\n').slice(0, 2).join(' ')}`) }
    assert.deepEqual(bad, [], 'scripts that do not parse:')
  })

  stage.test('bundle', 'חבילת הדף נבנית: כל הקבצים, כל אחד במקום, בלי קובץ ריק', 'static', async () => {
    const out = fs.mkdtempSync(path.join(os.tmpdir(), 'kiosk-bundle-'))
    try {
      const { assemble } = await import(pathToFileURL(path.join(root, 'scripts/assemble-kiosk-bundle.mjs')).href)
      await assemble(out)
      const files = []
      const walk = (d) => { for (const e of fs.readdirSync(d, { withFileTypes: true })) { const p = path.join(d, e.name); if (e.isDirectory()) walk(p); else files.push(p) } }
      walk(out)
      assert.ok(files.some((f) => f.endsWith('index.html')), 'index.html')
      assert.ok(files.length >= 20, `${files.length} files`)
      const empty = files.filter((f) => fs.statSync(f).size === 0).map((f) => path.relative(out, f))
      assert.deepEqual(empty, [], 'empty files in the bundle:')
      const html = fs.readFileSync(files.find((f) => f.endsWith('index.html')), 'utf8')
      for (const name of ['kiosk-device.js', 'kiosk-admin.js', 'kiosk-config.js']) assert.ok(html.includes(name), `index.html loads ${name}`)
    } finally { fs.rmSync(out, { recursive: true, force: true }) }
  })

  stage.test('java-pin', 'האפליקציה (Java): קוד שנקבע בלוח הבקרה נבדק אצל הטאבלט כמו קוד שהוקלד בו, ורשומה פגומה נדחית', 'unit', async () => {
    const compiler = javac()
    if (!compiler) skipTest('no JDK on this machine (javac): GitHub Actions has one')
    const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kiosk-java-'))
    try {
      // the record exactly as the portal makes it (src/lib/kiosk/pin-record.ts pinRecord: PBKDF2-HMAC-SHA1, 15000, 16-byte salt)
      const salt = randomBytes(16)
      const record = `pbkdf2$15000$${salt.toString('hex')}$${pbkdf2Sync('482915', salt, 15000, 32, 'sha1').toString('hex')}`
      const portal = fs.readFileSync(path.join(root, 'src/lib/kiosk/pin-record.ts'), 'utf8')
      assert.ok(/PIN_ITERATIONS = 15000/.test(portal) && /pbkdf2Sync\(pin, salt, iterations, 32, 'sha1'\)/.test(portal) && /randomBytes\(16\)/.test(portal), 'the portal still makes records this way')
      const test = `package il.co.sarcafe.kiosk;
public final class RemotePinTest {
  static int fails = 0;
  static void check(String name, boolean ok) { if (!ok) { fails++; System.out.println("FAIL " + name); } }
  static String rep(String s, int n) { StringBuilder b = new StringBuilder(); for (int i = 0; i < n; i++) b.append(s); return b.toString(); } // Java 8: no String.repeat
  public static void main(String[] a) {
    String record = a[0];
    check("record accepted", PinReset.acceptableRecord(record));
    check("the PIN chosen on the dashboard opens the panel", StaffPin.verify(record, "482915"));
    check("another PIN does not", !StaffPin.verify(record, "482916"));
    check("an empty record is refused", !PinReset.acceptableRecord(""));
    check("plain text is refused", !PinReset.acceptableRecord("482915"));
    check("an old unsalted hash is refused", !PinReset.acceptableRecord(rep("a", 64)));
    check("too few iterations are refused", !PinReset.acceptableRecord("pbkdf2$999$" + rep("a", 32) + "$" + rep("b", 64)));
    check("upper-case hex is refused", !PinReset.acceptableRecord(record.toUpperCase()));
    check("a uuid id is accepted", PinReset.acceptableId("123e4567-e89b-42d3-a456-426614174000"));
    check("a non-uuid id is refused", !PinReset.acceptableId("1; drop table"));
    check("the tablet name defaults to the first tablet", PinReset.deviceOrDefault(null).equals("givat-haviva-1"));
    check("a bad tablet name falls back", PinReset.deviceOrDefault("../x").equals("givat-haviva-1"));
    check("a good tablet name is kept", PinReset.deviceOrDefault("maor-2").equals("maor-2"));
    check("QR install: only our portal", EnrollRules.acceptablePortal("https://sarcafe-portal.vercel.app") && EnrollRules.acceptablePortal("https://sarcafe-portal.vercel.app/"));
    check("QR install: another portal is refused", !EnrollRules.acceptablePortal("https://evil.example") && !EnrollRules.acceptablePortal("http://sarcafe-portal.vercel.app") && !EnrollRules.acceptablePortal("https://sarcafe-portal.vercel.app.evil.example"));
    check("QR install: a 43-character code", EnrollRules.acceptableCode(rep("a", 43)) && !EnrollRules.acceptableCode(rep("a", 42)) && !EnrollRules.acceptableCode(rep("a", 42) + "/"));
    check("QR install: settings of the right shape only", EnrollRules.acceptableChannel("menu:givat-haviva") && !EnrollRules.acceptableChannel("menu givat") && EnrollRules.acceptableKey("qa-kiosk-key-0123") && !EnrollRules.acceptableKey("short") && !EnrollRules.acceptableHttps("http://x"));
    System.out.println(fails == 0 ? "OK" : "FAILED " + fails);
    System.exit(fails == 0 ? 0 : 1);
  }
}`
      const testDir = path.join(work, 'src')
      fs.mkdirSync(testDir, { recursive: true })
      fs.writeFileSync(path.join(testDir, 'RemotePinTest.java'), test)
      const srcs = ['OtaRules.java', 'StaffPin.java', 'PinReset.java', 'EnrollRules.java'].map((f) => path.join(root, JAVA_SRC, f))
      const c = await run(compiler, ['--release', '8', '-Xlint:-options', '-encoding', 'UTF-8', '-d', path.join(work, 'out'), ...srcs, path.join(testDir, 'RemotePinTest.java')], { cwd: root, timeout: 120_000 })
      assert.ok(c.code === 0, `javac: ${c.output.split('\n').filter((l) => /error/.test(l)).slice(0, 4).join(' | ')}`)
      const java = path.join(path.dirname(compiler), 'java')
      const r = await run(fs.existsSync(java) ? java : 'java', ['-cp', path.join(work, 'out'), 'il.co.sarcafe.kiosk.RemotePinTest', record], { cwd: root, timeout: 60_000 })
      assert.ok(r.code === 0 && /OK/.test(r.output), r.output.split('\n').filter((l) => /FAIL/.test(l)).join(' | ') || r.output.slice(-300))
    } finally { fs.rmSync(work, { recursive: true, force: true }) }
  }, { retry: false, timeout: 180_000 })

  stage.test('java-wiring', 'האפליקציה מושכת קוד מרחוק בכל בדיקת עדכונים, שומרת אותו כמו קוד שהוקלד ומאשרת; הדף מבצע פקודות פעם אחת', 'static', async () => {
    const ota = fs.readFileSync(path.join(root, JAVA_SRC, 'OtaUpdater.java'), 'utf8')
    assert.ok(/result\.append\("; "\)\.append\(checkPinReset\(\)\)/.test(ota), 'checked with every update check')
    assert.ok(/\/api\/kiosk\/device\/pin\?device=/.test(ota) && /X-Kiosk-Key/.test(ota), 'fetched with the kiosk key')
    assert.ok(/PinReset\.acceptableId\(id\) \|\| !PinReset\.acceptableRecord\(record\)/.test(ota.replace(/!PinReset\.acceptableId\(id\) \|\| /, 'PinReset.acceptableId(id) || ')) || /acceptableRecord\(record\)/.test(ota), 'the record is checked before it is kept')
    assert.ok(/putString\("pin_v2", record\)\.remove\("pin_hash"\)\.remove\("pin_failures"\)\.remove\("pin_locked_until"\)/.test(ota), 'kept exactly where the PIN dialog reads it, lockout cleared')
    assert.ok(/setRequestMethod\("POST"\)/.test(ota), 'confirmed back to the portal')
    const open = ota.slice(ota.indexOf('private HttpURLConnection open('), ota.indexOf('private HttpURLConnection open(') + 600)
    assert.ok(/setInstanceFollowRedirects\(false\)/.test(open) && /refused address/.test(open), 'only the pinned host, no redirects')
    const page = fs.readFileSync(path.join(root, APP, 'overrides/kiosk-device.js'), 'utf8')
    assert.ok(/localStorage\.setItem\(DONE_KEY, command\.id\)/.test(page) && page.indexOf('localStorage.setItem(DONE_KEY') < page.indexOf("command.kind === 'reload'"), 'the command is marked done before it runs (no reload loop)')
    assert.ok(/body\.commandDone = done/.test(page), 'the next report says it was done')
    const main = fs.readFileSync(path.join(root, JAVA_SRC, 'MainActivity.java'), 'utf8')
    const check = main.slice(main.indexOf('private void checkPin('), main.indexOf('// ---- the control panel'))
    assert.ok(/Wrong PIN/.test(check) && /\.show\(\)/.test(check), 'a wrong PIN says so (it used to close the dialog without a word)')
    const manifest = fs.readFileSync(path.join(root, APP, 'AndroidManifest.xml'), 'utf8')
    assert.ok(/GET_PROVISIONING_MODE/.test(manifest) && /ADMIN_POLICY_COMPLIANCE/.test(manifest) && /PROFILE_PROVISIONING_COMPLETE/.test(manifest), 'the app answers Android\'s QR setup (mode, compliance, complete)')
    assert.ok((manifest.match(/android:permission="android\.permission\.BIND_DEVICE_ADMIN"/g) ?? []).length >= 3, 'only the system can start those steps')
    const enrollJava = fs.readFileSync(path.join(root, JAVA_SRC, 'Enrollment.java'), 'utf8')
    assert.ok(/setInstanceFollowRedirects\(false\)/.test(enrollJava) && /acceptablePortal/.test(enrollJava) && /remove\(CODE\)/.test(enrollJava), 'the install code goes only to our portal, no redirects, and is forgotten once used')
    assert.ok(/Enrollment\.start\(this, configChanged\)/.test(main), 'the kiosk asks for its settings at start')
    assert.ok(/public String setupState\(\)/.test(main) && /Enrollment\.startPairing\(this, configChanged\)/.test(main), 'the app tells the setup screen its state, and pairs when it has no settings')
    assert.ok(/static void startPairing/.test(enrollJava) && /api\/kiosk\/pair\?token=/.test(enrollJava) && /applyConfig\(prefs, state\.getJSONObject\("config"\)\)/.test(enrollJava), 'pairing stores the same settings as a QR install')
    const assembler = fs.readFileSync(path.join(root, 'scripts/assemble-kiosk-bundle.mjs'), 'utf8')
    assert.ok(/'kiosk-setup\.js'/.test(assembler) && /'kiosk-setup\.css'/.test(assembler), 'the setup screen is in the page bundle')
    const receiver = fs.readFileSync(path.join(root, JAVA_SRC, 'KioskConfigReceiver.java'), 'utf8')
    assert.ok(/getStringExtra\("enroll"\)/.test(receiver) && /Enrollment\.saveExtras\(context, intent\.getExtras\(\)\)/.test(receiver), 'the install code also works over adb (a tablet without QR setup)')
    assert.ok(/; PIN set/.test(receiver) && /; PIN NOT set/.test(receiver), 'adb says whether the PIN was set (it used to say "nothing changed" either way)')
    const admin = fs.readFileSync(path.join(root, APP, 'overrides/kiosk-admin.js'), 'utf8')
    assert.ok(/\['menu', 'תפריט'\]/.test(admin) && /portalCall\('menu-edit'/.test(admin), 'the panel has the menu editor tab')
    assert.ok(/\['stock', 'מלאי'\]/.test(admin) && /stockCall = \(method, payload\) => portalCall\('stock'/.test(admin) && /\$\{C\.apiBase\}\/\$\{path\}/.test(admin) && /C\.headers\(\)/.test(admin), 'the panel has the live-stock tab, on the portal with the kiosk key')
  })

  stage.test('menu-sql', 'עורך התפריט — הפונקציה במסד הנתונים (Postgres אמיתי): שם ומחיר לפריט ולסוג, ניקוי מחיר, טיוטה בלבד כשסגור, שם ריק נדחה, נעולה לדפדפנים', 'sql', async () => {
    const { PGlite } = await import(pathToFileURL(path.join(root, 'node_modules/@electric-sql/pglite/dist/index.js')).href) // a file URL: Windows refuses a bare C:\ path
    const db = new PGlite()
    try {
      await db.exec(`create role anon; create role authenticated; create role service_role;
        create table public.menus (id uuid primary key, draft jsonb, published jsonb, updated_at timestamptz);`)
      const sql = fs.readFileSync(path.join(root, 'supabase/migrations/20261106180000_menu_update_entry.sql'), 'utf8')
      await db.exec(sql); await db.exec(sql) // idempotent
      const M = '00000000-0000-4000-8000-000000000001'
      const doc = { categories: [{ id: 'p', items: [{ uid: 'a', he: 'מאפה', price: 12, types: [{ uid: 't', he: 'גבינית', priceDelta: 2 }] }, { uid: 'x', he: 'אחר' }] }] }
      await db.query('insert into menus values ($1, $2, $2, now())', [M, JSON.stringify(doc)])
      const get = async () => (await db.query('select draft, published from menus')).rows[0]
      await db.query("select menu_update_entry($1, 'a', null, '  מאפה רגיל ', '14', true)", [M])
      let r = await get()
      assert.equal(r.published.categories[0].items[0].he, 'מאפה רגיל'); assert.equal(r.published.categories[0].items[0].price, 14)
      await db.query("select menu_update_entry($1, 'a', 't', 'גבינית גדולה', '20/24', true)", [M])
      r = await get()
      assert.equal(r.published.categories[0].items[0].types[0].priceDelta, '20/24')
      await db.query("select menu_update_entry($1, 'a', null, null, '', false)", [M])
      r = await get()
      assert.ok(!('price' in r.draft.categories[0].items[0]) && r.published.categories[0].items[0].price === 14, 'closed: draft only')
      assert.equal(r.draft.categories[0].items[1].he, 'אחר', 'other items untouched')
      let refused = false; try { await db.query("select menu_update_entry($1, 'a', null, '', null, true)", [M]) } catch { refused = true }
      assert.ok(refused, 'an empty name is refused')
      const priv = (await db.query("select has_function_privilege('anon', 'public.menu_update_entry(uuid,text,text,text,text,boolean)', 'execute') a")).rows[0]
      assert.equal(priv.a, false, 'browsers cannot call it')
    } finally { await db.close() }
  })

  return stage
}
