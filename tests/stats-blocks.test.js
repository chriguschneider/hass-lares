// The blocks of the statistics, in Node with a fake DOM.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Bars, PERIODS, periodLine } from '../custom_components/lares/frontend/stats-blocks.js';
import { STYLE } from '../custom_components/lares/frontend/style.js';
import { TEXTS } from '../custom_components/lares/frontend/texts.js';
import { FakeElement, fakeDocument } from './fake-dom.js';

beforeEach(() => {
  globalThis.document = fakeDocument();
});

const key = (name) => ({ key: name, preventDefault: vi.fn() });
const fire = (el, type, event = {}) => el.listeners[type].forEach((l) => l(event));
const classes = (el) => el.className.split(' ');
const vars = (el) => el.style['--v'];

describe('periodLine', () => {
  const make = (extra = {}) => {
    const onPeriod = vi.fn();
    const onStep = vi.fn();
    const line = periodLine({ period: 'week', title: '1 to 7 June', back: true, next: false, onPeriod, onStep, ...extra });
    return { line, onPeriod, onStep };
  };

  it('is a radio group of four periods with the chosen one in the tab order', () => {
    const { line } = make();
    expect(line.choice.getAttribute('role')).toBe('radiogroup');
    expect(line.radios.map((r) => r.textContent)).toEqual(['Day', 'Week', 'Month', 'Year']);
    expect(line.radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'true', 'false', 'false']);
    expect(line.radios.map((r) => r.getAttribute('tabindex'))).toEqual(['-1', '0', '-1', '-1']);
    expect(line.title.textContent).toBe('1 to 7 June');
  });

  it('moves with the arrow keys, Home and End, and wraps round', () => {
    const { line, onPeriod } = make();
    const e = key('ArrowRight');
    fire(line.radios[1], 'keydown', e);
    expect(e.preventDefault).toHaveBeenCalled();
    expect(onPeriod).toHaveBeenLastCalledWith('month');
    expect(globalThis.document.activeElement).toBe(line.radios[2]);
    fire(line.radios[2], 'keydown', key('End'));
    expect(onPeriod).toHaveBeenLastCalledWith('year');
    fire(line.radios[3], 'keydown', key('ArrowRight'));
    expect(onPeriod).toHaveBeenLastCalledWith('day');
    fire(line.radios[0], 'keydown', key('ArrowLeft'));
    expect(onPeriod).toHaveBeenLastCalledWith('year');
    fire(line.radios[3], 'keydown', key('Home'));
    expect(onPeriod).toHaveBeenLastCalledWith('day');
    expect(line.radios[0].getAttribute('aria-checked')).toBe('true');
    const other = key('a');
    fire(line.radios[0], 'keydown', other);
    expect(other.preventDefault).not.toHaveBeenCalled();
  });

  it('chooses by click, once', () => {
    const { line, onPeriod } = make();
    line.radios[2].click();
    line.radios[2].click();
    expect(onPeriod).toHaveBeenCalledTimes(1);
    expect(onPeriod).toHaveBeenCalledWith('month');
  });

  it('turns an arrow off where there is nothing, and steps where there is', () => {
    const { line, onStep } = make();
    expect(line.earlier.getAttribute('aria-disabled')).toBe('false');
    expect(line.later.getAttribute('aria-disabled')).toBe('true');
    line.earlier.click();
    line.later.click();
    expect(onStep).toHaveBeenCalledTimes(1);
    expect(onStep).toHaveBeenCalledWith(-1);
    line.update({ next: true, back: false, title: 'Next', period: 'year' });
    expect(line.later.getAttribute('aria-disabled')).toBe('false');
    expect(line.earlier.getAttribute('aria-disabled')).toBe('true');
    expect(line.title.textContent).toBe('Next');
    expect(line.radios[3].getAttribute('aria-checked')).toBe('true');
  });

  it('puts what is given at the left', () => {
    const left = new FakeElement('span');
    const { line } = make({ left });
    expect(line.el.children[0]).toBe(left);
  });

  it.each([
    ['en', ['Day', 'Week', 'Month', 'Year'], 'Earlier', 'Later'],
    ['de', ['Tag', 'Woche', 'Monat', 'Jahr'], 'Früher', 'Später'],
  ])('speaks %s', (language, periods, earlier, later) => {
    const { line } = make({ language });
    expect(line.radios.map((r) => r.textContent)).toEqual(periods);
    expect(line.earlier.getAttribute('aria-label')).toBe(earlier);
    expect(line.later.getAttribute('aria-label')).toBe(later);
  });

  it('changes its words with the language of the page', () => {
    const { line } = make();
    line.update({ language: 'de' });
    expect(line.radios.map((r) => r.textContent)).toEqual(['Tag', 'Woche', 'Monat', 'Jahr']);
    expect(line.choice.getAttribute('aria-label')).toBe('Zeitraum');
    expect(line.earlier.getAttribute('aria-label')).toBe('Früher');
    expect(line.later.getAttribute('aria-label')).toBe('Später');
    line.update({ language: 'en' });
    expect(line.radios[0].textContent).toBe('Day');
  });

  it('has the same words in both languages', () => {
    expect(Object.keys(TEXTS.de.stats)).toEqual(Object.keys(TEXTS.en.stats));
    expect(Object.keys(TEXTS.de.stats.periods)).toEqual(PERIODS);
  });
});

