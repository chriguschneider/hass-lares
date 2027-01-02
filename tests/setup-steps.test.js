// Setup step by step and the first time (#91): where the addresses lead, what
// each step sends, and the box of the first time, in Node.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { firstTimeModel, storedStep } from '../custom_components/lares/frontend/first-time.js';
import { ActivityView } from '../custom_components/lares/frontend/page-activity.js';
import { SetupView, resolveSetupPath } from '../custom_components/lares/frontend/page-setup.js';
import { TodayView } from '../custom_components/lares/frontend/page-today.js';
import { parentColor } from '../custom_components/lares/frontend/setup-parents.js';
import { DONE, addMarksModel, doneRows, marksModel, parseAddStep, parseStep } from '../custom_components/lares/frontend/setup-steps.js';
import { STYLE } from '../custom_components/lares/frontend/style.js';
import { TEXTS } from '../custom_components/lares/frontend/texts.js';
import { FakeElement, fakeDocument, shown, wordsOf } from './fake-dom.js';

const en = TEXTS.en;
const de = TEXTS.de;
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

const USERS = [
  { id: 'id-kim', name: 'Kim', role: 'parent', child: null, you: false },
  { id: 'id-robin', name: 'Robin', role: 'parent', child: null, you: true },
  { id: 'id-alex', name: 'Alex', role: null, child: null, you: false },
  { id: 'id-sam', name: 'Sam', role: null, child: null, you: false },
  { id: 'id-mia', name: 'Mia', role: null, child: null, you: false },
];
const TABLETS = [
  { id: 't1', name: 'Tablet A', child: null },
  { id: 't2', name: 'Tablet B', child: null },
];
const VIEW = (setup = { done: false, step: 1, waiting: 0 }, extra = {}) => ({
  access: 'parent',
  parent: true,
  children: [],
  nux: { minutes: 5, money: 0.25, currency: 'CHF' },
  rules: { tablet: true, pocket_money: true, tablet_limit: null },
  setup,
  ...extra,
});
const DATA = (children = [], connection = { available: true, tablets: 2, last_value: null, problem: false }) => ({
  parents: ['Kim', 'Robin'],
  children,
  admin: true,
  connection,
});

describe('steps: the addresses', () => {
  it('knows the four steps, the end, and the overview by name', () => {
    expect(resolveSetupPath('/setup/start/2')).toMatchObject({ page: 'start', params: { step: '2' }, canonical: ['start', '2'] });
    expect(resolveSetupPath('/setup/start/done')).toMatchObject({ page: 'start', params: { step: 'done' } });
    expect(resolveSetupPath('/setup/overview')).toMatchObject({ page: 'overview', canonical: ['overview'] });
    // Anything else is no page: the bare address, which decides by itself.
    expect(resolveSetupPath('/setup/start/5')).toMatchObject({ page: 'overview', canonical: [] });
    expect(resolveSetupPath('/setup/start/0').page).toBe('overview');
    expect(resolveSetupPath('/setup/start').page).toBe('overview');
    expect(parseStep('3')).toBe(3);
    expect(parseStep('done')).toBe(DONE);
    expect(parseStep('7')).toBeNull();
  });

  it('stores the step only while the setup is not done', () => {
    expect(storedStep(VIEW({ done: false, step: 3, waiting: 1 }))).toBe(3);
    expect(storedStep(VIEW({ done: true, step: 3, waiting: 0 }))).toBe(1);
    expect(storedStep(VIEW(undefined, { setup: undefined }))).toBe(1);
    expect(storedStep(VIEW({ done: false, step: 9, waiting: 0 }))).toBe(4);
  });

  it('marks done steps, the current one and the ones to come', () => {
    expect(marksModel(2, en).map((m) => m.state)).toEqual(['done', 'current', 'todo', 'todo']);
    expect(marksModel(DONE, en).map((m) => m.state)).toEqual(['done', 'done', 'done', 'done']);
    expect(marksModel(1, de).map((m) => m.name)).toEqual(['Eltern', 'Kinder', 'Geräte', 'Regeln']);
  });
});

describe('the first time: the box', () => {
  it('is for a parent without any child, waiting ones included', () => {
    const first = firstTimeModel(VIEW(), en, '/lares');
    expect(first).toMatchObject({
      title: 'Lares does not know your family yet',
      text: 'Four steps. You can stop at any time and go on later.',
      action: { text: 'Step by step', path: '/lares/setup/start/1' },
      second: { text: 'Do it myself', send: { type: 'lares/setup/finish' }, then: { path: '/lares/setup/overview' } },
    });
    const german = firstTimeModel(VIEW(), de, '/lares');
    expect(german.title).toBe('Lares kennt deine Familie noch nicht');
    expect(german.action.text).toBe('Schritt für Schritt');
    expect(german.second.text).toBe('Selber einrichten');
  });

  it('with waiting children says the setup is not finished, and only goes on', () => {
    const waiting = firstTimeModel(VIEW({ done: false, step: 3, waiting: 2 }), en, '/lares');
    expect(waiting.title).toBe('The setup is not finished yet');
    expect(waiting.action).toEqual({ text: 'Go on', path: '/lares/setup/start/3' });
    expect(waiting.second).toBeUndefined();
    expect(firstTimeModel(VIEW({ done: false, step: 3, waiting: 2 }), de, '/lares').action.text).toBe('Weitermachen');
  });

  it('is never there with a child, for a child, for anybody else, or for access setup', () => {
    expect(firstTimeModel(VIEW(undefined, { children: [{ id: 'a', name: 'Alex' }] }), en, '/lares')).toBeNull();
    expect(firstTimeModel({ access: 'child', parent: false, children: [] }, en, '/lares')).toBeNull();
    expect(firstTimeModel({ access: 'none', parent: false, children: [] }, en, '/lares')).toBeNull();
    expect(firstTimeModel({ access: 'setup', parent: false, children: [], admin: true }, en, '/lares')).toBeNull();
    expect(firstTimeModel(null, en, '/lares')).toBeNull();
    expect(firstTimeModel(undefined, en, '/lares')).toBeNull();
  });

  it('is in the right place in an installation that is set up: only without a child', () => {
    expect(firstTimeModel(VIEW({ done: true, step: 1, waiting: 0 }), en, '/lares').action.path).toBe('/lares/setup/start/1');
    expect(
      firstTimeModel(VIEW({ done: true, step: 1, waiting: 0 }, { children: [{ id: 'a', name: 'Alex' }] }), en, '/lares'),
    ).toBeNull();
  });
});

