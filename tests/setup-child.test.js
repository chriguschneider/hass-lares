// The page of a child: what each control sends, refusals, the stepper with a
// false clock, who and what is offered, the form, removing, and a reload.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { STEPPER_DELAY } from '../custom_components/lares/frontend/blocks.js';
import { SetupView } from '../custom_components/lares/frontend/page-setup.js';
import { childColor } from '../custom_components/lares/frontend/page-today.js';
import {
  choices,
  deviceRows,
  devicesCount,
  offeredTablets,
  offeredUsers,
  removeMessage,
  sameList,
  saveMessage,
  switched,
  tabletsOf,
} from '../custom_components/lares/frontend/setup-child.js';
import { STYLE } from '../custom_components/lares/frontend/style.js';
import { TEXTS } from '../custom_components/lares/frontend/texts.js';
import { FakeElement, fakeDocument } from './fake-dom.js';

const en = TEXTS.en;
const de = TEXTS.de;
const ALEX = { id: 'alex', name: 'Alex', own_user: false, user_id: null, tablet: null, nuces_per_day: 3, color: 0 };
const MIA = { id: 'mia', name: 'Mia', own_user: true, user_id: 'u-mia', tablet: 'd-mia', nuces_per_day: 2, color: 1 };
const DATA = { parents: ['Kim'], children: [ALEX, MIA], admin: true, connection: { available: false, tablets: 0 } };
const VIEW = {
  access: 'parent',
  parent: true,
  children: [
    { id: 'alex', name: 'Alex', color: 0, balance: 9 },
    { id: 'mia', name: 'Mia', color: 1, balance: 1 },
  ],
};
const USERS = [
  { id: 'u-kim', name: 'Kim', role: 'parent', child: null, you: true },
  { id: 'u-mia', name: 'Mia', role: 'child', child: 'mia', you: false },
  { id: 'u-sam', name: 'Sam', role: null, child: null, you: false },
  { id: 'u-jo', name: 'Jo', role: null, child: null, you: false },
];
const TABLETS = [
  { id: 'd-1', name: 'Tab One', child: null },
  { id: 'd-mia', name: 'Tab Mia', child: 'mia' },
  { id: 'd-2', name: 'Tab Two', child: null },
];
const route = (path) => ({ prefix: '/lares', path });
const flush = () => vi.advanceTimersByTimeAsync(0);

