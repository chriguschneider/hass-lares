// The tab Activity in Node: what is shown from what the server sent.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  ActivityView,
  BOOKINGS_PAGE,
  INITIAL_STATE,
  TOP_APPS,
  activityModel,
  appsRow,
  bookingDays,
  bookingRows,
  bookingsMessage,
  byText,
  dayKey,
  dayTitle,
  firstDayOf,
  formatDateTime,
  formatDay,
  useText,
  weekMessage,
  weekRow,
} from '../custom_components/lares/frontend/page-activity.js';
import { DESIGN } from '../custom_components/lares/frontend/design.js';
import { childColor, formatClock } from '../custom_components/lares/frontend/page-today.js';
import { STYLE } from '../custom_components/lares/frontend/style.js';
import { SYMBOLS } from '../custom_components/lares/frontend/symbols.js';
import { TEXTS } from '../custom_components/lares/frontend/texts.js';
import { FakeElement, fakeDocument } from './fake-dom.js';

const en = TEXTS.en;
const de = TEXTS.de;

const CHILDREN = [
  { id: 'alex', name: 'Alex', color: 0 },
  { id: 'sam', name: 'Sam', color: 1 },
];
const VIEW = { parent: true, children: CHILDREN, nux: { minutes: 5, money: 0.25, currency: 'EUR' } };

const daily = {
  id: 'daily:2027-01-05',
  time: '2027-01-05T00:00:00+00:00',
  kind: 'daily',
  lines: [
    { child: 'alex', amount: 2 },
    { child: 'sam', amount: 2 },
  ],
  value: null,
  by: null,
};
const tablet = {
  id: 'b1',
  time: '2027-01-05T10:00:00+00:00',
  kind: 'tablet',
  lines: [{ child: 'alex', amount: -2 }],
  value: 5,
  by: { name: 'Kim' },
};

const week = {
  start: '2027-01-04',
  end: '2027-01-10',
  children: [
    { child: 'alex', received: 5, taken: 0, spent: 2, paid_out: 1 },
    { child: 'sam', received: 1, taken: 0, spent: 0, paid_out: 0 },
  ],
};

const loaded = (over = {}) => ({
  ...INITIAL_STATE,
  bookings: [tablet, daily],
  week,
  ...over,
});

const APPS = {
  children: [
    {
      child: 'alex',
      apps: {
        used: { minutes: 52, apps: [{ name: 'Video', minutes: 40 }, { name: 'Drawing', minutes: 12 }] },
        always_allowed: { minutes: 10, apps: [{ name: 'Phone', minutes: 10 }] },
        truncated: false,
      },
    },
    { child: 'sam', apps: null },
  ],
};

// Seven apps used, fewer minutes down the list, as the server sorts them.
const SEVEN = [40, 30, 20, 12, 8, 5, 2].map((minutes, i) => ({ name: `App ${i + 1}`, minutes }));
const MANY = {
  children: [
    {
      child: 'alex',
      apps: {
        used: { minutes: 117, apps: SEVEN },
        always_allowed: { minutes: 10, apps: [{ name: 'Phone', minutes: 10 }] },
        truncated: false,
      },
    },
  ],
};

