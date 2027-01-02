// The tab Setup in Node: the addresses below it, and the overview with its
// three boxes, from what the server sent.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { LaresPage, TABS, nextTab, visibleTabs } from '../custom_components/lares/frontend/lares-page.js';
import {
  INITIAL_STATE,
  SetupView,
  connectionLine,
  resolveSetupPath,
  setupMessage,
  setupModel,
  setupPath,
} from '../custom_components/lares/frontend/page-setup.js';
import { CHILD_COLORS, SETTINGS_PATH, needsModel, todayModel, INITIAL_STATE as TODAY } from '../custom_components/lares/frontend/page-today.js';
import { parentColor } from '../custom_components/lares/frontend/setup-parents.js';
import { SYMBOLS } from '../custom_components/lares/frontend/symbols.js';
import { TEXTS } from '../custom_components/lares/frontend/texts.js';
import { FakeElement, fakeClassList, fakeDocument } from './fake-dom.js';

const en = TEXTS.en;
const de = TEXTS.de;

const CONNECTION = { available: true, tablets: 2, last_value: '2027-01-05T11:58:00+00:00', problem: false };
const DATA = {
  parents: ['Kim', 'Robin'],
  children: [
    { id: 'alex', name: 'Alex', own_user: true, tablet: 't1', tablets: ['t1'] },
    { id: 'mia', name: 'Mia', own_user: false, tablet: null, tablets: [] },
  ],
  admin: true,
  connection: CONNECTION,
};
const VIEW = {
  access: 'parent',
  parent: true,
  children: [
    { id: 'alex', name: 'Alex', color: 0, balance: 1, tablet: {} },
    { id: 'mia', name: 'Mia', color: 1, balance: 0 },
  ],
};
const loaded = (data = DATA) => ({ ...INITIAL_STATE, data });
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

describe('setup: addresses', () => {
  it('leads the overview, the parents, and anything else to a page', () => {
    expect(resolveSetupPath('/setup').page).toBe('overview');
    expect(resolveSetupPath('/setup/').page).toBe('overview');
    expect(resolveSetupPath('/setup/parents')).toMatchObject({ page: 'parents', canonical: ['parents'] });
    expect(resolveSetupPath('/setup/parents/').page).toBe('parents');
    expect(resolveSetupPath('/setup/nothing')).toMatchObject({ page: 'overview', canonical: [] });
    expect(resolveSetupPath('/setup/parents/more')).toMatchObject({ page: 'overview', canonical: [] });
    expect(resolveSetupPath('/setup/child/alex')).toMatchObject({ page: 'child', params: { id: 'alex' } });
    expect(resolveSetupPath('/setup/child/alex/look')).toMatchObject({ page: 'look', params: { id: 'alex' } });
    expect(resolveSetupPath('/setup/child')).toMatchObject({ page: 'overview', canonical: [] });
    expect(resolveSetupPath('/setup/child/alex/x').page).toBe('overview');
    expect(resolveSetupPath(undefined).page).toBe('overview');
  });

  it('builds the address of a page from the prefix', () => {
    expect(setupPath('/lares')).toBe('/lares/setup');
    expect(setupPath('/lares', 'parents')).toBe('/lares/setup/parents');
    expect(setupPath(undefined, 'parents')).toBe('/lares/setup/parents');
  });
});

