// The blocks several tabs share, in Node with a fake DOM.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  button,
  leadRow,
  personLetter,
  roundSymbol,
  selectControl,
  settingRow,
  setOff,
  stepper,
  switchControl,
  wayBack,
} from '../custom_components/lares/frontend/blocks.js';
import * as today from '../custom_components/lares/frontend/page-today.js';
import * as blocks from '../custom_components/lares/frontend/blocks.js';
import { DRAWN, SYMBOLS, symbol } from '../custom_components/lares/frontend/symbols.js';
import { FakeElement, fakeDocument } from './fake-dom.js';

const NEW_SYMBOLS = [
  'arrow-left',
  'chevron-down',
  'cash',
  'stop',
  'chart-bar',
  'weather-night',
  'timer-sand',
  'account-group',
  'account',
  'check-circle',
  'exclamation-thick',
  'help',
];

beforeEach(() => {
  globalThis.document = fakeDocument();
});

const pathOf = (svg) => svg.children[0];

describe('symbols', () => {
  it.each(NEW_SYMBOLS)('draws %s', (name) => {
    expect(SYMBOLS[name]).toMatch(/^M/);
    expect(pathOf(symbol(name)).getAttribute('d')).toBe(SYMBOLS[name]);
    expect(pathOf(symbol(name)).getAttribute('transform')).toBeNull();
  });

  it('draws the hazelnut with its transform, outside of the Material Design Icons', () => {
    expect(SYMBOLS.hazelnut).toBeUndefined();
    const path = pathOf(symbol('hazelnut'));
    expect(path.getAttribute('d')).toBe(DRAWN.hazelnut.d);
    expect(path.getAttribute('transform')).toBe('translate(12 12.6) scale(0.155)');
  });
});

describe('the helpers moved from Today', () => {
  it('are still exported by page-today.js, the same functions', () => {
    for (const name of [
      'LOADING_DELAY', 'element', 'spoken', 'button', 'setOff', 'setBusy', 'answerLine',
      'showAnswer', 'wordsIn', 'showWords', 'Placeholder', 'EmptyState',
    ]) {
      expect(today[name], name).toBeDefined();
      expect(today[name], name).toBe(blocks[name]);
    }
  });
});

