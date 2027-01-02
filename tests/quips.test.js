// Humour (#93): the four expressions, when they stay away, and the switch.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SetupView } from '../custom_components/lares/frontend/page-setup.js';
import { INITIAL_STATE, TodayView, statusModel, todayModel } from '../custom_components/lares/frontend/page-today.js';
import { QUIPS, quipText } from '../custom_components/lares/frontend/quips.js';
import { HumourRow, LAUGH_MS, humourMessage, jokeDrawing } from '../custom_components/lares/frontend/setup-humour.js';
import { TEXTS } from '../custom_components/lares/frontend/texts.js';
import { FakeElement, fakeDocument, wordsOf } from './fake-dom.js';

const en = TEXTS.en;
const de = TEXTS.de;
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
const LANGUAGES = [
  ['en', en],
  ['de', de],
];

const tablet = (over = {}) => ({
  time_left: 25,
  ends_at: '2027-01-05T12:25:00+00:00',
  length: 30,
  screen_time_today: 40,
  bedtime: '2027-01-05T19:00:00+00:00',
  locked: true,
  ...over,
});
// ``tablet`` stands for the values of the one device of the child.
const alex = ({ tablet: values = tablet(), ...over } = {}) => {
  const child = { id: 'alex', name: 'Alex', balance: 3, color: 0, nuces_per_day: 4, ...over };
  return 'tablets' in over ? child : { ...child, tablets: [{ id: `tab-${child.id}`, name: null, ...values }] };
};
const VIEW = (over = {}) => ({
  access: 'parent',
  parent: true,
  children: [alex()],
  nux: { minutes: 5, money: 0.25, currency: 'CHF' },
  rules: { tablet: true, pocket_money: true, tablet_limit: null },
  ...over,
});
const all = (el) => [...el.visible()];
const quips = (el) => all(el).filter((c) => c.className === 'quip');

describe('quips: the table', () => {
  it('has the four expressions, word for word, in both languages', () => {
    expect(QUIPS.allWell).toEqual({ en: 'Bread and circuses', de: 'Brot und Spiele' });
    expect(QUIPS.locked).toEqual({ en: 'You shall not pass', de: 'Du kannst nicht vorbei' });
    expect(QUIPS.control).toEqual({ en: 'Who watches the watchmen?', de: 'Wer bewacht die Wächter?' });
    expect(QUIPS.setDone).toEqual({
      en: 'What have the Romans ever done for us?',
      de: 'Was haben die Römer je für uns getan?',
    });
    for (const text of Object.values(QUIPS).map((q) => q.de)) expect(text).not.toContain('ß');
  });

  it('is the same every time and gone with plain', () => {
    expect(quipText('locked', 'en', false)).toBe(quipText('locked', 'en-GB', undefined));
    expect(quipText('locked', 'de-CH', false)).toBe('Du kannst nicht vorbei');
    expect(quipText('locked', { language: 'de' }, false)).toBe('Du kannst nicht vorbei');
    expect(quipText('locked', 'en', true)).toBeNull();
  });
});

