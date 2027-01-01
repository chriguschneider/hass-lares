// The tab Activity in Node: what is shown from what the server sent.
import { describe, expect, it } from 'vitest';
import {
  INITIAL_STATE,
  activityModel,
  bookingRow,
  bookingsMessage,
  byText,
  firstDayOf,
  formatDateTime,
  useText,
  weekMessage,
  weekRow,
} from '../custom_components/lares/frontend/page-activity.js';
import { TEXTS } from '../custom_components/lares/frontend/texts.js';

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

describe('activity: the apps of today', () => {
  it('shows the groups with the sum the server sent, most used first', () => {
    const model = activityModel(VIEW, loaded({ apps: APPS }), en, 'en');
    const [alex] = model.apps.rows;
    expect(alex.groups.map((g) => g.key)).toEqual(['used', 'always_allowed']);
    expect(alex.groups[0].sum).toBe('together 52 min');
    expect(alex.groups[0].apps.map((a) => a.name)).toEqual(['Video', 'Drawing']);
    expect(alex.groups[1].sum).toBe('together 10 min');
    expect(alex.note).toBeNull();
  });

  it('says so without values and never shows 0 minutes', () => {
    const model = activityModel(VIEW, loaded({ apps: APPS }), en, 'en');
    const sam = model.apps.rows[1];
    expect(sam.unknown).toBe(en.activity.appsUnknown);
    expect(sam.groups).toEqual([]);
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
    expect(failed.apps.message).toBe(en.activity.appsFailed);
    expect(failed.rows.length).toBe(2);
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
  it('shows the daily Nuces of a day as one line for all children', () => {
    const row = bookingRow(daily, CHILDREN, VIEW.nux, en, 'en');
    expect(row.use).toBe('Daily Nuces');
    expect(row.lines.map((l) => l.name)).toEqual(['Alex', 'Sam']);
    expect(row.lines.map((l) => l.amount)).toEqual(['+2 Nuces', '+2 Nuces']);
    expect(row.by).toBe('');
  });

  it('says what a use was worth, and who did it', () => {
    const row = bookingRow(tablet, CHILDREN, VIEW.nux, en, 'en');
    expect(row.use).toBe('Tablet, 10 min');
    expect(row.lines[0].amount).toBe('−2 Nuces');
    expect(row.by).toBe('Kim');
    const money = bookingRow(
      { ...tablet, kind: 'pocket_money', value: 0.25 },
      CHILDREN,
      VIEW.nux,
      de,
      'de',
    );
    expect(money.use).toMatch(/^Taschengeld, 0,50/);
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
    expect(model.rows.map((r) => r.id)).toEqual(['b1', 'daily:2027-01-05']);
  });

  it('offers older bookings only when there are more', () => {
    expect(activityModel(VIEW, loaded(), en, 'en').more).toBeNull();
    expect(activityModel(VIEW, loaded({ more: true }), en, 'en').more).toBe('Show older bookings');
  });

  it('says so when there is nothing yet', () => {
    const model = activityModel(VIEW, loaded({ bookings: [] }), en, 'en');
    expect(model.empty).toBe('No bookings yet.');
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
  it('lists every child the server sent, and All children', () => {
    const { filter } = activityModel(VIEW, loaded(), en, 'en');
    expect(filter.options.map((o) => o.text)).toEqual(['All children', 'Alex', 'Sam']);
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
  it('shows the numbers the server summed, per child', () => {
    const model = activityModel(VIEW, loaded(), en, 'en');
    expect(model.week.map((w) => w.name)).toEqual(['Alex', 'Sam']);
    const alex = Object.fromEntries(model.week[0].facts.map((f) => [f.key, f.value]));
    expect(alex).toEqual({
      received: '5 Nuces',
      spent: '2 Nuces',
      paid_out: '1 Nux',
      taken: '0 Nuces',
    });
    expect(model.weekTitle).toContain('2027');
  });

  it('labels the numbers in both languages', () => {
    expect(weekRow(week.children[0], CHILDREN, de).facts.map((f) => f.label)).toEqual([
      'Erhalten',
      'Am Tablet eingesetzt',
      'Ausgezahlt',
      'Weggenommen',
    ]);
  });
});

describe('activity: no data', () => {
  it('knows loading, not loaded, no children and failure', () => {
    expect(activityModel(undefined, INITIAL_STATE, en, 'en').message).toBe('Loading…');
    expect(activityModel(null, INITIAL_STATE, en, 'en').message).toBe('Lares is not set up.');
    expect(activityModel({ children: [] }, INITIAL_STATE, en, 'en').message).toMatch(/No children/);
    expect(activityModel(VIEW, INITIAL_STATE, en, 'en').message).toBe('Loading…');
    expect(activityModel(VIEW, { ...INITIAL_STATE, failed: true }, de, 'de').message).toMatch(/nicht geladen/);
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
    const row = bookingRow({ ...tablet, time: evening }, CHILDREN, VIEW.nux, en, { language: 'en-US', time_format: '24' });
    expect(row.time).toContain('17:30');
  });

  it('writes money as set in Home Assistant, as Today does', () => {
    const paid = { ...tablet, kind: 'pocket_money', value: 0.25, lines: [{ child: 'alex', amount: -3 }] };
    expect(useText(paid, VIEW.nux, en, { language: 'en', number_format: 'decimal_comma' })).toMatch(
      /^Pocket money, 0,75\s€$/,
    );
    const model = activityModel(VIEW, loaded({ bookings: [paid] }), de, { language: 'de', number_format: 'comma_decimal' });
    expect(model.rows[0].use).toBe('Taschengeld, €0.75');
  });
});
