// The bookings of a child in the statistics, in Node: the latest five and the
// full list. The checks of the booking list of the former tab Activity
// (tests/activity.test.js) are here; the ones of its week, its apps of today
// and its filter went with them (see the pull request of #135).
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
  BOOKINGS_PAGE,
  BookingsPage,
  INITIAL_LIST,
  LATEST,
  bookingDays,
  bookingRows,
  bookingsMessage,
  bookingsPageModel,
  byText,
  dayKey,
  dayTitle,
  latestModel,
  useText,
} from '../custom_components/lares/frontend/statistics-bookings.js';
import { childColor, formatClock, formatDateTime } from '../custom_components/lares/frontend/page-today.js';
import { STYLE } from '../custom_components/lares/frontend/style.js';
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

const loaded = (over = {}) => ({ ...INITIAL_LIST, bookings: [tablet, daily], ...over });

describe('bookings: the rows', () => {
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
    const lang = { language: 'en', time_format: '24' };
    const [row] = bookingRows(tablet, CHILDREN, VIEW.nux, en, lang);
    expect(row.use).toBe('Tablet, 10 min');
    expect(row.amount).toBe('−2');
    expect(row.amountLabel).toBe('−2 Nuces');
    expect(row.by).toBe('Kim');
    expect(row.small).toBe(`${formatClock(tablet.time, lang)} · Kim`);
    // Not grouped by day: today and yesterday in words, else the date.
    const clock = formatClock(tablet.time, lang);
    const when = (day, texts = en, locale = lang) => bookingRows(tablet, CHILDREN, VIEW.nux, texts, locale, new Date(2027, 0, day, 23))[0].when;
    expect(when(5)).toBe(`today ${clock} · Kim`);
    expect(when(6)).toBe(`yesterday ${clock} · Kim`);
    expect(when(7)).toBe(`Jan 5, ${clock} · Kim`);
    expect(when(5, de, 'de')).toMatch(/^heute .* · Kim$/);
    expect(when(6, de, 'de')).toMatch(/^gestern .* · Kim$/);
    expect(row.full).toBe(formatDateTime(tablet.time, lang));
    const [money] = bookingRows({ ...tablet, kind: 'pocket_money', value: 0.25 }, CHILDREN, VIEW.nux, de, 'de');
    expect(money.use).toMatch(/^Sackgeld, 0,50/);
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

  it('has the same texts in both languages', () => {
    const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v, `${p}${k}.`) : [`${p}${k}`]));
    expect(keys(de.bookings).sort()).toEqual(keys(en.bookings).sort());
    expect(JSON.stringify(de.bookings)).not.toMatch(/ß/);
    for (const tx of Object.values(TEXTS)) expect(tx).not.toHaveProperty('activity');
  });
});

describe('bookings: the commands', () => {
  it('asks for the first 20 of a child, then for older ones after a cursor', () => {
    expect(BOOKINGS_PAGE).toBe(20);
    expect(bookingsMessage({ child: 'sam', limit: 20 })).toEqual({ type: 'lares/bookings', limit: 20, child: 'sam' });
    expect(bookingsMessage({ child: 'sam', limit: 50, before: 'c' })).toEqual({
      type: 'lares/bookings',
      limit: 50,
      child: 'sam',
      before: 'c',
    });
  });

  it('asks for the latest five up to the end of the period', () => {
    expect(LATEST).toBe(5);
    expect(bookingsMessage({ child: 'alex', until: '2027-01-10', limit: LATEST })).toEqual({
      type: 'lares/bookings',
      limit: 5,
      child: 'alex',
      until: '2027-01-10',
    });
  });
});

