// The tab Setup in Node: what is shown from what the server sent, who sees
// the tab, and what Today says about a silent connection.
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TABS, nextTab, visibleTabs } from '../custom_components/lares/frontend/lares-page.js';
import { INITIAL_STATE, SetupView, connectionLine, setupMessage, setupModel } from '../custom_components/lares/frontend/page-setup.js';
import { SETTINGS_PATH, needsModel, todayModel, INITIAL_STATE as TODAY } from '../custom_components/lares/frontend/page-today.js';
import { STYLE } from '../custom_components/lares/frontend/style.js';
import { SYMBOLS } from '../custom_components/lares/frontend/symbols.js';
import { TEXTS } from '../custom_components/lares/frontend/texts.js';
import { FakeElement, fakeDocument } from './fake-dom.js';

const en = TEXTS.en;
const de = TEXTS.de;

const CONNECTION = { available: true, tablets: 2, last_value: '2027-01-05T11:58:00+00:00', problem: false };
const DATA = {
  parents: ['Kim', 'Robin'],
  children: [
    { id: 'alex', name: 'Alex', own_user: true },
    { id: 'mia', name: 'Mia', own_user: false },
  ],
  admin: true,
  connection: CONNECTION,
};
const VIEW = { parent: true, children: [{ id: 'alex', name: 'Alex', color: 0, balance: 1 }] };
const loaded = (data = DATA) => ({ ...INITIAL_STATE, data });

