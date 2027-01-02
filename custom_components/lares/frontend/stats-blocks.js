// Building blocks of the statistics that several boxes share: the line with
// the period and paging, and bars whose values can be read by touch and keys.
// They use the classes of design.js (ADR-0006, ADR-0010). Imports only
// blocks.js, symbols.js and texts.js.

import { button, element, setOff } from './blocks.js';
import { symbol } from './symbols.js';
import { textsFor } from './texts.js';

export const PERIODS = ['day', 'week', 'month', 'year'];

// Theme variables only (ADR-0006): the colours of the series, first to last.
export const SERIES_COLORS = ['var(--accent)', 'var(--cold)', 'var(--soft-strong)'];

// At most this many columns carry their value above the bar.
const LABELLED_COLUMNS = 7;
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

function arrow(label, flip, onClick) {
  const el = button('button round-only', onClick);
  el.setAttribute('aria-label', label);
  const icon = symbol('arrow-left');
  // Later is the arrow of Earlier turned around (style.js); no second path.
  if (flip) icon.setAttribute('class', 'symbol flip');
  el.append(icon);
  return el;
}

/**
 * Day, Week, Month, Year as a radio group, then the arrows Earlier and Later
 * around the title. `back` and `next` say whether there is anything there;
 * without, the arrow is off (not disabled, so the focus stays). `left` (a node
 * or a list of nodes) goes first, e.g. who or what the statistics are about.
 */
export function periodLine({ period, title, back, next, onPeriod, onStep, left, language } = {}) {
  const words = textsFor(language).stats;
  const el = element('div', 'period');
  if (left) el.append(...[left].flat());

  const choice = element('div', 'choice');
  choice.setAttribute('role', 'radiogroup');
  choice.setAttribute('aria-label', words.period);
  const radios = PERIODS.map((value) => {
    const radio = button('', () => pick(value, false));
    radio.setAttribute('role', 'radio');
    radio.textContent = words.periods[value];
    radio.addEventListener('keydown', (event) => keys(event, value));
    choice.append(radio);
    return radio;
  });

  const pager = element('div', 'pager');
  const earlier = arrow(words.earlier, false, () => onStep?.(-1));
  const later = arrow(words.later, true, () => onStep?.(1));
  const heading = element('strong');
  heading.setAttribute('aria-live', 'polite');
  pager.append(earlier, heading, later);
  el.append(choice, pager);

  let current = period;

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
    if ('period' in state) show(state.period);
    if ('title' in state) heading.textContent = state.title ?? '';
    if ('back' in state) setOff(earlier, !state.back);
    if ('next' in state) setOff(later, !state.next);
  }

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
 * update({label, columns, stack, side, average, line, now, labels, missing, read, rest})
 *  - columns: one entry per column, a list of values (a number is a list of
 *    one); a value is a number or null.
 *  - stack: the values lie on each other (at most 3); side: beside each other.
 *    Stack is the default.
 *  - average: a dashed line at this value; now: index of the current column;
 *    labels: the text of the axis, one per column; missing: indexes of the
 *    columns that are not known (hatched).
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

  update({ label, columns = [], stack, side, average, line: series, now, labels = [], missing = [], read, rest, colors = SERIES_COLORS, scale } = {}) {
    const stacked = !side || Boolean(stack);
    const lists = columns.map((c) =>
      [c].flat().slice(0, stacked ? MAX_STACK : undefined).map((v) => (isNumber(v) ? v : null)),
    );
    const lost = new Set(missing);
    const count = lists.length;
    this._count = count;
    this._read = read ?? null;
    this._rest = rest ?? null;
    this.el.setAttribute('aria-label', label ?? '');

    const shown = (i) => (lost.has(i) ? [] : lists[i]);
    const top = lists.map((_, i) => {
      const values = shown(i).filter((v) => v !== null);
      if (!values.length) return 0;
      return stacked ? values.reduce((a, b) => a + b, 0) : Math.max(...values);
    });
    const line = isNumber(average) ? average : null;
    const points = Array.isArray(series) ? series.map((v) => (isNumber(v) ? Math.max(v, 0) : null)) : [];
    const max = Math.max(0, line ?? 0, isNumber(scale) ? scale : 0, ...top, ...points.filter((v) => v !== null));

    // The line of the average crosses the value above a bar: then no value there.
    const crossed = (i) => line !== null && line >= top[i] && line <= top[i] + max * 0.14;
    const labelled = count <= LABELLED_COLUMNS;

    this._area.replaceChildren();
    this._columns = [];
    lists.forEach((values, i) => {
      const column = element('div', 'column');
      const unknown = lost.has(i);
      if (unknown) {
        column.className = 'column unknown-area';
        column.style.setProperty('--v', '100%');
      } else {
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
      if (labelled && !unknown && top[i] > 0 && !crossed(i)) {
        const value = element('b');
        value.style.setProperty('--v', pct(top[i], max));
        value.textContent = String(Math.round(top[i] * 100) / 100);
        column.append(value);
      }
      column.addEventListener('click', () => (this._at === i ? this.leave() : this.show(i)));
      this._columns.push(column);
      this._area.append(column);
    });

    if (line !== null && max > 0) {
      this._average.style.setProperty('--v', pct(line, max));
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

    fit(this._scale, this._ticks, labels.length, () => element('span'));
    labels.forEach((text, i) => {
      const tick = this._ticks[i];
      tick.textContent = text ?? '';
      tick.style.setProperty('--x', at(i));
      // Narrow boxes drop every second label, never the current one.
      tick.className = i === now ? 'current' : i % 2 === 1 ? 'spare' : '';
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
