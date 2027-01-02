// Building blocks of the statistics that several boxes share: the line with
// the period and paging, bars whose values can be read by touch and keys, the
// legend, and a row with a share of a whole (a device, an app).
// They use the classes of design.js (ADR-0006, ADR-0010). Imports only
// blocks.js, symbols.js and texts.js.

import { button, element, roundSymbol, setOff } from './blocks.js';
import { symbol } from './symbols.js';
import { textsFor } from './texts.js';

export const PERIODS = ['day', 'week', 'month', 'year'];

// Theme variables only (ADR-0006): the colours of the series, first to last.
export const SERIES_COLORS = ['var(--accent)', 'var(--cold)', 'var(--soft-strong)'];

// More names than this: a narrow box drops every second one.
const ALL_NAMED = 7;
const MAX_STACK = 3;

const SVG = 'http://www.w3.org/2000/svg';

const pct = (value, max) => `${max > 0 ? Math.max(0, (value / max) * 100) : 0}%`;
const isNumber = (v) => typeof v === 'number' && Number.isFinite(v);

/** Grow or shrink `nodes` (an array of elements inside `parent`) to `count`. */
function fit(parent, nodes, count, make) {
  while (nodes.length < count) {
    const node = make();
    nodes.push(node);
    parent.append(node);
  }
  while (nodes.length > count) nodes.pop().remove();
}

// -- period line --------------------------------------------------------------

function arrow(flip, onClick) {
  const el = button('button round-only', onClick);
  const icon = symbol('chevron-right');
  // Earlier is the arrow of Later turned around (style.js); no second path.
  if (flip) icon.setAttribute('class', 'symbol flip');
  el.append(icon);
  return el;
}

/**
 * Day, Week, Month, Year as a radio group, then the arrows Earlier and Later
 * around the title. `back` and `next` say whether there is anything there;
 * without, the arrow is off (not disabled, so the focus stays). `left` (a node
 * or a list of nodes) goes first, e.g. who or what the statistics are about.
 * The words follow `language`, also in `update`.
 */
export function periodLine({ period, title, back, next, onPeriod, onStep, left, language } = {}) {
  const el = element('div', 'period');
  if (left) el.append(...[left].flat());

  const choice = element('div', 'choice');
  choice.setAttribute('role', 'radiogroup');
  const radios = PERIODS.map((value) => {
    const radio = button('', () => pick(value, false));
    radio.setAttribute('role', 'radio');
    radio.addEventListener('keydown', (event) => keys(event, value));
    choice.append(radio);
    return radio;
  });

  const pager = element('div', 'pager');
  const earlier = arrow(true, () => onStep?.(-1));
  const later = arrow(false, () => onStep?.(1));
  const heading = element('strong');
  heading.setAttribute('aria-live', 'polite');
  // Focusable by script: where the focus goes when its button disappears.
  heading.tabIndex = -1;
  pager.append(earlier, heading, later);
  el.append(choice, pager);

  let current = period;

  function speak(to) {
    const words = textsFor(to).stats;
    choice.setAttribute('aria-label', words.period);
    PERIODS.forEach((p, i) => (radios[i].textContent = words.periods[p]));
    earlier.setAttribute('aria-label', words.earlier);
    later.setAttribute('aria-label', words.later);
  }

  function show(value) {
    current = value;
    PERIODS.forEach((p, i) => {
      radios[i].setAttribute('aria-checked', String(p === value));
      // Roving tabindex: the chosen one is in the tab order, the rest by arrows.
      // Without a valid choice the first one stays reachable.
      const reachable = p === value || (!PERIODS.includes(value) && i === 0);
      radios[i].setAttribute('tabindex', reachable ? '0' : '-1');
    });
  }

  function pick(value, focus) {
    const changed = value !== current;
    show(value);
    if (focus) radios[PERIODS.indexOf(value)].focus();
    if (changed) onPeriod?.(value);
  }

  function keys(event, value) {
    const at = PERIODS.indexOf(value);
    const to = {
      ArrowLeft: at - 1,
      ArrowUp: at - 1,
      ArrowRight: at + 1,
      ArrowDown: at + 1,
      Home: 0,
      End: PERIODS.length - 1,
    }[event.key];
    if (to === undefined) return;
    event.preventDefault?.();
    pick(PERIODS[(to + PERIODS.length) % PERIODS.length], true);
  }

  function update(state = {}) {
    if ('language' in state) speak(state.language);
    if ('period' in state) show(state.period);
    if ('title' in state) heading.textContent = state.title ?? '';
    if ('back' in state) setOff(earlier, !state.back);
    if ('next' in state) setOff(later, !state.next);
  }

  speak(language);
  show(period);
  heading.textContent = title ?? '';
  setOff(earlier, !back);
  setOff(later, !next);
  return { el, choice, radios, earlier, later, title: heading, update };
}

// -- bars ---------------------------------------------------------------------

