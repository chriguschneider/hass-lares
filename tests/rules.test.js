// The rules for everybody in Setup, as rows that work at once, in Node; and what
// the rules do on Today. Removed with the tab Rules (#90): the tests of its
// fields (parseWhole, parseMoney, checkDraft, savedMoney, rulesModel), of its
// draft and of Save, its two columns and the line of 30 days.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STEPPER_DELAY } from '../custom_components/lares/frontend/blocks.js';
import { SetupView, resolveSetupPath, setupModel } from '../custom_components/lares/frontend/page-setup.js';
import { refusalValues, resultStatus, todayModel } from '../custom_components/lares/frontend/page-today.js';
import { MAX_MINUTES, fieldsOf, nextLimit, nextMoney, rulesMessage, rulesSummary } from '../custom_components/lares/frontend/setup-rules.js';
import { STYLE } from '../custom_components/lares/frontend/style.js';
import { TEXTS } from '../custom_components/lares/frontend/texts.js';
import { FakeElement, fakeDocument, wordsOf } from './fake-dom.js';

// Money comes with a no-break space between the code and the number.
const plain = (text) => text.replace(/\u00a0/g, ' ');

const en = TEXTS.en;
const de = TEXTS.de;

const CHILDREN = [
  { id: 'alex', name: 'Alex', color: 0, balance: 10, nuces_per_day: 2, tablet: { time_left: 20 } },
  { id: 'sam', name: 'Sam', color: 1, balance: -2, nuces_per_day: 1 },
];
const RULES = { tablet: true, pocket_money: true, tablet_limit: null };
const view = (over = {}) => ({
  access: 'parent',
  parent: true,
  children: CHILDREN,
  nux: { minutes: 5, money: 0.25, currency: 'CHF' },
  rules: RULES,
  ...over,
});
const withRules = (rules, nux) => view({ rules: { ...RULES, ...rules }, nux: { minutes: 5, money: 0.25, currency: 'CHF', ...nux } });

describe('today: the rules', () => {
  const state = { nuces: { alex: 2 }, busy: {}, status: {}, confirm: null };
  const spendOf = (model, id) => model.cards.find((card) => card.id === id).spend;

  it('draws no button for a use that is off', () => {
    const uses = (rules) => spendOf(todayModel(view({ rules }), state, en, 'en'), 'alex').uses.map((u) => u.use);
    expect(uses(RULES)).toEqual(['release', 'pay_out']);
    expect(uses({ ...RULES, tablet: false })).toEqual(['pay_out']);
    expect(uses({ ...RULES, pocket_money: false })).toEqual(['release']);
  });

  it('draws no slider and no use button when both uses are off', () => {
    // Seen in a browser: a box with nothing in it but a note.
    const none = todayModel(view({ rules: { ...RULES, tablet: false, pocket_money: false } }), state, en, 'en');
    expect(none.cards.map((card) => card.spend)).toEqual([null, null]);
    // − and + stay.
    expect(none.cards.every((card) => card.controls.take && card.controls.give)).toBe(true);
    for (const texts of Object.values(TEXTS)) expect(texts.today).not.toHaveProperty('noUse');
  });

  it('draws no slider for a child without a use left', () => {
    // Tablet on, pocket money off: Sam has no tablet, so nothing to use.
    const model = todayModel(view({ rules: { ...RULES, pocket_money: false } }), state, en, 'en');
    expect(model.cards.map((card) => Boolean(card.spend))).toEqual([true, false]);
  });

  it('uses the worth of a Nux from the server', () => {
    const spend = spendOf(todayModel(view({ nux: { minutes: 10, money: 1, currency: 'EUR' } }), state, en, 'en'), 'alex');
    expect(spend.uses.map((u) => u.text)).toEqual(['20 min', '2.00']);
  });

  it('says how much is left of the limit of the day', () => {
    expect(refusalValues({ minutes_left: '10', nuces_left: '2' }, en)).toEqual({ minutes: '10 min', nuces: '2 Nuces' });
    expect(refusalValues(undefined, en)).toEqual({});
    const status = resultStatus(
      'release',
      CHILDREN[0],
      { error: { code: 'daily_limit', placeholders: { minutes_left: '10', nuces_left: '2' } } },
      en,
      'en',
    );
    expect(status.text).toBe(
      'Not released: Only 10 min of tablet time are left today (2 Nuces). Nothing was given and nothing booked.',
    );
  });
});