describe('bookings: the latest five', () => {
  it('has at most five rows, each with date, time and who', () => {
    const many = Array.from({ length: 7 }, (_, i) => ({ ...tablet, id: `b${i}` }));
    const model = latestModel(many, 'alex', VIEW, en, 'en');
    expect(model.title).toBe('Latest bookings');
    expect(model.rows).toHaveLength(5);
    expect(model.rows[0].when).toMatch(/ · Kim$/);
    expect(model.all).toEqual({ text: 'Show all', label: 'Show all bookings of Alex' });
    expect(latestModel(many, 'alex', VIEW, de, 'de').all).toEqual({ text: 'Alle anzeigen', label: 'Alle Buchungen von Alex anzeigen' });
  });

  it('says so when there is none, for now and for a past period, without Show all', () => {
    expect(latestModel([], 'alex', VIEW, en, 'en')).toMatchObject({ empty: 'No bookings yet.', all: null, rows: [] });
    expect(latestModel([], 'alex', VIEW, en, 'en', { offset: -1 }).empty).toBe('No bookings up to then.');
  });

  it('knows loading and failure', () => {
    expect(latestModel(undefined, 'alex', VIEW, en, 'en').loading).toBe(true);
    expect(latestModel(null, 'alex', VIEW, de, 'de', { code: 'connection_lost' }).error).toEqual({
      what: 'Die Buchungen konnten nicht geladen werden.',
      why: de.errors.connection_lost,
      retry: 'Nochmals versuchen',
    });
  });

  it('has nothing to edit or delete', () => {
    expect(JSON.stringify(latestModel([tablet, daily], 'alex', VIEW, en, 'en'))).not.toMatch(/edit|delete|remove/i);
  });
});

describe('bookings: the full list', () => {
  it('keeps the order the server sent: newest first', () => {
    const model = bookingsPageModel(VIEW, 'alex', loaded(), en, 'en');
    expect(model.rows.map((r) => r.id)).toEqual(['b1|alex', 'daily:2027-01-05|alex', 'daily:2027-01-05|sam']);
    expect(model.title).toBe('Bookings of Alex');
    expect(bookingsPageModel(VIEW, 'sam', loaded(), de, 'de').title).toBe('Buchungen von Sam');
  });

  it('offers more only when there are more', () => {
    expect(bookingsPageModel(VIEW, 'alex', loaded(), en, 'en').more).toBeNull();
    expect(bookingsPageModel(VIEW, 'alex', loaded({ more: true }), en, 'en').more).toBe('Load more');
    expect(bookingsPageModel(VIEW, 'alex', loaded({ more: true }), de, 'de').more).toBe('Mehr laden');
  });

  it('says so when there is nothing yet', () => {
    const model = bookingsPageModel(VIEW, 'alex', loaded({ bookings: [] }), en, 'en');
    // Empty: one sentence and one button that leads on.
    expect(model.empty).toEqual({ text: 'No bookings yet.', action: { text: 'Go to Today', tab: 'today' } });
  });

  it('knows loading and failure', () => {
    expect(bookingsPageModel(VIEW, 'alex', INITIAL_LIST, en, 'en').loading).toBe(true);
    const failed = bookingsPageModel(VIEW, 'alex', { ...INITIAL_LIST, failed: 'connection_lost' }, de, 'de');
    expect(failed.error).toEqual({
      what: 'Die Buchungen konnten nicht geladen werden.',
      why: de.errors.connection_lost,
      retry: 'Nochmals versuchen',
    });
  });

  it('has nothing to edit or delete', () => {
    expect(JSON.stringify(bookingsPageModel(VIEW, 'alex', loaded(), en, 'en'))).not.toMatch(/edit|delete|remove/i);
  });

  it('writes times and money as set in Home Assistant, as Today does', () => {
    const evening = new Date(2027, 0, 5, 17, 30).toISOString();
    expect(formatDateTime(evening, { language: 'en-US', time_format: '24' })).toContain('17:30');
    expect(formatDateTime(evening, { language: 'de', time_format: '12' })).toMatch(/05:30\s?(PM|nachm\.)/);
    expect(formatDateTime(evening, 'de')).toContain('17:30');
    const [row] = bookingRows({ ...tablet, time: evening }, CHILDREN, VIEW.nux, en, { language: 'en-US', time_format: '24' });
    expect(row.time).toBe('17:30');
    expect(row.full).toContain('17:30');
    const paid = { ...tablet, kind: 'pocket_money', value: 0.25, lines: [{ child: 'alex', amount: -3 }] };
    expect(useText(paid, VIEW.nux, en, { language: 'en', number_format: 'decimal_comma' })).toMatch(/^Pocket money, 0,75\s€$/);
    const model = bookingsPageModel(VIEW, 'alex', loaded({ bookings: [paid] }), de, { language: 'de', number_format: 'comma_decimal' });
    expect(model.rows[0].use).toBe('Sackgeld, €0.75');
  });
});

