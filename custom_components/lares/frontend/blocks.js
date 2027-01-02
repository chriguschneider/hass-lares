// Building blocks of the page that several tabs share: the small helpers that
// make DOM elements, and the rows of Setup. Imports only symbols.js.

import { symbol } from './symbols.js';

// Nothing for the first second, then quiet grey shapes (the family design):
// a quick answer does not flash.
export const LOADING_DELAY = 1000;

// A stepper sends its value this long after the last press, so five presses
// on + are one command.
export const STEPPER_DELAY = 500;

/**
 * The element that has the focus, as seen from `node`. Inside a shadow root
 * `document.activeElement` is the host, so ask the root the node is in.
 */
export function focusedIn(node) {
  const root = node?.getRootNode?.();
  return root?.activeElement ?? globalThis.document?.activeElement ?? null;
}

/** Whether `node` is `el` or inside it. */
export function holds(el, node) {
  for (let at = node; at; at = at.parentNode) if (at === el) return true;
  return false;
}

export function element(tag, className) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  return el;
}

/**
 * Short text for the eye, whole words for screen readers: "+1" is shown and
 * "+1 Nux" is read (the class sr of style.js keeps it out of sight).
 */
export function spoken(className, shownText, saidText) {
  const el = element('span', className);
  const seen = element('span');
  seen.setAttribute('aria-hidden', 'true');
  seen.textContent = shownText;
  const said = element('span', 'sr');
  said.textContent = saidText;
  el.append(seen, said);
  return el;
}

export function button(className, onClick) {
  const el = element('button', className);
  el.type = 'button';
  el.addEventListener('click', () => {
    if (el.getAttribute('aria-disabled') !== 'true') onClick();
  });
  return el;
}

// Off without `disabled`: a disabled button loses the keyboard focus, and
// the focus must stay where the parent pressed (+ and − in a row).
export function setOff(el, off) {
  el.setAttribute('aria-disabled', String(Boolean(off)));
}

// The button that was pressed turns while its command runs; design.js draws it.
export function setBusy(el, busy) {
  el.dataset.busy = String(Boolean(busy));
}

export function answerLine() {
  // Polite: the result of a release may take half a minute to come.
  const el = element('p', 'answer');
  el.setAttribute('role', 'status');
  return el;
}

export function showAnswer(el, status) {
  el.textContent = status?.text ?? '';
  el.dataset.tone = status?.tone ?? '';
  // design.js marks an error with the class problem; style.js draws a cross
  // beside it and a check mark beside a good one, never colour alone.
  const tone = { error: ' problem', ok: ' done' }[status?.tone] ?? '';
  el.className = `answer${tone}`;
}

/**
 * The words of a button, and in the same place what it says while its
 * command runs. Only the one shown takes room (style.js), so the button is as
 * wide as what it says now; only that one is read out.
 */
export function wordsIn(el) {
  const words = element('span', 'words');
  const idle = element('span');
  const working = element('span', 'working');
  words.append(idle, working);
  el.append(words);
  return { words, idle, working };
}

export function showWords(w, text, working, busy) {
  w.idle.textContent = text;
  w.working.textContent = working;
  w.words.className = busy ? 'words running' : 'words';
  w.idle.setAttribute('aria-hidden', String(Boolean(busy)));
  w.working.setAttribute('aria-hidden', String(!busy));
}

/** Grey shapes while loading, shown only after LOADING_DELAY. */
export class Placeholder {
  constructor(shapes) {
    this.el = element('div', 'placeholder');
    this.el.hidden = true;
    this.el.setAttribute('aria-busy', 'true');
    for (const shape of shapes) this.el.append(element('div', `loading ${shape}`));
    this._timer = null;
  }

  show(loading, label) {
    this.el.setAttribute('aria-label', label ?? '');
    if (!loading) {
      clearTimeout(this._timer);
      this._timer = null;
      this.el.hidden = true;
      return;
    }
    if (this._timer || !this.el.hidden) return;
    this._timer = setTimeout(() => {
      this._timer = null;
      this.el.hidden = false;
    }, LOADING_DELAY);
  }
}

