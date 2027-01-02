// Neither parent nor child: no tabs, one box, and no command but the subscription.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LaresPage, TABS, hasNoAccess, noAccessModel, visibleTabs } from '../custom_components/lares/frontend/lares-page.js';
import { EmptyState, SETTINGS_PATH } from '../custom_components/lares/frontend/page-today.js';
import { TEXTS, textsFor } from '../custom_components/lares/frontend/texts.js';
import { FakeElement, fakeDocument } from './fake-dom.js';

const NONE = { access: 'none', parent: false, children: [], admin: false };
const ADMIN = { ...NONE, admin: true };

describe('no access: the model', () => {
  it('is only there for access none', () => {
    expect(hasNoAccess(NONE)).toBe(true);
    expect(hasNoAccess({ access: 'child', parent: false, children: [] })).toBe(false);
    expect(hasNoAccess(null)).toBe(false);
    // Somebody who may choose the parents gets the tab Setup, not the note.
    expect(hasNoAccess({ ...ADMIN, access: 'setup' })).toBe(false);
    expect(noAccessModel({ access: 'parent', parent: true }, TEXTS.en)).toBeNull();
  });

  it('has no tabs', () => {
    expect(visibleTabs(NONE)).toEqual([]);
    expect(visibleTabs({ access: 'parent', parent: true })).toEqual(TABS);
  });

  it.each([
    ['en', 'This page is for the parents and the children of the family. A parent can add you in Lares.', 'Open the settings'],
    ['de', 'Diese Seite ist für die Eltern und Kinder der Familie. Ein Elternteil kann dich in Lares hinzufügen.', 'Einstellungen öffnen'],
  ])('says it in %s, and gives the button to administrators only', (language, sentence, button) => {
    const texts = textsFor(language);
    expect(noAccessModel(NONE, texts)).toEqual({ empty: { text: sentence } });
    expect(noAccessModel(ADMIN, texts)).toEqual({
      empty: { text: sentence, action: { text: button, path: SETTINGS_PATH } },
    });
  });
});

describe('no access: the page', () => {
  beforeEach(() => {
    globalThis.document = fakeDocument();
  });
  afterEach(() => {
    delete globalThis.document;
  });

  const sent = [];
  const views = () =>
    ['_today', '_activity', '_rules', '_setup'].map(() => ({
      root: new FakeElement('div'),
      needsCount: 0,
      update: () => sent.push('update'),
    }));

  function page(view) {
    sent.length = 0;
    const el = new LaresPage();
    const [today, activity, rules, setup] = views();
    Object.assign(el, {
      _root: {},
      _view: view,
      _language: 'en',
      _tab: 'activity',
      _route: { prefix: '/lares' },
      _hass: { callWS: (msg) => sent.push(msg.type) },
      _today: today,
      _activity: activity,
      _rules: rules,
      _setup: setup,
      _noAccess: new EmptyState('icon.svg', () => {}),
      _tablist: new FakeElement('div'),
      _content: new FakeElement('div'),
      _shell: new FakeElement('div'),
      _title: new FakeElement('span'),
      _menu: new FakeElement('button'),
      _tabs: Object.fromEntries(
        TABS.map((tab) => [
          tab,
          { button: new FakeElement('button'), word: new FakeElement('span'), count: new FakeElement('span') },
        ]),
      ),
    });
    el.classList = { toggle() {} };
    return el;
  }

  it('shows the box and no tab, sends nothing, and keeps the address', () => {
    const el = page(NONE);
    el._update();
    expect(el._tablist.hidden).toBe(true);
    expect(el._noAccess.el.hidden).toBe(false);
    expect(el._noAccess._text.textContent).toBe(TEXTS.en.noAccess.text);
    expect(el._noAccess._action.hidden).toBe(true);
    expect(el._tab).toBe('activity');
    for (const name of ['_today', '_activity', '_rules', '_setup']) expect(el[name].root.hidden).toBe(true);
    expect(sent).toEqual([]);
  });

  it('gives an administrator the button to the settings', () => {
    const el = page(ADMIN);
    el._update();
    expect(el._noAccess._action.hidden).toBe(false);
    expect(el._noAccess._action.textContent).toBe('Open the settings');
  });

  it('shows the tabs again once somebody is added', () => {
    const el = page(NONE);
    el._update();
    el._view = { access: 'child', parent: false, children: [], rules: {}, nux: {} };
    el._update();
    expect(el._tablist.hidden).toBe(false);
    expect(el._noAccess.el.hidden).toBe(true);
    expect(el._activity.root.hidden).toBe(false);
  });
});