describe('bookings: by day', () => {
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
    const now = new Date(2027, 0, 5, 20, 0);
    expect(dayKey(new Date(2027, 0, 4, 23, 59))).toBe('2027-01-04');
    expect(dayKey(new Date(2027, 0, 5, 0, 1))).toBe('2027-01-05');
    expect(dayTitle(dayKey(new Date(2027, 0, 4, 23, 59)), now, en, 'en')).toBe('Yesterday');
    expect(dayTitle(dayKey(new Date(2027, 0, 5, 0, 1)), now, en, 'en')).toBe('Today');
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
      const now = new Date('2027-03-28T23:30:00+02:00');
      expect(dayKey('2027-03-28T00:30:00+01:00')).toBe('2027-03-28');
      expect(dayTitle(dayKey('2027-03-28T00:30:00+01:00'), now, en, 'en')).toBe('Today');
      expect(dayTitle(dayKey('2027-03-27T23:50:00+01:00'), now, en, 'en')).toBe('Yesterday');
    });

    it('keeps a day of 25 hours as one day', () => {
      const now = new Date('2027-10-31T23:50:00+01:00');
      expect(dayTitle(dayKey('2027-10-31T00:10:00+02:00'), now, en, 'en')).toBe('Today');
      expect(dayTitle(dayKey('2027-10-30T23:50:00+02:00'), now, en, 'en')).toBe('Yesterday');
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

describe('bookings: the page in the DOM', () => {
  let calls;
  let answers;
  let led;

  beforeEach(() => {
    globalThis.document = fakeDocument();
    calls = [];
    answers = [];
    led = [];
  });
  afterEach(() => {
    delete globalThis.document;
  });

  const mount = (child = 'alex') => {
    const page = new BookingsPage(
      (msg) => {
        calls.push(msg);
        return new Promise((resolve, reject) => answers.push({ msg, resolve, reject }));
      },
      { icon: '/icon.svg', navigate: (a) => led.push(a) },
    );
    page.update({ view: VIEW, texts: en, locale: 'en', child, back: `/lares/statistics/${child}`, active: true });
    return page;
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const shown = (page) => [...page.el.visible()];

  it('groups the bookings by day, each row with the letter of the child', async () => {
    const page = mount();
    answers[0].resolve({ bookings: [tablet, daily], more: false, cursor: null });
    await settle();
    const days = shown(page).filter((el) => el.className === 'day');
    expect(days.length).toBe(1);
    // The day is the title of the box; there is no Bookings above it.
    expect(days[0].children[0].className).toBe('day-title');
    expect(days[0].children[0].tagName).toBe('H2');
    const box = shown(page).find((el) => el.className === 'box bookings');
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

  it('has the shared way back with the title', async () => {
    const page = mount();
    const way = page.el.children[0];
    expect(way.className).toBe('way-back');
    expect(way.children[1].textContent).toBe('Bookings of Alex');
    expect(way.children[0].getAttribute('aria-label')).toBe('Back to the statistics');
    way.children[0].click();
    expect(led).toEqual([{ path: '/lares/statistics/alex' }]);
  });

  it('asks for the first 20 of the child, and Load more for the next ones', async () => {
    const page = mount();
    expect(calls[0]).toEqual({ type: 'lares/bookings', limit: 20, child: 'alex' });
    answers[0].resolve({ bookings: [tablet], more: true, cursor: 'c' });
    await settle();
    const more = shown(page).find((el) => el.tagName === 'BUTTON' && el.textContent === 'Load more');
    more.click();
    expect(calls.at(-1)).toEqual({ type: 'lares/bookings', limit: 20, child: 'alex', before: 'c' });
    answers[1].resolve({ bookings: [daily], more: false, cursor: 'd' });
    await settle();
    expect(shown(page).filter((el) => el.className === 'row booking')).toHaveLength(3);
    expect(shown(page).some((el) => el.textContent === 'Load more')).toBe(false);
  });

  const many = (from, count) =>
    Array.from({ length: count }, (_, i) => ({ ...tablet, id: `b${from + i}`, time: new Date(Date.UTC(2027, 0, 5, 10) - (from + i) * 60000).toISOString() }));
  const moreOf = (page) => shown(page).find((el) => el.tagName === 'BUTTON' && el.textContent === 'Load more');
  const rowsOf = (page) => shown(page).filter((el) => el.className === 'row booking');

  it('moves the focus to the first new row when the last Load more goes', async () => {
    const page = mount();
    answers[0].resolve({ bookings: many(0, 20), more: true, cursor: 'c' });
    await settle();
    moreOf(page).focus();
    moreOf(page).click();
    answers[1].resolve({ bookings: many(20, 20), more: true, cursor: 'd' });
    await settle();
    // There is more: the button stays, and so does the focus.
    expect(globalThis.document.activeElement).toBe(moreOf(page));
    moreOf(page).click();
    answers[2].resolve({ bookings: many(40, 3), more: false, cursor: 'e' });
    await settle();
    expect(moreOf(page)).toBeUndefined();
    expect(rowsOf(page)).toHaveLength(43);
    expect(globalThis.document.activeElement).toBe(rowsOf(page)[40]);
  });

  it('moves the focus to the title after Try again', async () => {
    const page = mount();
    answers[0].reject({ code: 3 });
    await settle();
    const retry = shown(page).find((el) => el.tagName === 'BUTTON' && el.textContent === 'Try again');
    retry.focus();
    retry.click();
    expect(globalThis.document.activeElement).toBe(page._way.heading);
  });

  it('keeps more than 200 loaded bookings after an update, asked page by page', async () => {
    const page = mount();
    for (let i = 0; i < 12; i += 1) {
      answers[i].resolve({ bookings: many(i * 20, 20), more: true, cursor: `c${i}` });
      await settle();
      if (i < 11) moreOf(page).click();
    }
    expect(rowsOf(page)).toHaveLength(240);
    calls.length = 0;
    page.update({ view: { ...VIEW }, texts: en, locale: 'en', child: 'alex', back: '', active: true });
    expect(calls).toEqual([{ type: 'lares/bookings', limit: 200, child: 'alex' }]);
    answers[12].resolve({ bookings: many(0, 200), more: true, cursor: 'x' });
    await settle();
    expect(calls[1]).toEqual({ type: 'lares/bookings', limit: 40, child: 'alex', before: 'x' });
    // All stay until the last page is there.
    expect(rowsOf(page)).toHaveLength(240);
    answers[13].resolve({ bookings: many(200, 40), more: true, cursor: 'y' });
    await settle();
    expect(calls).toHaveLength(2);
    expect(rowsOf(page)).toHaveLength(240);
    expect(moreOf(page)).toBeTruthy();
  });

  it('says so when there is nothing yet', async () => {
    const page = mount();
    answers[0].resolve({ bookings: [], more: false, cursor: null });
    await settle();
    const texts = shown(page).map((el) => el.textContent);
    expect(texts).toContain('No bookings yet.');
    expect(texts).toContain('Go to Today');
    expect(shown(page).some((el) => el.className === 'day')).toBe(false);
  });

  it('says in the box what failed, why, and offers Try again', async () => {
    const page = mount();
    answers[0].reject({ code: 3 });
    await settle();
    const texts = shown(page).map((el) => el.textContent);
    expect(texts).toContain(en.bookings.failed);
    expect(texts).toContain(en.errors.connection_lost);
    const retry = shown(page).find((el) => el.tagName === 'BUTTON' && el.textContent === 'Try again');
    retry.click();
    expect(calls.at(-1)).toEqual({ type: 'lares/bookings', limit: 20, child: 'alex' });
  });

  it('asks nothing while it is not shown, and starts anew for another child', async () => {
    const page = new BookingsPage((msg) => calls.push(msg) && new Promise(() => {}), {});
    page.update({ view: VIEW, texts: en, locale: 'en', child: 'alex', back: '', active: false });
    expect(calls).toEqual([]);
    page.update({ view: VIEW, texts: en, locale: 'en', child: 'sam', back: '', active: true });
    expect(calls).toEqual([{ type: 'lares/bookings', limit: 20, child: 'sam' }]);
  });
});