/** Empty: the colour icon, one sentence, one button that leads on. */
export class EmptyState {
  constructor(icon, navigate, callWS) {
    this.el = element('div', 'empty box');
    const img = element('img');
    img.alt = '';
    if (icon) img.src = icon;
    this._title = element('h2');
    this._text = element('p');
    this._action = button('button main', () => {
      if (this._target) navigate?.(this._target);
    });
    // A second, quiet button: sends one command, then leads on.
    this._second = button('button', async () => {
      const second = this._next;
      if (!second || this._running) return;
      this._running = true;
      setBusy(this._second, true);
      this._answer.textContent = '';
      try {
        await callWS?.(second.send);
        navigate?.(second.then);
      } catch {
        this._answer.textContent = second.failed ?? '';
      } finally {
        this._running = false;
        setBusy(this._second, false);
      }
    });
    this._answer = element('p', 'answer problem');
    this._answer.setAttribute('role', 'status');
    // One row that may wrap; the second button stands beside the first.
    this._buttons = element('div', 'actions fit');
    this.el.append(img, this._text, this._action);
  }

  show(empty) {
    this.el.hidden = !empty;
    if (!empty) return;
    // Only what is used is in the box: the title and the second button
    // belong to the first time (first-time.js).
    if (empty.title) {
      this._title.textContent = empty.title;
      this.el.insertBefore(this._title, this._text);
    } else {
      this._title.remove();
    }
    this._text.textContent = empty.text;
    this._text.hidden = !empty.text;
    this._target = empty.action ?? null;
    this._action.hidden = !empty.action;
    this._action.textContent = empty.action?.text ?? '';
    this._next = empty.second ?? null;
    if (empty.second) {
      this._second.textContent = empty.second.text;
      this._buttons.append(this._action, this._second);
      this.el.append(this._buttons, this._answer);
    } else {
      this._buttons.remove();
      this._second.remove();
      this._answer.remove();
      this.el.append(this._action);
    }
  }
}

// -- rows of Setup ------------------------------------------------------------
//
// Each builder returns its element and, where something changes, a function
// that updates it in place, so the keyboard focus stays where it is. Text
// always goes in with textContent.

/** A round button with a symbol only; the label is for screen readers. */
function roundButton(name, label, onClick) {
  const el = button('button round-only', onClick);
  el.setAttribute('aria-label', label);
  el.append(symbol(name));
  return el;
}

/** A round, coloured place for a symbol. */
export function roundSymbol(name) {
  const el = element('span', 'round');
  el.append(symbol(name));
  return el;
}

/** The letter of a person in a round. */
export function personLetter(letter, color) {
  const el = element('span', 'person');
  el.setAttribute('aria-hidden', 'true');
  el.textContent = letter;
  if (color) el.style.background = color;
  return el;
}

function textOf(name, small) {
  const text = element('span', 'text');
  const title = element('span');
  title.textContent = name ?? '';
  const sub = element('span', 'small');
  sub.textContent = small ?? '';
  sub.hidden = !small;
  text.append(title, sub);
  return { text, title, sub };
}

function setText(parts, name, small) {
  parts.title.textContent = name ?? '';
  parts.sub.textContent = small ?? '';
  parts.sub.hidden = !small;
}

/**
 * The way back of a page behind a tab: a round button with an arrow, the
 * title (focusable by script, so the focus can go there) and a fact at the end.
 */
export function wayBack({ label, title, fact, onBack }) {
  const el = element('div', 'way-back');
  const back = roundButton('arrow-left', label, onBack);
  const heading = element('h2');
  heading.tabIndex = -1;
  heading.textContent = title ?? '';
  const end = element('span', 'small');
  end.textContent = fact ?? '';
  end.hidden = !fact;
  el.append(back, heading, end);
  return {
    el,
    back,
    heading,
    end,
    update({ title: t, fact: f } = {}) {
      if (t !== undefined) heading.textContent = t;
      if (f !== undefined) {
        end.textContent = f ?? '';
        end.hidden = !f;
      }
    },
  };
}