describe('Bars', () => {
  const make = (options = {}) => {
    const number = new FakeElement('span');
    const sentence = new FakeElement('p');
    const bars = new Bars({ number, sentence, ...options });
    return { bars, number, sentence };
  };
  const columnsOf = (bars) => bars._columns;
  const bar = (column, i) => column.children[i];

  it('piles values on each other, at most three', () => {
    const { bars } = make();
    bars.update({ label: 'Week', columns: [[2, 1, 1, 9], [4]], labels: ['Mon', 'Tue'] });
    const [first, second] = columnsOf(bars);
    expect(classes(first)).toEqual(['column', 'pile']);
    expect(first.children.filter((c) => c.tagName === 'I')).toHaveLength(3);
    // The scale is the tallest pile: 4.
    expect(vars(bar(first, 0))).toBe('50%');
    expect(vars(bar(second, 0))).toBe('100%');
    expect(bars.el.getAttribute('aria-label')).toBe('Week');
    expect(bars.el.getAttribute('tabindex')).toBe('0');
    expect(bars.el.className).toBe('bars');
  });

  it('puts values beside each other, and hatches a null bar alone', () => {
    const { bars } = make({ small: true });
    bars.update({ columns: [[3, null], [1, 2]], side: true });
    const [first, second] = columnsOf(bars);
    expect(bars.el.className).toBe('bars small-bars');
    expect(classes(first)).toEqual(['column']);
    expect(bar(first, 0).className).toBe('');
    expect(vars(bar(first, 0))).toBe('100%');
    expect(bar(first, 1).className).toBe('unknown-area');
    expect(bar(second, 1).className).toBe('');
  });

  it('hatches a missing column', () => {
    const { bars } = make();
    bars.update({ columns: [[1], [2], [3]], missing: [1] });
    expect(classes(columnsOf(bars)[1])).toContain('unknown-area');
    expect(columnsOf(bars)[1].children).toHaveLength(0);
    expect(classes(columnsOf(bars)[0])).not.toContain('unknown-area');
  });

  it('draws the average as a dashed line and lifts the scale to it', () => {
    const { bars } = make();
    bars.update({ columns: [[2], [1]], average: 4 });
    const line = bars._average;
    expect(line.hidden).toBe(false);
    expect(vars(line)).toBe('100%');
    expect(vars(bar(columnsOf(bars)[0], 0))).toBe('50%');
    bars.update({ columns: [[2]] });
    expect(bars._average.hidden).toBe(true);
  });

  it('shows no value above a bar', () => {
    const { bars } = make();
    bars.update({ columns: [[4], [2]] });
    expect(columnsOf(bars).every((c) => c.children.every((n) => n.tagName === 'I'))).toBe(true);
  });

  it('leaves a column still to come empty', () => {
    const { bars } = make();
    bars.update({ columns: [[1], [null], [null]], missing: [1], ahead: [2] });
    expect(columnsOf(bars).map((c) => classes(c))).toEqual([['column', 'pile'], ['column', 'unknown-area'], ['column']]);
    expect(columnsOf(bars)[2].children).toHaveLength(0);
  });

  it('draws the average from the middle of the first column to that of the last, in the text colour', () => {
    const { bars } = make();
    bars.update({ columns: [[2], [1], [1], [1], [1]], average: 1 });
    expect(bars._average.style['--half']).toBe('10%');
    expect(STYLE).toMatch(/\.bars > \.area > \.average\s*{[^}]*left:\s*var\(--half\);\s*right:\s*var\(--half\);[^}]*border-top:\s*2px dashed var\(--primary-text-color\);/);
  });

  it('names a current column in bold without the line for now', () => {
    const { bars } = make();
    bars.update({ columns: [[1], [1]], labels: ['a', 'b'], current: 1 });
    expect(bars._ticks.map((t) => t.className)).toEqual(['', 'current']);
    expect(bars._now.hidden).toBe(true);
  });

  it('writes the axis, drops every second label but never the current one', () => {
    const { bars } = make();
    bars.update({ columns: [[1], [1], [1]], labels: ['a', 'b', 'c'], now: 1 });
    expect(bars._ticks.map((t) => t.textContent)).toEqual(['a', 'b', 'c']);
    expect(bars._ticks.map((t) => t.className)).toEqual(['', 'current', '']);
    expect(bars._ticks[1].style['--x']).toBe('50%');
    expect(bars._now.hidden).toBe(false);
    bars.update({ columns: [[1], [1], [1]], labels: ['a', 'b', 'c'] });
    expect(bars._now.hidden).toBe(true);
    // A week names every day, also where it is narrow.
    const names = (n) => Array.from({ length: n }, (_, i) => `n${i}`);
    bars.update({ columns: names(7).map(() => [1]), labels: names(7), current: 3 });
    expect(bars._ticks.some((t) => t.className === 'spare')).toBe(false);
    bars.update({ columns: names(12).map(() => [1]), labels: names(12), current: 11 });
    expect(bars._ticks.map((t) => t.className)).toEqual(Array.from({ length: 12 }, (_, i) => (i === 11 ? 'current' : i % 2 ? '' : 'spare')));
    // Without names no room is kept for them.
    bars.update({ columns: [[1]], labels: [] });
    expect(bars._scale.hidden).toBe(true);
  });

  it('copes with all values null and with all zero', () => {
    const { bars } = make();
    bars.update({ columns: [[null], [null]] });
    expect(columnsOf(bars).map((c) => classes(c).includes('unknown-area'))).toEqual([true, true]);
    bars.update({ columns: [[null, null], [null, null]], side: true });
    expect(columnsOf(bars)[0].children.map((c) => c.className)).toEqual(['unknown-area', 'unknown-area']);
    bars.update({ columns: [[0], [0]], average: 0 });
    expect(vars(bar(columnsOf(bars)[0], 0))).toBe('0%');
    expect(bars._average.hidden).toBe(true);
    bars.update({ columns: [] });
    expect(columnsOf(bars)).toHaveLength(0);
  });

  describe('reading', () => {
    const setup = () => {
      const r = make();
      const read = vi.fn((i) => ({ number: String(i + 1), text: `Sentence ${i + 1}` }));
      r.bars.update({
        columns: [[1], [2], [3]],
        read,
        rest: { number: '6', text: 'Together' },
      });
      return { ...r, read };
    };

    it('shows the rest first, and announces politely', () => {
      const { number, sentence } = setup();
      expect(number.textContent).toBe('6');
      expect(sentence.textContent).toBe('Together');
      expect(sentence.getAttribute('aria-live')).toBe('polite');
    });

    it('reads a column by click, pales the others and restores by a second click', () => {
      const { bars, number, sentence } = setup();
      columnsOf(bars)[1].click();
      expect(number.textContent).toBe('2');
      expect(sentence.textContent).toBe('Sentence 2');
      expect(classes(bars.el)).toContain('reading');
      expect(columnsOf(bars).map((c) => classes(c).includes('read'))).toEqual([false, true, false]);
      columnsOf(bars)[1].click();
      expect(number.textContent).toBe('6');
      expect(classes(bars.el)).not.toContain('reading');
      expect(columnsOf(bars).some((c) => classes(c).includes('read'))).toBe(false);
    });

    it('reads by the arrow keys of the focused chart and restores on Escape and blur', () => {
      const { bars, number, sentence } = setup();
      fire(bars.el, 'keydown', key('ArrowRight'));
      expect(sentence.textContent).toBe('Sentence 1');
      fire(bars.el, 'keydown', key('ArrowRight'));
      fire(bars.el, 'keydown', key('ArrowRight'));
      fire(bars.el, 'keydown', key('ArrowRight'));
      expect(number.textContent).toBe('3');
      fire(bars.el, 'keydown', key('ArrowLeft'));
      expect(number.textContent).toBe('2');
      fire(bars.el, 'keydown', key('Home'));
      expect(number.textContent).toBe('1');
      fire(bars.el, 'keydown', key('End'));
      expect(number.textContent).toBe('3');
      fire(bars.el, 'keydown', key('Escape'));
      expect(sentence.textContent).toBe('Together');
      fire(bars.el, 'keydown', key('ArrowLeft'));
      expect(number.textContent).toBe('3');
      fire(bars.el, 'blur');
      expect(number.textContent).toBe('6');
      expect(classes(bars.el)).not.toContain('reading');
    });

    it('keeps the reading across an update and leaves it when the column is gone', () => {
      const { bars, read, number } = setup();
      columnsOf(bars)[2].click();
      bars.update({ columns: [[1], [2], [3]], read, rest: { number: '6', text: '' } });
      expect(number.textContent).toBe('3');
      bars.update({ columns: [[1]], read, rest: { number: '1', text: '' } });
      expect(number.textContent).toBe('1');
    });

    it('does nothing without read', () => {
      const { bars, number } = make();
      bars.update({ columns: [[1]], rest: { number: '1', text: '' } });
      columnsOf(bars)[0].click();
      fire(bars.el, 'keydown', key('ArrowRight'));
      expect(number.textContent).toBe('1');
    });

    it('works with a readout line only', () => {
      const sentence = new FakeElement('p');
      const bars = new Bars({ sentence });
      bars.update({ columns: [[1]], read: () => ({ text: 'One' }) });
      columnsOf(bars)[0].click();
      expect(sentence.textContent).toBe('One');
    });
  });
});