/**
 * Bars over time. `number` and `sentence` are the places that show what is
 * read: the number and sentence of the `.stat` of the box, or only the
 * sentence of a `.readout` line.
 *
 * update({label, columns, stack, side, average, line, now, current, labels, missing, ahead, read, rest})
 *  - columns: one entry per column, a list of values (a number is a list of
 *    one); a value is a number or null.
 *  - stack: the values lie on each other (at most 3); side: beside each other.
 *    Stack is the default.
 *  - average: a dashed line at this value, from the first column to the last;
 *    now: index of the column the line for now stands in; current: index of
 *    the column whose label is bold (without it, now); labels: the text of the
 *    axis, one per column, '' for none; missing: indexes of the columns that
 *    are not known (hatched); ahead: of those still to come (empty).
 *  - line: one value or null per column, drawn as a line over the columns on
 *    the scale of the bars, broken at null. A value below 0 is drawn at 0;
 *    what says its real value is `read`.
 *  - scale: a value the bars are at least as tall as, so that several charts
 *    share one scale (the highest value of all of them).
 *  - read(i): {number, text} of column i; rest: {number, text} shown when no
 *    column is read.
 */
export class Bars {
  constructor({ small = false, number, sentence } = {}) {
    this.el = element('div', small ? 'bars small-bars' : 'bars');
    this.el.setAttribute('tabindex', '0');
    this.el.setAttribute('role', 'group');
    this._area = element('div', 'area');
    this._scale = element('div', 'scale');
    this._average = element('div', 'average');
    this._average.hidden = true;
    this._series = document.createElementNS(SVG, 'svg');
    this._series.setAttribute('class', 'series');
    this._series.setAttribute('viewBox', '0 0 100 100');
    this._series.setAttribute('preserveAspectRatio', 'none');
    this._series.setAttribute('aria-hidden', 'true');
    this._series.hidden = true;
    this._now = element('span', 'at-now');
    this._now.hidden = true;
    this.el.append(this._area, this._scale);
    this._columns = [];
    this._ticks = [];
    this._number = number ?? null;
    this._sentence = sentence ?? null;
    this._sentence?.setAttribute('aria-live', 'polite');
    this._at = null;
    this._read = null;
    this._rest = null;
    this._count = 0;
    this.el.addEventListener('keydown', (event) => this._key(event));
    this.el.addEventListener('blur', () => this.leave());
  }

  update({ label, columns = [], stack, side, average, line: series, now, current = now, labels = [], missing = [], ahead = [], read, rest, colors = SERIES_COLORS, scale } = {}) {
    const stacked = !side || Boolean(stack);
    const lists = columns.map((c) =>
      [c].flat().slice(0, stacked ? MAX_STACK : undefined).map((v) => (isNumber(v) ? v : null)),
    );
    const lost = new Set(missing);
    const later = new Set(ahead);
    const count = lists.length;
    this._count = count;
    this._read = read ?? null;
    this._rest = rest ?? null;
    this.el.setAttribute('aria-label', label ?? '');

    const shown = (i) => (lost.has(i) || later.has(i) ? [] : lists[i]);
    const top = lists.map((_, i) => {
      const values = shown(i).filter((v) => v !== null);
      if (!values.length) return 0;
      return stacked ? values.reduce((a, b) => a + b, 0) : Math.max(...values);
    });
    const line = isNumber(average) ? average : null;
    const points = Array.isArray(series) ? series.map((v) => (isNumber(v) ? Math.max(v, 0) : null)) : [];
    const max = Math.max(0, line ?? 0, isNumber(scale) ? scale : 0, ...top, ...points.filter((v) => v !== null));

    this._area.replaceChildren();
    this._columns = [];
    lists.forEach((values, i) => {
      const column = element('div', 'column');
      const unknown = lost.has(i);
      if (unknown) {
        column.className = 'column unknown-area';
        column.style.setProperty('--v', '100%');
      } else if (!later.has(i)) {
        const series = values;
        if (stacked) column.className = 'column pile';
        series.forEach((value, s) => {
          const bar = element('i');
          bar.style.setProperty('--c', colors[s % colors.length]);
          if (value === null) {
            // A bar that is not known hatches alone (side by side), or the
            // whole pile when all of it is unknown.
            bar.className = 'unknown-area';
            bar.style.setProperty('--v', stacked ? '0%' : '100%');
          } else {
            bar.style.setProperty('--v', pct(value, max));
          }
          column.append(bar);
        });
        if (stacked && series.every((v) => v === null)) {
          column.className = 'column unknown-area';
          column.replaceChildren();
          column.style.setProperty('--v', '100%');
        }
      }
      column.addEventListener('click', () => (this._at === i ? this.leave() : this.show(i)));
      this._columns.push(column);
      this._area.append(column);
    });

    if (line !== null && max > 0) {
      this._average.style.setProperty('--v', pct(line, max));
      this._average.style.setProperty('--half', `${50 / count}%`);
      this._average.hidden = false;
      this._area.append(this._average);
    } else {
      this._average.hidden = true;
    }
    this._drawLine(points, max, count);
    const at = (i) => `${((i + 0.5) / count) * 100}%`;
    if (isNumber(now) && now >= 0 && now < count) {
      this._now.style.setProperty('--x', at(now));
      this._now.hidden = false;
      this._area.append(this._now);
    } else {
      this._now.hidden = true;
    }

    // Without names there is no axis to keep room for.
    this._scale.hidden = !labels.length;
    fit(this._scale, this._ticks, labels.length, () => element('span'));
    const named = labels.flatMap((text, i) => (text ? [i] : []));
    const from = Math.max(0, named.indexOf(current));
    labels.forEach((text, i) => {
      const tick = this._ticks[i];
      tick.textContent = text ?? '';
      tick.style.setProperty('--x', at(i));
      // Narrow boxes drop every second of many labels, never the current one.
      const spare = named.length > ALL_NAMED && (named.indexOf(i) - from) % 2 !== 0;
      tick.className = i === current ? 'current' : spare ? 'spare' : '';
    });

    if (this._at !== null && this._at >= count) this._at = null;
    if (this._at !== null) this.show(this._at);
    else this.leave();
  }

