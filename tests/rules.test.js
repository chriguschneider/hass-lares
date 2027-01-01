// The tab Rules in Node: what is shown from what the server sent, and what
// a parent sends back.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  INITIAL_STATE,
  MIN_MINUTES,
  RulesView,
  checkDraft,
  draftOf,
  parseMoney,
  parseWhole,
  rulesMessage,
  rulesModel,
  savedMoney,
} from '../custom_components/lares/frontend/page-rules.js';
import { refusalValues, resultStatus, todayModel } from '../custom_components/lares/frontend/page-today.js';
import { STYLE } from '../custom_components/lares/frontend/style.js';
import { TEXTS } from '../custom_components/lares/frontend/texts.js';
import { FakeElement, fakeDocument, wordsOf } from './fake-dom.js';

const en = TEXTS.en;
const de = TEXTS.de;

const CHILDREN = [
  { id: 'alex', name: 'Alex', color: 0, balance: 10, nuces_per_day: 2, tablet: { time_left: 20 } },
  { id: 'sam', name: 'Sam', color: 1, balance: -2, nuces_per_day: 1 },
];
const RULES = { tablet: true, pocket_money: true, tablet_limit: null };
const view = (over = {}) => ({
  parent: true,
  children: CHILDREN,
  nux: { minutes: 5, money: 0.25, currency: 'EUR' },
  rules: RULES,
  ...over,
});

describe('rules: reading the fields', () => {
  it('takes whole numbers in their range only', () => {
    expect(parseWhole('5', 3, 1440)).toBe(5);
    expect(parseWhole(' 12 ', 3)).toBe(12);
    expect(parseWhole('2', 3)).toBeNull();
    expect(parseWhole('1441', 3, 1440)).toBeNull();
    expect(parseWhole('4.5', 3)).toBeNull();
    expect(parseWhole('-1', 0)).toBeNull();
    expect(parseWhole('', 0)).toBeNull();
  });

  it('takes money with a point or a comma, in cents, above 0', () => {
    expect(parseMoney('0.25')).toBe(0.25);
    expect(parseMoney('0,5')).toBe(0.5);
    expect(parseMoney('1')).toBe(1);
    expect(parseMoney('0.125')).toBe(0.13);
    expect(parseMoney('0')).toBeNull();
    expect(parseMoney('-1')).toBeNull();
    expect(parseMoney('x')).toBeNull();
  });

  it('refuses a Nux below 3 minutes, like the server', () => {
    expect(MIN_MINUTES).toBe(3);
    const draft = { ...draftOf(view()), minutes: '2' };
    expect(checkDraft(draft).ok).toBe(false);
    expect(checkDraft({ ...draft, minutes: '3' }).ok).toBe(true);
  });

  it('reads an empty limit as no limit', () => {
    const draft = draftOf(view({ rules: { ...RULES, tablet_limit: 60 } }));
    expect(draft.tablet_limit).toBe('60');
    expect(checkDraft({ ...draft, tablet_limit: '' }).values.tablet_limit).toBeNull();
    expect(checkDraft({ ...draft, tablet_limit: '0' }).wrong.tablet_limit).toBe(true);
  });

  it('sends every value, checked', () => {
    const { values } = checkDraft({ ...draftOf(view()), minutes: '10', money: '0,5', tablet_limit: '45' });
    expect(rulesMessage(values)).toEqual({
      type: 'lares/rules',
      minutes: 10,
      money: 0.5,
      tablet: true,
      pocket_money: true,
      tablet_limit: 45,
      nuces_per_day: { alex: 2, sam: 1 },
    });
  });
});

describe('rules: 30 days of saving', () => {
  it('is the balance and 30 days of Nuces at the money value', () => {
    expect(savedMoney(10, 2, 0.25)).toBe(17.5);
    // A gap is filled first, and there is never less than nothing.
    expect(savedMoney(-2, 1, 0.25)).toBe(7);
    expect(savedMoney(-40, 1, 0.25)).toBe(0);
  });

  it('follows the fields while a parent writes', () => {
    const model = rulesModel(view(), { ...INITIAL_STATE, draft: { ...draftOf(view()), money: '1' } }, en, 'en');
    const alex = model.daily.children.find((c) => c.id === 'alex');
    expect(alex.after).toBe('Saving everything: €70.00 in 30 days');
    const stored = rulesModel(view(), INITIAL_STATE, en, 'en');
    expect(stored.daily.children[0].after).toBe('Saving everything: €17.50 in 30 days');
  });
});