describe('the class of − and +', () => {
  it('is plus-minus, so .steps stays free for the wizard of design.js', async () => {
    const { STYLE } = await import('../custom_components/lares/frontend/style.js');
    expect(STYLE).not.toMatch(/\.steps\b/);
    expect(STYLE).toMatch(/\.plus-minus\s*{/);
  });
});

describe('way back', () => {
  it('has a round button with a name, a title to focus, and a fact', () => {
    const onBack = vi.fn();
    const way = wayBack({ label: 'Back to Setup', title: '<b>Alex</b>', fact: '3 Nuces', onBack });
    expect(way.el.className).toBe('way-back');
    expect(way.back.className).toBe('button round-only');
    expect(way.back.getAttribute('aria-label')).toBe('Back to Setup');
    expect(pathOf(way.back.children[0]).getAttribute('d')).toBe(SYMBOLS['arrow-left']);
    expect(way.heading.tagName).toBe('H2');
    expect(way.heading.tabIndex).toBe(-1);
    expect(way.heading.textContent).toBe('<b>Alex</b>');
    expect(way.heading.children).toHaveLength(0);
    way.back.click();
    expect(onBack).toHaveBeenCalledOnce();
    way.update({ title: 'Sam', fact: '' });
    expect(way.heading.textContent).toBe('Sam');
  });
});

describe('rows', () => {
  it('leads on with a button, a name, a line below and an arrow', () => {
    const onClick = vi.fn();
    const row = leadRow({ lead: roundSymbol('cash'), name: 'Mia <i>', small: 'Nuces', onClick });
    expect(row.el.tagName).toBe('BUTTON');
    expect(row.el.className).toBe('row');
    const [lead, text, arrow] = row.el.children;
    expect(lead.className).toBe('round');
    expect(text.className).toBe('text');
    expect(text.children[0].textContent).toBe('Mia <i>');
    expect(text.children[1].className).toBe('small');
    expect(pathOf(arrow).getAttribute('d')).toBe(SYMBOLS['chevron-right']);
    row.el.click();
    expect(onClick).toHaveBeenCalledOnce();
    row.update('Alex', '');
    expect(text.children[0].textContent).toBe('Alex');
    expect(text.children[1].hidden).toBe(true);
  });

  it('holds a setting with its control at the end', () => {
    const sw = switchControl({ label: 'Daily Nuces', checked: true });
    const row = settingRow({ lead: personLetter('A', '#1565C0'), name: 'Daily Nuces', small: 'each day', control: sw.el });
    expect(row.el.tagName).toBe('DIV');
    expect(row.el.className).toBe('row setting');
    const [lead, text, control] = row.el.children;
    expect(lead.className).toBe('person');
    expect(lead.textContent).toBe('A');
    expect(lead.getAttribute('aria-hidden')).toBe('true');
    expect(text.className).toBe('text');
    expect(control.className).toBe('control');
    expect(control.children[0]).toBe(sw.el);
  });
});

describe('switch', () => {
  it('has the role, the state and the name of its row', () => {
    const onChange = vi.fn();
    const sw = switchControl({ label: 'Daily Nuces', checked: false, onChange });
    expect(sw.el.className).toBe('switch');
    expect(sw.el.getAttribute('role')).toBe('switch');
    expect(sw.el.getAttribute('aria-label')).toBe('Daily Nuces');
    expect(sw.el.getAttribute('aria-checked')).toBe('false');
    sw.el.click();
    expect(sw.el.getAttribute('aria-checked')).toBe('true');
    expect(onChange).toHaveBeenCalledWith(true);
  });

  it('shows its old state when it is set back', () => {
    const sw = switchControl({ label: 'x', checked: false, onChange: () => {} });
    sw.el.click();
    expect(sw.el.getAttribute('aria-checked')).toBe('true');
    sw.set(false);
    expect(sw.el.getAttribute('aria-checked')).toBe('false');
  });
});

describe('stepper', () => {
  const make = (options = {}) =>
    stepper({ value: 5, min: 4, max: 6, step: 1, format: (v) => `${v} min`, minusLabel: 'Less', plusLabel: 'More', ...options });

  it('has two round buttons around an announced value', () => {
    const s = make();
    expect(s.el.className).toBe('stepper');
    const [minus, value, plus] = s.el.children;
    expect(minus.className).toBe('button round-only');
    expect(minus.getAttribute('aria-label')).toBe('Less');
    expect(pathOf(minus.children[0]).getAttribute('d')).toBe(SYMBOLS.minus);
    expect(value.className).toBe('value');
    expect(value.getAttribute('aria-live')).toBe('polite');
    expect(value.textContent).toBe('5 min');
    expect(pathOf(plus.children[0]).getAttribute('d')).toBe(SYMBOLS.plus);
  });

  it('stops at min and max, and keeps the focus', () => {
    const onChange = vi.fn();
    const s = make({ onChange });
    s.minus.focus();
    s.minus.click();
    expect(onChange).toHaveBeenLastCalledWith(4);
    expect(s.value.textContent).toBe('4 min');
    expect(s.minus.getAttribute('aria-disabled')).toBe('true');
    expect(s.minus.disabled).toBe(false);
    expect(globalThis.document.activeElement).toBe(s.minus);
    s.minus.click();
    expect(onChange).toHaveBeenCalledTimes(1);
    s.plus.click();
    s.plus.click();
    expect(s.value.textContent).toBe('6 min');
    expect(s.plus.getAttribute('aria-disabled')).toBe('true');
    expect(s.minus.getAttribute('aria-disabled')).toBe('false');
    s.plus.click();
    expect(onChange).toHaveBeenCalledTimes(3);
  });

  it('starts off at an end', () => {
    const s = make({ value: 6 });
    expect(s.plus.getAttribute('aria-disabled')).toBe('true');
    s.set(5);
    expect(s.plus.getAttribute('aria-disabled')).toBe('false');
  });
});

describe('select', () => {
  it('is a native select with an arrow, and its text goes in as text', () => {
    const onChange = vi.fn();
    const s = selectControl({
      label: 'Use',
      options: [{ value: 'a', label: '<b>Tablet</b>' }, { value: 'b', label: 'Money' }],
      value: 'b',
      onChange,
    });
    expect(s.el.className).toBe('select');
    const [select, arrow] = s.el.children;
    expect(select.tagName).toBe('SELECT');
    expect(select.getAttribute('aria-label')).toBe('Use');
    expect(select.children.map((o) => o.textContent)).toEqual(['<b>Tablet</b>', 'Money']);
    expect(select.value).toBe('b');
    expect(pathOf(arrow).getAttribute('d')).toBe(SYMBOLS['chevron-down']);
    select.value = 'a';
    for (const listener of select.listeners.change) listener();
    expect(onChange).toHaveBeenCalledWith('a');
  });
});

describe('round and person', () => {
  it('draw a symbol and a letter', () => {
    expect(roundSymbol('account').className).toBe('round');
    expect(pathOf(roundSymbol('account').children[0]).getAttribute('d')).toBe(SYMBOLS.account);
    expect(personLetter('M').className).toBe('person');
  });

  it('button and setOff keep working as before', () => {
    const fn = vi.fn();
    const b = button('x', fn);
    setOff(b, true);
    b.click();
    expect(fn).not.toHaveBeenCalled();
    expect(b).toBeInstanceOf(FakeElement);
  });
});