describe('Bars line', () => {
  const make = () => new Bars({});
  const runs = (bars) => bars._series.children.map((p) => p.getAttribute('points'));

  it('is drawn on the scale of the bars, broken at null', () => {
    const bars = make();
    bars.update({ columns: [[2, 1], [4, 0], [1, 1], [0, 0]], side: true, line: [2, 4, null, 1] });
    expect(bars._series.hidden).toBe(false);
    // Four columns: x at 12.5, 37.5, 62.5, 87.5; the scale is 4.
    expect(runs(bars)).toEqual(['12.5,50 37.5,0', '87.5,75 87.5,75']);
  });

  it('draws one value as a dot: a run of two equal points', () => {
    const bars = make();
    bars.update({ columns: [[1], [1]], line: [null, 3] });
    expect(runs(bars)).toEqual(['75,0 75,0']);
  });

  it('is not there without values', () => {
    const bars = make();
    bars.update({ columns: [[1], [1]], line: [null, null] });
    expect(bars._series.hidden).toBe(true);
    expect(runs(bars)).toEqual([]);
    bars.update({ columns: [[1], [1]] });
    expect(bars._series.hidden).toBe(true);
  });

  it('draws a value below 0 at 0 and counts its own maximum into the scale', () => {
    const bars = make();
    bars.update({ columns: [[1], [1]], line: [-5, 2] });
    expect(runs(bars)).toEqual(['25,100 75,0']);
  });

  it('stays out of the way of touch', () => {
    expect(STYLE).toMatch(/\.bars > \.area > \.series\s*{[^}]*pointer-events:\s*none;/);
  });
});

describe('STYLE', () => {
  it('holds no fixed colour', () => {
    expect(STYLE).not.toMatch(/#[0-9a-f]{3,8}\b|\b(rgb|rgba|hsl|hsla)\(/i);
  });
});