describe('activity: the apps of today', () => {
  it('shows the groups with the sum the server sent, most used first', () => {
    const model = activityModel(VIEW, loaded({ apps: APPS }), en, 'en');
    const [alex] = model.apps.rows;
    expect(alex.used.title).toBe('Apps used, together 52 min');
    expect(alex.used.apps.map((a) => a.name)).toEqual(['Video', 'Drawing']);
    expect(alex.used.more).toBeNull();
    expect(alex.allowed.title).toBe('Always allowed apps, together 10 min');
    expect(alex.allowed.apps).toEqual([{ name: 'Phone', minutes: '10 min' }]);
    expect(alex.note).toBeNull();
  });

  it('draws a bar for each app used, with its minutes in words', () => {
    const [alex] = activityModel(VIEW, loaded({ apps: APPS }), en, 'en').apps.rows;
    expect(alex.used.apps).toEqual([
      { name: 'Video', minutes: '40 min', share: 1 },
      { name: 'Drawing', minutes: '12 min', share: 0.3 },
    ]);
  });

  it('shows the five most used, and the others after Show all', () => {
    const closed = appsRow(MANY.children[0], CHILDREN, en, false);
    expect(TOP_APPS).toBe(5);
    expect(closed.used.apps.map((a) => a.name)).toEqual(['App 1', 'App 2', 'App 3', 'App 4', 'App 5']);
    expect(closed.used.more).toEqual({ text: 'Show all (2)', open: false });
    const open = appsRow(MANY.children[0], CHILDREN, de, true);
    expect(open.used.apps.length).toBe(7);
    expect(open.used.more).toEqual({ text: 'Weniger anzeigen', open: true });
    // Sorted on the page too, should the server ever send another order.
    const shuffled = { ...MANY.children[0].apps, used: { minutes: 117, apps: [...SEVEN].reverse() } };
    expect(appsRow({ child: 'alex', apps: shuffled }, CHILDREN, en).used.apps[0].name).toBe('App 1');
  });

  it('says so without values and never shows 0 minutes', () => {
    const model = activityModel(VIEW, loaded({ apps: APPS }), en, 'en');
    const sam = model.apps.rows[1];
    expect(sam.unknown).toBe(en.activity.appsUnknown);
    expect(sam.used).toBeNull();
    expect(sam.allowed).toBeNull();
    expect(JSON.stringify(sam)).not.toMatch(/0 min/);
  });

  it('says when no app was used, and when the list was cut', () => {
    const empty = { used: { minutes: 0, apps: [] }, always_allowed: { minutes: 0, apps: [] } };
    const row = activityModel(
      VIEW,
      loaded({ apps: { children: [{ child: 'alex', apps: { ...empty, truncated: true } }] } }),
      de,
      'de',
    ).apps.rows[0];
    expect(row.unknown).toBe(de.activity.appsNone);
    expect(row.note).toBe(de.activity.appsTruncated);
  });

  it('follows the filter, and a failed load does not hide the bookings', () => {
    const one = activityModel(VIEW, loaded({ apps: APPS, filter: 'sam' }), en, 'en');
    expect(one.apps.rows.map((r) => r.id)).toEqual(['sam']);
    const failed = activityModel(VIEW, loaded({ apps: null }), en, 'en');
    expect(failed.apps.error).toEqual({ what: en.activity.appsFailed, why: en.errors.other, retry: 'Try again' });
    // The tablet booking, and the daily Nuces for each of the two children.
    expect(failed.rows.length).toBe(3);
    expect(activityModel(VIEW, loaded(), en, 'en').apps).toBeNull();
  });

  it('has the same texts in both languages', () => {
    expect(Object.keys(de.activity).sort()).toEqual(Object.keys(en.activity).sort());
  });
});

describe('activity: the week begins as the user has it', () => {
  it('takes a day named in the settings of Home Assistant', () => {
    expect(firstDayOf({ locale: { first_weekday: 'sunday' } }, 'de')).toBe(7);
    expect(firstDayOf({ locale: { first_weekday: 'monday' } }, 'en-US')).toBe(1);
    expect(firstDayOf({ locale: { first_weekday: 'saturday' } }, 'en')).toBe(6);
  });

  it('otherwise follows the language', () => {
    expect(firstDayOf({ locale: { first_weekday: 'language' } }, 'de')).toBe(1);
    expect(firstDayOf({}, 'en-US')).toBe(7);
  });

  it('falls back to Monday for a tag nobody knows', () => {
    expect(firstDayOf(undefined, '!!')).toBe(1);
  });

  it('asks the server for that day', () => {
    expect(weekMessage(7)).toEqual({ type: 'lares/week', first_day: 7 });
  });
});