// -- the rows ---------------------------------------------------------------------

describe('rules: the steps', () => {
  it('moves the money by 0.05 from 0.05 and stops at the bottom', () => {
    expect(nextMoney(0.25, 1)).toBe(0.3);
    expect(nextMoney(0.25, -1)).toBe(0.2);
    expect(nextMoney(0.1, -1)).toBe(0.05);
    expect(nextMoney(0.05, -1)).toBeUndefined();
    expect(nextMoney(0.05, 1)).toBe(0.1);
  });

  it('keeps a stored value between the steps until it is changed, then takes the next step', () => {
    expect(nextMoney(0.13, 1)).toBe(0.15);
    expect(nextMoney(0.13, -1)).toBe(0.1);
    // Below the first step only + is there.
    expect(nextMoney(0.03, -1)).toBeUndefined();
    expect(nextMoney(0.03, 1)).toBe(0.05);
  });

  it('moves the limit by 5 minutes, and one step below 5 is no limit', () => {
    expect(nextLimit(60, 1)).toBe(65);
    expect(nextLimit(10, -1)).toBe(5);
    expect(nextLimit(5, -1)).toBeNull();
    expect(nextLimit(null, -1)).toBeUndefined();
    expect(nextLimit(null, 1)).toBe(5);
    expect(nextLimit(MAX_MINUTES, 1)).toBeUndefined();
    expect(nextLimit(1435, 1)).toBe(1440);
  });

  it('moves a stored limit between the steps to the next step', () => {
    expect(nextLimit(62, 1)).toBe(65);
    expect(nextLimit(62, -1)).toBe(60);
  });

  it('sends one key per change', () => {
    expect(rulesMessage('tablet_limit', null)).toEqual({ type: 'lares/rules', tablet_limit: null });
    expect(rulesMessage('pocket_money', false)).toEqual({ type: 'lares/rules', pocket_money: false });
  });

  it('reads the fields of the view, a missing switch being on', () => {
    expect(fieldsOf(view())).toEqual({ minutes: 5, money: 0.25, tablet: true, pocket_money: true, tablet_limit: null });
    expect(fieldsOf({ nux: { minutes: 7, money: 1 }, rules: { tablet_limit: 90 } })).toMatchObject({ minutes: 7, tablet: true, tablet_limit: 90 });
  });
});

describe('rules: the box in the overview', () => {
  const summary = (v, texts = en, locale = 'en') => rulesSummary(v, texts, locale);

  it('names both rows, the uses that are on, and leads on', () => {
    const box = summary(view());
    expect(box.title).toBe('Rules for everybody');
    expect(box.nux).toMatchObject({ symbol: 'hazelnut', name: 'One Nux', small: '5 minutes or CHF\u00a00.25', to: { page: 'nux' } });
    expect(box.limit).toMatchObject({ symbol: 'timer-sand', name: 'At most a day', small: 'no limit', to: { page: 'limit' } });
  });

  it('names only what is switched on, whatever the combination', () => {
    expect(plain(summary(withRules({ tablet: false })).nux.small)).toBe('CHF 0.25');
    expect(summary(withRules({ pocket_money: false })).nux.small).toBe('5 minutes');
    expect(summary(withRules({ tablet: false, pocket_money: false })).nux.small).toBe('no use switched on');
  });

  it('says the limit per child, or no limit', () => {
    expect(summary(withRules({ tablet_limit: 60 })).limit.small).toBe('60 minutes per child');
    expect(summary(withRules({ tablet_limit: null })).limit.small).toBe('no limit');
  });

  it('speaks German, with du and ss', () => {
    const box = summary(withRules({ tablet_limit: 60 }), de, 'de');
    expect([box.title, box.nux.name, box.limit.name]).toEqual(['Regeln für alle', 'Eine Nux', 'Höchstens pro Tag']);
    // The number follows the language of the user in Home Assistant.
    expect(plain(box.nux.small)).toBe('5 Minuten oder 0,25 CHF');
    expect(box.limit.small).toBe('60 Minuten pro Kind');
    expect(summary(withRules({ tablet_limit: null }), de, 'de').limit.small).toBe('keine Grenze');
  });

  it('stands in the overview after Family, for a parent only', () => {
    const state = { data: { parents: [], children: [], connection: { available: false } }, failed: null };
    const model = setupModel(view(), state, en, 'en');
    expect(Object.keys(model)).toEqual(['rules', 'family', 'connections', 'thisPage']);
    expect(setupModel(view({ parent: false, access: 'child' }), state, en, 'en').rules).toBeUndefined();
  });

  it('has both rule pages as addresses below Setup', () => {
    expect(resolveSetupPath('/setup/rule/nux')).toMatchObject({ page: 'nux', canonical: ['rule', 'nux'] });
    expect(resolveSetupPath('/setup/rule/limit')).toMatchObject({ page: 'limit', canonical: ['rule', 'limit'] });
    expect(resolveSetupPath('/setup/rule/other').page).toBe('overview');
  });

  it('has the same texts in both languages, and none of the old tab', () => {
    expect(Object.keys(de.setup).sort()).toEqual(Object.keys(en.setup).sort());
    for (const texts of [en, de]) {
      expect(texts).not.toHaveProperty('rules');
      expect(texts.tabs).not.toHaveProperty('rules');
    }
    expect(STYLE).not.toMatch(/\.rules\b/);
  });
});

