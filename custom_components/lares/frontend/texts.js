// Texts of the page, English and German. The page follows the language of
// the user; anything else falls back to English.

export const TEXTS = {
  en: {
    title: 'Lares',
    tabsLabel: 'Sections',
    tabs: {
      today: 'Today',
      activity: 'Activity',
      rules: 'Rules',
      setup: 'Setup',
    },
    empty: 'Nothing here yet.',
  },
  de: {
    title: 'Lares',
    tabsLabel: 'Bereiche',
    tabs: {
      today: 'Heute',
      activity: 'Aktivität',
      rules: 'Regeln',
      setup: 'Einrichtung',
    },
    empty: 'Hier ist noch nichts.',
  },
};

/** The texts for a language tag such as "de", "de-CH" or "en-GB". */
export function textsFor(language) {
  const base = String(language ?? '').toLowerCase().split(/[-_]/)[0];
  return TEXTS[base] ?? TEXTS.en;
}