describe('setup: who sees the tab', () => {
  it('shows Setup to parents only, and not before the server said', () => {
    expect(visibleTabs({ parent: true })).toEqual(TABS);
    expect(visibleTabs({ parent: false })).toEqual(['today', 'activity', 'rules']);
    expect(visibleTabs(undefined)).not.toContain('setup');
    expect(visibleTabs(null)).not.toContain('setup');
  });

  it('moves between the tabs that are there', () => {
    const tabs = visibleTabs({ parent: false });
    expect(nextTab('rules', 'ArrowRight', tabs)).toBe('today');
    expect(nextTab('today', 'ArrowLeft', tabs)).toBe('rules');
    expect(nextTab('today', 'End', tabs)).toBe('rules');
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
    expect(model.areas).toBeUndefined();
    expect(model.empty.text).toBe(en.setup.onlyParents);
  });

  it('shows the areas as rows: how many children, how many tablets, who may book', () => {
    const model = setupModel(VIEW, loaded(), en, 'en');
    expect(model.areas.title).toBe('Areas');
    expect(model.areas.rows.map((r) => [r.key, r.symbol, r.title, r.line])).toEqual([
      ['children', 'account-child', 'Children', '2 children'],
      ['tablets', 'tablet', 'Tablets', '2 tablets connected'],
      ['parents', 'account-key', 'Who may book?', 'Kim and Robin'],
    ]);
    const de_ = setupModel(VIEW, loaded(), de, 'de').areas;
    expect(de_.title).toBe('Bereiche');
    expect(de_.rows.map((r) => [r.title, r.line])).toEqual([
      ['Kinder', '2 Kinder'],
      ['Tablets', '2 Tablets verbunden'],
      ['Wer darf buchen?', 'Kim und Robin'],
    ]);
    const one = setupModel(
      VIEW,
      loaded({ ...DATA, parents: [], children: [DATA.children[0]], connection: { ...CONNECTION, tablets: 1 } }),
      en,
      'en',
    ).areas.rows;
    expect(one.map((r) => r.line)).toEqual(['1 child', '1 tablet connected', en.setup.noParents]);
    const none = setupModel(VIEW, loaded({ ...DATA, children: [], connection: { available: false, tablets: 3 } }), en, 'en');
    expect(none.areas.rows.map((r) => r.line).slice(0, 2)).toEqual([en.setup.noChildren, 'No tablet connected']);
  });

  it('shows Family Link beside the areas with the last value, and that Lares has no other connection', () => {
    const link = setupModel(VIEW, loaded(), en, 'en').familyLink;
    expect(link.title).toBe('Family Link');
    expect(link.line).toMatch(/^Last value /);
    expect(link.problem).toBeNull();
    expect(link.detail).toBe('Reads the tablets. Lares has no other connection.');
    expect(setupModel(VIEW, loaded(), de, 'de').familyLink.detail).toBe('Liest die Tablets. Lares hat keine andere Verbindung.');
  });

  it('leads administrators to the settings through the rows and tells the others who can', () => {
    const admin = setupModel(VIEW, loaded(), en, 'en');
    expect(admin.areas.link).toEqual({ text: en.today.openSettings, path: SETTINGS_PATH });
    expect(admin.areas.note).toBeNull();
    const other = setupModel(VIEW, loaded({ ...DATA, admin: false }), en, 'en');
    expect(other.areas.link).toBeNull();
    expect(other.areas.note).toBe(en.setup.askAdmin);
  });

  it('changes nothing: no field, no switch, no choice of who may change something', () => {
    const model = setupModel(VIEW, loaded(), en, 'en');
    expect(Object.keys(model).sort()).toEqual(['areas', 'familyLink']);
    expect(Object.keys(model.areas).sort()).toEqual(['link', 'note', 'rows', 'title']);
  });

  it('names a connection without values as a problem and still shows the last value', () => {
    const data = { ...DATA, connection: { ...CONNECTION, problem: true } };
    const link = setupModel(VIEW, loaded(data), en, 'en').familyLink;
    expect(link.problem).toBe(en.setup.connectionProblem);
    expect(link.line).toContain('Last value');
  });

  it('says so when there is no value yet or no connection, never a made-up time', () => {
    expect(connectionLine({ ...CONNECTION, last_value: null }, en, 'en')).toBe(en.setup.noValueYet);
    expect(connectionLine({ available: false, tablets: 0, last_value: null }, en, 'en')).toBe(en.setup.connectionOff);
  });

  it('shows the failure with a way to try again', () => {
    const model = setupModel(VIEW, { data: undefined, failed: 'other' }, en, 'en');
    expect(model.error.what).toBe(en.setup.failed);
    expect(model.error.retry).toBe(en.tryAgain);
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

describe('setup: the view', () => {
  beforeEach(() => {
    globalThis.document = fakeDocument();
  });
  afterEach(() => {
    delete globalThis.document;
  });

  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const mount = async (data = DATA) => {
    const led = [];
    const view = new SetupView(new FakeElement('div'), () => Promise.resolve(data), {
      navigate: (action) => led.push(action),
    });
    view.update(VIEW, en, 'en', true);
    await settle();
    return { view, led };
  };
  const rowsOf = (view) => [...view.root.visible()].filter((el) => el.dataset.area);

  it('puts Areas and Family Link in two columns, one below the other on a narrow screen', async () => {
    const { view } = await mount();
    const columns = view.root.children.find((el) => el.className === 'columns');
    expect(columns.children.map((el) => [el.className, el.children[0].textContent])).toEqual([
      ['box areas', 'Areas'],
      ['box family-link', 'Family Link'],
    ]);
    const link = columns.children[1];
    const texts = [...link.visible()].map((el) => el.textContent).filter(Boolean);
    expect(texts[1]).toMatch(/^Last value /);
    expect(texts).toContain(en.setup.connectionDetail);
    expect(STYLE).toMatch(/\.setup \.columns\s*{\s*display:\s*grid;\s*grid-template-columns:\s*repeat\(2, minmax\(0, 1fr\)\);/);
    expect(STYLE).toMatch(/\.narrow \.setup \.columns\s*{\s*grid-template-columns:\s*minmax\(0, 1fr\);/);
  });

  it('draws every area with a symbol in a circle, a title, a small line and an arrow, and opens the settings', async () => {
    const { view, led } = await mount();
    const rows = rowsOf(view);
    expect(rows.map((row) => row.dataset.area)).toEqual(['children', 'tablets', 'parents']);
    for (const row of rows) {
      expect(row.tagName).toBe('BUTTON');
      const [round, text, arrow] = row.children;
      expect(round.className).toBe('round');
      expect(text.children[0].tagName).toBe('STRONG');
      expect(text.children[1].className).toBe('small');
      expect(arrow.children[0].getAttribute('d')).toBe(SYMBOLS['chevron-right']);
    }
    expect(rows[0].children[0].children[0].children[0].getAttribute('d')).toBe(SYMBOLS['account-child']);
    expect(rows[2].children[1].children[1].textContent).toBe('Kim and Robin');
    // The whole row leads to the settings of Lares, as the button did.
    rows[1].click();
    expect(led).toEqual([{ text: en.today.openSettings, path: SETTINGS_PATH }]);
    // No other button and no switch: nothing is changed here.
    const buttons = [...view.root.visible()].filter((el) => el.tagName === 'BUTTON');
    expect(buttons).toEqual(rows);
    expect([...view.root.visible()].some((el) => el.getAttribute('role') === 'switch')).toBe(false);
  });

  it('gives somebody who may not open the settings rows without an arrow, and says who can', async () => {
    const { view, led } = await mount({ ...DATA, admin: false });
    const rows = rowsOf(view);
    expect(rows.map((row) => row.tagName)).toEqual(['DIV', 'DIV', 'DIV']);
    expect(rows.every((row) => row.children.length === 2)).toBe(true);
    rows[0].click();
    expect(led).toEqual([]);
    expect([...view.root.visible()].map((el) => el.textContent)).toContain(en.setup.askAdmin);
  });

  it('shows a silent connection as a problem in words, not by colour alone', async () => {
    const { view } = await mount({ ...DATA, connection: { ...CONNECTION, problem: true } });
    const line = [...view.root.visible()].find((el) => el.className === 'problem-line');
    expect(line.textContent).toBe(en.setup.connectionProblem);
  });
});