describe('activity: the list', () => {
  it('shows the daily Nuces of a day as a row per child, each with its letter', () => {
    const rows = bookingRows(daily, CHILDREN, VIEW.nux, en, 'en');
    expect(rows.map((r) => r.use)).toEqual(['Daily Nuces', 'Daily Nuces']);
    expect(rows.map((r) => [r.letter, r.name, r.color])).toEqual([
      ['A', 'Alex', childColor(0)],
      ['S', 'Sam', childColor(1)],
    ]);
    // +2 at the right, and the word for screen readers.
    expect(rows.map((r) => r.amount)).toEqual(['+2', '+2']);
    expect(rows.map((r) => r.amountLabel)).toEqual(['+2 Nuces', '+2 Nuces']);
    expect(rows.map((r) => r.by)).toEqual(['', '']);
  });

  it('says what a use was worth, when, and who did it', () => {
    const [row] = bookingRows(tablet, CHILDREN, VIEW.nux, en, { language: 'en', time_format: '24' });
    expect(row.use).toBe('Tablet, 10 min');
    expect(row.amount).toBe('−2');
    expect(row.amountLabel).toBe('−2 Nuces');
    expect(row.by).toBe('Kim');
    expect(row.small).toBe(`${formatClock(tablet.time, { language: 'en', time_format: '24' })} · Kim`);
    const [money] = bookingRows(
      { ...tablet, kind: 'pocket_money', value: 0.25 },
      CHILDREN,
      VIEW.nux,
      de,
      'de',
    );
    expect(money.use).toMatch(/^Sackgeld, 0,50/);
    // Every kind in the words of the issue.
    const kinds = ['given', 'taken', 'daily'].map((kind) => useText({ ...tablet, kind }, VIEW.nux, en, 'en'));
    expect(kinds).toEqual(['Given', 'Taken away', 'Daily Nuces']);
    expect(useText({ ...tablet, lines: [{ child: 'alex', amount: -6 }] }, VIEW.nux, en, 'en')).toBe('Tablet, 30 min');
    const chf = useText({ ...tablet, kind: 'pocket_money', value: 0.25, lines: [{ child: 'alex', amount: -4 }] }, { currency: 'CHF' }, en, 'en');
    expect(chf).toMatch(/^Pocket money, CHF\s1\.00$/);
  });

  it('shows a parent who no longer exists as former user, in both languages', () => {
    expect(byText({ former: true }, en)).toBe('former user');
    expect(byText({ former: true }, de)).toBe('früherer Benutzer');
  });

  it('names no parent when the server sent none', () => {
    expect(byText({}, en)).toBe('a parent');
    expect(byText(null, en)).toBe('');
  });

  it('keeps the order the server sent: newest first', () => {
    const model = activityModel(VIEW, loaded(), en, 'en');
    expect(model.rows.map((r) => r.id)).toEqual(['b1|alex', 'daily:2027-01-05|alex', 'daily:2027-01-05|sam']);
  });

  it('asks for the first 20, then for older ones', () => {
    expect(BOOKINGS_PAGE).toBe(20);
  });

  it('offers older bookings only when there are more', () => {
    expect(activityModel(VIEW, loaded(), en, 'en').more).toBeNull();
    expect(activityModel(VIEW, loaded({ more: true }), en, 'en').more).toBe('Show older bookings');
  });

  it('says so when there is nothing yet', () => {
    const model = activityModel(VIEW, loaded({ bookings: [] }), en, 'en');
    // Empty: one sentence and one button that leads on.
    expect(model.empty).toEqual({ text: 'No bookings yet.', action: { text: 'Go to Today', tab: 'today' } });
  });

  it('asks for a page, of one child when filtered, after a cursor', () => {
    expect(bookingsMessage('', 50, null)).toEqual({ type: 'lares/bookings', limit: 50 });
    expect(bookingsMessage('sam', 50, 'c')).toEqual({
      type: 'lares/bookings',
      limit: 50,
      child: 'sam',
      before: 'c',
    });
  });
});

describe('activity: the filter', () => {
  it('lists every child the server sent, after All', () => {
    const { filter } = activityModel(VIEW, loaded(), en, 'en');
    expect(filter.options.map((o) => o.text)).toEqual(['All', 'Alex', 'Sam']);
    expect(activityModel(VIEW, loaded(), de, 'de').filter.options[0].text).toBe('Alle');
  });

  it('is left out for a child, who has nobody to choose', () => {
    const view = { ...VIEW, parent: false, children: [CHILDREN[1]] };
    expect(activityModel(view, loaded(), en, 'en').filter).toBeNull();
  });

  it('falls back to all children when the chosen one is gone', () => {
    const { filter } = activityModel(VIEW, loaded({ filter: 'mia' }), en, 'en');
    expect(filter.value).toBe('');
  });
});