describe('child: offers', () => {
  it('offers users who are neither a parent nor another child, and the own user', () => {
    expect(offeredUsers(USERS, 'alex').map((u) => u.name)).toEqual(['Sam', 'Jo']);
    expect(offeredUsers(USERS, 'mia').map((u) => u.name)).toEqual(['Mia', 'Sam', 'Jo']);
  });

  it('offers tablets nobody has, and the own one', () => {
    expect(offeredTablets(TABLETS, 'alex').map((t) => t.name)).toEqual(['Tab One', 'Tab Two']);
    expect(offeredTablets(TABLETS, 'mia').map((t) => t.name)).toEqual(['Tab One', 'Tab Mia', 'Tab Two']);
  });

  it('keeps a stored choice that is not listed as not found, and never writes an ID as text', () => {
    const c = choices([{ id: 'd-1', name: 'Tab One' }], 'd-gone', 'None', 'not found right now');
    expect(c.options.map((o) => o.label)).toEqual(['None', 'Tab One', 'not found right now']);
    expect(c.selected).toBe('2');
    expect(JSON.stringify(c.options)).not.toContain('d-');
    expect(choices([], null, 'None', 'x').selected).toBe('');
    expect(choices([], 'd-gone', 'None', 'x', false).options).toHaveLength(1);
  });

  it('reads the devices of a child, the list first, the old field as a list of one', () => {
    expect(tabletsOf({ tablets: ['d-2', 'd-1'], tablet: 'd-2' })).toEqual(['d-2', 'd-1']);
    expect(tabletsOf({ tablet: 'd-1' })).toEqual(['d-1']);
    expect(tabletsOf({ tablet: null })).toEqual([]);
    expect(tabletsOf(null)).toEqual([]);
  });

  it('offers a row per device, then the stored ones not found, only once loaded', () => {
    const offered = [{ id: 'd-1', name: 'Tab One', child: null }];
    expect(deviceRows(offered, [], 'not found right now')).toEqual([{ id: 'd-1', name: 'Tab One' }]);
    expect(deviceRows(offered, ['d-gone', 'd-1'], 'not found right now')).toEqual([
      { id: 'd-1', name: 'Tab One' },
      { id: 'd-gone', name: 'not found right now' },
    ]);
    expect(deviceRows(offered, ['d-gone'], 'x', false)).toEqual([]);
  });

  it('keeps the stored order and puts a device switched on last', () => {
    expect(switched([], 'd-1', true)).toEqual(['d-1']);
    expect(switched(['d-2'], 'd-1', true)).toEqual(['d-2', 'd-1']);
    expect(switched(['d-2', 'd-1'], 'd-2', true)).toEqual(['d-2', 'd-1']);
    expect(switched(['d-2', 'd-1', 'd-3'], 'd-1', false)).toEqual(['d-2', 'd-3']);
    expect(sameList(['a', 'b'], ['a', 'b'])).toBe(true);
    expect(sameList(['a', 'b'], ['b', 'a'])).toBe(false);
    expect(sameList([], ['a'])).toBe(false);
  });

  it('counts devices in both languages', () => {
    expect([0, 1, 2].map((n) => devicesCount(n, en))).toEqual(['no device', '1 device', '2 devices']);
    expect([0, 1, 2].map((n) => devicesCount(n, de))).toEqual(['kein Gerät', '1 Gerät', '2 Geräte']);
  });

  it('builds the messages', () => {
    expect(saveMessage('alex', { tablets: [] })).toEqual({ type: 'lares/setup/child/save', child: 'alex', tablets: [] });
    expect(removeMessage('alex')).toEqual({ type: 'lares/setup/child/remove', child: 'alex' });
  });

  it('has a text in both languages for every error the server sends and ten colours', () => {
    const codes = ['no_name', 'not_whole', 'unknown_user', 'child_is_parent', 'user_taken', 'unknown_tablet', 'tablet_taken', 'not_found', 'unauthorized', 'invalid_format'];
    for (const code of codes) {
      expect(en.errors[code], code).toBeTruthy();
      expect(de.errors[code], code).toBeTruthy();
    }
    expect(en.setup.colors).toHaveLength(10);
    expect(de.setup.colors).toHaveLength(10);
    expect(new Set(en.setup.colors).size).toBe(10);
    expect(en.setup.colors.slice(0, 2)).toEqual(['pink', 'teal']);
  });
});