describe('setup: the page follows the address', () => {
  beforeEach(() => {
    globalThis.document = fakeDocument();
  });
  afterEach(() => {
    delete globalThis.document;
    vi.unstubAllGlobals();
  });

  const mount = (path, view = VIEW, data = DATA) => {
    const calls = [];
    const moves = [];
    vi.stubGlobal('history', {
      state: null,
      replaceState: (...args) => moves.push(['replace', args[2]]),
      pushState: (...args) => moves.push(['push', args[2]]),
    });
    vi.stubGlobal('dispatchEvent', () => true);
    const page = new LaresPage();
    page.attachShadow = () => new FakeElement('shadow');
    page.classList = fakeClassList();
    page.connectedCallback();
    page._hass = {
      callWS: async (msg) => {
        calls.push(msg.type);
        if (msg.type === 'lares/setup') return data;
        return { users: [{ id: 'u1', name: 'Robin', role: 'parent', child: null, you: true }] };
      },
    };
    page._view = view;
    page.route = { prefix: '/lares', path };
    return { page, calls, moves };
  };
  const titleOf = (page) => [...page._setup.root.visible()].find((el) => el.tagName === 'H2' && el.tabIndex === -1);

  it('shows the overview on /setup and the parents on /setup/parents, the tab Setup stays active', async () => {
    const { page } = mount('/setup');
    await settle();
    expect(page._setup._page).toBe('overview');
    expect(page._setup._parents.root.hidden).toBe(true);
    page.route = { prefix: '/lares', path: '/setup/parents' };
    await settle();
    expect(page._setup._page).toBe('parents');
    expect(page._setup._parents.root.hidden).toBe(false);
    expect(page._setup._overview.hidden).toBe(true);
    expect(page._tab).toBe('setup');
    expect(page._tabs.setup.button.getAttribute('aria-selected')).toBe('true');
    page.disconnectedCallback();
  });

  it('opens the parents on a reload and a bookmark, and puts the focus on the title when moving', async () => {
    const { page } = mount('/setup/parents');
    await settle();
    expect(page._setup._page).toBe('parents');
    page.route = { prefix: '/lares', path: '/setup' };
    await settle();
    // Back at the overview: the focus is on its title.
    expect(globalThis.document.activeElement).toBe(page._setup._overviewTitle);
    page.route = { prefix: '/lares', path: '/setup/parents' };
    await settle();
    expect(globalThis.document.activeElement).toBe(page._setup._parents._back.heading);
    expect(page._setup._parents._back.heading.textContent).toBe(en.setup.parentsTitle);
    page.disconnectedCallback();
  });

  it('leads an unknown address below /setup to the overview, replacing it', () => {
    const { page, moves } = mount('/setup/unknown');
    expect(moves.at(-1)).toEqual(['replace', '/lares/setup']);
    page.disconnectedCallback();
  });

  it('keeps the parents page through a reload while the view is null', async () => {
    const { page } = mount('/setup/parents');
    page._view = null;
    page._update();
    expect(page._tab).toBe('setup');
    expect(page._tabs.setup.button.hidden).toBe(false);
    page._view = VIEW;
    page._update();
    expect(page._setup._page).toBe('parents');
    page.disconnectedCallback();
  });

  it('goes back to the overview with the way back, and with the tab itself', async () => {
    const { page, moves } = mount('/setup/parents');
    await settle();
    page._setup._parents._back.back.click();
    expect(moves.at(-1)).toEqual(['push', '/lares/setup']);
    page._open('setup', false);
    expect(moves.at(-1)).toEqual(['push', '/lares/setup']);
    page.disconnectedCallback();
  });

  it('starts a page at its top', async () => {
    const { page } = mount('/setup');
    page._content.scrollTop = 500;
    page.route = { prefix: '/lares', path: '/setup/parents' };
    expect(page._content.scrollTop).toBe(0);
    page.disconnectedCallback();
  });

  it('without a parent: only Setup, every address leads to the first step, nothing else is asked', async () => {
    const view = { access: 'setup', parent: false, children: [], admin: true };
    const { page, moves, calls } = mount('/today', view);
    await settle();
    expect(visibleTabs(view)).toEqual(['setup']);
    expect(moves.at(-1)).toEqual(['replace', '/lares/setup/start/1']);
    expect(page._tab).toBe('setup');
    for (const name of TABS) expect(page._tabs[name].button.hidden).toBe(name !== 'setup');
    page.route = { prefix: '/lares', path: '/setup' };
    expect(moves.at(-1)).toEqual(['replace', '/lares/setup/start/1']);
    expect(calls.filter((type) => type !== 'lares/setup/users')).toEqual([]);
    expect(page._setup._steps._parents._back.back.hidden).toBe(true);
    page.disconnectedCallback();
  });
});