describe('activity: the week', () => {
  it('shows per child the Nuces spent, a bar against what came in, and a small line', () => {
    const model = activityModel(VIEW, loaded(), en, 'en');
    expect(model.week.map((w) => [w.letter, w.name])).toEqual([['A', 'Alex'], ['S', 'Sam']]);
    const [alex, sam] = model.week;
    // Spent is the tablet and the pocket money: 2 + 1 of 5.
    expect(alex.value).toBe('3 Nuces');
    expect(alex.valueLabel).toBe('3 Nuces spent');
    expect(alex.share).toBe(0.6);
    expect(alex.color).toBe(childColor(0));
    expect(alex.detail).toBe('Received 5 Nuces · Tablet 2 Nuces · Pocket money 1 Nux');
    expect(sam.value).toBe('0 Nuces');
    expect(sam.share).toBe(0);
    expect(sam.detail).toBe('Received 1 Nux · Nothing spent yet');
  });

  it('has the days as a small line below the title, the year only when it is not this one (#62)', () => {
    const now = new Date(2027, 0, 6, 9, 0);
    const model = activityModel(VIEW, loaded(), en, 'en', now);
    expect(model.weekTitle).toBe('This week');
    expect(model.weekDays).toBe('Jan 4 to Jan 10');
    expect(activityModel(VIEW, loaded(), de, 'de', now).weekDays).toBe('4. Jan. bis 10. Jan.');
    // A week across the new year: the year of the other day is written.
    expect(formatDay('2026-12-28', 'en', now)).toBe('Dec 28, 2026');
    expect(formatDay('2027-01-03', 'en', now)).toBe('Jan 3');
    expect(formatDay('2027-01-03', 'en', new Date(2028, 0, 1))).toBe('Jan 3, 2027');
    for (const tx of Object.values(TEXTS)) {
      expect(tx.activity.weekTitle).toBeTruthy();
      expect(tx.activity.weekDays).toMatch(/\{from\}.*\{to\}/);
      expect(tx.activity).not.toHaveProperty('week');
    }
  });

  it('says what was taken away, and fills the bar when more went than came', () => {
    const row = weekRow({ child: 'alex', received: 0, taken: 1, spent: 2, paid_out: 0 }, CHILDREN, de);
    expect(row.value).toBe('2 Nuces');
    expect(row.valueLabel).toBe('2 Nuces eingesetzt');
    expect(row.share).toBe(1);
    expect(row.detail).toBe('Erhalten 0 Nuces · Tablet 2 Nuces · Sackgeld 0 Nuces · Weggenommen 1 Nux');
    expect(weekRow({ child: 'alex', received: 2, taken: 0, spent: 5, paid_out: 0 }, CHILDREN, en).share).toBe(1);
  });
});

