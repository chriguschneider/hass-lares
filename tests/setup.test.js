// The tab Setup in Node: what is shown from what the server sent, who sees
// the tab, and what Today says about a silent connection.
import { describe, expect, it } from 'vitest';
import { TABS, nextTab, visibleTabs } from '../custom_components/lares/frontend/lares-page.js';
import { INITIAL_STATE, connectionLine, setupMessage, setupModel } from '../custom_components/lares/frontend/page-setup.js';
import { SETTINGS_PATH, needsModel, todayModel, INITIAL_STATE as TODAY } from '../custom_components/lares/frontend/page-today.js';
import { TEXTS } from '../custom_components/lares/frontend/texts.js';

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

  it('names parents, children and the connection, each with its second line', () => {
    const model = setupModel(VIEW, loaded(), en, 'en');
    const [parents, children, tablets] = model.areas;
    expect(parents.line).toBe('Kim and Robin');
    expect(children.line).toBe('Alex and Mia');
    expect(tablets.title).toBe('Family Link');
    expect(tablets.line).toContain('2 tablets');
    expect(tablets.line).toContain('Last value');
    expect(tablets.problem).toBe(false);
  });

  it('leads administrators to the settings and tells the others who can', () => {
    const admin = setupModel(VIEW, loaded(), en, 'en');
    expect(admin.settings).toEqual({ text: en.today.openSettings, path: SETTINGS_PATH });
    expect(admin.note).toBeNull();
    const other = setupModel(VIEW, loaded({ ...DATA, admin: false }), en, 'en');
    expect(other.settings).toBeNull();
    expect(other.note).toBe(en.setup.askAdmin);
  });

  it('changes nothing: no field, no button but the link', () => {
    const model = setupModel(VIEW, loaded(), en, 'en');
    expect(Object.keys(model).sort()).toEqual(['areas', 'note', 'settings']);
  });

  it('names a connection without values as a problem and still shows the last value', () => {
    const data = { ...DATA, connection: { ...CONNECTION, problem: true } };
    const tablets = setupModel(VIEW, loaded(data), en, 'en').areas[2];
    expect(tablets.problem).toBe(true);
    expect(tablets.line).toBe(en.setup.connectionProblem);
    expect(tablets.detail).toContain('Last value');
  });

  it('says so when there is no value yet or no connection, never a made-up time', () => {
    expect(connectionLine({ ...CONNECTION, last_value: null }, en, 'en')).toContain(en.setup.noValueYet);
    expect(connectionLine({ available: false, tablets: 0, last_value: null }, en, 'en')).toBe(en.setup.connectionOff);
    expect(connectionLine({ ...CONNECTION, tablets: 1 }, en, 'en')).toContain('1 tablet.');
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