  // One polyline per run of known values; a run of one is drawn as a dot
  // (a line of no length with round caps).
  _drawLine(points, max, count) {
    const runs = [];
    let run = [];
    points.slice(0, count).forEach((value, i) => {
      if (value === null) {
        if (run.length) runs.push(run);
        run = [];
        return;
      }
      const x = Math.round(((i + 0.5) / count) * 10000) / 100;
      const y = Math.round((max > 0 ? 100 - (value / max) * 100 : 100) * 100) / 100;
      run.push(`${x},${y}`);
    });
    if (run.length) runs.push(run);
    this._series.replaceChildren(
      ...runs.map((list) => {
        const path = document.createElementNS(SVG, 'polyline');
        path.setAttribute('points', (list.length === 1 ? [list[0], list[0]] : list).join(' '));
        return path;
      }),
    );
    this._series.hidden = !runs.length;
    if (runs.length) this._area.append(this._series);
  }

  _write(reading) {
    if (this._number) this._number.textContent = reading?.number ?? '';
    if (this._sentence) this._sentence.textContent = reading?.text ?? '';
  }

  /** The column that is read, or null. */
  get reading() {
    return this._at;
  }

  /** Show the reading of column i; the other columns turn pale. */
  show(i) {
    if (!this._read || i < 0 || i >= this._count) return;
    this._at = i;
    this.el.className = `${this.el.className.replace(/ reading\b/, '')} reading`;
    this._columns.forEach((column, c) => {
      column.className = column.className.replace(/ read\b/, '') + (c === i ? ' read' : '');
    });
    this._write(this._read(i));
  }

  /** Back to what is shown when nothing is read. */
  leave() {
    this._at = null;
    this.el.className = this.el.className.replace(/ reading\b/, '');
    for (const column of this._columns) column.className = column.className.replace(/ read\b/, '');
    this._write(this._rest);
  }

  _key(event) {
    if (!this._read || !this._count) return;
    const last = this._count - 1;
    const to = {
      ArrowLeft: this._at === null ? last : Math.max(0, this._at - 1),
      ArrowRight: this._at === null ? 0 : Math.min(last, this._at + 1),
      Home: 0,
      End: last,
    }[event.key];
    if (event.key === 'Escape') {
      this.leave();
      return;
    }
    if (to === undefined) return;
    event.preventDefault?.();
    this.show(to);
  }
}

// -- legend and rows ------------------------------------------------------------

/** items: [{text, color, line, dashed, unknown, level}]; the swatch says how it is drawn. */
export function legendItems(items) {
  return items.map((item) => {
    const entry = element('span');
    const kind = item.unknown ? 'unknown-area' : item.level !== undefined ? `cell l${item.level}` : item.dashed ? 'line dashed' : item.line ? 'line' : '';
    const swatch = element('i', kind);
    if (item.color) swatch.style.setProperty('--k', item.color);
    const text = element('span');
    text.textContent = item.text;
    entry.append(swatch, text);
    return entry;
  });
}

/**
 * A device or an app: the symbol, the name over a bar, the value at the right
 * with a smaller line below it. `parts` are the pieces of the bar ({share,
 * color}, color in the variable of the child, without it the accent); `tag` a
 * word beside the name; `below` a node under the bar. `kind` names the classes.
 */
export function shareRow({ kind, icon, name, tag, parts, value, small, below }) {
  const row = element('div', `row ${kind}-row`);
  const text = element('div', 'text');
  const title = element('div', 'named');
  const label = element('span', `${kind}-name`);
  label.textContent = name;
  title.append(label);
  if (tag) {
    const word = element('span', 'small');
    word.textContent = tag;
    title.append(word);
  }
  const bar = element('div', 'bar');
  for (const part of parts) {
    const piece = element('i', part.color ? 'of-child' : '');
    if (part.color) piece.style.setProperty('--c', part.color);
    piece.style.width = `${Math.round(part.share * 100)}%`;
    bar.append(piece);
  }
  text.append(title, bar);
  if (below) text.append(below);
  const end = element('div', 'value');
  const main = element('span');
  main.textContent = value;
  end.append(main);
  if (small) {
    const sub = element('span', 'small');
    sub.textContent = small;
    end.append(sub);
  }
  row.append(roundSymbol(icon), text, end);
  return row;
}