describe('the first time and the steps in the page', () => {
  beforeEach(() => {
    globalThis.document = fakeDocument();
  });
  afterEach(() => {
    delete globalThis.document;
  });

  const all = (el) => [...shown(el)];
  const words = (el) => all(el).map((c) => c.textContent).filter(Boolean);
  const button = (el, text) => all(el).find((c) => c.tagName === 'BUTTON' && c.textContent === text);

  it('shows the box on Today and on Activity, and Do it myself finishes then opens the overview', async () => {
    for (const View of [TodayView, ActivityView]) {
      const sent = [];
      const led = [];
      const view = new (View)(new FakeElement('div'), async (msg) => sent.push(msg) && {}, { navigate: (a) => led.push(a), icon: '/icon.svg' });
      if (View === TodayView) view.update(VIEW(), en, 'en', { prefix: '/lares' });
      else view.update(VIEW(), en, 'en', true, 1, '/lares');
      const box = all(view.root).find((c) => c.className === 'empty box');
      expect(box.hidden).toBe(false);
      expect(words(box)).toEqual([
        'Lares does not know your family yet',
        'Four steps. You can stop at any time and go on later.',
        'Step by step',
        'Do it myself',
      ]);
      // Both in one row that may wrap; Do it myself is a grey button, not a link.
      const row = box.children.find((c) => c.className === 'actions fit');
      expect(row.children.map((c) => c.textContent)).toEqual(['Step by step', 'Do it myself']);
      expect(button(box, 'Do it myself').className).toBe('button');
      button(box, 'Step by step').click();
      expect(led.at(-1)).toEqual({ text: 'Step by step', path: '/lares/setup/start/1' });
      expect(sent.filter((m) => m.type === 'lares/setup/finish')).toEqual([]);
      button(box, 'Do it myself').click();
      await settle();
      expect(sent.filter((m) => m.type === 'lares/setup/finish')).toEqual([{ type: 'lares/setup/finish' }]);
      expect(led.at(-1)).toEqual({ path: '/lares/setup/overview' });
    }
  });

  it('shows the box of a setup that is not finished, with Go on only', () => {
    const today = new TodayView(new FakeElement('div'), async () => ({}), { navigate: () => {}, icon: '/icon.svg' });
    today.update(VIEW({ done: false, step: 2, waiting: 1 }), en, 'en', { prefix: '/lares' });
    const box = all(today.root).find((c) => c.className === 'empty box');
    expect(words(box)).toEqual(['The setup is not finished yet', 'Go on']);
  });

  it('shows no box with a child, and the old sentence for a child', () => {
    const today = new TodayView(new FakeElement('div'), async () => ({}), { navigate: () => {}, icon: '/icon.svg' });
    today.update({ access: 'child', parent: false, children: [] }, en, 'en', { prefix: '/lares' });
    const box = all(today.root).find((c) => c.className === 'empty box');
    expect(words(box)).toEqual([en.today.noChildren, en.today.openSettings]);
  });

  // -- the steps -------------------------------------------------------------

  const mount = async ({ view = VIEW(), path = '/setup/start/1', users = USERS, tablets = TABLETS, data = DATA(), fail = null, texts = en } = {}) => {
    const sent = [];
    const led = [];
    let current = data;
    let currentUsers = users;
    const callWS = async (msg) => {
      sent.push(msg);
      if (fail?.(msg)) throw { error: { code: 'user_taken' } };
      if (msg.type === 'lares/setup') return current;
      if (msg.type === 'lares/setup/users') return { users: currentUsers };
      if (msg.type === 'lares/setup/tablets') return { tablets };
      if (msg.type === 'lares/setup/child/add') {
        const id = `c-${msg.user_id}`;
        current = { ...current, children: [...current.children, { id, name: msg.name, user_id: msg.user_id, waiting: true, nuces_per_day: 6, tablet: null, color: 0 }] };
        currentUsers = currentUsers.map((u) => (u.id === msg.user_id ? { ...u, role: 'child', child: id } : u));
        return { child: id };
      }
      if (msg.type === 'lares/setup/child/remove') {
        current = { ...current, children: current.children.filter((c) => c.id !== msg.child) };
        currentUsers = currentUsers.map((u) => (u.child === msg.child ? { ...u, role: null, child: null } : u));
        return {};
      }
      if (msg.type === 'lares/setup/finish') return { children: current.children.filter((c) => c.waiting).map((c) => c.id) };
      return {};
    };
    const setup = new SetupView(new FakeElement('div'), callWS, { navigate: (action) => led.push(action), icon: '/icon.svg' });
    const route = { prefix: '/lares', path };
    const open = (nextView = view, nextPath = path) => setup.update(nextView, texts, 'en', true, { prefix: '/lares', path: nextPath });
    open();
    await settle();
    return { setup, sent, led, open, steps: setup._steps, route };
  };
  const commands = (sent) => sent.map((m) => m.type).filter((t) => !['lares/setup', 'lares/setup/users', 'lares/setup/tablets'].includes(t));
  const switchesOf = (page) => [...shown(page._body)].filter((c) => c.getAttribute('role') === 'switch');
  const labels = (page) => switchesOf(page).map((c) => [c.getAttribute('aria-label'), c.getAttribute('aria-checked')]);
  const switchOf = (page, label) => switchesOf(page).find((c) => c.getAttribute('aria-label') === label);
  const flip = (page, label) => switchOf(page, label).click();

  it('opens the steps at the stored step while the setup is not done, and the overview afterwards', async () => {
    const { led } = await mount({ view: VIEW({ done: false, step: 3, waiting: 1 }), path: '/setup' });
    expect(led).toContainEqual({ path: '/lares/setup/start/3', replace: true });
    const done = await mount({ view: VIEW({ done: true, step: 3, waiting: 0 }, { children: [{ id: 'a', name: 'Alex', color: 0, balance: 0 }] }), path: '/setup', data: DATA([{ id: 'a', name: 'Alex' }]) });
    expect(done.led).toEqual([]);
    expect(done.setup._page).toBe('overview');
    // Asked for by name, the overview stays while the setup is not done.
    const overview = await mount({ view: VIEW({ done: false, step: 3, waiting: 1 }), path: '/setup/overview', data: DATA([{ id: 'a', name: 'Alex' }]) });
    expect(overview.led).toEqual([]);
    expect(overview.setup._page).toBe('overview');
  });

  it('follows the address: a reload in the middle, and the back button', async () => {
    const { setup, steps, open } = await mount({ path: '/setup/start/3', view: VIEW({ done: false, step: 3, waiting: 0 }) });
    expect(steps._step).toBe(3);
    open(VIEW({ done: false, step: 3, waiting: 0 }), '/setup/start/2');
    await settle();
    expect(steps._step).toBe(2);
    expect(setup._page).toBe('start');
  });

  it('has a choice at the top: Overview or Step by step, as a radio group', async () => {
    const { setup, led } = await mount({ path: '/setup/start/2', view: VIEW({ done: false, step: 2, waiting: 0 }) });
    expect(setup._ways.hidden).toBe(false);
    expect(setup._choice.getAttribute('role')).toBe('radiogroup');
    expect(setup._overviewWay.textContent).toBe('Overview');
    expect(setup._stepsWay.textContent).toBe('Step by step');
    expect(setup._stepsWay.getAttribute('aria-checked')).toBe('true');
    expect(setup._overviewWay.getAttribute('aria-checked')).toBe('false');
    setup._overviewWay.click();
    expect(led.at(-1)).toEqual({ path: '/lares/setup/overview' });
    setup._stepsWay.click();
    expect(led.at(-1)).toEqual({ path: '/lares/setup/overview' });
  });

  it('marks the steps, says where it stands, and puts the focus on the question', async () => {
    const { steps, open } = await mount({ path: '/setup/start/2', view: VIEW({ done: false, step: 2, waiting: 0 }) });
    const marks = steps._marks.children;
    expect(steps._marks.getAttribute('aria-label')).toBe('Steps');
    expect(marks.map((li) => li.getAttribute('aria-current'))).toEqual([null, 'step', null, null]);
    expect(marks[0].className).toBe('done');
    expect(marks[0].children[0].tagName).toBe('BUTTON');
    expect(marks[1].children[0].tagName).toBe('SPAN');
    expect(marks.map((li) => li.children[0].children[1].textContent)).toEqual(['Parents', 'Children', 'Devices', 'Rules']);
    expect(steps._of.textContent).toBe('Step 2 of 4');
    expect(steps._title.textContent).toBe('Who are the children?');
    expect(STYLE).toContain('.guide');
    open(VIEW({ done: false, step: 3, waiting: 0 }), '/setup/start/3');
    await settle();
    expect(globalThis.document.activeElement).toBe(steps._title);
    expect(steps._of.textContent).toBe('Step 3 of 4');
  });

  it('step 1 sends nothing before the button, then the parents and the next step', async () => {
    const { sent, led, steps } = await mount();
    expect(steps._parents._controlTitle.textContent).toBe('Who is in control?');
    expect(steps._parents._sentence.textContent).toBe('Only they may book, lock and set up.');
    expect(steps._saved.textContent).toBe(en.steps.savedAtOnce);
    expect(commands(sent)).toEqual([]);
    const use = [...shown(steps.root)].find((c) => c.textContent === 'Use Kim and Robin');
    use.click();
    await settle();
    expect(sent.filter((m) => m.type === 'lares/setup/parents')).toEqual([{ type: 'lares/setup/parents', parents: ['id-kim', 'id-robin'] }]);
    expect(sent.filter((m) => m.type === 'lares/setup/step')).toEqual([{ type: 'lares/setup/step', step: 2 }]);
    expect(led.at(-1)).toEqual({ path: '/lares/setup/start/2' });
  });

  it('step 2 adds a waiting child per user switched on, and again adds nobody twice', async () => {
    const { sent, led, steps, open } = await mount({ path: '/setup/start/2', view: VIEW({ done: false, step: 2, waiting: 0 }) });
    const rows = [...shown(steps._body)].filter((c) => c.getAttribute('role') === 'switch');
    expect(rows.map((s) => s.getAttribute('aria-label'))).toEqual(['Child: Alex', 'Child: Sam', 'Child: Mia']);
    expect(rows.map((s) => s.getAttribute('aria-checked'))).toEqual(['false', 'false', 'false']);
    rows[0].click();
    rows[1].click();
    rows[2].click();
    expect(steps._main.getAttribute('aria-disabled')).toBe('false');
    const main = () => [...shown(steps._main)].map((c) => c.textContent).join('');
    expect(main()).toBe('Use 3 children');
    steps._main.click();
    await settle();
    expect(sent.filter((m) => m.type === 'lares/setup/child/add')).toEqual([
      { type: 'lares/setup/child/add', name: 'Alex', user_id: 'id-alex', waiting: true },
      { type: 'lares/setup/child/add', name: 'Sam', user_id: 'id-sam', waiting: true },
      { type: 'lares/setup/child/add', name: 'Mia', user_id: 'id-mia', waiting: true },
    ]);
    expect(sent.filter((m) => m.type === 'lares/setup/step')).toEqual([{ type: 'lares/setup/step', step: 3 }]);
    expect(led.at(-1)).toEqual({ path: '/lares/setup/start/3' });
    // Back to the step and through again: nobody is added twice.
    open(VIEW({ done: false, step: 3, waiting: 3 }), '/setup/start/3');
    await settle();
    open(VIEW({ done: false, step: 3, waiting: 3 }), '/setup/start/2');
    await settle();
    steps._main.click();
    await settle();
    expect(sent.filter((m) => m.type === 'lares/setup/child/add')).toHaveLength(3);
    expect(sent.filter((m) => m.type === 'lares/setup/child/remove')).toEqual([]);
  });

  it('step 2 with an active child, a waiting one, and one switched off again', async () => {
    const data = DATA([
      { id: 'c-alex', name: 'Alex', waiting: false, nuces_per_day: 6, tablet: null, color: 0 },
      { id: 'c-sam', name: 'Sam', waiting: true, nuces_per_day: 6, tablet: null, color: 1 },
    ]);
    const users = USERS.map((u) =>
      u.id === 'id-alex' ? { ...u, role: 'child', child: 'c-alex' } : u.id === 'id-sam' ? { ...u, role: 'child', child: 'c-sam' } : u,
    );
    const { sent, steps } = await mount({ path: '/setup/start/2', users, data, view: VIEW({ done: false, step: 2, waiting: 1 }) });
    const switches = [...shown(steps._body)].filter((c) => c.getAttribute('role') === 'switch');
    expect(switches.map((s) => s.getAttribute('aria-checked'))).toEqual(['true', 'true', 'false']);
    // The active child cannot be switched off here.
    switches[0].click();
    expect(steps._selected.get('id-alex')).toBe(true);
    const small = [...shown(steps._body)].map((c) => c.textContent);
    expect(small).toContain('is a child already, change on the page of the child');
    expect(small).toContain('waits until you finish');
    // The waiting one can, and it is removed with the button.
    const again = [...shown(steps._body)].filter((c) => c.getAttribute('role') === 'switch');
    again[1].click();
    steps._main.click();
    await settle();
    expect(sent.filter((m) => m.type === 'lares/setup/child/remove')).toEqual([{ type: 'lares/setup/child/remove', child: 'c-sam' }]);
    expect(sent.filter((m) => m.type === 'lares/setup/child/add')).toEqual([]);
  });

  it('step 2 says at the row that something was refused, keeps the first child, and goes on when pressed again', async () => {
    let refuse = true;
    const { sent, led, steps } = await mount({
      path: '/setup/start/2',
      view: VIEW({ done: false, step: 2, waiting: 0 }),
      fail: (msg) => refuse && msg.type === 'lares/setup/child/add' && msg.user_id === 'id-sam',
    });
    const switches = () => [...shown(steps._body)].filter((c) => c.getAttribute('role') === 'switch');
    switches()[0].click();
    switches()[1].click();
    switches()[2].click();
    steps._main.click();
    await settle();
    // The second of three failed: the first stays, the step stays.
    expect(sent.filter((m) => m.type === 'lares/setup/child/add').map((m) => m.user_id)).toEqual(['id-alex', 'id-sam']);
    expect(led).toEqual([]);
    expect([...shown(steps._body)].map((c) => c.textContent)).toContain('This user belongs to another child already.');
    expect(steps._main.dataset.busy).toBe('false');
    refuse = false;
    steps._main.click();
    await settle();
    expect(sent.filter((m) => m.type === 'lares/setup/child/add').map((m) => m.user_id)).toEqual(['id-alex', 'id-sam', 'id-sam', 'id-mia']);
    expect(led.at(-1)).toEqual({ path: '/lares/setup/start/3' });
  });

  describe('step 2 is never a dead end', () => {
    const PARENTS = USERS.filter((u) => u.role === 'parent');
    const mia = { id: 'c-mia', name: 'Mia', waiting: false, nuces_per_day: 6, tablet: null, color: 0 };

    it.each([
      ['children without a user of their own', PARENTS.concat([{ id: 'id-alex', name: 'Alex', role: null, child: null, you: false }]), [mia]],
      ['no user who is no parent', PARENTS, [mia]],
      ['no user offered and no child', PARENTS, []],
    ])('with %s: Next is on and goes to step 3', async (_name, users, children) => {
      const { sent, led, steps } = await mount({ path: '/setup/start/2', users, data: DATA(children), view: VIEW({ done: false, step: 2, waiting: 0 }) });
      expect(wordsOf(steps._main)).toBe('Next');
      expect(steps._main.getAttribute('aria-disabled')).not.toBe('true');
      steps._main.click();
      await settle();
      expect(commands(sent)).toEqual(['lares/setup/step']);
      expect(sent.find((m) => m.type === 'lares/setup/step')).toEqual({ type: 'lares/setup/step', step: 3 });
      expect(led.at(-1)).toEqual({ path: '/lares/setup/start/3' });
    });

    it('says Weiter in German', async () => {
      const { steps } = await mount({ path: '/setup/start/2', users: PARENTS, data: DATA([mia]), texts: de, view: VIEW({ done: false, step: 2, waiting: 0 }) });
      expect(wordsOf(steps._main)).toBe('Weiter');
    });

    it('with the only waiting child switched off: Next is on, the child is removed, step 3 opens', async () => {
      const sam = { id: 'c-sam', name: 'Sam', waiting: true, nuces_per_day: 6, tablet: null, color: 1 };
      const users = USERS.map((u) => (u.id === 'id-sam' ? { ...u, role: 'child', child: 'c-sam' } : u));
      const { sent, led, steps } = await mount({ path: '/setup/start/2', users, data: DATA([sam]), view: VIEW({ done: false, step: 2, waiting: 1 }) });
      expect(wordsOf(steps._main)).toBe('Use 1 child');
      [...shown(steps._body)].find((c) => c.getAttribute('role') === 'switch' && c.getAttribute('aria-label') === 'Child: Sam').click();
      expect(wordsOf(steps._main)).toBe('Next');
      expect(steps._main.getAttribute('aria-disabled')).not.toBe('true');
      steps._main.click();
      await settle();
      expect(commands(sent)).toEqual(['lares/setup/child/remove', 'lares/setup/step']);
      expect(led.at(-1)).toEqual({ path: '/lares/setup/start/3' });
    });

    it('stays off only for a family without a child that has users to choose from', async () => {
      const { steps } = await mount({ path: '/setup/start/2', view: VIEW({ done: false, step: 2, waiting: 0 }) });
      expect(wordsOf(steps._main)).toBe('Use 0 children');
      expect(steps._main.getAttribute('aria-disabled')).toBe('true');
    });

    it.each([
      [en, 'Add a child without a user'],
      [de, 'Kind ohne Benutzer hinzufügen'],
    ])('offers a link to add a child without a user, which leads to Add a child (#116)', async (texts, words) => {
      const { steps, led } = await mount({ path: '/setup/start/2', texts, view: VIEW({ done: false, step: 2, waiting: 0 }) });
      expect(steps._withoutUserRow.hidden).toBe(false);
      expect(steps._withoutUser.textContent).toBe(words);
      expect(steps._withoutUser.className).toBe('button plain');
      steps._withoutUser.click();
      expect(led.at(-1)).toEqual({ path: '/lares/setup/add' });
    });

    it('shows the link in step 2 only (#116)', async () => {
      const { steps, open } = await mount({ path: '/setup/start/2', view: VIEW({ done: false, step: 2, waiting: 0 }) });
      open(VIEW({ done: false, step: 3, waiting: 0 }), '/setup/start/3');
      await settle();
      expect(steps._withoutUserRow.hidden).toBe(true);
    });
  });

  it('keeps the button beside the text in every row of What is set (#116)', () => {
    expect(STYLE).toMatch(/\.guide \.end-of-steps \.row\.setting > \.text\s*{\s*flex:\s*1 1 0;\s*min-width:\s*0;/);
  });

  it('keeps the focus on the switch of a child in step 2', async () => {
    const { steps } = await mount({ path: '/setup/start/2', view: VIEW({ done: false, step: 2, waiting: 0 }) });
    const first = [...shown(steps._body)].find((c) => c.getAttribute('role') === 'switch');
    first.focus();
    first.click();
    expect(first.getAttribute('aria-checked')).toBe('true');
    expect(globalThis.document.activeElement).toBe(first);
    expect([...shown(steps._body)].find((c) => c.getAttribute('role') === 'switch')).toBe(first);
  });

  it('keeps the focus on the switch when a refusal is taken away and the rows are built again', async () => {
    let refuse = true;
    const { steps } = await mount({
      path: '/setup/start/2',
      view: VIEW({ done: false, step: 2, waiting: 0 }),
      fail: (msg) => refuse && msg.type === 'lares/setup/child/add' && msg.user_id === 'id-alex',
    });
    const switches = () => [...shown(steps._body)].filter((c) => c.getAttribute('role') === 'switch');
    switches()[0].click();
    steps._main.click();
    await settle();
    refuse = false;
    const again = switches()[0];
    again.focus();
    again.click();
    expect(globalThis.document.activeElement).toBe(switches()[0]);
  });

  it('keeps the focus in the overview inside a shadow root, on the humour switch and on a row', async () => {
    const alex = { id: 'c-alex', name: 'Alex', waiting: false, nuces_per_day: 6, tablet: null, color: 0 };
    const done = (minutes) =>
      VIEW({ done: true, step: 1, waiting: 0 }, { nux: { minutes, money: 0.25, currency: 'CHF' }, children: [{ id: 'c-alex', name: 'Alex', color: 0, balance: 0 }] });
    const { setup, open } = await mount({ path: '/setup/overview', data: DATA([alex]), view: done(5) });
    // In a shadow root the document only knows the host.
    const host = new FakeElement('lares-page');
    const shadow = { active: null, activeElement: null };
    Object.defineProperty(shadow, 'activeElement', { get: () => shadow.active });
    setup.root.getRootNode = () => shadow;
    const realFocus = FakeElement.prototype.focus;
    FakeElement.prototype.focus = function focus() {
      shadow.active = this;
      globalThis.document.activeElement = host;
    };
    try {
      const humour = setup._humour.switch.el;
      humour.focus();
      open(done(10), '/setup/overview');
      expect(shadow.active).toBe(humour);
      const row = setup._targets.get(JSON.stringify({ page: 'child', id: 'c-alex' }));
      row.focus();
      open(done(15), '/setup/overview');
      const rebuilt = setup._targets.get(JSON.stringify({ page: 'child', id: 'c-alex' }));
      expect(rebuilt).not.toBe(row);
      expect(shadow.active).toBe(rebuilt);
      // Not focused before: nothing is taken.
      shadow.active = null;
      open(done(20), '/setup/overview');
      expect(shadow.active).toBeNull();
    } finally {
      FakeElement.prototype.focus = realFocus;
    }
  });

  it('is busy while a button works', async () => {
    const { steps } = await mount({ path: '/setup/start/2', view: VIEW({ done: false, step: 2, waiting: 0 }) });
    [...shown(steps._body)].find((c) => c.getAttribute('role') === 'switch').click();
    steps._main.click();
    expect(steps._main.dataset.busy).toBe('true');
    expect(steps._main.getAttribute('aria-disabled')).toBe('true');
    await settle();
    expect(steps._main.dataset.busy).toBe('false');
  });

  it('shows names of users as text, never as markup', async () => {
    const users = [...USERS, { id: 'id-x', name: '<b>Eve</b>', role: null, child: null, you: false }];
    const { steps } = await mount({ path: '/setup/start/2', users, view: VIEW({ done: false, step: 2, waiting: 0 }) });
    const found = [...shown(steps._body)].find((c) => c.textContent === '<b>Eve</b>');
    expect(found).toBeDefined();
    expect(found.children).toEqual([]);
  });

  it('step 3 sends only what changed, and Back sends nothing', async () => {
    const data = DATA([
      { id: 'c-alex', name: 'Alex', waiting: true, nuces_per_day: 6, tablet: null, color: 0 },
      { id: 'c-sam', name: 'Sam', waiting: true, nuces_per_day: 6, tablet: 't2', color: 1 },
    ]);
    const { sent, led, steps } = await mount({ path: '/setup/start/3', data, view: VIEW({ done: false, step: 3, waiting: 2 }) });
    expect(steps._title.textContent).toBe('Which device belongs to whom?');
    expect(steps._sentence.textContent).toBe('Read from Family Link.');
    // Per child a row with letter and name, below it a switch per device;
    // Sam's tablet is not offered to Alex twice.
    expect(labels(steps)).toEqual([
      ['Tablet A for Alex', 'false'],
      ['Tablet A for Sam', 'false'],
      ['Tablet B for Sam', 'true'],
    ]);
    const rows = steps._body.children;
    expect(rows.map((r) => r.children[0].className)).toEqual(['person', 'round', 'person', 'round', 'round']);
    expect(rows[0].children[1].children[0].textContent).toBe('Alex');
    steps._back.click();
    expect(commands(sent)).toEqual([]);
    expect(led.at(-1)).toEqual({ path: '/lares/setup/start/2' });
    flip(steps, 'Tablet A for Alex');
    // Switched on for Alex: the row stays at Sam, off and disabled, and says
    // who has it (the list does not jump under the finger).
    expect(labels(steps)).toEqual([
      ['Tablet A for Alex', 'true'],
      ['Tablet A for Sam', 'false'],
      ['Tablet B for Sam', 'true'],
    ]);
    expect(switchOf(steps, 'Tablet A for Sam').getAttribute('aria-disabled')).toBe('true');
    expect(words(steps._body)).toContain('with Alex');
    // Pressing it does nothing.
    flip(steps, 'Tablet A for Sam');
    expect(switchOf(steps, 'Tablet A for Sam').getAttribute('aria-checked')).toBe('false');
    expect(switchOf(steps, 'Tablet A for Alex').getAttribute('aria-checked')).toBe('true');
    // Switched off again: every row is usable again.
    flip(steps, 'Tablet A for Alex');
    expect(switchOf(steps, 'Tablet A for Sam').getAttribute('aria-disabled')).toBe('false');
    expect(words(steps._body)).not.toContain('with Alex');
    flip(steps, 'Tablet A for Alex');
    steps._main.click();
    await settle();
    // Only Alex changed: Sam is not sent.
    expect(commands(sent)).toEqual(['lares/setup/child/save', 'lares/setup/step']);
    expect(sent.find((m) => m.type === 'lares/setup/child/save')).toEqual({ type: 'lares/setup/child/save', child: 'c-alex', tablets: ['t1'] });
    expect(led.at(-1)).toEqual({ path: '/lares/setup/start/4' });
  });

  it('step 3 switches several devices for one child, in order, and never offers one twice', async () => {
    const tablets = [...TABLETS, { id: 't3', name: 'Tablet C', child: null }];
    const data = DATA([
      { id: 'c-alex', name: 'Alex', waiting: true, nuces_per_day: 6, tablets: ['t3'], color: 0 },
      { id: 'c-sam', name: 'Sam', waiting: true, nuces_per_day: 6, tablets: [], color: 1 },
    ]);
    const { sent, steps } = await mount({ path: '/setup/start/3', data, tablets, view: VIEW({ done: false, step: 3, waiting: 2 }) });
    flip(steps, 'Tablet B for Alex');
    flip(steps, 'Tablet A for Sam');
    // Every device is switched on at one child only; a row that was shown
    // stays at the other, off.
    const on = labels(steps).filter(([, checked]) => checked === 'true').map(([label]) => label);
    expect(on).toEqual(['Tablet B for Alex', 'Tablet C for Alex', 'Tablet A for Sam']);
    expect(switchOf(steps, 'Tablet B for Sam').getAttribute('aria-disabled')).toBe('true');
    // Alex has two devices: the first is the main one, below its name.
    expect(words(steps._body)).toContain('main device');
    steps._main.click();
    await settle();
    expect(sent.filter((m) => m.type === 'lares/setup/child/save')).toEqual([
      { type: 'lares/setup/child/save', child: 'c-alex', tablets: ['t3', 't2'] },
      { type: 'lares/setup/child/save', child: 'c-sam', tablets: ['t1'] },
    ]);
  });

  it('step 3 keeps a lost device until it is switched off, and says a refusal at the name of the child', async () => {
    const data = DATA([{ id: 'c-alex', name: 'Alex', waiting: true, nuces_per_day: 6, tablets: ['t-gone'], color: 0 }]);
    const refused = await mount({
      path: '/setup/start/3',
      data,
      view: VIEW({ done: false, step: 3, waiting: 1 }),
      fail: (m) => m.type === 'lares/setup/child/save',
    });
    const { steps, led } = refused;
    expect(labels(steps)).toEqual([
      ['Tablet A for Alex', 'false'],
      ['Tablet B for Alex', 'false'],
      ['not found right now for Alex', 'true'],
    ]);
    flip(steps, 'not found right now for Alex');
    // Still there until it is saved: it can be switched on again.
    expect(labels(steps).at(-1)).toEqual(['not found right now for Alex', 'false']);
    steps._main.click();
    await settle();
    expect(refused.sent.find((m) => m.type === 'lares/setup/child/save')).toEqual({ type: 'lares/setup/child/save', child: 'c-alex', tablets: [] });
    expect(led).toEqual([]);
    const head = steps._body.children[0];
    expect(head.className).toBe('row setting problem');
    expect(head.children[1].children[1].textContent).toBe(en.errors.user_taken);
  });

  it('step 3 keeps the focus on the same switch when the rows change, in German too', async () => {
    const data = DATA([
      { id: 'c-alex', name: 'Alex', waiting: true, nuces_per_day: 6, tablets: [], color: 0 },
      { id: 'c-sam', name: 'Sam', waiting: true, nuces_per_day: 6, tablets: [], color: 1 },
    ]);
    const { steps } = await mount({ path: '/setup/start/3', data, texts: de, view: VIEW({ done: false, step: 3, waiting: 2 }) });
    const sw = switchOf(steps, 'Tablet A für Alex');
    sw.focus();
    sw.click();
    // Sam's row of Tablet A stays (off, "bei Alex"), the rows are the same.
    expect(labels(steps).map(([label]) => label)).toEqual(['Tablet A für Alex', 'Tablet B für Alex', 'Tablet A für Sam', 'Tablet B für Sam']);
    expect(words(steps._body)).toContain('bei Alex');
    expect(globalThis.document.activeElement).toBe(switchOf(steps, 'Tablet A für Alex'));
  });

  it('step 3 shows the list without devices of others when it is opened anew, and "no device" for a child with no row', async () => {
    const data = DATA([
      { id: 'c-alex', name: 'Alex', waiting: true, nuces_per_day: 6, tablets: ['t1', 't2'], color: 0 },
      { id: 'c-sam', name: 'Sam', waiting: true, nuces_per_day: 6, tablets: [], color: 1 },
    ]);
    const { steps } = await mount({ path: '/setup/start/3', data, view: VIEW({ done: false, step: 3, waiting: 2 }) });
    expect(labels(steps).map(([label]) => label)).toEqual(['Tablet A for Alex', 'Tablet B for Alex']);
    expect(words(steps._body)).toContain('no device');
    expect(words(steps._body)).toContain('main device');
    const none = [...shown(steps._body)].find((c) => c.className === 'small device-none');
    expect(none.textContent).toBe('no device');
  });

  it('step 3 without Family Link says Lares works without it, and without tablets that none was found', async () => {
    const children = [{ id: 'c-alex', name: 'Alex', waiting: true, nuces_per_day: 6, tablet: null, color: 0 }];
    const without = await mount({ path: '/setup/start/3', data: DATA(children, { available: false, tablets: 0, last_value: null, problem: false }), tablets: [], view: VIEW({ done: false, step: 3, waiting: 1 }) });
    expect(words(without.steps._box)).toContain(en.steps.noFamilyLink);
    // "Read from Family Link" would contradict it.
    expect(words(without.steps._box)).not.toContain(en.steps.devicesSentence);
    expect(without.steps._sentence.hidden).toBe(true);
    expect(switchesOf(without.steps)).toEqual([]);
    const none = await mount({ path: '/setup/start/3', data: DATA(children), tablets: [], view: VIEW({ done: false, step: 3, waiting: 1 }) });
    expect(words(none.steps._box)).toContain(en.steps.noTablets);
    none.steps._main.click();
    await settle();
    expect(commands(none.sent)).toEqual(['lares/setup/step']);
  });

  it('step 4 asks for the Nuces a day only while children wait, and finishes with its commands', async () => {
    const waiting = DATA([
      { id: 'c-alex', name: 'Alex', waiting: true, nuces_per_day: 6, tablet: null, color: 0 },
      { id: 'c-sam', name: 'Sam', waiting: true, nuces_per_day: 6, tablet: null, color: 1 },
    ]);
    const { sent, led, steps } = await mount({ path: '/setup/start/4', data: waiting, view: VIEW({ done: false, step: 4, waiting: 2 }) });
    expect(steps._title.textContent).toBe('What applies to everybody?');
    expect(steps._sentence.textContent).toBe('Nothing is credited before you finish.');
    expect(words(steps._body)).toContain('Nuces a day');
    steps._back.click();
    expect(commands(sent)).toEqual([]);
    steps._main.click();
    await settle();
    expect(commands(sent)).toEqual(['lares/rules', 'lares/setup/child/save', 'lares/setup/child/save', 'lares/setup/finish']);
    expect(sent.find((m) => m.type === 'lares/rules')).toEqual({ type: 'lares/rules', minutes: 5, money: 0.25, tablet_limit: null });
    expect(sent.filter((m) => m.type === 'lares/setup/child/save')).toEqual([
      { type: 'lares/setup/child/save', child: 'c-alex', nuces_per_day: 6 },
      { type: 'lares/setup/child/save', child: 'c-sam', nuces_per_day: 6 },
    ]);
    expect(led.at(-1)).toEqual({ path: '/lares/setup/start/done' });
  });

  it('step 4 without waiting children has no Nuces a day and sends no child', async () => {
    const started = DATA([{ id: 'c-alex', name: 'Alex', waiting: false, nuces_per_day: 6, tablet: null, color: 0 }]);
    const { sent, steps } = await mount({ path: '/setup/start/4', data: started, view: VIEW({ done: true, step: 4, waiting: 0 }, { children: [{ id: 'c-alex', name: 'Alex', color: 0, balance: 0 }] }) });
    expect(words(steps._body)).not.toContain('Nuces a day');
    steps._main.click();
    await settle();
    expect(commands(sent)).toEqual(['lares/rules', 'lares/setup/finish']);
  });

  it('step 4 says it at the row when refused, and stays', async () => {
    const waiting = DATA([{ id: 'c-alex', name: 'Alex', waiting: true, nuces_per_day: 6, tablet: null, color: 0 }]);
    const { led, steps } = await mount({ path: '/setup/start/4', data: waiting, view: VIEW({ done: false, step: 4, waiting: 1 }), fail: (m) => m.type === 'lares/rules' });
    steps._main.click();
    await settle();
    expect(led).toEqual([]);
    expect(steps._answer.textContent).toBe('This user belongs to another child already.');
  });

  it('the end says Lares is set up, with the real number, and what is set', async () => {
    const waiting = DATA([{ id: 'c-alex', name: 'Alex', waiting: true, nuces_per_day: 6, tablets: ['t1'], color: 0 }]);
    const { steps, open, led, setup } = await mount({ path: '/setup/start/4', data: waiting, view: VIEW({ done: false, step: 4, waiting: 1 }) });
    steps._main.click();
    await settle();
    open(VIEW({ done: true, step: 4, waiting: 0 }, { children: [{ id: 'c-alex', name: 'Alex', color: 0, balance: 6 }] }), '/setup/start/done');
    await settle();
    expect(steps._statusTitle.textContent).toBe('Lares is set up');
    expect(steps._statusLine.textContent).toBe('Every child has its first 6 Nuces. The next ones come at midnight.');
    expect(steps._of.hidden).toBe(true);
    const rows = doneRows(waiting, VIEW(), en, 'en');
    expect(rows.map((r) => r.name)).toEqual(['Parents', 'Children', 'Devices', 'Rules']);
    expect(rows[0].value).toBe('Kim, Robin');
    expect(rows[1].value).toBe('Alex');
    expect(rows[2].value).toBe('1 device');
    const changes = [...shown(steps._setRows)].filter((c) => c.textContent === 'Change');
    expect(changes).toHaveLength(4);
    changes[1].click();
    expect(led.at(-1)).toEqual({ path: '/lares/setup/start/2' });
    const today = [...shown(steps._end)].find((c) => c.textContent === 'Go to Today');
    today.click();
    expect(led.at(-1)).toEqual({ tab: 'today' });
    expect(setup._page).toBe('start');
  });

  it('the look (#113): order of step 1, Step n of m in the row of the choice, own colours, grey buttons', async () => {
    const { setup, steps } = await mount();
    // Marks, the note, the box of the parents, the button for a new user.
    const parents = steps._parents;
    expect(steps.root.children.slice(0, 2)).toEqual([steps._marks, parents.root]);
    expect(parents.root.children.filter((c) => !c.hidden)).toEqual([steps._saved, parents._box, parents._more]);
    expect(parents._addUser.className).toBe('button plain');
    expect(STYLE).toMatch(/\.guide \.parents\s*{\s*grid-template-columns:\s*minmax\(0, 1fr\);/);
    expect(STYLE).toMatch(/\.guide \.actions \.button\s*{\s*flex:\s*0 1 auto;/);
    expect(STYLE).not.toMatch(/\.setup > \.ways/);
    // Different colours by position, parents from the fourth.
    const colours = parents._list.children.filter((r) => r.className.startsWith('row')).map((r) => r.children[0].style.background);
    expect(colours[0]).toBe(parentColor(0));
    expect(colours[1]).toBe(parentColor(1));
    expect(colours[0]).not.toBe(colours[1]);
    // Step n of m stands in the row of the choice, not below the box.
    expect(setup._ways.children).toContain(steps.stepOf);
    expect(steps.root.children).not.toContain(steps.stepOf);
    expect(steps.stepOf.textContent).toBe('Step 1 of 4');
  });

  it('the look (#113): users of step 2 differ in colour, rows of step 4 have symbols', async () => {
    const two = await mount({ path: '/setup/start/2', view: VIEW({ done: false, step: 2, waiting: 0 }) });
    const lead = (row) => row.children[0].style.background;
    const rows = two.steps._body.children;
    expect(rows).toHaveLength(3);
    expect(new Set(rows.map(lead)).size).toBe(3);
    const four = await mount({ path: '/setup/start/4', view: VIEW({ done: false, step: 4, waiting: 0 }) });
    const leads = four.steps._body.children.map((row) => row.children[0].className);
    expect(leads.every((c) => c === 'round')).toBe(true);
    expect(leads).toHaveLength(3);
  });

  it('the look (#113): the end counts the devices of all children, has grey Change buttons and Go to Today inside the box', async () => {
    const one = (tablet) => ({ id: 'c', name: 'Alex', waiting: false, nuces_per_day: 6, tablet, color: 0 });
    const counts = (language, list) => doneRows(DATA(list), VIEW(), language, 'en')[2].value;
    const several = [{ ...one(null), tablets: ['t1', 't2'] }, { ...one(null), id: 'd', tablets: [] }, { ...one(null), id: 'e', tablets: ['t3'] }];
    expect(counts(en, [])).toBe('no device');
    expect(counts(en, [one('t1')])).toBe('1 device');
    expect(counts(en, [one('t1'), { ...one('t2'), id: 'd' }, { ...one('t3'), id: 'e' }])).toBe('3 devices');
    expect(counts(en, several)).toBe('3 devices');
    expect(counts(de, [])).toBe('kein Gerät');
    expect(counts(de, [one('t1')])).toBe('1 Gerät');
    expect(counts(de, several)).toBe('3 Geräte');
    const { steps } = await mount({
      path: '/setup/start/done',
      view: VIEW({ done: true, step: 4, waiting: 0 }, { children: [{ id: 'c', name: 'Alex', color: 0, balance: 0 }] }),
      data: DATA([one('t1')]),
    });
    const rows = steps._setRows.children;
    expect(rows.map((r) => r.children[0].className)).toEqual(['pairs', 'round', 'round', 'round']);
    expect(rows[0].children[0].children).toHaveLength(2);
    expect(rows.map((r) => r.children.at(-1).children[0].className)).toEqual(['button', 'button', 'button', 'button']);
    expect(steps._setBox.children).toContain(steps._today.parentNode ?? steps._today);
    expect(steps._end.children).toEqual([steps._status, steps._setBox]);
  });

  it('leaves the sentence out when no child started or the number is 0', async () => {
    const started = DATA([{ id: 'c-alex', name: 'Alex', waiting: false, nuces_per_day: 0, tablet: null, color: 0 }]);
    const { steps, open } = await mount({ path: '/setup/start/4', data: started, view: VIEW({ done: true, step: 4, waiting: 0 }, { children: [{ id: 'c-alex', name: 'Alex', color: 0, balance: 0 }] }) });
    steps._main.click();
    await settle();
    open(VIEW({ done: true, step: 4, waiting: 0 }, { children: [{ id: 'c-alex', name: 'Alex', color: 0, balance: 0 }] }), '/setup/start/done');
    await settle();
    expect(steps._statusLine.hidden).toBe(true);
  });

  it('for access setup starts at step 1 whatever the address, and shows only that', async () => {
    const view = { access: 'setup', parent: false, children: [], admin: true };
    const { setup, steps, sent } = await mount({ view, path: '/setup/start/3', data: DATA() });
    expect(setup._page).toBe('start');
    expect(steps._step).toBe(1);
    // The choice is not offered; the row still says where the step stands.
    expect(setup._choice.hidden).toBe(true);
    expect(setup._ways.hidden).toBe(false);
    expect(sent.map((m) => m.type)).not.toContain('lares/setup');
    expect(sent.map((m) => m.type)).toContain('lares/setup/users');
  });

  it('never shows the steps to a child or to anybody else', async () => {
    const child = await mount({ view: { access: 'child', parent: false, children: [{ id: 'a', name: 'Alex' }] }, path: '/setup/start/2' });
    expect(child.steps.root.hidden).toBe(true);
    const none = await mount({ view: { access: 'none', parent: false, children: [] }, path: '/setup/start/2' });
    expect(none.steps.root.hidden).toBe(true);
    expect(none.sent).toEqual([]);
  });

  it('speaks German', async () => {
    const { steps } = await mount({ path: '/setup/start/2', texts: de, view: VIEW({ done: false, step: 2, waiting: 0 }) });
    expect(steps._title.textContent).toBe('Wer sind die Kinder?');
    expect(steps._of.textContent).toBe('Schritt 2 von 4');
    expect(steps._marks.getAttribute('aria-label')).toBe('Schritte');
  });
});

// -- adding a child, in three steps (#92) ------------------------------------------

describe('adding a child: the addresses', () => {
  it('knows step 1 without a child, and the steps 2, 3 and the end with one', () => {
    expect(resolveSetupPath('/setup/add')).toMatchObject({ page: 'add', canonical: ['add'] });
    expect(resolveSetupPath('/setup/add/c1/2')).toMatchObject({ page: 'add', params: { id: 'c1', step: '2' } });
    expect(resolveSetupPath('/setup/add/c1/3').page).toBe('add');
    expect(resolveSetupPath('/setup/add/c1/done').page).toBe('add');
    // Step 1 has no child, and there are no other steps.
    for (const path of ['/setup/add/c1', '/setup/add/c1/1', '/setup/add/c1/4', '/setup/add/c1/2/x']) {
      expect(resolveSetupPath(path)).toMatchObject({ page: 'overview', canonical: [] });
    }
    expect(parseAddStep('2')).toBe(2);
    expect(parseAddStep('done')).toBe(DONE);
    expect(parseAddStep('1')).toBeNull();
  });

  it('marks three steps in both languages', () => {
    expect(addMarksModel(2, en).map((m) => [m.name, m.state])).toEqual([['Child', 'done'], ['Devices', 'current'], ['Rules', 'todo']]);
    expect(addMarksModel(1, de).map((m) => m.name)).toEqual(['Kind', 'Geräte', 'Regeln']);
    expect(addMarksModel(DONE, en).map((m) => m.state)).toEqual(['done', 'done', 'done']);
  });
});

describe('adding a child: the page', () => {
  beforeEach(() => {
    globalThis.document = fakeDocument();
  });
  afterEach(() => {
    delete globalThis.document;
  });

  const all = (el) => [...shown(el)];
  const texts = (el) => all(el).map((c) => c.textContent).filter(Boolean);
  const byText = (el, text, tag = 'BUTTON') => all(el).find((c) => c.tagName === tag && wordsOf(c) === text);
  const COMMANDS = ['lares/setup/child/add', 'lares/setup/child/save', 'lares/setup/child/remove', 'lares/setup/finish', 'lares/setup/step'];
  const commands = (sent) => sent.filter((m) => COMMANDS.includes(m.type));
  const radioNames = (add) => add._choice.children.map((r) => r.children.at(-2).children[0].textContent);

  const mount = async ({ path = '/setup/add', users = USERS, tablets = TABLETS, data = DATA(), fail = null, texts: language = en, admin = true, children = [] } = {}) => {
    const sent = [];
    const led = [];
    let current = { ...data, admin };
    let currentUsers = users;
    const view = () => VIEW({ done: true, step: 1, waiting: 0 }, { children });
    const callWS = async (msg) => {
      sent.push(msg);
      if (fail?.(msg)) throw { error: { code: 'user_taken' } };
      if (msg.type === 'lares/setup') return current;
      if (msg.type === 'lares/setup/users') return { users: currentUsers };
      if (msg.type === 'lares/setup/tablets') return { tablets };
      if (msg.type === 'lares/setup/child/add') {
        const id = `c-${msg.user_id ?? msg.name}`;
        current = { ...current, children: [...current.children, { id, name: msg.name, user_id: msg.user_id, waiting: msg.waiting, nuces_per_day: 6, tablet: null, color: 0 }] };
        currentUsers = currentUsers.map((u) => (u.id === msg.user_id ? { ...u, role: 'child', child: id } : u));
        return { child: id };
      }
      if (msg.type === 'lares/setup/child/save') {
        const fields = Object.fromEntries(Object.entries(msg).filter(([key]) => ['tablets', 'nuces_per_day'].includes(key)));
        current = { ...current, children: current.children.map((c) => (c.id === msg.child ? { ...c, ...fields } : c)) };
        return { child: msg.child };
      }
      if (msg.type === 'lares/setup/child/remove') {
        current = { ...current, children: current.children.filter((c) => c.id !== msg.child) };
        currentUsers = currentUsers.map((u) => (u.child === msg.child ? { ...u, role: null, child: null } : u));
        return {};
      }
      if (msg.type === 'lares/setup/finish') {
        const starting = msg.child ? [msg.child] : current.children.filter((c) => c.waiting).map((c) => c.id);
        current = { ...current, children: current.children.map((c) => (starting.includes(c.id) ? { ...c, waiting: false } : c)) };
        return { children: starting };
      }
      return {};
    };
    const setup = new SetupView(new FakeElement('div'), callWS, { navigate: (action) => led.push(action), icon: '/icon.svg' });
    const open = (nextPath = path, nextView = view()) => setup.update(nextView, language, 'en', true, { prefix: '/lares', path: nextPath });
    open();
    await settle();
    // Follows what the page navigates to, as Home Assistant does.
    const follow = async () => {
      const last = led.at(-1);
      if (last?.path) open(last.path.replace('/lares', ''));
      await settle();
    };
    return { setup, add: setup._add, sent, led, open, follow, data: () => current, setUsers: (list) => (currentUsers = list) };
  };

  it('step 1: nobody is chosen, the users are a radio group with "Without a user" last', async () => {
    const { add, sent, setup } = await mount();
    expect(setup._page).toBe('add');
    expect(add._way.heading.textContent).toBe('Add a child');
    expect(add._title.textContent).toBe('Which child is it?');
    expect(add._sentence.textContent).toBe('Users of Home Assistant who are not in Lares yet.');
    expect(add._choice.getAttribute('role')).toBe('radiogroup');
    const radios = add._choice.children;
    expect(radios.map((r) => r.getAttribute('role'))).toEqual(['radio', 'radio', 'radio', 'radio']);
    // Parents are not offered.
    expect(radioNames(add)).toEqual(['Alex', 'Sam', 'Mia', 'Without a user of their own']);
    expect(radios.map((r) => r.getAttribute('aria-checked'))).toEqual(['false', 'false', 'false', 'false']);
    expect(radios.map((r) => r.tabIndex)).toEqual([0, -1, -1, -1]);
    expect(add._main.getAttribute('aria-disabled')).toBe('true');
    expect(add._field.hidden).toBe(true);
    expect(add._of.textContent).toBe('Step 1 of 3');
    // The ways at the top give way to the way back.
    expect(setup._ways.hidden).toBe(true);
    // Nothing is sent before the button.
    expect(commands(sent)).toEqual([]);
    expect(add._more.hidden).toBe(false);
  });

  it('the look (#113): Step n of m is the fact of the way back, users differ in colour, the button is plain', async () => {
    const { add } = await mount();
    expect(add._way.end.textContent).toBe('Step 1 of 3');
    expect(add._way.el.children.at(-1)).toBe(add._of);
    expect(add.root.children).not.toContain(add._of);
    expect(add._addUser.className).toBe('button plain');
    const colours = add._choice.children.slice(0, 3).map((r) => r.children[0].style.background);
    expect(new Set(colours).size).toBe(3);
  });

  it('step 1 with a user: the name is taken over, and the child waits', async () => {
    const { add, sent, led, follow } = await mount();
    add._choice.children[2].click();
    expect(add._choice.children[2].getAttribute('aria-checked')).toBe('true');
    expect(wordsOf(add._main)).toBe('Use Mia');
    expect(add._main.getAttribute('aria-disabled')).toBe('false');
    add._main.click();
    await settle();
    expect(commands(sent)).toEqual([{ type: 'lares/setup/child/add', name: 'Mia', user_id: 'id-mia', waiting: true }]);
    expect(led.at(-1)).toEqual({ path: '/lares/setup/add/c-id-mia/2' });
    await follow();
    expect(add._title.textContent).toBe('Which device does Mia have?');
  });

  it('step 1 without a user asks for a name, and nothing is sent without one', async () => {
    const { add, sent, led } = await mount();
    add._choice.children[3].click();
    expect(add._field.hidden).toBe(false);
    expect(wordsOf(add._main)).toBe('Next');
    expect(add._main.getAttribute('aria-disabled')).toBe('true');
    add._main.click();
    add._input.value = '   ';
    add._input.listeners.input[0]();
    expect(add._main.getAttribute('aria-disabled')).toBe('true');
    add._main.click();
    await settle();
    expect(commands(sent)).toEqual([]);
    add._input.value = 'Lena';
    add._input.listeners.input[0]();
    expect(wordsOf(add._main)).toBe('Use Lena');
    add._main.click();
    await settle();
    expect(commands(sent)).toEqual([{ type: 'lares/setup/child/add', name: 'Lena', user_id: null, waiting: true }]);
    expect(led.at(-1)).toEqual({ path: '/lares/setup/add/c-Lena/2' });
  });

  it('step 1 with no user left offers only the last choice, and says so', async () => {
    const users = USERS.map((u) => (u.role === null ? { ...u, role: 'child', child: `c-${u.id}` } : u));
    const { add } = await mount({ users });
    expect(radioNames(add)).toEqual(['Without a user of their own']);
    expect(add._choice.children[0].getAttribute('aria-checked')).toBe('false');
    expect(add._note.hidden).toBe(false);
    expect(add._note.textContent).toBe(en.steps.addNoUsers);
    expect(add._main.getAttribute('aria-disabled')).toBe('true');
  });

  it('step 1 moves the choice with the arrow keys, Home and End', async () => {
    const { add } = await mount();
    const press = (key) => add._choice.listeners.keydown[0]({ key, preventDefault() {} });
    press('ArrowDown');
    expect(add._pick).toBe('id-alex');
    press('ArrowDown');
    expect(add._pick).toBe('id-sam');
    press('End');
    expect(add._pick).toBe('');
    press('ArrowRight');
    expect(add._pick).toBe('id-alex');
    press('Home');
    expect(add._pick).toBe('id-alex');
    expect(add._choice.children.map((r) => r.tabIndex)).toEqual([0, -1, -1, -1]);
  });

  it('step 1: with nothing chosen the arrow keys start from the focused entry', async () => {
    const { add } = await mount();
    const press = (key) => add._choice.listeners.keydown[0]({ key, preventDefault() {} });
    add._choice.children[1].focus();
    press('ArrowDown');
    expect(add._choice.children.findIndex((r) => r.getAttribute('aria-checked') === 'true')).toBe(2);
    add._pick = null;
    add._render();
    add._choice.children[1].focus();
    press('ArrowUp');
    expect(add._choice.children.findIndex((r) => r.getAttribute('aria-checked') === 'true')).toBe(0);
  });

  it('step 1 shows the link to Home Assistant to administrators only', async () => {
    const { add } = await mount({ admin: false });
    expect(add._more.hidden).toBe(true);
    const { add: again, led } = await mount();
    byText(again.root, 'Add a user in Home Assistant').click();
    expect(led.at(-1)).toEqual({ text: 'Add a user in Home Assistant', path: '/config/users' });
  });

  it('step 1: a user taken on another device meanwhile stays, says so and is not offered any more', async () => {
    const { add, sent, led, setUsers } = await mount({ fail: (msg) => msg.type === 'lares/setup/child/add' });
    add._choice.children[0].click();
    setUsers(USERS.map((u) => (u.id === 'id-alex' ? { ...u, role: 'child', child: 'c-other' } : u)));
    add._main.click();
    await settle();
    expect(commands(sent)).toHaveLength(1);
    expect(led).toEqual([]);
    expect(add._answer.textContent).toBe(en.errors.user_taken);
    expect(add._answer.className).toContain('problem');
    expect(radioNames(add)).toEqual(['Sam', 'Mia', 'Without a user of their own']);
    expect(add._choice.children.every((r) => r.getAttribute('aria-checked') === 'false')).toBe(true);
    expect(add._main.getAttribute('aria-disabled')).toBe('true');
  });

  const WAITING = { id: 'c-id-mia', name: 'Mia', user_id: 'id-mia', waiting: true, nuces_per_day: 6, tablet: null, color: 0 };
  const USERS_MIA = USERS.map((u) => (u.id === 'id-mia' ? { ...u, role: 'child', child: 'c-id-mia' } : u));

  const addSwitches = (add) => [...shown(add._body)].filter((c) => c.getAttribute('role') === 'switch');
  const addSwitch = (add, label) => addSwitches(add).find((c) => c.getAttribute('aria-label') === label);

  it('step 2 sends the devices with its button and only that', async () => {
    const { add, sent, led, follow } = await mount({ path: '/setup/add/c-id-mia/2', data: DATA([WAITING]), users: USERS_MIA });
    expect(add._title.textContent).toBe('Which device does Mia have?');
    expect(add._of.textContent).toBe('Step 2 of 3');
    expect(add._marks.children.map((li) => li.className)).toEqual(['done', '', '']);
    expect(add._marks.children[0].children[0].tagName).toBe('SPAN');
    expect(addSwitches(add).map((c) => [c.getAttribute('aria-label'), c.getAttribute('aria-checked')])).toEqual([
      ['Tablet A for Mia', 'false'],
      ['Tablet B for Mia', 'false'],
    ]);
    expect(wordsOf(add._main)).toBe('Next');
    addSwitch(add, 'Tablet B for Mia').click();
    expect(wordsOf(add._main)).toBe('Use 1 device');
    addSwitch(add, 'Tablet A for Mia').click();
    expect(wordsOf(add._main)).toBe('Use 2 devices');
    expect(commands(sent)).toEqual([]);
    add._main.click();
    await settle();
    expect(commands(sent)).toEqual([{ type: 'lares/setup/child/save', child: 'c-id-mia', tablets: ['t2', 't1'] }]);
    expect(led.at(-1)).toEqual({ path: '/lares/setup/add/c-id-mia/3' });
    await follow();
    expect(add._step).toBe(3);
  });

  it('step 2 says its button in German, and shows the switches again after Back from step 3', async () => {
    const { add, open } = await mount({ path: '/setup/add/c-id-mia/2', data: DATA([WAITING]), users: USERS_MIA, texts: de });
    expect(wordsOf(add._main)).toBe('Weiter');
    addSwitch(add, 'Tablet A für Mia').click();
    expect(wordsOf(add._main)).toBe('1 Gerät übernehmen');
    addSwitch(add, 'Tablet B für Mia').click();
    expect(wordsOf(add._main)).toBe('2 Geräte übernehmen');
    open('/setup/add/c-id-mia/3');
    await settle();
    open('/setup/add/c-id-mia/2');
    await settle();
    expect(addSwitches(add).map((c) => c.getAttribute('aria-checked'))).toEqual(['true', 'true']);
  });

  it('step 2 keeps a stored device that is not found until it is switched off', async () => {
    const lost = { ...WAITING, tablets: ['t-gone'] };
    const { add, sent } = await mount({ path: '/setup/add/c-id-mia/2', data: DATA([lost]), users: USERS_MIA });
    expect(addSwitch(add, 'not found right now for Mia').getAttribute('aria-checked')).toBe('true');
    expect(wordsOf(add._main)).toBe('Use 1 device');
    addSwitch(add, 'not found right now for Mia').click();
    expect(wordsOf(add._main)).toBe('Next');
    add._main.click();
    await settle();
    expect(commands(sent)).toEqual([{ type: 'lares/setup/child/save', child: 'c-id-mia', tablets: [] }]);
  });

  it('step 2 says a refusal below its button and stays', async () => {
    const { add, led } = await mount({ path: '/setup/add/c-id-mia/2', data: DATA([WAITING]), users: USERS_MIA, fail: (m) => m.type === 'lares/setup/child/save' });
    addSwitch(add, 'Tablet A for Mia').click();
    add._main.click();
    await settle();
    expect(add._answer.textContent).toBe(en.errors.user_taken);
    expect(led.filter((a) => a.path?.endsWith('/3'))).toEqual([]);
  });

  it('the end of adding names the devices in the stored order, a lost one as not found', async () => {
    const done = { ...WAITING, waiting: false, tablets: ['t2', 't-gone', 't1'] };
    const { add, open } = await mount({ path: '/setup/add/c-id-mia/2', data: DATA([done]), users: USERS_MIA, children: [{ id: 'c-id-mia', name: 'Mia', color: 0, balance: 0 }] });
    add._doneFor = 'c-id-mia';
    open('/setup/add/c-id-mia/done');
    await settle();
    expect(texts(add._setRows)).toContain('Tablet B, not found right now, Tablet A');
  });

  it('step 2 says so when there is no device to choose, and Next still works', async () => {
    const { add, sent } = await mount({ path: '/setup/add/c-id-mia/2', data: DATA([WAITING], { available: false, tablets: 0, last_value: null, problem: false }), users: USERS_MIA });
    expect(add._body.children).toEqual([]);
    expect(add._note.textContent).toBe(en.steps.noFamilyLink);
    expect(add._sentence.hidden).toBe(true);
    add._main.click();
    await settle();
    expect(commands(sent)).toEqual([{ type: 'lares/setup/child/save', child: 'c-id-mia', tablets: [] }]);
  });

  it('step 3 finishes this child only: its Nuces a day, then finish with its ID, then the end', async () => {
    const { add, sent, led, follow, setup } = await mount({
      path: '/setup/add/c-id-mia/3',
      data: DATA([WAITING, { ...WAITING, id: 'c-other', name: 'Sam', user_id: 'id-sam' }]),
      users: USERS_MIA,
      children: [{ id: 'c-id-mia', name: 'Mia', color: 0, balance: 6 }],
    });
    expect(add._title.textContent).toBe('What applies to Mia?');
    expect(add._sentence.textContent).toBe('Nuces start when you finish.');
    expect(add._stepper.value.textContent).toBe('6');
    expect(add._marks.children.map((li) => li.className)).toEqual(['done', 'done', '']);
    expect(wordsOf(add._main)).toBe('Finish');
    expect(add._of.textContent).toBe('Step 3 of 3');
    add._stepper.plus.click();
    add._main.click();
    await settle();
    expect(commands(sent)).toEqual([
      { type: 'lares/setup/child/save', child: 'c-id-mia', nuces_per_day: 7 },
      { type: 'lares/setup/finish', child: 'c-id-mia' },
    ]);
    expect(led.at(-1)).toEqual({ path: '/lares/setup/add/c-id-mia/done' });
    // The child is not waiting any more, and the page does not leave for its own page.
    expect(led.filter((a) => a.replace)).toEqual([]);
    await follow();
    expect(setup._page).toBe('add');
    expect(add._statusTitle.textContent).toBe('Mia is part of it');
    expect(add._statusLine.textContent).toBe('6 Nuces are there, the next ones come at midnight.');
    expect(texts(add._setRows)).toEqual(['User', 'Mia', 'Change', 'Devices', 'no device', 'Change', 'Rules', '7 Nuces a day', 'Change']);
    expect(add._setRows.children[0].children.at(-1).children[0].getAttribute('aria-label')).toBe('Change: User');
    // The same round symbols as the end of Step by step.
    expect(add._setRows.children.map((r) => r.children[0].className)).toEqual(['round', 'round', 'round']);
    byText(add.root, 'Go to Today').click();
    expect(led.at(-1)).toEqual({ tab: 'today' });
  });

  it('step 3 goes back to step 2 with Back and the mark, and saves nothing', async () => {
    const { add, sent, led } = await mount({ path: '/setup/add/c-id-mia/3', data: DATA([WAITING]), users: USERS_MIA });
    byText(add.root, 'Back').click();
    expect(led.at(-1)).toEqual({ path: '/lares/setup/add/c-id-mia/2' });
    add._marks.children[1].children[0].click();
    expect(led).toHaveLength(2);
    expect(commands(sent)).toEqual([]);
  });

  it('the end leaves out the line when there are no Nuces, and says 1 Nux', async () => {
    const one = await mount({ path: '/setup/add/c-id-mia/done', data: DATA([{ ...WAITING, waiting: false }]), users: USERS_MIA, children: [{ id: 'c-id-mia', name: 'Mia', color: 0, balance: 1 }] });
    expect(one.add._statusLine.textContent).toBe('1 Nux is there, the next ones come at midnight.');
    const none = await mount({ path: '/setup/add/c-id-mia/done', data: DATA([{ ...WAITING, waiting: false, nuces_per_day: 0 }]), users: USERS_MIA, children: [{ id: 'c-id-mia', name: 'Mia', color: 0, balance: 0 }] });
    expect(none.add._statusLine.hidden).toBe(true);
    expect(none.add._statusLine.textContent).toBe('');
  });

  it('says it all in German too', async () => {
    const { add } = await mount({ texts: de });
    expect(add._way.heading.textContent).toBe('Kind hinzufügen');
    expect(add._title.textContent).toBe('Welches Kind ist es?');
    expect(radioNames(add).at(-1)).toBe('Ohne eigenen Benutzer');
    add._choice.children[2].click();
    expect(wordsOf(add._main)).toBe('Mia übernehmen');
    const done = await mount({ texts: de, path: '/setup/add/c-id-mia/done', data: DATA([{ ...WAITING, waiting: false }]), users: USERS_MIA, children: [{ id: 'c-id-mia', name: 'Mia', color: 0, balance: 6 }] });
    expect(done.add._statusTitle.textContent).toBe('Mia ist dabei');
    expect(done.add._statusLine.textContent).toBe('6 Nuces sind da, die nächsten kommen um Mitternacht.');
    expect(texts(done.add._setRows)).toContain('6 Nuces pro Tag');
  });

  it('two children are added one after the other, the first one still waiting', async () => {
    const { add, sent, led, open, follow, data } = await mount();
    add._choice.children[0].click();
    add._main.click();
    await settle();
    await follow();
    expect(add._step).toBe(2);
    // Out to the overview, then Add a child again: the first user is not offered.
    open('/setup/overview');
    await settle();
    open('/setup/add');
    await settle();
    expect(add._step).toBe(1);
    expect(radioNames(add)).toEqual(['Sam', 'Mia', 'Without a user of their own']);
    add._choice.children[0].click();
    add._main.click();
    await settle();
    expect(commands(sent).map((m) => [m.type, m.name])).toEqual([
      ['lares/setup/child/add', 'Alex'],
      ['lares/setup/child/add', 'Sam'],
    ]);
    expect(data().children.map((c) => [c.name, c.waiting])).toEqual([['Alex', true], ['Sam', true]]);
    expect(led.at(-1)).toEqual({ path: '/lares/setup/add/c-id-sam/2' });
  });

  it('leaves out Calendar and Room: three marks, no more', async () => {
    const { add } = await mount();
    expect(add._marks.children).toHaveLength(3);
  });

  // -- the overview, and the addresses that lead away -------------------------

  it('the overview lists a waiting child last, pale, not finished, and leads to its step 2', async () => {
    const data = DATA([{ id: 'a', name: 'Alex', waiting: false, nuces_per_day: 6, tablet: null, color: 0 }, WAITING]);
    const { setup, led } = await mount({ path: '/setup/overview', data, children: [{ id: 'a', name: 'Alex', color: 0, balance: 0 }] });
    const rows = [...setup.root.visible()].filter((el) => el.tagName === 'BUTTON' && String(el.className).startsWith('row') && ['A', 'M'].includes(el.children[0]?.textContent));
    const mia = rows.find((row) => row.children[0].textContent === 'M');
    const alex = rows.find((row) => row.children[0].textContent === 'A');
    expect(mia.className).toBe('row pale');
    expect(wordsOf(mia)).toContain('not finished yet');
    expect(alex.className).toBe('row');
    expect(rows.indexOf(alex)).toBeLessThan(rows.indexOf(mia));
    mia.click();
    expect(led.at(-1)).toEqual({ path: '/lares/setup/add/c-id-mia/2' });
    const addButton = [...setup.root.visible()].find((el) => el.tagName === 'BUTTON' && el.children.at(-1)?.textContent === 'Add a child');
    addButton.click();
    expect(led.at(-1)).toEqual({ path: '/lares/setup/add' });
  });

  it('Do not add Mia removes the waiting child without asking, and leads to the overview', async () => {
    const { add, sent, led, data } = await mount({ path: '/setup/add/c-id-mia/2', data: DATA([WAITING]), users: USERS_MIA });
    const quiet = byText(add.root, 'Do not add Mia');
    expect(quiet.className).toBe('button plain');
    quiet.click();
    await settle();
    expect(commands(sent)).toEqual([{ type: 'lares/setup/child/remove', child: 'c-id-mia' }]);
    expect(data().children).toEqual([]);
    expect(led).toEqual([{ path: '/lares/setup' }]);
  });

  it('the address of a child that is not waiting any more leads to its page, of one that is gone to the overview', async () => {
    const finished = await mount({ path: '/setup/add/c-id-mia/2', data: DATA([{ ...WAITING, waiting: false }]), users: USERS_MIA });
    expect(finished.led).toEqual([{ path: '/lares/setup/child/c-id-mia', replace: true }]);
    const third = await mount({ path: '/setup/add/c-id-mia/3', data: DATA([{ ...WAITING, waiting: false }]), users: USERS_MIA });
    expect(third.led).toEqual([{ path: '/lares/setup/child/c-id-mia', replace: true }]);
    const gone = await mount({ path: '/setup/add/c-gone/2', data: DATA([]) });
    expect(gone.led).toEqual([{ path: '/lares/setup', replace: true }]);
    const goneEnd = await mount({ path: '/setup/add/c-gone/done', data: DATA([]) });
    expect(goneEnd.led).toEqual([{ path: '/lares/setup', replace: true }]);
    // The end of a child that waits leads back to its step 2.
    const waiting = await mount({ path: '/setup/add/c-id-mia/done', data: DATA([WAITING]), users: USERS_MIA });
    expect(waiting.led).toEqual([{ path: '/lares/setup/add/c-id-mia/2', replace: true }]);
    // A finished child's end stays.
    const end = await mount({ path: '/setup/add/c-id-mia/done', data: DATA([{ ...WAITING, waiting: false }]), users: USERS_MIA });
    expect(end.led).toEqual([]);
  });

  it('back from the end of a finished child leads to its page, not to step 3 again', async () => {
    const { add, led, follow, open } = await mount({ path: '/setup/add/c-id-mia/3', data: DATA([WAITING]), users: USERS_MIA, children: [{ id: 'c-id-mia', name: 'Mia', color: 0, balance: 6 }] });
    add._main.click();
    await settle();
    await follow();
    expect(led.at(-1)).toEqual({ path: '/lares/setup/add/c-id-mia/done' });
    // The browser's back button.
    open('/setup/add/c-id-mia/3');
    await settle();
    expect(led.at(-1)).toEqual({ path: '/lares/setup/child/c-id-mia', replace: true });
  });

  it('is for parents: somebody else gets no page of it', async () => {
    const sent = [];
    const setup = new SetupView(new FakeElement('div'), async (msg) => sent.push(msg) && {}, { navigate: () => {} });
    setup.update({ access: 'child', parent: false, children: [] }, en, 'en', true, { prefix: '/lares', path: '/setup/add' });
    await settle();
    expect(setup._add.alive).toBe(false);
    expect(sent).toEqual([]);
  });
});