describe('rules: what is shown', () => {
  it('waits, then says when Lares is not set up or has no children', () => {
    expect(rulesModel(undefined, INITIAL_STATE, en, 'en')).toEqual({ loading: true });
    expect(rulesModel(null, INITIAL_STATE, en, 'en').empty.text).toBe(en.today.notLoaded);
    expect(rulesModel(view({ children: [] }), INITIAL_STATE, en, 'en').empty.text).toBe(en.today.noChildren);
  });

  it('gives a parent fields and Save, off until something changed', () => {
    const model = rulesModel(view(), INITIAL_STATE, en, 'en');
    expect(model.parent).toBe(true);
    expect(model.readOnly).toBeNull();
    expect(model.worth.fields.map((f) => f.value)).toEqual(['5', '0.25']);
    expect(model.save.disabled).toBe(true);
    const changed = rulesModel(view(), { ...INITIAL_STATE, draft: { ...draftOf(view()), minutes: '6' } }, en, 'en');
    expect(changed.save.disabled).toBe(false);
  });

  it('marks a wrong field and keeps Save off', () => {
    const draft = { ...draftOf(view()), minutes: '2', nuces: { alex: 'x', sam: '1' } };
    const model = rulesModel(view(), { ...INITIAL_STATE, draft }, en, 'en');
    expect(model.worth.fields[0].error).toBe('Whole minutes from 3 to 1440.');
    expect(model.daily.children[0].error).toBe(en.rules.wrongNuces);
    expect(model.save.disabled).toBe(true);
    expect(model.status).toEqual({ tone: 'error', text: en.rules.invalid });
  });

  it('shows everybody else the values and no Save, whatever the state says', () => {
    const draft = { ...draftOf(view()), minutes: '9' };
    const model = rulesModel(view({ parent: false }), { ...INITIAL_STATE, draft }, en, 'en');
    expect(model.readOnly).toBe(en.rules.onlyParents);
    expect(model.save).toBeNull();
    expect(model.worth.shown).toEqual([
      { label: 'Tablet minutes', value: '5 min' },
      { label: 'Pocket money', value: '€0.25' },
    ]);
    expect(model.limit.shown).toBe('no limit');
  });

  it('speaks German', () => {
    const model = rulesModel(view({ rules: { ...RULES, tablet_limit: 90 } }), INITIAL_STATE, de, 'de');
    expect(model.worth.title).toBe('Was ein Nux wert ist');
    expect(model.limit.shown).toBe('1 Std. 30 Min.');
    expect(model.uses.items.map((u) => u.state)).toEqual(['an', 'an']);
  });
});

