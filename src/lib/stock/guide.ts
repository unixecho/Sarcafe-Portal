// The first-time guide of the shortages screen (owner, 2027-01-02): shown once to each person on each phone, and again from
// "איך מדווחים?". PURE. Remembered on the phone only: nothing about who has read it is stored in the database.

export const guideKey = (staffId: string) => `sarcafe.stock-guide:${staffId}`

export type GuideStep = { key: 'branch' | 'tap' | 'find' | 'send'; title: string; text: string; more?: string }

/** `choosesBranch`: this person works in more than one branch, so the first thing they do is say which. */
export function guideSteps(choosesBranch: boolean): GuideStep[] {
  return [
    ...(choosesBranch ? [{ key: 'branch', title: 'קודם בוחרים סניף', text: 'לוחצים על הסניף שבו אתם עובדים היום.', more: 'הטלפון זוכר את הבחירה לפעם הבאה.' } as const] : []),
    { key: 'tap', title: 'לוחצים על מה שנגמר', text: 'כל תמונה היא מוצר. לוחצים, והיא מסומנת ב־✓. אפשר לבחור כמה.', more: 'טעיתם? לחיצה נוספת מבטלת.' },
    { key: 'find', title: 'לא רואים את המוצר?', text: 'נכנסים לקטגוריה, או כותבים למעלה אות או שתיים.', more: 'אין ברשימה? כותבים את השם, ואפשר לשלוח גם ככה.' },
    { key: 'send', title: 'לוחצים על ״שליחה״', text: 'הכפתור מופיע למטה אחרי שבוחרים. זהו, ההנהלה מקבלת את הדיווח.', more: 'נשאר עוד קצת? לוחצים ״עריכה״ ובוחרים ״עומד להיגמר״.' },
  ]
}
