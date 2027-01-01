// The page in Node: pure helpers, texts, styles and version sync. No browser.
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  DEFAULT_TAB,
  PAGE_PREFIX,
  PAGE_TAG,
  PAGE_VERSION,
  TABS,
  languageOf,
  localeOf,
  nextTab,
  pathForTab,
  tabFromPath,
} from '../custom_components/lares/frontend/lares-page.js';
import {
  INITIAL_STATE,
  TodayView,
  cardFacts,
  clampNuces,
  errorCode,
  errorText,
  formatClock,
  formatMinutes,
  formatMoney,
  lockKind,
  resultStatus,
  timeRunning,
  usesAmPm,
  sliderMax,
  summaryText,
  todayModel,
} from '../custom_components/lares/frontend/page-today.js';
import { STYLE } from '../custom_components/lares/frontend/style.js';
import { TEXTS, fill, textsFor } from '../custom_components/lares/frontend/texts.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const FRONTEND = 'custom_components/lares/frontend';

const leafKeys = (obj, prefix = '') =>
  Object.entries(obj).flatMap(([key, value]) =>
    value && typeof value === 'object' ? leafKeys(value, `${prefix}${key}.`) : [`${prefix}${key}`],
  );

describe('metadata', () => {
  it('keeps PAGE_VERSION, package.json and manifest.json in sync', () => {
    const pkg = JSON.parse(read('package.json'));
    const manifest = JSON.parse(read('custom_components/lares/manifest.json'));
    expect(PAGE_VERSION).toBe(pkg.version);
    expect(PAGE_VERSION).toBe(manifest.version);
  });

  it('uses the element and address of ADR-0006', () => {
    expect(PAGE_TAG).toBe('lares-page');
    expect(PAGE_TAG).toMatch(/^[a-z][a-z0-9._]*-[a-z0-9._-]*$/);
    expect(PAGE_PREFIX).toBe('/lares');
  });

  it('loads in Node without defining an element', () => {
    expect(globalThis.customElements).toBeUndefined();
  });

  it('never writes markup from text', () => {
    for (const name of readdirSync(new URL(`../${FRONTEND}`, import.meta.url))) {
      expect(read(`${FRONTEND}/${name}`), name).not.toMatch(/\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML\(/);
    }
  });
});

describe('tabs and addresses', () => {
  it('has the four tabs, Today first', () => {
    expect(TABS).toEqual(['today', 'activity', 'rules', 'setup']);
    expect(DEFAULT_TAB).toBe('today');
  });

  it('reads the tab from the address', () => {
    expect(tabFromPath('/today')).toBe('today');
    expect(tabFromPath('/activity')).toBe('activity');
    expect(tabFromPath('/rules/')).toBe('rules');
    expect(tabFromPath('/setup/more')).toBe('setup');
  });

  it('knows no tab for the bare page or an unknown address', () => {
    expect(tabFromPath('')).toBeNull();
    expect(tabFromPath('/')).toBeNull();
    expect(tabFromPath(undefined)).toBeNull();
    expect(tabFromPath('/nothing')).toBeNull();
    expect(tabFromPath('/constructor')).toBeNull();
  });

  it('gives every tab an address of its own that leads back to it', () => {
    for (const tab of TABS) {
      const path = pathForTab('/lares', tab);
      expect(path).toBe(`/lares/${tab}`);
      expect(tabFromPath(path.slice('/lares'.length))).toBe(tab);
    }
    expect(pathForTab(undefined, 'rules')).toBe('/lares/rules');
  });
});

describe('keyboard', () => {
  it('moves with the arrow keys and wraps around', () => {
    expect(nextTab('today', 'ArrowRight')).toBe('activity');
    expect(nextTab('setup', 'ArrowRight')).toBe('today');
    expect(nextTab('today', 'ArrowLeft')).toBe('setup');
    expect(nextTab('rules', 'ArrowLeft')).toBe('activity');
  });

  it('jumps with Home and End', () => {
    expect(nextTab('rules', 'Home')).toBe('today');
    expect(nextTab('activity', 'End')).toBe('setup');
  });

  it('ignores other keys', () => {
    expect(nextTab('today', 'Enter')).toBeNull();
    expect(nextTab('today', 'a')).toBeNull();
    expect(nextTab(undefined, 'ArrowRight')).toBeNull();
  });
});

describe('texts', () => {
  it('has English and German with the same keys', () => {
    expect(Object.keys(TEXTS).sort()).toEqual(['de', 'en']);
    expect(leafKeys(TEXTS.de).sort()).toEqual(leafKeys(TEXTS.en).sort());
    for (const value of [...Object.values(TEXTS.en.tabs), ...Object.values(TEXTS.de.tabs)]) {
      expect(value).toBeTruthy();
    }
  });

  it('names every tab', () => {
    for (const texts of Object.values(TEXTS)) {
      expect(Object.keys(texts.tabs).sort()).toEqual([...TABS].sort());
    }
  });

  it('follows the language of the user, English otherwise', () => {
    expect(textsFor('de')).toBe(TEXTS.de);
    expect(textsFor('de-CH')).toBe(TEXTS.de);
    expect(textsFor('en-GB')).toBe(TEXTS.en);
    expect(textsFor('fr')).toBe(TEXTS.en);
    expect(textsFor(undefined)).toBe(TEXTS.en);
  });

  it('reads the language from Home Assistant', () => {
    expect(languageOf({ locale: { language: 'de' }, language: 'en' })).toBe('de');
    expect(languageOf({ language: 'de' })).toBe('de');
    expect(languageOf(undefined)).toBe('en');
  });

  it('reads the formats for numbers and times from Home Assistant', () => {
    const hass = { locale: { language: 'de', number_format: 'comma_decimal', time_format: '12' } };
    expect(localeOf(hass)).toEqual({ language: 'de', number_format: 'comma_decimal', time_format: '12' });
    expect(localeOf(undefined)).toEqual({ language: 'en', number_format: undefined, time_format: undefined });
  });
});

describe('style', () => {
  it('takes every colour from the theme, for light and dark', () => {
    expect(STYLE).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(STYLE).not.toMatch(/\b(rgb|rgba|hsl|hsla)\(/i);
  });

  it('is never wider than a phone of 360 px', () => {
    const widths = [...STYLE.matchAll(/(?:^|[\s;{])(min-width|width)\s*:\s*(\d+)px/g)];
    for (const [, property, px] of widths) {
      expect(Number(px), property).toBeLessThanOrEqual(360);
    }
    // The tabs share the width instead of pushing it.
    expect(STYLE).toMatch(/\[role='tab'\]\s*{[^}]*min-width:\s*0/);
    expect(STYLE).toMatch(/overflow-x:\s*hidden/);
  });

  it('keeps the names of the tabs whole', () => {
    // Seen on a real page: "Einrichtung" broke inside the word at 360 px.
    const tab = STYLE.match(/\[role='tab'\]\s*{([^}]*)}/)[1];
    expect(tab).not.toMatch(/overflow-wrap:\s*anywhere/);
    expect(tab).not.toMatch(/word-break:\s*break-all/);
    expect(tab).not.toMatch(/text-transform:\s*uppercase/);
    expect(tab).toMatch(/white-space:\s*nowrap/);
    // Four names at 14 px, about 8 px a letter at most, plus padding, fit
    // 360 px in both languages.
    for (const texts of Object.values(TEXTS)) {
      const letters = Object.values(texts.tabs).join('').length;
      expect(letters * 8 + TABS.length * 4).toBeLessThanOrEqual(360);
    }
  });
});

// -- the tab Today ------------------------------------------------------------

const en = TEXTS.en;
const NUX = { minutes: 5, money: 0.25, currency: 'EUR' };
const ENDS = '2027-01-01T17:30:00+00:00';
const alex = (over = {}) => ({
  id: 'alex',
  name: 'Alex',
  balance: 10,
  color: 0,
  tablet: { time_left: 25, ends_at: ENDS, screen_time_today: 65, bedtime: null },
  ...over,
});
const mia = (over = {}) => ({ id: 'mia', name: 'Mia', balance: 4, color: 2, ...over });
const parentView = (children = [alex(), mia()]) => ({ parent: true, children, nux: NUX });

describe('today: texts and numbers', () => {
  it('fills in values as text and leaves unknown keys', () => {
    expect(fill('{name} has {n}', { name: 'Alex', n: 3 })).toBe('Alex has 3');
    expect(fill('{name} {other}', { name: '<b>' })).toBe('<b> {other}');
  });

  it('writes minutes, and unknown never as 0', () => {
    expect(formatMinutes(25, en)).toBe('25 min');
    expect(formatMinutes(60, en)).toBe('1 h');
    expect(formatMinutes(65, en)).toBe('1 h 5 min');
    expect(formatMinutes(0, en)).toBe('0 min');
    expect(formatMinutes(null, en)).toBe('unknown');
    expect(formatMinutes(65, TEXTS.de)).toBe('1 Std. 5 Min.');
  });

  it('names every reason of the server in both languages', () => {
    const codes = [
      'connection_lost', 'not_loaded', 'unauthorized', 'not_found', 'not_enough_nuces', 'no_tablet',
      'release_running', 'time_left_unknown', 'tablet_refused', 'tablet_locked',
      'no_more_time', 'time_given_not_booked', 'lock_unknown', 'lock_not_confirmed',
    ];
    for (const texts of Object.values(TEXTS)) {
      for (const code of codes) expect(errorText(code, texts)).not.toBe(texts.errors.other);
      expect(errorText('something_new', texts)).toBe(texts.errors.other);
      expect(errorText(undefined, texts)).toBe(texts.errors.other);
    }
  });
});

describe('today: the slider', () => {
  it('ends at the balance', () => {
    expect(sliderMax(10)).toBe(10);
    expect(sliderMax(0)).toBe(0);
    expect(sliderMax(-3)).toBe(0);
    expect(clampNuces(12, 10)).toBe(10);
    expect(clampNuces(0, 10)).toBe(1);
    expect(clampNuces(3, 10)).toBe(3);
    expect(clampNuces(3, 0)).toBe(0);
    const panel = todayModel(parentView(), { ...INITIAL_STATE, nuces: 99 }, en, 'en').panel;
    expect(panel.slider).toMatchObject({ min: 1, max: 10, value: 10 });
  });

  it('leaves the uses out with nothing there, and says why', () => {
    const panel = todayModel(parentView([alex({ balance: 0 })]), INITIAL_STATE, en, 'en').panel;
    expect(panel.slider).toBeNull();
    // No dead "Pocket money: €0.00": the reason is enough.
    expect(panel.uses).toEqual([]);
    expect(panel.note).toContain('Alex');
    expect(panel.note).toBe(fill(en.today.nothingToUse, { name: 'Alex' }));
    // Stopping needs no Nuces.
    expect(panel.stop).not.toBeNull();
  });

  it('says what the number is worth for each use', () => {
    const panel = todayModel(parentView(), { ...INITIAL_STATE, nuces: 3 }, en, 'en').panel;
    expect(panel.uses.map((u) => u.use)).toEqual(['release', 'pay_out']);
    expect(panel.uses[0].text).toBe('Tablet: 15 min');
    expect(panel.uses[1].text).toBe('Pocket money: €0.75');
    const de = todayModel(parentView(), { ...INITIAL_STATE, nuces: 3 }, TEXTS.de, 'de').panel;
    expect(de.uses[1].text).toMatch(/^Taschengeld: 0,75\s€$/);
  });
});

describe('today: without a tablet', () => {
  it('leaves out its values and its button instead of showing them empty', () => {
    const facts = cardFacts(mia(), en, 'en');
    expect(facts.map((f) => f.key)).toEqual(['balance']);
    const panel = todayModel(parentView(), { ...INITIAL_STATE, chosen: 'mia' }, en, 'en').panel;
    expect(panel.uses.map((u) => u.use)).toEqual(['pay_out']);
    expect(panel.stop).toBeNull();
  });

  it('shows time left, until when, screen time and bedtime with a tablet', () => {
    const facts = cardFacts(alex(), en, 'en');
    expect(facts.map((f) => f.key)).toEqual(['balance', 'timeLeft', 'screenTime', 'bedtime']);
    expect(facts[1].value).toMatch(/^25 min, until \d\d:\d\d/);
    expect(facts[2].value).toBe('1 h 5 min');
    expect(facts[3].value).toBe('unknown');
    const stopped = cardFacts(alex({ tablet: { ...alex().tablet, time_left: 0, ends_at: null } }), en, 'en');
    expect(stopped[1].value).toBe('0 min');
  });

  it('offers Stop tablet only while time is running', () => {
    expect(todayModel(parentView(), INITIAL_STATE, en, 'en').panel.stop).not.toBeNull();
    const idle = parentView([alex({ tablet: { ...alex().tablet, time_left: 0, ends_at: null } })]);
    expect(todayModel(idle, INITIAL_STATE, en, 'en').panel.stop).toBeNull();
  });

  it('counts minutes of the daily limit as time left, not as running', () => {
    // Seen in a browser: 25 minutes of the daily limit and no bonus showed
    // "running" and a Stop tablet with nothing to stop.
    const limit = alex({ tablet: { ...alex().tablet, time_left: 25, ends_at: null } });
    expect(timeRunning(limit)).toBe(false);
    expect(cardFacts(limit, en, 'en')[1].value).toBe('25 min');
    expect(todayModel(parentView([limit]), INITIAL_STATE, en, 'en').panel.stop).toBeNull();
    expect(summaryText([limit], en, 'en')).toBe('No tablet time is running. Every child has Nuces.');
    expect(timeRunning(alex())).toBe(true);
  });
});

describe('today: lock and unlock', () => {
  const withLock = (locked, time_left = 25) => alex({ tablet: { ...alex().tablet, time_left, locked } });

  it('follows the real lock, not whether time is left', () => {
    expect(lockKind(withLock(false))).toBe('lock');
    // Used up or in bedtime, but not locked: still Lock.
    expect(lockKind(withLock(false, 0))).toBe('lock');
    expect(lockKind(withLock(true))).toBe('unlock');
    expect(lockKind(withLock(true, 0))).toBe('unlock');
  });

  it('offers no button while the state is unknown or without a tablet', () => {
    expect(lockKind(withLock(null))).toBeNull();
    expect(lockKind(alex())).toBeNull();
    expect(lockKind(mia())).toBeNull();
    const model = todayModel(parentView([withLock(null), mia()]), INITIAL_STATE, en, 'en');
    expect(model.cards.map((card) => card.controls.lock)).toEqual([null, null]);
  });

  it('is for parents only', () => {
    const model = todayModel({ parent: false, children: [withLock(false)], nux: NUX }, INITIAL_STATE, en, 'en');
    expect(model.cards[0].controls).toBeNull();
  });

  it('names the child for screen readers', () => {
    const card = todayModel(parentView([withLock(true)]), INITIAL_STATE, en, 'en').cards[0];
    expect(card.controls.lock).toEqual({
      kind: 'unlock',
      text: 'Unlock',
      label: 'Unlock the tablet of Alex',
      disabled: false,
    });
  });

  it('says the result, or that it is not confirmed', () => {
    expect(resultStatus('lock', alex(), { result: { locked: true } }, en, 'en')).toEqual({
      tone: 'ok',
      text: 'The tablet of Alex is locked.',
      place: 'card',
    });
    const late = resultStatus('unlock', alex(), { error: { code: 'lock_not_confirmed' } }, en, 'en');
    expect(late).toEqual({ tone: 'error', text: `Not unlocked: ${en.errors.lock_not_confirmed}`, place: 'card' });
  });
});

describe('today: the sentence on top', () => {
  it('says what runs and who needs attention', () => {
    expect(summaryText([alex(), mia({ balance: 0 })], en, 'en')).toBe(
      'Tablet time is running for Alex. No Nuces left: Mia.',
    );
    expect(summaryText([mia()], en, 'en')).toBe('Every child has Nuces.');
    const idle = alex({ tablet: { ...alex().tablet, time_left: 0, ends_at: null } });
    expect(summaryText([idle, mia()], en, 'en')).toBe('No tablet time is running. Every child has Nuces.');
  });
});

describe('today: only parents get controls', () => {
  it('gives a child or anybody else cards without controls', () => {
    for (const parent of [false, undefined]) {
      const model = todayModel({ parent, children: [alex()], nux: NUX }, INITIAL_STATE, en, 'en');
      expect(model.panel).toBeNull();
      expect(model.cards[0].controls).toBeNull();
      expect(model.cards[0].facts.length).toBe(4);
    }
  });

  it('knows loading, not loaded and no children', () => {
    expect(todayModel(undefined, INITIAL_STATE, en, 'en').message).toBe(en.today.loading);
    expect(todayModel(null, INITIAL_STATE, en, 'en').message).toBe(en.today.notLoaded);
    expect(todayModel({ parent: true, children: [], nux: NUX }, INITIAL_STATE, en, 'en').message).toBe(
      en.today.noChildren,
    );
  });
});

describe('today: results', () => {
  it('tells the result of a release, or the reason', () => {
    const ok = resultStatus('release', alex(), { result: { minutes: 15, ends_at: null, time_left: 40 } }, en, 'en');
    expect(ok).toEqual({ tone: 'ok', text: 'Released 15 min for Alex. 40 min left.', place: 'panel' });
    const failed = resultStatus('release', alex(), { error: { code: 'tablet_locked' } }, en, 'en');
    expect(failed.tone).toBe('error');
    // In words, not in colour only.
    expect(failed.text).toBe(`Not released: ${en.errors.tablet_locked}`);
  });

  it('says a stop only once the tablet shows it', () => {
    expect(resultStatus('stop', alex(), { result: { stopped: true } }, en, 'en').text).toBe(
      fill(en.today.stopped, { name: 'Alex' }),
    );
    expect(resultStatus('stop', alex(), { result: { stopped: false } }, en, 'en').text).toBe(
      fill(en.today.stopNotSeen, { name: 'Alex' }),
    );
  });

  it('says that nobody knows whether Nuces were booked when the connection is lost', () => {
    // What home-assistant-js-websocket rejects with (docs/upstream.md).
    const lost = { type: 'result', success: false, error: { code: 3, message: 'Connection lost' } };
    expect(errorCode(lost)).toBe('connection_lost');
    expect(errorCode(3)).toBe('connection_lost');
    expect(errorCode({ code: 'no_more_time', message: 'x' })).toBe('no_more_time');
    for (const kind of ['release', 'pay_out', 'give', 'take']) {
      const status = resultStatus(kind, alex(), { error: { code: 'connection_lost' } }, en, 'en');
      expect(status.text).toBe(fill(en.today.unknownIfBooked, { name: 'Alex' }));
      expect(status.text).not.toContain(en.errors.other);
    }
    const stop = resultStatus('stop', alex(), { error: { code: 'connection_lost' } }, en, 'en');
    expect(stop.text).toBe(`Not stopped: ${en.errors.connection_lost}`);
  });
});

describe('today: the formats of the user', () => {
  // 17:30 where the test runs, so the hour does not depend on the time zone.
  const evening = new Date(2027, 0, 1, 17, 30).toISOString();

  it('writes numbers as set in Home Assistant, not by the language alone', () => {
    expect(formatMoney(1234.5, 'EUR', 'de')).toMatch(/^1\.234,50\s€$/);
    expect(formatMoney(1234.5, 'EUR', { language: 'de', number_format: 'comma_decimal' })).toBe('€1,234.50');
    expect(formatMoney(1234.5, 'EUR', { language: 'en', number_format: 'decimal_comma' })).toMatch(/^1\.234,50\s€$/);
    expect(formatMoney(1234.5, 'EUR', { language: 'en', number_format: 'none' })).toBe('€1234.50');
    expect(formatMoney(0.75, 'EUR', { language: 'en', number_format: 'language' })).toBe('€0.75');
    const panel = todayModel(
      parentView(),
      { ...INITIAL_STATE, nuces: 3 },
      TEXTS.de,
      { language: 'de', number_format: 'comma_decimal' },
    ).panel;
    expect(panel.uses[1].text).toBe('Taschengeld: €0.75');
  });

  it('writes times as set in Home Assistant', () => {
    expect(usesAmPm({ language: 'de', time_format: '12' })).toBe(true);
    expect(usesAmPm({ language: 'en', time_format: '24' })).toBe(false);
    expect(usesAmPm({ language: 'en-US', time_format: 'language' })).toBe(true);
    expect(usesAmPm('de')).toBe(false);
    expect(formatClock(evening, { language: 'en-US', time_format: '24' })).toBe('17:30');
    expect(formatClock(evening, { language: 'de', time_format: '12' })).toMatch(/^05:30\s?(PM|nachm\.)$/);
    expect(formatClock(evening, 'de')).toBe('17:30');
    const card = todayModel(
      parentView([alex({ tablet: { ...alex().tablet, ends_at: evening } })]),
      INITIAL_STATE,
      en,
      { language: 'en-US', time_format: '24' },
    ).cards[0];
    expect(card.facts[1].value).toBe('25 min, until 17:30');
  });
});

// A DOM just big enough for TodayView: elements, children, attributes, clicks.
class FakeElement {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.children = [];
    this.attributes = {};
    this.dataset = {};
    this.listeners = {};
    this.hidden = false;
    this.disabled = false;
    this.textContent = '';
    this.parent = null;
    this.style = { setProperty: (key, value) => (this.style[key] = value) };
  }
  append(...nodes) {
    for (const node of nodes) {
      node.remove();
      node.parent = this;
      this.children.push(node);
    }
  }
  insertBefore(node, ref) {
    node.remove();
    node.parent = this;
    const index = ref ? this.children.indexOf(ref) : -1;
    if (index < 0) this.children.push(node);
    else this.children.splice(index, 0, node);
  }
  remove() {
    if (!this.parent) return;
    this.parent.children.splice(this.parent.children.indexOf(this), 1);
    this.parent = null;
  }
  replaceChildren(...nodes) {
    for (const child of [...this.children]) child.remove();
    this.append(...nodes);
  }
  setAttribute(key, value) {
    this.attributes[key] = String(value);
  }
  getAttribute(key) {
    return this.attributes[key] ?? null;
  }
  addEventListener(type, listener) {
    (this.listeners[type] ??= []).push(listener);
  }
  click() {
    if (!this.disabled) for (const listener of this.listeners.click ?? []) listener();
  }
  focus() {
    globalThis.document.activeElement = this;
  }
  *visible() {
    if (this.hidden) return;
    yield this;
    for (const child of this.children) yield* child.visible();
  }
}

describe('today: the view in a page', () => {
  let calls;
  let answers;

  beforeEach(() => {
    globalThis.document = { createElement: (tag) => new FakeElement(tag) };
    calls = [];
    answers = [];
  });
  afterEach(() => {
    delete globalThis.document;
  });

  const mount = (view) => {
    const container = new FakeElement('section');
    const today = new TodayView(container, (msg) => {
      calls.push(msg);
      return new Promise((resolve, reject) => answers.push({ resolve, reject }));
    });
    today.update(view, en, 'en');
    return today;
  };
  const buttons = (today) => [...today.root.visible()].filter((el) => el.tagName === 'BUTTON');
  const buttonNamed = (today, text) => buttons(today).find((el) => el.textContent === text);
  const statuses = (root) => [...root.visible()].filter((el) => el.getAttribute('role') === 'status');
  // The one status line that says something.
  const status = (today) => statuses(today.root).find((el) => el.textContent) ?? { textContent: '', dataset: {} };
  const panelOf = (today) => [...today.root.visible()].find((el) => el.tagName === 'SECTION');
  const cardOf = (today, name) =>
    [...today.root.visible()].find((el) => el.tagName === 'LI' && el.children[0].children[1].textContent === name);
  const off = (el) => el.getAttribute('aria-disabled') === 'true';
  const slider = (today) => [...today.root.visible()].find((el) => el.tagName === 'INPUT');
  const slide = (today, value) => {
    const input = slider(today);
    input.value = String(value);
    for (const listener of input.listeners.input) listener();
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

  it('shows a release under way until the server answers, then the result', async () => {
    const today = mount(parentView());
    buttonNamed(today, 'Tablet: 5 min').click();
    expect(calls).toEqual([{ type: 'lares/release', child: 'alex', nuces: 1 }]);
    expect(status(today).textContent).toContain('Releasing 5 min');
    expect(today.root.getAttribute('aria-busy')).toBe('true');
    // Everything that changes something for Alex is off while it runs;
    // Mia is not held up (ADR-0005: one release per child).
    expect(buttons(today).filter((el) => !off(el)).map((el) => el.textContent)).toEqual(['Use', '−1', '+1', 'Use']);

    answers[0].resolve({ minutes: 5, ends_at: null, time_left: 30, balance: 9 });
    await settle();
    expect(status(today).textContent).toBe('Released 5 min for Alex. 30 min left.');
    expect(today.root.getAttribute('aria-busy')).toBe('false');
  });

  it('shows the reason when a release fails', async () => {
    const today = mount(parentView());
    buttonNamed(today, 'Tablet: 5 min').click();
    answers[0].reject({ code: 'no_more_time', message: 'x' });
    await settle();
    expect(status(today).textContent).toBe(`Not released: ${en.errors.no_more_time}`);
    expect(status(today).dataset.tone).toBe('error');
  });

  it('asks once before it pays out', async () => {
    const today = mount(parentView());
    buttonNamed(today, 'Pocket money: €0.25').click();
    expect(calls).toEqual([]);
    const yes = buttonNamed(today, 'Pay out');
    expect(globalThis.document.activeElement).toBe(yes);
    yes.click();
    expect(calls).toEqual([{ type: 'lares/book', child: 'alex', use: 'pay_out', nuces: 1 }]);
    answers[0].resolve({ nuces: 1, balance: 9, money: 0.25, value: 0.25 });
    await settle();
    expect(status(today).textContent).toBe('Paid out €0.25 to Alex. Alex has 9 Nuces left.');
    expect(buttonNamed(today, 'Pay out')).toBeUndefined();
  });

  it('cancels a pay out without booking', () => {
    const today = mount(parentView());
    buttonNamed(today, 'Pocket money: €0.25').click();
    buttonNamed(today, 'Cancel').click();
    expect(calls).toEqual([]);
    expect(buttonNamed(today, 'Pay out')).toBeUndefined();
  });

  it('gives and takes one Nux from a card, and Use picks the child', () => {
    const today = mount(parentView());
    const [, mias] = buttons(today).filter((el) => el.textContent === '+1');
    mias.click();
    expect(calls).toEqual([{ type: 'lares/book', child: 'mia', use: 'give', nuces: 1 }]);
    answers[0].resolve({ balance: 5 });

    const uses = buttons(today).filter((el) => el.textContent === 'Use');
    uses[1].click();
    expect(uses[1].getAttribute('aria-pressed')).toBe('true');
    expect(uses[0].getAttribute('aria-pressed')).toBe('false');
    // Mia has no tablet: no tablet button, no stop.
    expect(buttons(today).some((el) => el.textContent.startsWith('Tablet'))).toBe(false);
    expect(buttonNamed(today, 'Stop tablet')).toBeUndefined();
  });

  const locked = (value) => alex({ tablet: { ...alex().tablet, locked: value } });

  it('shows a lock under way until the tablet reports it, then the new button', async () => {
    const today = mount(parentView([locked(false), mia()]));
    buttonNamed(today, 'Lock').click();
    expect(calls).toEqual([{ type: 'lares/lock_tablet', child: 'alex' }]);
    expect(status(today).textContent).toBe('Locking the tablet of Alex. This usually takes 5 to 25 seconds.');
    expect(today.root.getAttribute('aria-busy')).toBe('true');
    expect(off(buttonNamed(today, 'Lock'))).toBe(true);

    // The server sends the new view before it answers.
    today.update(parentView([locked(true), mia()]), en, 'en');
    answers[0].resolve({ locked: true });
    await settle();
    expect(status(today).textContent).toBe('The tablet of Alex is locked.');
    expect(buttonNamed(today, 'Lock')).toBeUndefined();
    buttonNamed(today, 'Unlock').click();
    expect(calls[1]).toEqual({ type: 'lares/unlock_tablet', child: 'alex' });
  });

  it('says after 90 s that a lock is not confirmed', async () => {
    const today = mount(parentView([locked(false)]));
    buttonNamed(today, 'Lock').click();
    answers[0].reject({ code: 'lock_not_confirmed', message: 'x' });
    await settle();
    expect(status(today).textContent).toBe(`Not locked: ${en.errors.lock_not_confirmed}`);
    expect(status(today).dataset.tone).toBe('error');
  });

  it('offers no lock button while the lock state is unknown', () => {
    const today = mount(parentView([locked(null)]));
    expect(buttonNamed(today, 'Lock')).toBeUndefined();
    expect(buttonNamed(today, 'Unlock')).toBeUndefined();
  });

  it('shows no control at all to anybody but a parent', () => {
    const today = mount({ parent: false, children: [locked(true)], nux: NUX });
    expect(buttons(today)).toEqual([]);
    expect([...today.root.visible()].some((el) => el.tagName === 'INPUT')).toBe(false);
  });

  it('answers in the panel right below the buttons, not somewhere out of sight', () => {
    const today = mount(parentView());
    buttonNamed(today, 'Tablet: 5 min').click();
    const panel = panelOf(today);
    const [line] = statuses(panel);
    expect(line.textContent).toContain('Releasing 5 min');
    const actions = panel.children.findIndex((el) => el.children.includes(buttonNamed(today, 'Tablet: 5 min')));
    const visibleAfter = panel.children.slice(actions + 1).filter((el) => !el.hidden);
    expect(visibleAfter).toEqual([line]);
    // Nothing at the end of the page, below every card and the panel.
    expect(today.root.children.some((el) => el.getAttribute('role') === 'status')).toBe(false);
  });

  it('answers on the card for the buttons of a card', async () => {
    const today = mount(parentView());
    const mias = buttons(today).filter((el) => el.textContent === '+1')[1];
    mias.click();
    const card = cardOf(today, 'Mia');
    expect(card.children.at(-1).getAttribute('role')).toBe('status');
    expect(card.children.at(-1).textContent).toBe('Booking for Mia…');
    answers[0].resolve({ balance: 5 });
    await settle();
    expect(card.children.at(-1).textContent).toBe('Mia now has 5 Nuces.');
    expect(statuses(panelOf(today)).every((el) => !el.textContent)).toBe(true);
  });

  it('keeps the focus on +1 while it books, and takes no second click meanwhile', async () => {
    const today = mount(parentView());
    const give = buttons(today).find((el) => el.textContent === '+1');
    give.focus();
    give.click();
    // A disabled button loses the keyboard focus; this one only says it is off.
    expect(give.disabled).toBe(false);
    expect(off(give)).toBe(true);
    expect(globalThis.document.activeElement).toBe(give);
    give.click();
    expect(calls.length).toBe(1);
    answers[0].resolve({ balance: 11 });
    await settle();
    expect(off(give)).toBe(false);
    expect(globalThis.document.activeElement).toBe(give);
    give.click();
    expect(calls.length).toBe(2);
  });

  it('lets another child be booked while a release waits', async () => {
    const sam = alex({ id: 'sam', name: 'Sam', color: 1 });
    const today = mount(parentView([alex(), sam]));
    buttonNamed(today, 'Tablet: 5 min').click();
    const [, samsTake] = buttons(today).filter((el) => el.textContent === '−1');
    const [, samsGive] = buttons(today).filter((el) => el.textContent === '+1');
    samsTake.click();
    answers[1].resolve({ balance: 9 });
    await settle();
    samsGive.click();
    expect(calls.slice(1)).toEqual([
      { type: 'lares/book', child: 'sam', use: 'take', nuces: 1 },
      { type: 'lares/book', child: 'sam', use: 'give', nuces: 1 },
    ]);
    answers[2].resolve({ balance: 10 });
    await settle();
    // Use of Sam works too: its tablet button is free while Alex waits.
    buttons(today).filter((el) => el.textContent === 'Use')[1].click();
    buttonNamed(today, 'Tablet: 5 min').click();
    expect(calls[3]).toEqual({ type: 'lares/release', child: 'sam', nuces: 1 });
    // Alex stays busy until the answer.
    const [alexGive] = buttons(today).filter((el) => el.textContent === '+1');
    alexGive.click();
    expect(calls.length).toBe(4);
  });

  it('puts the slider back to 1 when another child is chosen', () => {
    const today = mount(parentView([alex(), alex({ id: 'sam', name: 'Sam' })]));
    slide(today, 5);
    expect(slider(today).value).toBe('5');
    const uses = buttons(today).filter((el) => el.textContent === 'Use');
    uses[0].click(); // the same child keeps it
    expect(slider(today).value).toBe('5');
    uses[1].click();
    expect(slider(today).value).toBe('1');
    expect(buttonNamed(today, 'Tablet: 5 min')).toBeDefined();
  });

  it('puts the slider back to 1 after a booking', async () => {
    const today = mount(parentView());
    slide(today, 4);
    buttonNamed(today, 'Tablet: 20 min').click();
    answers[0].resolve({ minutes: 20, ends_at: null, time_left: 45, balance: 6 });
    await settle();
    expect(slider(today).value).toBe('1');
    slide(today, 2);
    buttonNamed(today, 'Pocket money: €0.50').click();
    buttonNamed(today, 'Pay out').click();
    answers[1].resolve({ nuces: 2, balance: 4, money: 0.5, value: 0.25 });
    await settle();
    expect(slider(today).value).toBe('1');
  });

  it('keeps the slider after a failed booking', async () => {
    const today = mount(parentView());
    slide(today, 4);
    buttonNamed(today, 'Tablet: 20 min').click();
    answers[0].reject({ code: 'no_more_time', message: 'x' });
    await settle();
    expect(slider(today).value).toBe('4');
  });

  it('shows no old error under the question before paying out', async () => {
    const today = mount(parentView());
    buttonNamed(today, 'Tablet: 5 min').click();
    answers[0].reject({ code: 'no_more_time', message: 'x' });
    await settle();
    expect(status(today).dataset.tone).toBe('error');
    buttonNamed(today, 'Pocket money: €0.25').click();
    expect(buttonNamed(today, 'Pay out')).toBeDefined();
    expect(statuses(panelOf(today)).map((el) => el.textContent)).toEqual(['']);
  });

  it('shows no use buttons without Nuces', () => {
    const today = mount(parentView([alex({ balance: 0, tablet: { ...alex().tablet, ends_at: null } })]));
    expect(buttons(today).some((el) => el.textContent.startsWith('Pocket money'))).toBe(false);
    expect(buttons(today).some((el) => el.textContent.startsWith('Tablet:'))).toBe(false);
    expect([...panelOf(today).visible()].some((el) => el.textContent === fill(en.today.nothingToUse, { name: 'Alex' }))).toBe(true);
  });

  it('says that the booking is not known when the connection is lost during a release', async () => {
    const today = mount(parentView());
    buttonNamed(today, 'Tablet: 5 min').click();
    // A restart: home-assistant-js-websocket rejects every open command so.
    answers[0].reject({ type: 'result', success: false, error: { code: 3, message: 'Connection lost' } });
    await settle();
    expect(status(today).textContent).toBe(fill(en.today.unknownIfBooked, { name: 'Alex' }));
    expect(status(today).textContent).not.toContain(en.errors.other);
  });

  it('writes names as text', () => {
    const today = mount(parentView([alex({ name: '<img src=x onerror=alert(1)>' })]));
    const texts = [...today.root.visible()].map((el) => el.textContent);
    expect(texts).toContain('<img src=x onerror=alert(1)>');
  });
});