describe('setup: who sees the tab', () => {
  it('shows Setup to parents only, and not before the server said', () => {
    expect(visibleTabs({ parent: true })).toEqual(TABS);
    expect(visibleTabs({ parent: false })).toEqual(['today', 'statistics']);
    expect(visibleTabs(undefined)).not.toContain('setup');
    expect(visibleTabs(null)).not.toContain('setup');
  });

  it('moves between the tabs that are there', () => {
    const tabs = visibleTabs({ parent: false });
    expect(nextTab('statistics', 'ArrowRight', tabs)).toBe('today');
    expect(nextTab('today', 'ArrowLeft', tabs)).toBe('statistics');
  });

  it('asks the server for the setup with a command of its own', () => {
    expect(setupMessage()).toEqual({ type: 'lares/setup' });
  });
});

describe('setup: what is shown', () => {
  it('waits, and says when Lares is not set up', () => {
    expect(setupModel(undefined, INITIAL_STATE, en, 'en').loading).toBe(true);
    expect(setupModel(VIEW, INITIAL_STATE, en, 'en').loading).toBe(true);
    expect(setupModel(null, INITIAL_STATE, en, 'en').empty.text).toBe(en.today.notLoaded);
  });

  it('shows somebody who is no parent nothing', () => {
    const model = setupModel({ ...VIEW, parent: false }, loaded(), en, 'en');
    expect(model.family).toBeUndefined();
    expect(model.empty.text).toBe(en.setup.onlyParents);
  });

  it('has the three boxes, in both languages', () => {
    const model = setupModel(VIEW, loaded(), en, 'en');
    expect(model.family.title).toBe('Family');
    expect(model.connections.title).toBe('Connections');
    expect(model.thisPage.title).toBe('This page');
    expect(model.family.parents.small).toBe('Kim, Robin · may book and change');
    expect(model.family.parents.to).toEqual({ page: 'parents' });
    expect(model.thisPage.who).toEqual({ name: 'Who sees the page', small: 'parents and children', to: { page: 'parents' } });
    const german = setupModel(VIEW, loaded(), de, 'de');
    expect(german.family.title).toBe('Familie');
    expect(german.family.parents.name).toBe('Eltern');
    expect(german.family.parents.small).toBe('Kim, Robin · dürfen buchen und ändern');
    expect(german.connections.title).toBe('Verbindungen');
    expect(german.thisPage.title).toBe('Diese Seite');
    expect(german.thisPage.who.name).toBe('Wer die Seite sieht');
    expect(german.thisPage.who.small).toBe('Eltern und Kinder');
    expect(german.family.children.map((c) => c.small)).toEqual(['1 Gerät', 'kein Gerät']);
    expect(german.family.add.text).toBe('Kind hinzufügen');
  });

  it('shows a row per child: letter in its colour, name, and what it has', () => {
    const { children, parents } = setupModel(VIEW, loaded(), en, 'en').family;
    expect(children.map((c) => [c.letter, c.name, c.small])).toEqual([
      ['A', 'Alex', '1 device'],
      ['M', 'Mia', 'no device'],
    ]);
    // The count per child, from what is stored, lost devices too.
    const two = { ...DATA, children: [{ ...DATA.children[0], tablets: ['t1', 't-gone'] }, DATA.children[1]] };
    expect(setupModel(VIEW, loaded(two), en, 'en').family.children.map((c) => c.small)).toEqual(['2 devices', 'no device']);
    expect(setupModel(VIEW, loaded(two), de, 'de').family.children.map((c) => c.small)).toEqual(['2 Geräte', 'kein Gerät']);
    expect(children[0].color).not.toBe(children[1].color);
    // The colours of the page of the parents (#116): one per position there.
    expect(parents.letters).toEqual([
      { letter: 'K', color: parentColor(0) },
      { letter: 'R', color: parentColor(1) },
    ]);
  });

  it('leads every parent to the page of a child, and to the steps that add one', () => {
    const admin = setupModel(VIEW, loaded(), en, 'en');
    expect(admin.family.children.map((c) => c.to)).toEqual([
      { page: 'child', id: 'alex' },
      { page: 'child', id: 'mia' },
    ]);
    expect(admin.family.add).toEqual({ text: 'Add a child', to: { page: 'add' } });
    expect(admin.family.note).toBeNull();
    expect(admin.thisPage.settings).toEqual({ text: en.today.openSettings, path: SETTINGS_PATH });
    const other = setupModel(VIEW, loaded({ ...DATA, admin: false }), en, 'en');
    expect(other.family.children.map((c) => c.to.page)).toEqual(['child', 'child']);
    expect(other.family.add).toEqual({ text: 'Add a child', to: { page: 'add' } });
    expect(other.family.note).toBeNull();
    expect(other.thisPage.settings).toBeNull();
  });

  it('shows Family Link with a mark and the last value, or a problem in words', () => {
    const ok = setupModel(VIEW, loaded(), en, 'en').connections;
    expect(ok.familyLink).toMatchObject({ name: 'Family Link', status: 'ok', problem: null });
    expect(ok.familyLink.line).toMatch(/^Last value /);
    const bad = setupModel(VIEW, loaded({ ...DATA, connection: { ...CONNECTION, problem: true } }), en, 'en').connections;
    expect(bad.familyLink).toMatchObject({ status: 'problem', problem: en.setup.connectionProblem });
    expect(bad.familyLink.line).toContain('Last value');
  });

  it('says in one line that Family Link is not set up and Lares works without it', () => {
    const none = setupModel(VIEW, loaded({ ...DATA, connection: { available: false, tablets: 0 } }), en, 'en').connections;
    expect(none.familyLink).toBeNull();
    expect(none.none).toBe('Family Link is not set up. Lares works without it.');
    const german = setupModel(VIEW, loaded({ ...DATA, connection: { available: false, tablets: 0 } }), de, 'de').connections;
    expect(german.none).toBe(de.setup.connectionNone);
  });

  it('leaves out what is not there yet: no calendars, no music, no laptop', () => {
    const text = JSON.stringify(setupModel(VIEW, loaded(), en, 'en')).toLowerCase();
    for (const word of ['calendar', 'music', 'laptop', 'console', 'sidebar']) expect(text).not.toContain(word);
  });

  it('says so when there is no value yet, never a made-up time', () => {
    expect(connectionLine({ ...CONNECTION, last_value: null }, en, 'en')).toBe(en.setup.noValueYet);
  });

  it('shows the failure with a way to try again', () => {
    const model = setupModel(VIEW, { data: undefined, failed: 'other' }, en, 'en');
    expect(model.error.what).toBe(en.setup.failed);
    expect(model.error.retry).toBe(en.tryAgain);
  });

  it('puts names in as text, and no user ID anywhere', () => {
    const data = {
      ...DATA,
      parents: ['<b>Kim</b>'],
      children: [{ id: 'c1', name: '<i>Alex</i>', own_user: true, user_id: 'user-secret' }],
    };
    const model = setupModel(VIEW, loaded(data), en, 'en');
    expect(model.family.children[0].name).toBe('<i>Alex</i>');
    expect(model.family.parents.small).toContain('<b>Kim</b>');
    expect(JSON.stringify(model)).not.toContain('user-secret');
  });
});