describe('rules: the pages', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    globalThis.document = fakeDocument();
  });
  afterEach(() => {
    vi.useRealTimers();
    delete globalThis.document;
  });

  const DATA = { parents: ['Kim'], children: [], admin: true, connection: { available: false, tablets: 0 } };
  const flush = () => vi.advanceTimersByTimeAsync(0);
  const mount = async ({ path = '/setup/rule/nux', v = view(), texts = en, locale = 'en', answer } = {}) => {
    const sent = [];
    const led = [];
    const callWS = async (msg) => {
      sent.push(msg);
      if (msg.type === 'lares/setup') return DATA;
      if (msg.type === 'lares/rules') return answer ? answer(msg) : {};
      return { users: [], tablets: [] };
    };
    const setup = new SetupView(new FakeElement('div'), callWS, { navigate: (action) => led.push(action) });
    const show = (next = v, p = path) => setup.update(next, texts, locale, true, { prefix: '/lares', path: p });
    show();
    await flush();
    const writes = () => sent.filter((m) => m.type === 'lares/rules');
    return { setup, page: setup._rules, sent, led, show, writes };
  };
  const all = (page) => [...page.root.visible()];
  const answers = (page) => all(page).filter((el) => el.className.startsWith('answer')).map((el) => el.textContent);
  const press = (page, label) => all(page).find((el) => el.tagName === 'BUTTON' && el.getAttribute('aria-label') === label).click();
  const off = (el) => el.getAttribute('aria-disabled');

  it('shows One Nux: two steppers, each followed by the switch of its use, and the note', async () => {
    const { page } = await mount();
    expect(page._back.heading.textContent).toBe('One Nux');
    expect(page._nuxBox.hidden).toBe(false);
    expect(page._limitBox.hidden).toBe(true);
    expect(page._minutes.value.textContent).toBe('5 min');
    expect(plain(page._money.value.textContent)).toBe('CHF 0.25');
    expect(page._tabletSwitch.el.getAttribute('aria-checked')).toBe('true');
    const rows = page._nuxBox.children.map((el) => wordsOf(el));
    const at = (word) => rows.findIndex((row) => row.includes(word));
    expect(at('Worth on the tablet')).toBeLessThan(at('Tablet time'));
    expect(at('Tablet time')).toBeLessThan(at('Worth as pocket money'));
    expect(at('Worth as pocket money')).toBeLessThan(at('Pocket money'));
    expect(rows).toContain('A change applies to later bookings.');
  });

  it('says it in German', async () => {
    const { page } = await mount({ texts: de, locale: 'de' });
    expect(page._back.heading.textContent).toBe('Eine Nux');
    const text = page._nuxBox.children.map((el) => wordsOf(el)).join('|');
    for (const words of ['Wert am Tablet', 'Tablet-Zeit', 'Wert als Sackgeld', 'Sackgeld', 'Eine Änderung gilt für spätere Buchungen.']) {
      expect(text).toContain(words);
    }
  });

  it('stops the minutes at 3 and at 1440', async () => {
    const low = await mount({ v: withRules({}, { minutes: 3 }) });
    expect(off(low.page._minutes.minus)).toBe('true');
    expect(off(low.page._minutes.plus)).toBe('false');
    const high = await mount({ v: withRules({}, { minutes: 1440 }) });
    expect(off(high.page._minutes.plus)).toBe('true');
  });

  it('stops the money at 0.05 and keeps a stored 0.13 until it is changed', async () => {
    const low = await mount({ v: withRules({}, { money: 0.05 }) });
    expect(off(low.page._money.minus)).toBe('true');
    const between = await mount({ v: withRules({}, { money: 0.13 }) });
    expect(plain(between.page._money.value.textContent)).toBe('CHF 0.13');
    press(between.page, 'More: Worth as pocket money');
    await vi.advanceTimersByTimeAsync(STEPPER_DELAY);
    expect(between.writes()).toEqual([{ type: 'lares/rules', money: 0.15 }]);
  });

  it('goes from the limit to no limit and back, and shows a stored 62 as it is', async () => {
    const { page, writes } = await mount({ path: '/setup/rule/limit', v: withRules({ tablet_limit: 5 }) });
    expect(page._back.heading.textContent).toBe('At most a day');
    expect(page._limit.value.textContent).toBe('5 min');
    press(page, 'Less: Time bought with Nuces, per child');
    expect(page._limit.value.textContent).toBe('no limit');
    expect(off(page._limit.minus)).toBe('true');
    await vi.advanceTimersByTimeAsync(STEPPER_DELAY);
    expect(writes()).toEqual([{ type: 'lares/rules', tablet_limit: null }]);
    press(page, 'More: Time bought with Nuces, per child');
    await vi.advanceTimersByTimeAsync(STEPPER_DELAY);
    expect(writes().at(-1)).toEqual({ type: 'lares/rules', tablet_limit: 5 });
    const stored = await mount({ path: '/setup/rule/limit', v: withRules({ tablet_limit: 62 }) });
    expect(stored.page._limit.value.textContent).toBe('1 h 2 min');
  });

  it('sends five presses as one command, with only its own key', async () => {
    const { page, writes } = await mount();
    for (let i = 0; i < 5; i += 1) press(page, 'More: Worth on the tablet');
    expect(writes()).toEqual([]);
    await vi.advanceTimersByTimeAsync(STEPPER_DELAY);
    expect(writes()).toEqual([{ type: 'lares/rules', minutes: 10 }]);
    expect(answers(page)).toContain(en.setup.saved);
  });

  it('sends a switch at once, with only its own key', async () => {
    const { page, writes } = await mount();
    page._tabletSwitch.el.click();
    await flush();
    expect(writes()).toEqual([{ type: 'lares/rules', tablet: false }]);
    page._moneySwitch.el.click();
    await flush();
    expect(writes().at(-1)).toEqual({ type: 'lares/rules', pocket_money: false });
  });

  it('takes a refused change back and says why', async () => {
    const refuse = () => Promise.reject({ code: 'unauthorized', message: 'no' });
    const { page } = await mount({ answer: refuse });
    page._tabletSwitch.el.click();
    await flush();
    expect(page._tabletSwitch.el.getAttribute('aria-checked')).toBe('true');
    expect(answers(page).join(' ')).toContain(en.errors.unauthorized);
    press(page, 'More: Worth on the tablet');
    await vi.advanceTimersByTimeAsync(STEPPER_DELAY);
    expect(page._minutes.value.textContent).toBe('5 min');
  });

  it('sends what was pressed when the parent leaves the page', async () => {
    const { page, show, writes } = await mount();
    press(page, 'More: Worth on the tablet');
    show(view(), '/setup');
    await flush();
    expect(writes()).toEqual([{ type: 'lares/rules', minutes: 6 }]);
  });

  it('keeps the page through a reload and shows the new values of the view', async () => {
    const { page, show } = await mount();
    show(null);
    expect(page.root.hidden).toBe(false);
    show(withRules({}, { minutes: 20 }));
    expect(page._minutes.value.textContent).toBe('20 min');
  });

  it('gives a child no page, and leads the overview on for a parent', async () => {
    const child = await mount({ v: view({ parent: false, access: 'child' }) });
    expect(child.page.root.hidden).toBe(true);
    const { setup, led } = await mount({ path: '/setup' });
    const rows = [...setup.root.visible()].filter((el) => el.tagName === 'BUTTON' && /One Nux|At most a day/.test(wordsOf(el)));
    expect(rows.map((el) => wordsOf(el).includes('One Nux'))).toEqual([true, false]);
    rows[0].click();
    rows[1].click();
    expect(led).toEqual([{ path: '/lares/setup/rule/nux' }, { path: '/lares/setup/rule/limit' }]);
  });
});