describe('child: the page', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    globalThis.document = fakeDocument();
  });
  afterEach(() => {
    vi.useRealTimers();
    delete globalThis.document;
  });

  const mount = async ({ path = '/setup/child/alex', data = DATA, view = VIEW, texts = en, locale = 'en', answer, users = USERS, tablets = TABLETS } = {}) => {
    const sent = [];
    const led = [];
    const ctx = { data, view };
    const callWS = async (msg) => {
      sent.push(msg);
      if (msg.type === 'lares/setup') return ctx.data;
      if (msg.type === 'lares/setup/users') return { users };
      if (msg.type === 'lares/setup/tablets') return { tablets };
      if (answer) return answer(msg);
      return { child: msg.child };
    };
    const setup = new SetupView(new FakeElement('div'), callWS, { navigate: (action) => led.push(action) });
    const show = (v = ctx.view, p = path) => setup.update(v, texts, locale, true, route(p));
    show();
    await flush();
    const page = setup._child;
    const writes = () => sent.filter((m) => m.type.startsWith('lares/setup/child/'));
    return { setup, page, sent, led, show, writes, ctx };
  };
  const all = (page) => [...page.root.visible()];
  const text = (page) => all(page).map((el) => el.textContent).filter(Boolean);
  const selects = (page) => all(page).filter((el) => el.tagName === 'SELECT');
  const change = (select, value) => {
    select.value = value;
    for (const listener of select.listeners.change) listener();
  };
  const switches = (page) => all(page).filter((el) => el.getAttribute('role') === 'switch');
  const deviceSwitch = (page, label) => switches(page).find((el) => el.getAttribute('aria-label') === label);
  const buttons = (page, label) => all(page).filter((el) => el.tagName === 'BUTTON' && el.getAttribute('aria-label') === label);
  const byText = (page, words) => all(page).find((el) => el.tagName === 'BUTTON' && el.textContent === words);
  const answers = (page) => all(page).filter((el) => el.className.startsWith('answer')).map((el) => el.textContent);

  it('shows the child: title, the three rows, the devices and the quiet button at the end', async () => {
    const { page } = await mount();
    expect(page._back.heading.textContent).toBe('Alex');
    expect(text(page)).toEqual(
      expect.arrayContaining(['Name and colour', 'User', 'from Home Assistant', 'Nuces a day', 'at midnight', 'Devices', 'Tab One', 'Tab Two', 'Remove Alex from Lares']),
    );
    expect(page._stepper.value.textContent).toBe('3');
    expect(page._letter.textContent).toBe('A');
    expect(page._letter.style.background).toBe(childColor(0));
    expect(selects(page).map((s) => s.getAttribute('aria-label'))).toEqual(['User of Alex']);
    expect(switches(page).map((s) => [s.getAttribute('aria-label'), s.getAttribute('aria-checked')])).toEqual([
      ['Tab One for Alex', 'false'],
      ['Tab Two for Alex', 'false'],
    ]);
    expect(page._devices.hidden).toBe(false);
  });

  it('is not the card of Today, gives its boxes a gap, and marks its rows with symbols (#113)', async () => {
    const { page } = await mount();
    expect(page.root.className).not.toMatch(/(^|\s)child(\s|$)/);
    expect(page.root.className).toContain('child-page');
    expect(STYLE).toMatch(/\.child-main\s*{\s*display:\s*grid;\s*gap:\s*var\(--s3\);/);
    expect(STYLE).toMatch(/\.child-page \.end\s*{/);
    expect(STYLE).not.toMatch(/\.child \.end\s*{/);
    expect([page._userRow, page._nucesRow, page._deviceRows[0].line].map((row) => row.el.children[0].className)).toEqual(['round', 'round', 'round']);
  });

  it('the form: Colour is a field like Name, Cancel is a grey button before Save (#113)', async () => {
    const { page } = await mount({ path: '/setup/child/alex/look' });
    expect(page._colorField.className).toBe('field');
    expect(page._colorField.children[0]).toBe(page._groupLabel);
    expect(page._groupLabel.className).not.toContain('small');
    expect(page._cancel.className).toBe('button');
    const actions = page._save_.parentNode;
    expect(actions.children).toEqual([page._cancel, page._save_]);
  });

  it('says it in German with du', async () => {
    const { page } = await mount({ texts: de, locale: 'de' });
    expect(text(page)).toEqual(
      expect.arrayContaining(['Name und Farbe', 'Benutzer', 'aus Home Assistant', 'Nuces pro Tag', 'um Mitternacht', 'Geräte', 'Alex aus Lares entfernen']),
    );
  });

  it('hides the devices when there is no tablet and none is stored', async () => {
    const none = await mount({ tablets: [] });
    expect(none.page._devices.hidden).toBe(true);
    const stored = await mount({ tablets: [], path: '/setup/child/mia' });
    expect(stored.page._devices.hidden).toBe(false);
    expect(switches(stored.page).map((s) => [s.getAttribute('aria-label'), s.getAttribute('aria-checked')])).toEqual([['not found right now for Mia', 'true']]);
  });

  it('says so when every device belongs to another child, in both languages', async () => {
    const taken = [{ id: 'd-mia', name: 'Tab Mia', child: 'mia' }];
    const { page } = await mount({ tablets: taken });
    expect(switches(page)).toEqual([]);
    expect(page._devices.hidden).toBe(false);
    expect(text(page)).toContain('Family Link has no free device.');
    const german = await mount({ tablets: taken, texts: de, locale: 'de' });
    expect(text(german.page)).toContain('In Family Link ist kein Gerät frei.');
  });

  it('shows no device row before the list of devices has loaded', async () => {
    const slow = new SetupView(new FakeElement('div'), async (msg) => {
      if (msg.type === 'lares/setup') return DATA;
      if (msg.type === 'lares/setup/tablets') return new Promise(() => {});
      return { users: USERS };
    });
    slow.update(VIEW, en, 'en', true, route('/setup/child/mia'));
    await flush();
    // Nothing is claimed about a stored device while the list is on its way.
    expect([...slow._child.root.visible()].filter((el) => el.getAttribute('role') === 'switch')).toEqual([]);
  });

  it('offers the right users in the select and the right devices as switches', async () => {
    const { page } = await mount();
    const [user] = selects(page);
    expect(user.children.map((o) => o.textContent)).toEqual(['None', 'Sam', 'Jo']);
    expect(switches(page).map((s) => s.getAttribute('aria-label'))).toEqual(['Tab One for Alex', 'Tab Two for Alex']);
    const mia = await mount({ path: '/setup/child/mia' });
    expect(switches(mia.page).map((s) => s.getAttribute('aria-label'))).toEqual(['Tab One for Mia', 'Tab Mia for Mia', 'Tab Two for Mia']);
    expect(user.children.map((o) => o.value).join()).not.toContain('u-');
  });

  it('sends exactly the field of a select, and None as null', async () => {
    const { page, writes } = await mount({ path: '/setup/child/mia' });
    expect(page._userSelect.select.value).toBe('1');
    change(page._userSelect.select, '');
    await flush();
    expect(writes()).toEqual([{ type: 'lares/setup/child/save', child: 'mia', user_id: null }]);
    deviceSwitch(page, 'Tab One for Mia').click();
    await flush();
    expect(writes().at(-1)).toEqual({ type: 'lares/setup/child/save', child: 'mia', tablets: ['d-mia', 'd-1'] });
    expect(answers(page)).toContain('Saved');
    expect(writes().some((m) => 'tablet' in m)).toBe(false);
  });

  it('switches none, one and two devices on, in the order they were switched on', async () => {
    const { page, writes } = await mount();
    deviceSwitch(page, 'Tab Two for Alex').click();
    await flush();
    deviceSwitch(page, 'Tab One for Alex').click();
    await flush();
    deviceSwitch(page, 'Tab Two for Alex').click();
    await flush();
    deviceSwitch(page, 'Tab One for Alex').click();
    await flush();
    expect(writes().map((m) => m.tablets)).toEqual([['d-2'], ['d-2', 'd-1'], ['d-1'], []]);
    expect(switches(page).map((s) => s.getAttribute('aria-checked'))).toEqual(['false', 'false']);
  });

  it('marks the first device as the main one when there are several, in both languages', async () => {
    const two = { ...MIA, tablets: ['d-mia', 'd-1'] };
    const data = { ...DATA, children: [ALEX, two] };
    const { page } = await mount({ path: '/setup/child/mia', data });
    expect(text(page)).toEqual(expect.arrayContaining(['main device', 'Actions without a device use the main device.']));
    const small = (name) => page._deviceRows.find((row) => row.name === name).line.el.children[1].children[1];
    expect(small('Tab Mia').textContent).toBe('main device');
    expect(small('Tab One').hidden).toBe(true);
    const german = await mount({ path: '/setup/child/mia', data, texts: de, locale: 'de' });
    expect(text(german.page)).toEqual(expect.arrayContaining(['Hauptgerät', 'Aktionen ohne Gerät nutzen das Hauptgerät.']));
    // One device: no main device to speak of.
    const one = await mount({ path: '/setup/child/mia' });
    expect(text(one.page)).not.toContain('main device');
    expect(one.page._mainNote.hidden).toBe(true);
  });

  it('keeps a lost device until it is switched off, then it is gone', async () => {
    const lost = { ...MIA, tablets: ['d-gone', 'd-mia'] };
    const { page, writes, show, ctx } = await mount({ path: '/setup/child/mia', data: { ...DATA, children: [ALEX, lost] } });
    expect(deviceSwitch(page, 'not found right now for Mia').getAttribute('aria-checked')).toBe('true');
    deviceSwitch(page, 'Tab One for Mia').click();
    await flush();
    expect(writes().at(-1).tablets).toEqual(['d-gone', 'd-mia', 'd-1']);
    deviceSwitch(page, 'not found right now for Mia').click();
    await flush();
    expect(writes().at(-1).tablets).toEqual(['d-mia', 'd-1']);
    ctx.data = { ...DATA, children: [ALEX, { ...MIA, tablets: ['d-mia', 'd-1'] }] };
    page._ctx.reload = undefined;
    show({ ...VIEW });
    await flush();
    expect(deviceSwitch(page, 'not found right now for Mia')).toBeUndefined();
  });

  it('moves the focus to the switch before, else after, else the title, when the focused row is gone', async () => {
    const lost = { ...MIA, tablets: ['d-gone', 'd-mia'] };
    const { page, show, ctx } = await mount({ path: '/setup/child/mia', data: { ...DATA, children: [ALEX, lost] } });
    const gone = async (id, ...stored) => {
      ctx.data = { ...DATA, children: [ALEX, { ...MIA, tablets: stored }] };
      page._ctx.reload = undefined;
      show({ ...VIEW });
      await flush();
      return id;
    };
    // The lost row is the last one: the switch before it takes the focus.
    const sw = deviceSwitch(page, 'not found right now for Mia');
    sw.focus();
    sw.click();
    await flush();
    await gone('d-gone', 'd-mia');
    expect(deviceSwitch(page, 'not found right now for Mia')).toBeUndefined();
    expect(globalThis.document.activeElement).toBe(deviceSwitch(page, 'Tab Two for Mia'));
    // Nothing before it: the one after it.
    const first = { ...MIA, tablets: ['d-gone'] };
    const again = await mount({ path: '/setup/child/mia', data: { ...DATA, children: [ALEX, first] }, tablets: [{ id: 'd-1', name: 'Tab One', child: null }] });
    const lostRow = again.page._deviceRows.find((row) => row.name === 'not found right now');
    expect(again.page._deviceRows.at(-1)).toBe(lostRow);
    // The title takes it when no row is left.
    const alone = await mount({ path: '/setup/child/mia', data: { ...DATA, children: [ALEX, first] }, tablets: [] });
    const only = deviceSwitch(alone.page, 'not found right now for Mia');
    only.focus();
    alone.ctx.data = { ...DATA, children: [ALEX, { ...MIA, tablets: [] }] };
    alone.page._ctx.reload = undefined;
    alone.show({ ...VIEW });
    await flush();
    expect(alone.page._devicesTitle.tabIndex).toBe(-1);
    expect(globalThis.document.activeElement).toBe(alone.page._devicesTitle);
  });

  it('keeps the focus on the same switch when the rows are built again, and writes no ID', async () => {
    const { page, show } = await mount({ path: '/setup/child/mia' });
    deviceSwitch(page, 'Tab Two for Mia').focus();
    page._deviceSignature = null;
    show({ ...VIEW });
    await flush();
    expect(globalThis.document.activeElement).toBe(deviceSwitch(page, 'Tab Two for Mia'));
    const written = all(page).flatMap((el) => [el.textContent ?? '', ...Object.values(el.attributes ?? {}).map(String)]);
    expect(written.join(' ')).not.toMatch(/\bd-(1|2|mia)\b/);
  });

  it('puts a refused control back and says why, in both languages', async () => {
    const refuse = async () => {
      throw { code: 'user_taken', message: 'x' };
    };
    const { page } = await mount({ answer: refuse });
    change(page._userSelect.select, '1');
    await flush();
    expect(page._userSelect.select.value).toBe('');
    expect(answers(page)).toContain(en.errors.user_taken);
    const german = await mount({ answer: refuse, texts: de, locale: 'de' });
    change(german.page._userSelect.select, '1');
    await flush();
    expect(german.page._userSelect.select.value).toBe('');
    expect(answers(german.page)).toContain(de.errors.user_taken);
  });

  it('puts a refused device switch back and says why, in both languages', async () => {
    const cases = [
      ['tablet_taken', en, 'en', 'Tab One for Alex'],
      ['unknown_tablet', de, 'de', 'Tab One für Alex'],
      ['tablet_taken', de, 'de', 'Tab One für Alex'],
      ['unknown_tablet', en, 'en', 'Tab One for Alex'],
    ];
    for (const [code, texts, locale, label] of cases) {
      const { page } = await mount({
        texts,
        locale,
        answer: async () => {
          throw { code, message: 'x' };
        },
      });
      deviceSwitch(page, label).click();
      expect(deviceSwitch(page, label).getAttribute('aria-checked')).toBe('true');
      await flush();
      expect(deviceSwitch(page, label).getAttribute('aria-checked')).toBe('false');
      expect(answers(page)).toContain(texts.errors[code]);
    }
  });

  it('sends one command for five presses on plus, after the delay', async () => {
    const { page, writes } = await mount();
    for (let i = 0; i < 5; i += 1) page._stepper.plus.click();
    expect(page._stepper.value.textContent).toBe('8');
    await vi.advanceTimersByTimeAsync(STEPPER_DELAY - 1);
    expect(writes()).toEqual([]);
    await vi.advanceTimersByTimeAsync(1);
    expect(writes()).toEqual([{ type: 'lares/setup/child/save', child: 'alex', nuces_per_day: 8 }]);
    expect(answers(page)).toContain('Saved');
  });

  it('never goes below 0 and sends whole numbers', async () => {
    const { page, writes } = await mount();
    for (let i = 0; i < 6; i += 1) page._stepper.minus.click();
    expect(page._stepper.value.textContent).toBe('0');
    await vi.advanceTimersByTimeAsync(STEPPER_DELAY);
    expect(writes()).toEqual([{ type: 'lares/setup/child/save', child: 'alex', nuces_per_day: 0 }]);
  });

  it('sends one more for a press during a command, and only one command at a time', async () => {
    let release;
    let running = 0;
    let most = 0;
    const answer = (msg) => {
      running += 1;
      most = Math.max(most, running);
      return new Promise((resolve) => {
        release = () => {
          running -= 1;
          resolve({ child: msg.child });
        };
      });
    };
    const { page, writes } = await mount({ answer });
    page._stepper.plus.click();
    await vi.advanceTimersByTimeAsync(STEPPER_DELAY);
    expect(writes().map((m) => m.nuces_per_day)).toEqual([4]);
    // The stepper keeps the value that is on its way.
    expect(page._stepper.value.textContent).toBe('4');
    page._stepper.plus.click();
    page._stepper.plus.click();
    await vi.advanceTimersByTimeAsync(STEPPER_DELAY);
    expect(writes()).toHaveLength(1);
    release();
    await flush();
    expect(writes().map((m) => m.nuces_per_day)).toEqual([4, 6]);
    release();
    await flush();
    expect(most).toBe(1);
    expect(page._stepper.value.textContent).toBe('6');
  });

  it('sends what is open when the page is left', async () => {
    const { page, writes, show } = await mount();
    page._stepper.plus.click();
    page._stepper.plus.click();
    expect(writes()).toEqual([]);
    show(VIEW, '/setup');
    await flush();
    expect(writes()).toEqual([{ type: 'lares/setup/child/save', child: 'alex', nuces_per_day: 5 }]);
    // The timer is gone: nothing is sent twice.
    await vi.advanceTimersByTimeAsync(STEPPER_DELAY * 2);
    expect(writes()).toHaveLength(1);
  });

  it('goes back to the value of the server when a stepper is refused', async () => {
    const { page } = await mount({
      answer: async () => {
        throw { code: 'not_whole' };
      },
    });
    page._stepper.plus.click();
    await vi.advanceTimersByTimeAsync(STEPPER_DELAY);
    expect(page._stepper.value.textContent).toBe('3');
    expect(answers(page)).toContain(en.errors.not_whole);
  });

  describe('name and colour', () => {
    const open = async (options) => {
      const made = await mount({ ...options, path: '/setup/child/alex/look' });
      return made;
    };
    const radios = (page) => all(page).filter((el) => el.getAttribute('role') === 'radio');

    it('is a form with the name and ten named colours in a radiogroup', async () => {
      const { page } = await open();
      expect(page._back.heading.textContent).toBe('Name and colour');
      expect(page._input.value).toBe('Alex');
      expect(all(page).find((el) => el.getAttribute('role') === 'radiogroup')).toBeDefined();
      expect(radios(page).map((r) => r.getAttribute('aria-label'))).toEqual(en.setup.colors);
      expect(radios(page).map((r) => r.getAttribute('aria-checked'))).toEqual(['true', ...Array(9).fill('false')]);
      expect(radios(page).map((r) => r.tabIndex)).toEqual([0, ...Array(9).fill(-1)]);
      expect(radios(page).map((r) => r.children[0].style.background)).toEqual(Array.from({ length: 10 }, (_, i) => childColor(i)));
      expect(text(page)).toEqual(expect.arrayContaining(['Save', 'Cancel']));
    });

    it('names the colours in German', async () => {
      const { page } = await open({ texts: de, locale: 'de' });
      expect(radios(page).map((r) => r.getAttribute('aria-label'))).toEqual(de.setup.colors);
      expect(text(page)).toEqual(expect.arrayContaining(['Speichern', 'Abbrechen']));
    });

    it('moves with the arrow keys, around the ends, and with Home and End', async () => {
      const { page } = await open();
      const press = (key) => {
        let stopped = false;
        for (const listener of page._group.listeners.keydown) listener({ key, preventDefault: () => (stopped = true) });
        return stopped;
      };
      const checked = () => radios(page).findIndex((r) => r.getAttribute('aria-checked') === 'true');
      expect(press('ArrowLeft')).toBe(true);
      expect(checked()).toBe(9);
      expect(globalThis.document.activeElement).toBe(radios(page)[9]);
      press('ArrowRight');
      expect(checked()).toBe(0);
      press('ArrowDown');
      expect(checked()).toBe(1);
      press('End');
      expect(checked()).toBe(9);
      press('Home');
      expect(checked()).toBe(0);
      expect(press('a')).toBe(false);
    });

    it('saves name and colour and returns to the child with its answer', async () => {
      const { page, writes, led } = await open();
      page._input.value = '  Alexa ';
      page._input.listeners.input[0]();
      radios(page)[4].click();
      byText(page, 'Save').click();
      await flush();
      expect(writes()).toEqual([{ type: 'lares/setup/child/save', child: 'alex', name: 'Alexa', color: 4 }]);
      expect(led.at(-1)).toEqual({ path: '/lares/setup/child/alex' });
      expect(page._answers.first).toEqual({ text: 'Saved', tone: 'ok' });
    });

    it('cancels without sending', async () => {
      const { page, writes, led } = await open();
      page._input.value = 'Other';
      page._input.listeners.input[0]();
      byText(page, 'Cancel').click();
      expect(writes()).toEqual([]);
      expect(led.at(-1)).toEqual({ path: '/lares/setup/child/alex' });
    });

    it('refuses an empty name at the field and sends nothing', async () => {
      const { page, writes } = await open();
      page._input.value = '   ';
      page._input.listeners.input[0]();
      byText(page, 'Save').click();
      await flush();
      expect(writes()).toEqual([]);
      expect(page._input.getAttribute('aria-invalid')).toBe('true');
      expect(page._fieldError.textContent).toBe('Enter a name.');
      expect(globalThis.document.activeElement).toBe(page._input);
      page._input.value = 'Alex';
      page._input.listeners.input[0]();
      expect(page._input.getAttribute('aria-invalid')).toBe('false');
    });

    it('stays on the form with the reason when the server refuses', async () => {
      const { page, led } = await open({
        answer: async () => {
          throw { code: 'no_name' };
        },
      });
      byText(page, 'Save').click();
      await flush();
      expect(answers(page)).toContain(en.errors.no_name);
      expect(led).toEqual([]);
    });

    it('goes back to the child from the arrow', async () => {
      const { page, led } = await open();
      page._back.back.click();
      expect(led.at(-1)).toEqual({ path: '/lares/setup/child/alex' });
    });
  });

  describe('removing', () => {
    const ask = async (options) => {
      const made = await mount(options);
      byText(made.page, en.setup.removeChild.replace('{name}', options?.name ?? 'Alex')).click();
      return made;
    };

    it.each([
      [9, 'The 9 Nuces and all bookings of Alex are gone then.'],
      [1, 'The 1 Nux and all bookings of Alex are gone then.'],
      [0, 'The 0 Nuces and all bookings of Alex are gone then.'],
      [-2, 'The -2 Nuces and all bookings of Alex are gone then.'],
    ])('asks first with %i Nuces, in place of the button', async (balance, sentence) => {
      const view = { ...VIEW, children: [{ id: 'alex', name: 'Alex', color: 0, balance }] };
      const { page, writes } = await ask({ view });
      expect(text(page)).toContain('Remove Alex from Lares?');
      expect(text(page).find((t) => t.startsWith('The '))).toBe(
        `${sentence} The devices stay as they are. This cannot be undone.`,
      );
      expect(text(page)).not.toContain('Remove Alex from Lares');
      expect(text(page)).toEqual(expect.arrayContaining(['Keep', 'Remove Alex']));
      expect(all(page).find((el) => el.className === 'button danger').textContent).toBe('Remove Alex');
      expect(writes()).toEqual([]);
    });

    it('says it in German', async () => {
      const { page } = await mount({ texts: de, locale: 'de' });
      byText(page, 'Alex aus Lares entfernen').click();
      expect(text(page)).toContain('Alex aus Lares entfernen?');
      expect(text(page)).toContain('Die 9 Nuces und alle Buchungen von Alex sind dann weg. Die Geräte bleiben, wie sie sind. Das lässt sich nicht rückgängig machen.');
      expect(text(page)).toEqual(expect.arrayContaining(['Behalten', 'Alex entfernen']));
    });

    it('keeps the child with Keep and puts the focus back on the button', async () => {
      const { page, writes } = await ask();
      byText(page, 'Keep').click();
      expect(writes()).toEqual([]);
      expect(text(page)).toContain('Remove Alex from Lares');
      expect(text(page)).not.toContain('Remove Alex from Lares?');
      expect(globalThis.document.activeElement).toBe(page._remove);
    });

    it('removes and opens the overview', async () => {
      const { page, writes, led } = await ask();
      byText(page, 'Remove Alex').click();
      await flush();
      expect(writes()).toEqual([{ type: 'lares/setup/child/remove', child: 'alex' }]);
      expect(led.at(-1)).toEqual({ path: '/lares/setup' });
    });

    it('says why when it is refused and shows the button again', async () => {
      const { page, led } = await ask({
        answer: async () => {
          throw { code: 'unauthorized' };
        },
      });
      byText(page, 'Remove Alex').click();
      await flush();
      expect(answers(page)).toContain(en.errors.unauthorized);
      expect(text(page)).toContain('Remove Alex from Lares');
      expect(led).toEqual([]);
    });
  });

  describe('reloads and a child that is gone', () => {
    it('keeps the page and its answer while the view is null', async () => {
      const { page, setup, show } = await mount({ path: '/setup/child/alex' });
      change(page._userSelect.select, '1');
      await flush();
      show(null);
      await flush();
      expect(page.root.hidden).toBe(false);
      expect(setup._empty.el.hidden).toBe(true);
      expect(answers(page)).toContain('Saved');
      show(VIEW);
      await flush();
      expect(page.root.hidden).toBe(false);
    });

    it('keeps the focus on the control it was on', async () => {
      const { page, show } = await mount();
      page._stepper.plus.focus();
      show(null);
      show(VIEW);
      await flush();
      expect(globalThis.document.activeElement).toBe(page._stepper.plus);
    });

    it('does not take the page of the child from an empty view it never showed', async () => {
      const { page, setup } = await mount({ view: null });
      expect(page.root.hidden).toBe(true);
      expect(setup._empty.el.hidden).toBe(false);
    });

    it('opens the overview when the child is gone', async () => {
      const { led } = await mount({ path: '/setup/child/nobody' });
      expect(led).toEqual([{ path: '/lares/setup' }]);
    });

    it('shows nothing of a child to somebody who is not a parent', async () => {
      const { page, setup } = await mount({ view: { access: 'none', parent: false, children: [] } });
      expect(page.root.hidden).toBe(true);
      expect(setup._empty.el.hidden).toBe(false);
    });

    it('writes names as text, never as markup', async () => {
      const data = { ...DATA, children: [{ ...ALEX, name: '<img src=x>' }] };
      const { page } = await mount({ data });
      expect(text(page)).toContain('<img src=x>');
      expect(all(page).some((el) => el.tagName === 'IMG')).toBe(false);
    });
  });
});