describe('setup: Today mentions a silent connection', () => {
  it('puts it first under Needs you, for parents only', () => {
    const view = { ...VIEW, connection_problem: true, nux: {}, rules: {} };
    const model = todayModel(view, TODAY, en, 'en');
    expect(model.status.tone).toBe('notice');
    expect(model.needs.items[0].title).toBe(en.today.connectionProblem);
    const other = todayModel({ ...view, parent: false }, TODAY, en, 'en');
    expect(other.needs).toBeNull();
  });

  it('adds nothing while the connection is fine', () => {
    expect(needsModel([], en, false)).toEqual([]);
    expect(needsModel([], en, true)).toHaveLength(1);
  });
});

describe('setup: texts', () => {
  it('has the same keys in both languages, and German says du and ss', () => {
    expect(Object.keys(de.setup).sort()).toEqual(Object.keys(en.setup).sort());
    for (const text of Object.values(de.setup)) expect(text).not.toContain('ß');
    expect(de.today.connectionProblem).toBeTruthy();
  });
});

describe('setup: the overview in the DOM', () => {
  beforeEach(() => {
    globalThis.document = fakeDocument();
  });
  afterEach(() => {
    delete globalThis.document;
  });

  const mount = async (data = DATA, texts = en, locale = 'en') => {
    const led = [];
    const view = new SetupView(new FakeElement('div'), () => Promise.resolve(data), {
      navigate: (action) => led.push(action),
    });
    view.update(VIEW, texts, locale, true, { prefix: '/lares', path: '/setup' });
    await settle();
    return { view, led };
  };
  const all = (view) => [...view.root.visible()];
  const texts = (view) => all(view).map((el) => el.textContent).filter(Boolean);

  it('draws the four boxes with a title each', async () => {
    const { view } = await mount();
    const boxes = view._boxes.children;
    expect(boxes.map((box) => box.children[0].textContent)).toEqual(['Family', 'Rules for everybody', 'Connections', 'This page']);
    const german = await mount(DATA, de, 'de');
    expect(german.view._boxes.children.map((box) => box.children[0].textContent)).toEqual(['Familie', 'Regeln für alle', 'Verbindungen', 'Diese Seite']);
  });

  it('leads the row Parents and Who sees the page to the parents', async () => {
    const { view, led } = await mount();
    const rows = all(view).filter((el) => el.tagName === 'BUTTON' && el.className === 'row');
    const parents = rows.find((row) => row.children[0].className === 'pairs');
    expect(parents.children[0].children).toHaveLength(2);
    parents.click();
    expect(led.at(-1)).toEqual({ path: '/lares/setup/parents' });
    const who = rows.find((row) => row.children[0]?.children[0]?.textContent === 'Who sees the page');
    who.click();
    expect(led.at(-1)).toEqual({ path: '/lares/setup/parents' });
  });

  it('leads from a child to its page, and every parent to the steps to add one', async () => {
    const { view, led } = await mount();
    const rows = all(view).filter((el) => el.tagName === 'BUTTON' && el.className === 'row');
    const alex = rows.find((row) => row.children[0].textContent === 'A');
    alex.click();
    expect(led.at(-1)).toEqual({ path: '/lares/setup/child/alex' });
    const add = all(view).find((el) => el.tagName === 'BUTTON' && el.children.at(-1)?.textContent === 'Add a child');
    add.click();
    // A plus in front, and as wide as its words (#102).
    expect(add.children[0].children[0].getAttribute('d')).toBe(SYMBOLS.plus);
    expect(add.parentNode.className).toBe('actions fit');
    expect(led.at(-1)).toEqual({ path: '/lares/setup/add' });
    const quiet = all(view).find((el) => el.className === 'button plain');
    expect(quiet.textContent).toBe(en.today.openSettings);
    expect(quiet.parentNode.className).toBe('actions fit');
  });

  it('gives another parent the page of a child and the button to add one, but no settings', async () => {
    const { view, led } = await mount({ ...DATA, admin: false });
    const rows = all(view).filter((el) => el.tagName === 'BUTTON' && el.className === 'row');
    rows.find((row) => row.children[0].textContent === 'M').click();
    expect(led.at(-1)).toEqual({ path: '/lares/setup/child/mia' });
    expect(texts(view)).toContain('Add a child');
    expect(all(view).some((el) => el.className === 'button plain')).toBe(false);
  });

  it('shows Family Link with a little mark, and a problem in words', async () => {
    const { view } = await mount();
    const mark = all(view).find((el) => el.className === 'mark little ok');
    expect(mark).toBeDefined();
    // Before the text, as in the design (#116), not at the end of the row.
    const row = mark.parentNode;
    expect(row.children[0]).toBe(mark);
    expect(row.children.at(-1)).not.toBe(mark);
    const bad = await mount({ ...DATA, connection: { ...CONNECTION, problem: true } });
    expect(all(bad.view).some((el) => el.className === 'mark little problem')).toBe(true);
    expect(texts(bad.view)).toContain(en.setup.connectionProblem);
  });

  it('shows one line without Family Link', async () => {
    const { view } = await mount({ ...DATA, connection: { available: false, tablets: 0, last_value: null, problem: false } });
    expect(texts(view)).toContain(en.setup.connectionNone);
    expect(all(view).some((el) => String(el.className).startsWith('mark'))).toBe(false);
  });

  it('writes names as text, never as markup', async () => {
    const { view } = await mount({ ...DATA, children: [{ id: 'x', name: '<img src=x>', own_user: false }] });
    expect(texts(view)).toContain('<img src=x>');
    expect(all(view).some((el) => el.tagName === 'IMG')).toBe(false);
  });
});