describe('quips: Today', () => {
  it.each(LANGUAGES)('puts the expression in the title of the status field (%s)', (language, texts) => {
    const model = todayModel(VIEW(), INITIAL_STATE, texts, language);
    expect(model.status.title).toBe(QUIPS.allWell[language]);
    // The plain statement starts the second line.
    expect(model.status.line.startsWith(texts.today.allWell)).toBe(true);
    const plain = todayModel(VIEW({ plain: true }), INITIAL_STATE, texts, language);
    expect(plain.status.title).toBe(texts.today.allWell);
    expect(plain.status.line).not.toContain(texts.today.allWell);
    expect(plain.status.tone).toBe(model.status.tone);
  });

  it.each(LANGUAGES)('puts one behind locked, and the plain statement stays (%s)', (language, texts) => {
    const card = todayModel(VIEW(), INITIAL_STATE, texts, language).cards[0];
    expect(card.rows[0].locked).toBe(texts.today.locked);
    expect(card.lockedQuip).toBe(QUIPS.locked[language]);
    expect(card.rows[0].quip).toBe(QUIPS.locked[language]);
    const plain = todayModel(VIEW({ plain: true }), INITIAL_STATE, texts, language).cards[0];
    expect(plain.rows[0].locked).toBe(texts.today.locked);
    expect(plain.lockedQuip).toBeNull();
    // A tablet that is not locked has nothing to say.
    expect(todayModel(VIEW({ children: [alex({ tablet: tablet({ locked: false }) })] }), INITIAL_STATE, texts, language).cards[0].lockedQuip).toBeNull();
  });

  it('puts it beside the first locked device only, at most once per card', () => {
    const two = alex({
      tablets: [
        { id: 'a', name: 'Blue', ...tablet({ locked: false }) },
        { id: 'b', name: 'Green', ...tablet() },
        { id: 'c', name: 'Red', ...tablet() },
      ],
    });
    const rows = todayModel(VIEW({ children: [two] }), INITIAL_STATE, en, 'en').cards[0].rows;
    expect(rows.map((row) => row.locked)).toEqual([null, 'locked', 'locked']);
    expect(rows.map((row) => row.quip)).toEqual([null, QUIPS.locked.en, null]);
  });

  it('has no expression while the data are old', () => {
    const model = todayModel(VIEW(), INITIAL_STATE, en, 'en', new Date('2027-01-05T12:00:00Z'));
    expect(model.status.tone).toBe('notice');
    expect(model.status.title).not.toBe(QUIPS.allWell.en);
    expect(model.cards[0].lockedQuip).toBeNull();
    expect(statusModel([alex()], [], en, 'en', '2027-01-05T12:00:00Z', false).title).not.toBe(QUIPS.allWell.en);
  });

  it('has no expression while something needs a parent', () => {
    const silent = alex({ tablet: tablet({ time_left: null, ends_at: null, screen_time_today: null, bedtime: null, locked: null }) });
    const model = todayModel(VIEW({ children: [silent, alex({ id: 'sam', name: 'Sam' })] }), INITIAL_STATE, en, 'en');
    expect(model.needs).not.toBeNull();
    expect(model.status.title).toBe(en.today.needsSomething);
    expect(model.cards.map((c) => c.lockedQuip)).toEqual([null, null]);
    const problem = todayModel(VIEW({ connection_problem: true }), INITIAL_STATE, en, 'en');
    expect(problem.status.title).toBe(en.today.needsSomething);
    expect(problem.cards[0].lockedQuip).toBeNull();
  });

  it('has no expression above a busy card: the title is the plain one', () => {
    const idle = todayModel(VIEW(), INITIAL_STATE, en, 'en').status;
    expect(idle.title).toBe(QUIPS.allWell.en);
    const busy = todayModel(VIEW(), { ...INITIAL_STATE, busy: { alex: 'stop' } }, en, 'en');
    expect(busy.busy).toBe(true);
    expect(busy.status.title).toBe(en.today.allWell);
    expect(statusModel([alex()], [], en, 'en', null, false, true).title).toBe(en.today.allWell);
  });

  it('has no expression beside a busy tablet or an error', () => {
    const busy = todayModel(VIEW(), { ...INITIAL_STATE, busy: { alex: 'stop' } }, en, 'en').cards[0];
    expect(busy.lockedQuip).toBeNull();
    const error = { ...INITIAL_STATE, status: { alex: { tone: 'error', text: 'No', place: 'card' } } };
    expect(todayModel(VIEW(), error, en, 'en').cards[0].lockedQuip).toBeNull();
    const atBalance = { ...INITIAL_STATE, status: { alex: { tone: 'error', text: 'No', place: 'balance' } } };
    expect(todayModel(VIEW(), atBalance, en, 'en').cards[0].lockedQuip).toBeNull();
  });

  it('never changes what a button is called', () => {
    const names = (view) => {
      const card = todayModel(view, INITIAL_STATE, en, 'en').cards[0];
      return [card.controls.take.label, card.controls.give.label, card.rows[0].lock.label];
    };
    expect(names(VIEW())).toEqual(names(VIEW({ plain: true })));
  });

  describe('in the DOM', () => {
    beforeEach(() => {
      globalThis.document = fakeDocument();
    });
    afterEach(() => {
      delete globalThis.document;
    });

    it('writes the quip as a span behind the words, and hides it with plain', () => {
      const today = new TodayView(new FakeElement('div'), async () => ({}), { navigate: () => {}, icon: '/icon.svg' });
      today.update(VIEW(), en, 'en', { prefix: '/lares' });
      expect(quips(today.root).map((q) => q.textContent)).toEqual(['·\u00a0You shall not pass']);
      today.update(VIEW({ plain: true }), en, 'en', { prefix: '/lares' });
      expect(quips(today.root)).toEqual([]);
      const locked = all(today.root).find((c) => c.className === 'small locked');
      expect(wordsOf(locked)).toBe('locked');
    });
  });
});

