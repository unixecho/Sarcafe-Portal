// The moving demonstrations of the employee's first steps (owner, 2027-01-02): what is shown, in what order, with which words.
// PURE: no React. The drawings are components/staff/StepDemo.tsx. A demo is a few "beats"; each beat is one picture and one sentence.
import type { Platform } from './gate-rules'

export type DemoId = 'install-ios' | 'install-android' | 'alerts' | 'code' | 'google' | 'checklists' | 'schedule' | 'shortages' | 'workshop' | 'feedback' | 'profile'

export const DEMOS: Record<DemoId, { title: string; beats: readonly string[] }> = {
  'install-ios': { title: 'מוסיפים את Sarcafe למסך הבית', beats: ['ב־Safari, לוחצים על כפתור השיתוף', 'גוללים ולוחצים ״הוספה למסך הבית״', 'לוחצים ״הוספה״', 'פותחים את Sarcafe מהסמל החדש'] },
  'install-android': { title: 'מוסיפים את Sarcafe למסך הבית', beats: ['פותחים את תפריט הדפדפן', 'לוחצים ״התקנת אפליקציה״', 'פותחים את Sarcafe מהסמל החדש'] },
  alerts: { title: 'מפעילים התראות', beats: ['לוחצים ״הפעלת התראות״', 'בשאלה של הטלפון לוחצים ״אפשר״', 'זהו. עדכונים מגיעים גם כשהטלפון נעול'] },
  code: { title: 'בוחרים קוד אישי', beats: ['בוחרים קוד של 6 ספרות שרק אתם יודעים', 'כותבים אותו עוד פעם', 'הקוד נשמר. איתו נכנסים'] },
  google: { title: 'מחברים חשבון Google', beats: ['לוחצים ״קישור חשבון Google״', 'בוחרים את החשבון שלכם', 'החשבון מחובר'] },
  // the tour: the first beat is always the home screen with the row to tap
  checklists: { title: 'צ׳קליסטים', beats: ['לוחצים על כרטיס המשמרת', 'בוחרים צ׳קליסט', 'מסמנים ✓ על מה שנעשה', 'שולחים'] },
  schedule: { title: 'משמרות ואילוצים', beats: ['לוחצים על כרטיס המשמרת', 'בוחרים יום ומה לא מתאים', 'שולחים, והמנהל/ת רואים'] },
  shortages: { title: 'מדווחים על חוסר', beats: ['לוחצים ״דיווח על חוסרים״', 'לוחצים על מה שנגמר', 'לוחצים ״שליחה״', 'ההנהלה קיבלה את הדיווח'] },
  workshop: { title: 'סדנת הקפה', beats: ['לוחצים ״סדנת קפה מקצועית״', 'עוברים בין השקפים'] },
  feedback: { title: 'כותבים להנהלה', beats: ['לוחצים ״בקשה או משוב״', 'כותבים ולוחצים ״שליחה״', 'רואים מתי קראו את הפנייה'] },
  profile: { title: 'הפרופיל שלי', beats: ['לוחצים ״הפרופיל שלי״', 'לוחצים על ״תלושי שכר״', 'התלוש נפתח ישר באפליקציה'] },
}

export const BEAT_MS = 2600
/** The last picture stays a little longer before the demo starts over. */
export const LAST_BEAT_MS = 3600

export const installDemo = (platform: Platform): DemoId | null => (platform === 'ios' ? 'install-ios' : platform === 'android' ? 'install-android' : null)

/** The film a new employee sees when they open their link for the first time: every step, in the order they will do them. Empty = no film:
 *  inside another app the only thing to do is leave it, and an installed app means they saw it in the browser. */
export function filmScenes(env: { platform: Platform; standalone: boolean; inAppBrowser: boolean; native?: boolean }): DemoId[] {
  if (env.native) return ['code']
  if (env.inAppBrowser || (env.standalone && env.platform !== 'desktop')) return []
  const install = installDemo(env.platform)
  return [...(install ? [install] : []), 'alerts', 'code', 'google']
}

/** Remembered on this phone only, so reopening the link continues instead of starting the film again. */
export const FILM_SEEN_KEY = 'sarcafe:join-film:v1'