/** A row that leads on to another page: lead, name with a line below, arrow. */
export function leadRow({ lead, name, small, onClick }) {
  const el = button('row', onClick);
  if (lead) el.append(lead);
  const parts = textOf(name, small);
  el.append(parts.text, symbol('chevron-right'));
  return { el, update: (n, s) => setText(parts, n, s) };
}

/** A row with a setting: lead, name with a line below, a control at the end. */
export function settingRow({ lead, name, small, control }) {
  const el = element('div', 'row setting');
  if (lead) el.append(lead);
  const parts = textOf(name, small);
  const end = element('span', 'control');
  if (control) end.append(...[control].flat());
  el.append(parts.text, end);
  return { el, control: end, update: (n, s) => setText(parts, n, s) };
}

/**
 * A switch named after its row. Setting it back (`set(value)`) shows the old
 * state again, e.g. after a refused command.
 */
export function switchControl({ label, checked, onChange }) {
  const el = button('switch', () => {
    const next = el.getAttribute('aria-checked') !== 'true';
    set(next);
    onChange?.(next);
  });
  el.setAttribute('role', 'switch');
  el.setAttribute('aria-label', label ?? '');
  function set(value) {
    el.setAttribute('aria-checked', String(Boolean(value)));
  }
  set(checked);
  return {
    el,
    set,
    update(value, name) {
      set(value);
      if (name !== undefined) el.setAttribute('aria-label', name);
    },
  };
}

/**
 * − value +. At `min` or `max` the button is off (not disabled, so the focus
 * stays); the value is announced politely.
 *
 * With `next(current, direction)` the steps are the caller's: it returns the
 * next value (null is a value) or undefined where there is no step. Then a
 * value between the steps is shown as it is; `min`, `max` and `step` are not
 * used.
 */
export function stepper({ value, min = -Infinity, max = Infinity, step = 1, next, format = String, onChange, minusLabel, plusLabel }) {
  const el = element('span', 'stepper');
  let current = value;
  const clamp = (v) => Math.min(max, Math.max(min, v));
  const target = (direction) => (next ? next(current, direction) : clamp(current + direction * step));
  const move = (direction) => {
    const to = target(direction);
    if (to === undefined || to === current) return;
    set(to);
    onChange?.(to);
  };
  const minus = roundButton('minus', minusLabel ?? '', () => move(-1));
  const plus = roundButton('plus', plusLabel ?? '', () => move(1));
  const shown = element('span', 'value');
  shown.setAttribute('aria-live', 'polite');
  el.append(minus, shown, plus);
  function set(to) {
    current = next ? to : clamp(to);
    shown.textContent = format(current);
    setOff(minus, next ? next(current, -1) === undefined : current <= min);
    setOff(plus, next ? next(current, 1) === undefined : current >= max);
  }
  set(value);
  return { el, minus, plus, value: shown, set, get current() { return current; } };
}

/** A native select in a round field with an arrow. options: [{value, label}]. */
export function selectControl({ label, options, value, onChange }) {
  const el = element('span', 'select');
  const select = element('select');
  select.setAttribute('aria-label', label ?? '');
  const fillOptions = (list) => {
    select.replaceChildren();
    for (const o of list) {
      const option = element('option');
      option.value = String(o.value);
      option.textContent = o.label;
      select.append(option);
    }
  };
  fillOptions(options ?? []);
  if (value !== undefined) select.value = String(value);
  select.addEventListener('change', () => onChange?.(select.value));
  el.append(select, symbol('chevron-down'));
  return {
    el,
    select,
    set(v) {
      select.value = String(v);
    },
    setOptions(list, v) {
      fillOptions(list);
      if (v !== undefined) select.value = String(v);
    },
  };
}