describe('quips: Setup', () => {
  beforeEach(() => {
    globalThis.document = fakeDocument();
  });
  afterEach(() => {
    delete globalThis.document;
    vi.useRealTimers();
    delete globalThis.matchMedia;
  });

  const USERS = [
    { id: 'id-kim', name: 'Kim', role: 'parent', child: null, you: false },
    { id: 'id-robin', name: 'Robin', role: 'parent', child: null, you: true },
  ];
  const DATA = {
    parents: ['Kim', 'Robin'],
    children: [{ id: 'c', name: 'Alex', waiting: true, nuces_per_day: 6, tablet: null, color: 0 }],
    admin: true,
    connection: { available: false, tablets: 0 },
  };
  const SETUP = { done: false, step: 1, waiting: 1 };

  const mount = async ({ view, path, texts = en, locale = 'en', fail } = {}) => {
    const sent = [];
    const callWS = async (msg) => {
      sent.push(msg);
      if (fail?.(msg)) throw { error: { code: 'unauthorized' } };
      if (msg.type === 'lares/setup') return DATA;
      if (msg.type === 'lares/setup/users') return { users: USERS };
      if (msg.type === 'lares/setup/tablets') return { tablets: [] };
      return {};
    };
    const setup = new SetupView(new FakeElement('div'), callWS, { navigate: () => {}, icon: '/icon.svg' });
    const open = (next = view, nextPath = path) => setup.update(next, texts, locale, true, { prefix: '/lares', path: nextPath });
    open();
    await settle();
    return { setup, sent, open };
  };
  const base = (over = {}) => ({
    access: 'parent',
    parent: true,
    children: [],
    nux: { minutes: 5, money: 0.25, currency: 'CHF' },
    rules: { tablet: true, pocket_money: true, tablet_limit: null },
    setup: SETUP,
    ...over,
  });

  it.each(LANGUAGES)('puts one behind Who is in control? on the page and in step 1 (%s)', async (language, texts) => {
    const page = await mount({ view: base(), path: '/setup/parents', texts, locale: language });
    const title = page.setup._parents._controlTitle;
    expect(title.textContent).toBe(texts.setup.controlTitle);
    expect(quips(page.setup._parents.root).map((q) => q.textContent)).toEqual([` · ${QUIPS.control[language]}`]);
    const step = await mount({ view: base(), path: '/setup/start/1', texts, locale: language });
    expect(quips(step.setup._steps.root).map((q) => q.textContent)).toEqual([` · ${QUIPS.control[language]}`]);
    // Without a parent, step 1 is all there is, and its view has no `plain`.
    const first = await mount({ view: { access: 'setup', parent: false, children: [], admin: true }, path: '/setup', texts, locale: language });
    expect(quips(first.setup._steps.root)).toHaveLength(1);
    for (const plain of [base({ plain: true }), base({ plain: true, setup: { done: true, step: 1, waiting: 0 } })]) {
      const quiet = await mount({ view: plain, path: '/setup/parents', texts, locale: language });
      expect(quips(quiet.setup._parents.root)).toEqual([]);
      expect(quiet.setup._parents._controlTitle.textContent).toBe(texts.setup.controlTitle);
    }
  });

  it('has none while the users failed to load', async () => {
    const page = await mount({ view: base(), path: '/setup/parents', fail: (m) => m.type === 'lares/setup/users' });
    expect(quips(page.setup._parents.root)).toEqual([]);
  });

  it.each(LANGUAGES)('puts one behind What is set when the setup is finished (%s)', async (language, texts) => {
    for (const plain of [false, true]) {
      const { setup, open } = await mount({ view: base({ plain }), path: '/setup/start/4', texts, locale: language });
      setup._steps._main.click();
      await settle();
      open(base({ plain, setup: { done: true, step: 4, waiting: 0 } }), '/setup/start/done');
      await settle();
      expect(setup._steps._setTitle.textContent).toBe(texts.steps.setTitle);
      const found = quips(setup._steps._setBox).map((q) => q.textContent);
      expect(found).toEqual(plain ? [] : [` · ${QUIPS.setDone[language]}`]);
    }
  });
});

