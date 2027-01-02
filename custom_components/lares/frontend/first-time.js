// The first time (ADR-0008): a parent whose Lares has no child yet, waiting
// ones included, sees one box on Today and Statistics that leads into the setup.
// Imports nothing of the tabs, so both can use it.

export const STEP_COUNT = 4;

/** The address of a page of Setup below the prefix of the panel. */
export function setupAddress(prefix, ...segments) {
  return ['', String(prefix || '/lares').split('/').filter(Boolean).join('/'), 'setup', ...segments].join('/');
}

/** The step the steps open at: the stored one, 1 when the setup is done. */
export function storedStep(view) {
  const setup = view?.setup;
  const step = Number(setup?.step);
  if (setup?.done !== false || !Number.isInteger(step)) return 1;
  return Math.min(STEP_COUNT, Math.max(1, step));
}

/**
 * The box of the first time, or null. Only a parent sees it, and only while
 * there is no child, waiting ones included (`view.setup.waiting`); the server
 * sends `setup` to parents only.
 */
export function firstTimeModel(view, texts, prefix) {
  if (!view || view.parent !== true || (view.children ?? []).length) return null;
  const s = texts.steps;
  const waiting = Number(view.setup?.waiting ?? 0);
  const steps = setupAddress(prefix, 'start', String(storedStep(view)));
  if (waiting > 0) {
    return { title: s.unfinishedTitle, text: '', action: { text: s.goOn, path: steps } };
  }
  return {
    title: s.firstTitle,
    text: s.firstText,
    action: { text: s.stepByStep, path: steps },
    second: {
      text: s.doItMyself,
      send: { type: 'lares/setup/finish' },
      then: { path: setupAddress(prefix, 'overview') },
      failed: texts.errors.other,
    },
  };
}

/** What a tab shows when it has no child: the first time for a parent. */
export function emptyOrFirstTime(model, view, texts, prefix) {
  if (!model?.empty) return model?.empty ?? null;
  return firstTimeModel(view, texts, prefix) ?? model.empty;
}