describe('activity: the bookings by day', () => {
  const at = (iso, id = iso) => ({ ...tablet, id, time: iso });

  it('names today and yesterday, and the date before', () => {
    const now = new Date(2027, 0, 5, 9, 0);
    const days = bookingDays(
      [
        at(new Date(2027, 0, 5, 8, 0).toISOString()),
        at(new Date(2027, 0, 5, 0, 5).toISOString()),
        at(new Date(2027, 0, 4, 23, 55).toISOString()),
        at(new Date(2027, 0, 2, 12, 0).toISOString()),
        at(new Date(2026, 11, 30, 12, 0).toISOString()),
      ],
      CHILDREN,
      VIEW.nux,
      en,
      'en',
      now,
    );
    expect(days.map((d) => [d.title, d.rows.length])).toEqual([
      ['Today', 2],
      ['Yesterday', 1],
      ['Saturday, January 2', 1],
      ['Wednesday, December 30, 2026', 1],
    ]);
    const german = bookingDays([at(new Date(2027, 0, 4, 20).toISOString())], CHILDREN, VIEW.nux, de, 'de', now);
    expect(german[0].title).toBe('Gestern');
    expect(dayTitle('2027-01-02', now, de, 'de')).toBe('Samstag, 2. Januar');
  });

  it('splits at midnight, not 24 hours back', () => {
    // Two minutes apart, on two days; twenty hours apart, on the same day.
    const now = new Date(2027, 0, 5, 20, 0);
    expect(dayKey(new Date(2027, 0, 4, 23, 59))).toBe('2027-01-04');
    expect(dayKey(new Date(2027, 0, 5, 0, 1))).toBe('2027-01-05');
    expect(dayTitle(dayKey(new Date(2027, 0, 4, 23, 59)), now, en, 'en')).toBe('Yesterday');
    expect(dayTitle(dayKey(new Date(2027, 0, 5, 0, 1)), now, en, 'en')).toBe('Today');
    // Yesterday across the end of a month and of a year.
    expect(dayTitle('2026-12-31', new Date(2027, 0, 1, 0, 30), en, 'en')).toBe('Yesterday');
    expect(dayTitle('2027-02-28', new Date(2027, 2, 1, 7, 0), en, 'en')).toBe('Yesterday');
  });

  describe('with a change of the clock', () => {
    // Zurich: summer time from 28 March 2027 (23 hours), winter time from 31
    // October 2027 (25 hours).
    let zone;
    beforeAll(() => {
      zone = process.env.TZ;
      process.env.TZ = 'Europe/Zurich';
    });
    afterAll(() => {
      if (zone === undefined) delete process.env.TZ;
      else process.env.TZ = zone;
    });

    it('runs where the clock changes', () => {
      expect(new Date('2027-01-05T12:00:00Z').getTimezoneOffset()).toBe(-60);
      expect(new Date('2027-07-05T12:00:00Z').getTimezoneOffset()).toBe(-120);
    });

    it('keeps a day of 23 hours as one day', () => {
      // 00:30 and 23:30 on 28 March: 22 hours apart, one day.
      const now = new Date('2027-03-28T23:30:00+02:00');
      expect(dayKey('2027-03-28T00:30:00+01:00')).toBe('2027-03-28');
      expect(dayTitle(dayKey('2027-03-28T00:30:00+01:00'), now, en, 'en')).toBe('Today');
      // 23:50 the evening before: less than 24 hours ago, yet yesterday.
      expect(dayTitle(dayKey('2027-03-27T23:50:00+01:00'), now, en, 'en')).toBe('Yesterday');
    });

    it('keeps a day of 25 hours as one day', () => {
      // 00:10 and 23:50 on 31 October: 24 hours 40 apart, still today.
      const now = new Date('2027-10-31T23:50:00+01:00');
      expect(dayTitle(dayKey('2027-10-31T00:10:00+02:00'), now, en, 'en')).toBe('Today');
      expect(dayTitle(dayKey('2027-10-30T23:50:00+02:00'), now, en, 'en')).toBe('Yesterday');
      // The hour that comes twice is on the same day.
      expect(dayKey('2027-10-31T02:30:00+02:00')).toBe(dayKey('2027-10-31T02:30:00+01:00'));
      const days = bookingDays(
        [at('2027-10-31T23:00:00+01:00', 'c'), at('2027-10-31T02:30:00+01:00', 'b'), at('2027-10-31T02:30:00+02:00', 'a')],
        CHILDREN,
        VIEW.nux,
        en,
        'en',
        now,
      );
      expect(days.map((d) => [d.title, d.rows.length])).toEqual([['Today', 3]]);
    });
  });
});

describe('activity: no data', () => {
  it('knows loading, not loaded, no children and failure', () => {
    expect(activityModel(undefined, INITIAL_STATE, en, 'en')).toEqual({ loading: true });
    expect(activityModel(null, INITIAL_STATE, en, 'en').empty.text).toBe('Lares is not set up.');
    expect(activityModel({ children: [] }, INITIAL_STATE, en, 'en').empty.text).toMatch(/No children/);
    expect(activityModel(VIEW, INITIAL_STATE, en, 'en').loading).toBe(true);
    // What does not work, why, and Try again.
    const failed = activityModel(VIEW, { ...INITIAL_STATE, failed: 'connection_lost' }, de, 'de');
    expect(failed.error).toEqual({
      what: 'Die Buchungen konnten nicht geladen werden.',
      why: de.errors.connection_lost,
      retry: 'Nochmals versuchen',
    });
    expect(failed.filter.options.length).toBe(3);
  });

  it('has nothing to edit or delete', () => {
    const model = activityModel(VIEW, loaded(), en, 'en');
    expect(JSON.stringify(model)).not.toMatch(/edit|delete|remove/i);
  });
});