describe('today: the rules', () => {
  const state = { chosen: 'alex', nuces: 2, busy: {}, status: {}, confirm: null };

  it('draws no button for a use that is off', () => {
    const uses = (rules) => todayModel(view({ rules }), state, en, 'en').panel.uses.map((u) => u.use);
    expect(uses(RULES)).toEqual(['release', 'pay_out']);
    expect(uses({ ...RULES, tablet: false })).toEqual(['pay_out']);
    expect(uses({ ...RULES, pocket_money: false })).toEqual(['release']);
  });

  it('draws no Use button and no box when both uses are off', () => {
    // Seen in a browser: Use led to a box with nothing in it but a note.
    const none = todayModel(view({ rules: { ...RULES, tablet: false, pocket_money: false } }), state, en, 'en');
    expect(none.panel).toBeNull();
    expect(none.cards.map((card) => card.controls.use)).toEqual([null, null]);
    expect(none.cards.map((card) => card.chosen)).toEqual([false, false]);
    // − and + and Lock stay.
    expect(none.cards.every((card) => card.controls.take && card.controls.give)).toBe(true);
    for (const texts of Object.values(TEXTS)) expect(texts.today).not.toHaveProperty('noUse');
  });

  it('offers Use only to a child that has a use left', () => {
    // Tablet on, pocket money off: Sam has no tablet, so nothing to use.
    const model = todayModel(view({ rules: { ...RULES, pocket_money: false } }), { ...state, chosen: 'sam' }, en, 'en');
    expect(model.cards.map((card) => Boolean(card.controls.use))).toEqual([true, false]);
    expect(model.panel.child).toBe('alex');
  });

  it('uses the worth of a Nux from the server', () => {
    const panel = todayModel(view({ nux: { minutes: 10, money: 1, currency: 'EUR' } }), state, en, 'en').panel;
    expect(panel.uses.map((u) => u.text)).toEqual(['Tablet: 20 min', 'Pocket money: €2.00']);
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

// -- the view in a page ---------------------------------------------------------

function* all(el) {
  yield el;
  for (const child of el.children) yield* all(child);
}

const find = (root, test) => [...all(root)].find(test);
const inputs = (root) => [...root.visible()].filter((el) => el.tagName === 'INPUT');
const type = (input, value) => {
  input.value = value;
  for (const listener of input.listeners.input ?? []) listener();
};

describe('rules: the view', () => {
  let calls;
  let answer;
  beforeEach(() => {
    globalThis.document = fakeDocument();
    calls = [];
    answer = () => Promise.resolve({});
  });
  afterEach(() => {
    delete globalThis.document;
  });

  const mount = (v = view()) => {
    const container = new FakeElement('div');
    const rules = new RulesView(container, (msg) => {
      calls.push(msg);
      return answer(msg);
    });
    rules.update(v, en, 'en');
    return rules;
  };
  const save = (rules) => [...rules.root.visible()].find((el) => el.tagName === 'BUTTON' && wordsOf(el) === 'Save');

  it('matches the draft to the children of a new view and keeps what is typed', async () => {
    const rules = mount();
    const [minutes, , , alex] = inputs(rules.root);
    type(minutes, '8');
    type(alex, '4');
    // Sam is removed, Mia is new.
    const mia = { id: 'mia', name: 'Mia', color: 2, balance: 0, nuces_per_day: 3 };
    rules.update(view({ children: [CHILDREN[0], mia] }), en, 'en');
    expect(rules._state.draft.nuces).toEqual({ alex: '4', mia: '3' });
    expect(rules._state.draft.minutes).toBe('8');
    expect(inputs(rules.root).map((i) => i.value)).toContain('3');
    save(rules).click();
    await Promise.resolve();
    expect(calls[0].nuces_per_day).toEqual({ alex: 4, mia: 3 });
    expect(calls[0].minutes).toBe(8);
  });

  it('sends what a parent changed, then shows the stored values again', async () => {
    const rules = mount();
    const [minutes, , limit, alex] = inputs(rules.root);
    expect(minutes.value).toBe('5');
    expect(save(rules).getAttribute('aria-disabled')).toBe('true');
    type(minutes, '8');
    type(limit, '60');
    type(alex, '3');
    const pocket = find(rules.root, (el) => el.getAttribute('role') === 'switch' && el.getAttribute('aria-label') === 'Pocket money');
    pocket.click();
    expect(pocket.getAttribute('aria-checked')).toBe('false');
    expect(save(rules).getAttribute('aria-disabled')).toBe('false');

    save(rules).click();
    await Promise.resolve();
    await Promise.resolve();
    expect(calls).toEqual([
      {
        type: 'lares/rules',
        minutes: 8,
        money: 0.25,
        tablet: true,
        pocket_money: false,
        tablet_limit: 60,
        nuces_per_day: { alex: 3, sam: 1 },
      },
    ]);
    expect(find(rules.root, (el) => el.className === 'answer done').textContent).toBe(en.rules.saved);
    // The server's new view fills the fields.
    rules.update(
      view({ nux: { minutes: 8, money: 0.25, currency: 'EUR' }, rules: { ...RULES, pocket_money: false, tablet_limit: 60 } }),
      en,
      'en',
    );
    expect(inputs(rules.root)[0].value).toBe('8');
    expect(save(rules).getAttribute('aria-disabled')).toBe('true');
  });

  it('brings the answer of Save into view, also right above the bar with the tabs', async () => {
    let done;
    answer = () => new Promise((resolve) => (done = resolve));
    const rules = mount();
    type(inputs(rules.root)[0], '7');
    const button = save(rules);
    button.click();
    const line = find(rules.root, (el) => el.getAttribute('role') === 'status');
    expect(globalThis.document.scrolledTo).toEqual([{ el: line, options: { block: 'nearest' } }]);
    // The button says what is going on, in place of Save.
    expect(wordsOf(button)).toBe(en.rules.saveWorking);
    done({});
    await Promise.resolve();
    await Promise.resolve();
    expect(line.textContent).toBe(en.rules.saved);
    expect(globalThis.document.scrolledTo.at(-1).el).toBe(line);
    expect(wordsOf(button)).toBe('Save');
  });

  it('scrolls nothing when Rules is not shown', async () => {
    const rules = mount();
    type(inputs(rules.root)[0], '7');
    const button = save(rules);
    rules.root.hidden = true;
    button.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(globalThis.document.scrolledTo).toBeUndefined();
  });

  it('keeps what a parent writes when a new view comes in', () => {
    const rules = mount();
    type(inputs(rules.root)[0], '7');
    rules.update(view(), en, 'en');
    expect(inputs(rules.root)[0].value).toBe('7');
  });

  it('keeps the fields and says why when the server refuses', async () => {
    answer = () => Promise.reject({ code: 'unauthorized', message: 'Only a parent can do this' });
    const rules = mount();
    type(inputs(rules.root)[0], '7');
    save(rules).click();
    await Promise.resolve();
    await Promise.resolve();
    // .answer.problem of design.js draws an error.
    expect(find(rules.root, (el) => el.className === 'answer problem').textContent).toBe(
      'Not saved: Only a parent can do this.',
    );
    expect(inputs(rules.root)[0].value).toBe('7');
  });

  it('gives somebody who is no parent no field, no switch to press and no Save', () => {
    const rules = mount(view({ parent: false }));
    expect(inputs(rules.root)).toEqual([]);
    expect(save(rules)).toBeUndefined();
    const switches = [...rules.root.visible()].filter((el) => el.getAttribute('role') === 'switch');
    expect(switches.map((el) => el.getAttribute('aria-disabled'))).toEqual(['true', 'true']);
    switches[0].click();
    expect(calls).toEqual([]);
    expect(switches[0].getAttribute('aria-checked')).toBe('true');
  });

  it('puts the worth and the uses at the left, the limit and the Nuces per day at the right', () => {
    const rules = mount();
    const columns = rules.root.children.find((el) => el.className === 'columns');
    const titles = columns.children.map((column) => column.children.map((box) => box.children[0].textContent));
    expect(titles).toEqual([
      [en.rules.worthTitle, en.rules.usesTitle],
      [en.rules.limitTitle, en.rules.dailyTitle],
    ]);
    expect(STYLE).toMatch(/\.rules \.columns\s*{\s*display:\s*grid;\s*grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\);/);
    expect(STYLE).toMatch(/\.narrow \.rules \.columns,\n\.narrow \.rules \.column\s*{\s*grid-template-columns:\s*minmax\(0, 1fr\);/);
    // Number fields as wide as a number needs, never wider than their box.
    expect(STYLE).toMatch(/\.rules \.field input\s*{\s*width:\s*140px;\s*max-width:\s*100%;/);
  });

  it('makes Save as wide as its word, at the left (#62)', () => {
    const rules = mount();
    const actions = rules.root.children.find((el) => el.className === 'actions');
    expect(actions.children.map((el) => el.className)).toEqual(['button main']);
    // Not over the full page: it does not grow, and .actions starts at the left.
    expect(STYLE).toMatch(/\.rules > \.actions \.button,[^{]*{\s*flex:\s*0 1 auto;/);
    expect(STYLE).not.toMatch(/\.rules > \.actions\s*{[^}]*justify-content/);
  });

  it('gives every child one row: letter, name and field, the line of 30 days below', () => {
    const rules = mount();
    const group = find(rules.root, (el) => el.dataset.child === 'alex');
    const [line, after] = group.children;
    expect(line.className).toBe('child-row');
    const [mark, name, field] = line.children;
    expect(mark.textContent).toBe('A');
    expect(name.textContent).toBe('Alex');
    // No second label with the name; screen readers get it on the field.
    const input = [...field.visible()].find((el) => el.tagName === 'INPUT');
    expect([...field.visible()].map((el) => el.textContent).filter(Boolean)).toEqual([]);
    expect(input.getAttribute('aria-label')).toBe('Nuces per day for Alex');
    expect(after.textContent).toMatch(/^Saving everything: /);
    // In German the same.
    rules.update(view(), TEXTS.de, 'de');
    expect(input.getAttribute('aria-label')).toBe('Nuces pro Tag für Alex');
  });

  it('shows somebody who is no parent the Nuces per day beside the name, read with what they are', () => {
    const rules = mount(view({ parent: false }));
    const line = find(rules.root, (el) => el.className === 'child-row');
    const value = [...line.visible()].find((el) => el.className === 'value');
    expect(value.children.map((el) => el.textContent)).toEqual(['2', 'Nuces per day for Alex: 2']);
  });

  it('writes names as text', () => {
    const rules = mount(view({ children: [{ ...CHILDREN[0], name: '<b>Alex</b>' }] }));
    expect(find(rules.root, (el) => el.tagName === 'H3').textContent).toBe('<b>Alex</b>');
  });
});
