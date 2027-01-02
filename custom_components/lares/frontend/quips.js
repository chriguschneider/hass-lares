// Humour (ADR-0008, #93): a few short expressions beside plain statements.
// The same state always has the same one, so they are one table. The plain
// statement always stays; the switch in Setup (`plain` in the view) ends the
// expressions. Never in a button, a label, an error, a question before
// something is removed, a busy or an old state, and never about a child.

export const QUIPS = Object.freeze({
  // Title of the status field; the second line then starts with the plain
  // statement.
  allWell: { en: 'Bread and circuses', de: 'Brot und Spiele' },
  // Behind "locked" in the card of a tablet.
  locked: { en: 'You shall not pass', de: 'Du kannst nicht vorbei' },
  // Behind the title "Who is in control?", on the page and in step 1.
  control: { en: 'Who watches the watchmen?', de: 'Wer bewacht die Wächter?' },
  // Behind the title of the summary when the setup is finished.
  setDone: {
    en: 'What have the Romans ever done for us?',
    de: 'Was haben die Römer je für uns getan?',
  },
});

function languageOf(locale) {
  const tag = typeof locale === 'string' ? locale : (locale?.language ?? 'en');
  return String(tag).toLowerCase().split(/[-_]/)[0] === 'de' ? 'de' : 'en';
}

/**
 * The expression for a state, or null while jokes are off. ``plain`` is the
 * household's switch from the view: only `true` ends them.
 */
export function quipText(key, locale, plain) {
  if (plain === true) return null;
  return QUIPS[key]?.[languageOf(locale)] ?? null;
}

/** The ` · expression` that goes behind a statement, or null. */
export function quipSuffix(key, locale, plain) {
  const text = quipText(key, locale, plain);
  return text === null ? null : ` · ${text}`;
}

/**
 * Show ``span`` (a `span.quip` the caller keeps) behind a statement, or hide
 * it. Setting ``textContent`` of the statement wipes a real DOM's children, so
 * the caller appends the span again after it (see ``behind``).
 */
export function showQuip(span, key, locale, plain) {
  const suffix = quipSuffix(key, locale, plain);
  span.textContent = suffix ?? '';
  span.hidden = suffix === null;
}

/** ``text`` of a statement with its quip span behind it, in that order. */
export function behind(statement, text, span) {
  statement.textContent = text;
  statement.append(span);
}