describe('activity: the formats of the user', () => {
  // 17:30 where the test runs, so the hour does not depend on the time zone.
  const evening = new Date(2027, 0, 5, 17, 30).toISOString();

  it('writes times as set in Home Assistant, as Today does', () => {
    expect(formatDateTime(evening, { language: 'en-US', time_format: '24' })).toContain('17:30');
    expect(formatDateTime(evening, { language: 'de', time_format: '12' })).toMatch(/05:30\s?(PM|nachm\.)/);
    expect(formatDateTime(evening, 'de')).toContain('17:30');
    const [row] = bookingRows({ ...tablet, time: evening }, CHILDREN, VIEW.nux, en, { language: 'en-US', time_format: '24' });
    expect(row.time).toBe('17:30');
    expect(row.full).toContain('17:30');
  });

  it('writes money as set in Home Assistant, as Today does', () => {
    const paid = { ...tablet, kind: 'pocket_money', value: 0.25, lines: [{ child: 'alex', amount: -3 }] };
    expect(useText(paid, VIEW.nux, en, { language: 'en', number_format: 'decimal_comma' })).toMatch(
      /^Pocket money, 0,75\s€$/,
    );
    const model = activityModel(VIEW, loaded({ bookings: [paid] }), de, { language: 'de', number_format: 'comma_decimal' });
    expect(model.rows[0].use).toBe('Sackgeld, €0.75');
  });
});