describe('the switch', () => {
  beforeEach(() => {
    globalThis.document = fakeDocument();
    vi.useFakeTimers();
  });
  afterEach(() => {
    delete globalThis.document;
    delete globalThis.matchMedia;
    vi.useRealTimers();
  });

  const build = (callWS = async () => ({})) => {
    const row = new HumourRow(callWS, () => en);
    row.update(false, en);
    return row;
  };
  const state = (row) => row.drawing.getAttribute('data-state');
  const checked = (row) => row.switch.el.getAttribute('aria-checked');

  it('draws the joke with createElementNS, open at the start', () => {
    const drawing = jokeDrawing();
    expect(drawing.getAttribute('class')).toBe('joke');
    expect(drawing.getAttribute('viewBox')).toBe('0 0 24 24');
    expect(drawing.getAttribute('aria-hidden')).toBe('true');
    expect(drawing.children.map((p) => p.getAttribute('class'))).toEqual([null, 'grin', 'censored', 'straight']);
    expect(drawing.children[3].getAttribute('d')).toBe('M9 18.7h6');
    expect(humourMessage(true)).toEqual({ type: 'lares/setup/humour', plain: true });
  });

  it('says what it does, in both languages', () => {
    const row = build();
    expect(row._row.el.children[1].children.map((c) => c.textContent)).toEqual(['I have no sense of humour', 'Plain words only, and no togas.']);
    row.update(false, de);
    expect(row.switch.el.getAttribute('aria-label')).toBe('Ich verstehe keinen Humor');
    expect(de.setup.humourSmall).toBe('Nur klare Worte, und keine Toga.');
    expect(de.setup.humourOn).toBe('Gespeichert. Der tödlichste Witz der Welt ist weggesperrt. Es gab keine Verletzten.');
    expect(de.setup.humourOff).toBe('Gespeichert. Vorsicht, tödlicher Witz: nur Wort für Wort lesen.');
    expect(en.setup.humourOn).toBe('Saved. The funniest joke in the world is locked away. Nobody was hurt.');
    expect(en.setup.humourOff).toBe('Saved. Careful, a deadly joke: read one word at a time.');
  });

  it('laughs for 0.8 s, then locks; off opens it again; saved at once', async () => {
    const sent = [];
    const row = build(async (msg) => sent.push(msg));
    expect(state(row)).toBe('open');
    row.switch.el.click();
    expect(sent).toEqual([{ type: 'lares/setup/humour', plain: true }]);
    expect(state(row)).toBe('laughing');
    await vi.advanceTimersByTimeAsync(LAUGH_MS - 1);
    expect(state(row)).toBe('laughing');
    await vi.advanceTimersByTimeAsync(1);
    expect(state(row)).toBe('locked');
    expect(checked(row)).toBe('true');
    expect(row._answer.textContent).toBe(en.setup.humourOn);
    row.switch.el.click();
    expect(state(row)).toBe('open');
    await vi.advanceTimersByTimeAsync(0);
    expect(sent.at(-1)).toEqual({ type: 'lares/setup/humour', plain: false });
    expect(row._answer.textContent).toBe(en.setup.humourOff);
  });

  it('switched off during the laugh, it never locks afterwards', async () => {
    const row = build();
    row.switch.el.click();
    row.switch.el.click();
    await vi.advanceTimersByTimeAsync(LAUGH_MS * 2);
    expect(state(row)).toBe('open');
  });

  it('does not laugh with reduced motion', () => {
    globalThis.matchMedia = () => ({ matches: true });
    const row = build();
    row.switch.el.click();
    expect(state(row)).toBe('locked');
  });

  it('is locked without a laugh when it opens with plain on', () => {
    const row = build();
    row.update(true, en);
    expect(checked(row)).toBe('true');
    expect(state(row)).toBe('locked');
    // The view of another device is taken in, too.
    row.update(false, en);
    expect(checked(row)).toBe('false');
    expect(state(row)).toBe('open');
  });

  it('goes back when the server refuses, and the focus stays', async () => {
    const row = build(async () => {
      throw { error: { code: 'unauthorized' } };
    });
    row.switch.el.focus();
    row.switch.el.click();
    expect(state(row)).toBe('laughing');
    await vi.advanceTimersByTimeAsync(0);
    expect(checked(row)).toBe('false');
    expect(state(row)).toBe('open');
    expect(row._answer.textContent).not.toBe('');
    expect(row._answer.textContent).not.toContain('Saved');
    expect(row._answer.dataset.tone).toBe('error');
    expect(globalThis.document.activeElement).toBe(row.switch.el);
    await vi.advanceTimersByTimeAsync(LAUGH_MS * 2);
    expect(state(row)).toBe('open');
  });

  it('goes back to locked when switching the jokes on again is refused', async () => {
    let fail = false;
    const row = build(async () => {
      if (fail) throw { error: { code: 'other' } };
    });
    row.switch.el.click();
    await vi.advanceTimersByTimeAsync(LAUGH_MS);
    fail = true;
    row.switch.el.click();
    await vi.advanceTimersByTimeAsync(0);
    expect(checked(row)).toBe('true');
    expect(state(row)).toBe('locked');
  });

  it('is the last row of the box This page', async () => {
    const callWS = async (msg) => {
      if (msg.type === 'lares/setup') return { parents: ['Kim'], children: [], admin: false, connection: { available: false, tablets: 0 } };
      return {};
    };
    const setup = new SetupView(new FakeElement('div'), callWS, { navigate: () => {}, icon: '/icon.svg' });
    const view = { access: 'parent', parent: true, plain: true, children: [], nux: { minutes: 5, money: 0.25, currency: 'CHF' }, rules: { tablet: true, pocket_money: true, tablet_limit: null }, setup: { done: true, step: 1, waiting: 0 } };
    setup.update(view, en, 'en', true, { prefix: '/lares', path: '/setup/overview' });
    await vi.advanceTimersByTimeAsync(0);
    const box = setup._boxes.children.at(-1);
    expect(box.children.at(-1)).toBe(setup._humour.el);
    expect(setup._humour.switch.el.getAttribute('aria-checked')).toBe('true');
    expect(setup._humour.drawing.getAttribute('data-state')).toBe('locked');
  });
});