describe('activity: the view in a page', () => {
  let calls;
  let answers;

  beforeEach(() => {
    globalThis.document = fakeDocument();
    calls = [];
    answers = [];
  });
  afterEach(() => {
    delete globalThis.document;
  });

  const mount = (memory = {}) => {
    const container = new FakeElement('div');
    const view = new ActivityView(
      container,
      (msg) => {
        calls.push(msg);
        return new Promise((resolve, reject) => answers.push({ msg, resolve, reject }));
      },
      { memory, icon: '/icon.svg', navigate: () => {} },
    );
    view.update(VIEW, en, 'en', true, 1);
    return view;
  };
  const answer = (type) => answers.find((a) => a.msg.type === type);
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const shown = (view) => [...view.root.visible()];
  const chips = (view) => shown(view).filter((el) => el.className === 'chip');
  const load = async (view, apps = APPS) => {
    answer('lares/bookings').resolve({ bookings: [tablet, daily], more: false, cursor: null });
    answer('lares/week').resolve(week);
    answer('lares/apps').resolve(apps);
    await settle();
  };
  const order = (view) => view.root.children.filter((el) => !el.hidden).map((el) => el.className);

  it('falls back to all children when the chosen child is removed, in state and memory', async () => {
    const memory = { activity: { filter: 'sam' } };
    const view = mount(memory);
    expect(calls.find((c) => c.type === 'lares/bookings').child).toBe('sam');
    await load(view);
    calls.length = 0;
    answers.length = 0;
    view.update({ ...VIEW, children: [CHILDREN[0]] }, en, 'en', true, 1);
    expect(view._state.filter).toBe('');
    expect(memory.activity.filter).toBe('');
    const [bookings] = calls.filter((c) => c.type === 'lares/bookings');
    expect(bookings).toBeDefined();
    expect(bookings.child).toBeUndefined();
  });

  it('puts the chips over the full width, the bookings in two thirds and the week in one', async () => {
    const view = mount();
    await load(view);
    const side = view.root.children.find((el) => el.className === 'side');
    expect(side.children.map((el) => el.className)).toEqual(['box week', 'box apps']);
    expect(STYLE).toMatch(/\.activity\s*{\s*grid-template-columns:\s*minmax\(0, 2fr\) minmax\(0, 1fr\);\s*grid-auto-flow:\s*row dense;/);
    expect(STYLE).toMatch(/\.activity > :not\(\.bookings\):not\(\.side\)\s*{\s*grid-column:\s*1 \/ -1;/);
    // The bookings at the left, though the week comes first in the page.
    expect(STYLE).toMatch(/\.activity > \.bookings\s*{\s*grid-column:\s*1;/);
    expect(STYLE).toMatch(/\.activity > \.side\s*{\s*grid-column:\s*2;/);
    expect(STYLE).toMatch(/\.narrow \.activity\s*{\s*grid-template-columns:\s*minmax\(0, 1fr\);/);
  });

  it('has one column with the week first below about 760 px of page, not of the window (#62)', async () => {
    // Seen with the sidebar open, a page of about 640 px: the names stood
    // letter by letter in a column 5 to 14 px wide.
    const view = mount();
    await load(view);
    // The week always comes first, in the order that is read too.
    expect(order(view)).toEqual(['chips', 'side', 'box bookings']);
    // The width of the page, a container of design.js, decides.
    expect(DESIGN).toMatch(/\.frame \{[^}]*container: page \/ inline-size;/);
    const query = STYLE.match(/@container page \(max-width: (\d+)px\)\s*{([\s\S]*?)\n}/);
    expect(Number(query[1])).toBe(759);
    expect(query[2]).toMatch(/\.activity\s*{\s*grid-template-columns:\s*minmax\(0, 1fr\);/);
    expect(query[2]).toMatch(/\.activity > \.bookings,\s*\.activity > \.side\s*{\s*grid-column:\s*1 \/ -1;/);
    expect(STYLE).not.toMatch(/@media[^{]*width/);
  });

  it('groups the bookings by day, each row with the letter of the child', async () => {
    const view = mount();
    await load(view);
    const days = shown(view).filter((el) => el.className === 'day');
    // Both on 5 January 2027, long before today.
    expect(days.length).toBe(1);
    // The day is the title of the box; there is no Bookings above it.
    expect(days[0].children[0].className).toBe('day-title');
    expect(days[0].children[0].tagName).toBe('H2');
    const box = shown(view).find((el) => el.className === 'box bookings');
    expect(box.children.some((el) => el.tagName === 'H2')).toBe(false);
    expect(box.getAttribute('aria-label')).toBe('Bookings');
    expect(days[0].children[0].textContent).toBe(dayTitle(dayKey(tablet.time), new Date(), en, 'en'));
    const rows = days[0].children.filter((el) => el.className === 'row booking');
    expect(rows.length).toBe(3);
    const [mark, text, amount] = rows[0].children;
    expect(mark.className).toBe('person');
    expect(mark.textContent).toBe('A');
    expect(mark.style['--person']).toBe(childColor(0));
    // The letter is the only place of the name: screen readers get the name.
    expect(mark.getAttribute('role')).toBe('img');
    expect(mark.getAttribute('aria-label')).toBe('Alex');
    expect(text.children[0].textContent).toBe('Tablet, 10 min');
    expect(text.children[1].textContent).toMatch(/ · Kim$/);
    // −2 is seen, −2 Nuces is read.
    const [seen, said] = amount.children;
    expect(seen.textContent).toBe('−2');
    expect(seen.getAttribute('aria-hidden')).toBe('true');
    expect(said.className).toBe('sr');
    expect(said.textContent).toBe('−2 Nuces');
    expect(STYLE).toMatch(/\.sr\s*{\s*position:\s*absolute;\s*width:\s*1px;\s*height:\s*1px;\s*overflow:\s*hidden;/);
    expect(rows.map((row) => row.children[0].textContent)).toEqual(['A', 'A', 'S']);
  });

  it('offers older bookings after the first 20', async () => {
    const view = mount();
    expect(calls[0]).toEqual({ type: 'lares/bookings', limit: 20 });
    answer('lares/bookings').resolve({ bookings: [tablet], more: true, cursor: 'c' });
    answer('lares/week').resolve(week);
    answer('lares/apps').resolve(APPS);
    await settle();
    const more = shown(view).find((el) => el.tagName === 'BUTTON' && el.textContent === 'Show older bookings');
    more.click();
    expect(calls.at(-1)).toEqual({ type: 'lares/bookings', limit: 20, before: 'c' });
  });

  it('draws the week as a row per child: letter, name, a bar in its colour and the Nuces spent', async () => {
    const view = mount();
    await load(view);
    const box = shown(view).find((el) => el.className === 'box week');
    const [title, days, list] = box.children;
    expect(title.textContent).toBe('This week');
    expect(days.className).toBe('small week-days');
    expect(days.textContent).toBe(activityModel(VIEW, loaded(), en, 'en').weekDays);
    const group = list.children[0];
    const [mark, name, bar, value, detail] = group.children;
    expect(group.className).toBe('week-child');
    expect(mark.className).toBe('person');
    expect(mark.textContent).toBe('A');
    expect(name.textContent).toBe('Alex');
    expect(bar.className).toBe('bar');
    expect(bar.getAttribute('aria-hidden')).toBe('true');
    expect(bar.style['--bar']).toBe(childColor(0));
    expect(bar.children[0].style.width).toBe('60%');
    // Never the bar alone: its numbers stand beside and below it.
    expect(value.children.map((el) => el.textContent)).toEqual(['3 Nuces', '3 Nuces spent']);
    expect(detail.textContent).toBe('Received 5 Nuces · Tablet 2 Nuces · Pocket money 1 Nux');
    expect(STYLE).toMatch(/\.week-child > \.small\s*{\s*grid-column:\s*2 \/ -1;/);
  });

  it('gives the bar of the week a line of its own, below the name and the Nuces (#62)', () => {
    // Name at the left, Nuces at the right, nothing between them that takes
    // the width of the name.
    expect(STYLE).toMatch(/\.week-child\s*{[^}]*grid-template-columns:\s*auto minmax\(0, 1fr\) auto;/);
    expect(STYLE).toMatch(/\.week-child > \.bar\s*{\s*grid-row:\s*2;\s*grid-column:\s*2 \/ -1;/);
    expect(STYLE).not.toMatch(/\.week-child\s*{[^}]*minmax\(40px/);
  });

  it('shows the five most used apps with a bar, the others after Show all, the allowed ones closed', async () => {
    const view = mount();
    await load(view, MANY);
    const apps = () => shown(view).find((el) => el.className === 'box apps');
    const measures = () => [...apps().visible()].filter((el) => el.className === 'measure');
    expect(measures().length).toBe(5);
    // Every bar has its minutes in words beside it.
    for (const measure of measures()) {
      expect(measure.children[0].children[1].textContent).toMatch(/min$/);
      expect(measure.children[1].getAttribute('aria-hidden')).toBe('true');
    }
    expect(measures()[0].children[1].children[0].style.width).toBe('100%');
    const all = [...apps().visible()].find((el) => el.tagName === 'BUTTON');
    expect(all.textContent).toBe('Show all (2)');
    expect(all.getAttribute('aria-expanded')).toBe('false');
    all.click();
    expect(measures().length).toBe(7);
    const fewer = [...apps().visible()].find((el) => el.tagName === 'BUTTON');
    expect(fewer.textContent).toBe('Show fewer');
    expect(fewer.getAttribute('aria-expanded')).toBe('true');
    expect(globalThis.document.activeElement).toBe(fewer);
    // Always allowed: closed, with the sum in the line that opens it.
    const details = [...apps().visible()].find((el) => el.tagName === 'DETAILS');
    expect(details.open).toBeUndefined();
    const summary = details.children[0];
    expect(summary.tagName).toBe('SUMMARY');
    // An arrow shows that it opens, and turns when it is open.
    const [arrow, words] = summary.children;
    expect(arrow.children[0].getAttribute('d')).toBe(SYMBOLS['chevron-right']);
    expect(arrow.getAttribute('aria-hidden')).toBe('true');
    expect(words.textContent).toBe('Always allowed apps, together 10 min');
    expect(STYLE).toMatch(/\.allowed\[open\] summary \.symbol\s*{\s*transform:\s*rotate\(90deg\);/);
  });

  it('filters with chips, the chosen one pressed', async () => {
    const view = mount();
    await load(view);
    expect(chips(view).map((el) => [el.textContent, el.getAttribute('aria-pressed')])).toEqual([
      ['All', 'true'],
      ['Alex', 'false'],
      ['Sam', 'false'],
    ]);
    chips(view)[2].click();
    expect(calls.at(-2)).toEqual({ type: 'lares/bookings', limit: 20, child: 'sam' });
    expect(chips(view)[2].getAttribute('aria-pressed')).toBe('true');
  });

  it('keeps the filter when the page is built again', async () => {
    const memory = {};
    const first = mount(memory);
    await load(first);
    chips(first)[1].click();
    calls = [];
    mount(memory);
    expect(calls[0]).toEqual({ type: 'lares/bookings', limit: 20, child: 'alex' });
  });

  it('says in the box what failed, why, and offers Try again', async () => {
    const view = mount();
    answer('lares/bookings').reject({ code: 3 });
    answer('lares/week').resolve(week);
    answer('lares/apps').resolve(APPS);
    await settle();
    const texts = shown(view).map((el) => el.textContent);
    expect(texts).toContain(en.activity.failed);
    expect(texts).toContain(en.errors.connection_lost);
    const retry = shown(view).find((el) => el.tagName === 'BUTTON' && el.textContent === 'Try again');
    answers = [];
    retry.click();
    expect(calls.at(-2)).toEqual({ type: 'lares/bookings', limit: 20 });
  });
});
