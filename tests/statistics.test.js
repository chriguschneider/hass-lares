// The statistics of one child, in Node with a fake DOM. Only invented names.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  StatisticsView,
  bigNumber,
  dayHours,
  devicesModel,
  heatLevel,
  heatMove,
  periodTitle,
  resolveStatisticsPath,
  sentence,
  statisticsAddress,
  statisticsMessage,
  statisticsModel,
} from '../custom_components/lares/frontend/page-statistics.js';
import { STYLE } from '../custom_components/lares/frontend/style.js';
import { TEXTS } from '../custom_components/lares/frontend/texts.js';
import { FakeElement, fakeDocument } from './fake-dom.js';

beforeEach(() => {
  globalThis.document = fakeDocument();
});

const EN = TEXTS.en;
const DE = TEXTS.de;
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const fire = (el, type, event = {}) => el.listeners[type].forEach((l) => l(event));
const all = (el) => [el, ...el.children.flatMap(all)];
const byClass = (el, name) => all(el).filter((n) => n.className.split(' ').includes(name));

const VIEW = {
  parent: true,
  children: [
    { id: 'alex', name: 'Alex', color: 0, picture: '/local/alex.png' },
    { id: 'sam', name: 'Sam', color: 1 },
  ],
};

const heat = (fn = () => 0) => Array.from({ length: 7 }, (_, d) => Array.from({ length: 24 }, (_, h) => fn(d, h)));

function answer(period = 'week', more = {}, entry = {}) {
  const week = ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08', '2027-01-09', '2027-01-10'];
  return {
    period,
    offset: 0,
    start: '2027-01-04',
    end: '2027-01-10',
    rolling: false,
    back: true,
    now: 3,
    columns: week,
    children: [
      {
        child: 'alex',
        minutes: [60, 80, 70, 90, null, null, null],
        always_allowed: [10, null, 20, 30, null, null, null],
        average: 70,
        before: 78,
        devices: [
          { name: 'Tablet', minutes: 200 },
          { name: 'Phone', minutes: 100 },
        ],
        heat: heat((d, h) => (d === 0 && h === 14 ? 20 : d === 1 ? null : 0)),
        nuces: { minutes_released: 45 },
        ...entry,
      },
    ],
    ...more,
  };
}

// What the address names: the page of Alex, or all children.
const ALEX = { child: 'alex', bookings: false };
const ALL = { child: null, bookings: false };

// ``callWS`` gets the statistics, ``bookings`` the commands lares/bookings.
function make(respond = () => Promise.resolve(answer()), options = {}) {
  const callWS = vi.fn(respond);
  const bookings = vi.fn(options.bookings ?? (() => Promise.resolve({ bookings: [], more: false, cursor: null })));
  const send = (msg) => (msg.type === 'lares/bookings' ? bookings(msg) : callWS(msg));
  const navigate = vi.fn();
  const memory = options.memory ?? {};
  const container = new FakeElement('div');
  const view = new StatisticsView(container, send, { memory, navigate });
  view.update(options.view ?? VIEW, EN, 'en', { prefix: '/lares', at: options.at ?? ALEX });
  return { view, callWS, bookings, navigate, memory, container };
}

describe('the command', () => {
  it('opens with this week of the first child', async () => {
    const { callWS } = make();
    await flush();
    expect(callWS).toHaveBeenCalledTimes(1);
    expect(callWS).toHaveBeenCalledWith({ type: 'lares/statistics', period: 'week', offset: 0, child: 'alex' });
  });

  it('asks once for each question, not for each update', async () => {
    const { view, callWS } = make();
    await flush();
    view.update({ ...VIEW }, EN, 'en', { at: ALEX });
    view.update({ ...VIEW }, DE, 'de', { at: ALEX });
    expect(callWS).toHaveBeenCalledTimes(1);
  });

  it.each(['day', 'week', 'month', 'year'])('asks for the period %s with offset 0', async (period) => {
    const { view, callWS } = make();
    await flush();
    if (period === 'week') return;
    view._line.radios[['day', 'week', 'month', 'year'].indexOf(period)].click();
    await flush();
    expect(callWS).toHaveBeenLastCalledWith({ type: 'lares/statistics', period, offset: 0, child: 'alex' });
  });

  it('pages back and forward and never past now', async () => {
    const { view, callWS } = make();
    await flush();
    view._line.earlier.click();
    await flush();
    expect(callWS).toHaveBeenLastCalledWith(expect.objectContaining({ period: 'week', offset: -1 }));
    view._line.later.click();
    await flush();
    expect(callWS).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 0 }));
    view._line.later.click();
    expect(view._state.offset).toBe(0);
    // A new period starts at now again.
    view._line.earlier.click();
    view._line.radios[2].click();
    expect(callWS).toHaveBeenLastCalledWith(expect.objectContaining({ period: 'month', offset: 0 }));
  });

  it('navigates with a chip, asks again when the address names another child, and keeps period and offset', async () => {
    const { view, callWS, navigate } = make();
    await flush();
    view._line.earlier.click();
    await flush();
    const chips = byClass(view._chips, 'chip');
    expect(chips.map((c) => c.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false']);
    chips[2].click();
    // The chip only leads to the address; the address decides the child.
    expect(navigate).toHaveBeenLastCalledWith({ path: '/lares/statistics/sam' });
    expect(view._state.child).toBe('alex');
    view.update(VIEW, EN, 'en', { prefix: '/lares', at: { child: 'sam', bookings: false } });
    await flush();
    expect(callWS).toHaveBeenLastCalledWith({ type: 'lares/statistics', period: 'week', offset: -1, child: 'sam' });
    expect(byClass(view._chips, 'chip').map((c) => c.getAttribute('aria-pressed'))).toEqual(['false', 'false', 'true']);
    // *All* is the address without a child, and asks for no child.
    chips[0].click();
    expect(navigate).toHaveBeenLastCalledWith({ path: '/lares/statistics' });
    view.update(VIEW, EN, 'en', { prefix: '/lares', at: ALL });
    await flush();
    expect(callWS).toHaveBeenLastCalledWith({ type: 'lares/statistics', period: 'week', offset: -1 });
  });

  it('leads an unknown child to the statistics without a child, in place of the address', async () => {
    const { view, callWS, navigate } = make(undefined, { at: { child: 'nobody', bookings: false } });
    await flush();
    expect(navigate).toHaveBeenCalledWith({ path: '/lares/statistics', replace: true });
    // Meanwhile all children.
    expect(callWS).toHaveBeenCalledWith({ type: 'lares/statistics', period: 'week', offset: 0 });
    expect(view._state.child).toBeNull();
  });

  it('shows a child only itself, also at the address of a sibling', async () => {
    const kid = { parent: false, children: [VIEW.children[1]] };
    const { callWS, navigate } = make(undefined, { view: kid, at: { child: 'alex', bookings: false } });
    await flush();
    expect(navigate).toHaveBeenCalledWith({ path: '/lares/statistics', replace: true });
    expect(callWS.mock.calls.every(([msg]) => msg.child === 'sam')).toBe(true);
  });

  it('does not lead anywhere while another tab shows', () => {
    const navigate = vi.fn();
    const view = new StatisticsView(new FakeElement('div'), vi.fn(() => new Promise(() => {})), { navigate });
    view.update(VIEW, EN, 'en', { prefix: '/lares', active: false, at: { child: 'nobody', bookings: false } });
    expect(navigate).not.toHaveBeenCalled();
  });

  it('drops a late answer to an older question', async () => {
    const pending = [];
    const { view } = make(() => new Promise((resolve) => pending.push(resolve)));
    view._line.radios[2].click();
    expect(pending).toHaveLength(2);
    pending[1](answer('month', { start: '2027-01-01', end: '2027-01-31', rolling: false }));
    await flush();
    pending[0](answer('week', { back: false }));
    await flush();
    expect(view._answer.period).toBe('month');
    expect(view._model.line.title).toBe('January 2027');
  });

  it('keeps only period and offset in MEMORY and opens the page again where it was', async () => {
    const memory = {};
    const { view } = make(undefined, { memory, at: { child: 'sam', bookings: false } });
    await flush();
    view._line.radios[3].click();
    await flush();
    view._line.earlier.click();
    expect(memory.statistics).toEqual({ period: 'year', offset: -1 });
    // The child comes from the address, not from the memory.
    const again = make(undefined, { memory });
    await flush();
    expect(again.callWS).toHaveBeenCalledWith({ type: 'lares/statistics', period: 'year', offset: -1, child: 'alex' });
  });

  it('does not ask without children, and a child has no chips', async () => {
    const none = make(undefined, { view: { parent: true, children: [] } });
    await flush();
    expect(none.callWS).not.toHaveBeenCalled();
    const kid = make(undefined, { view: { parent: false, children: [VIEW.children[1]] } });
    await flush();
    expect(kid.callWS).toHaveBeenCalledWith(expect.objectContaining({ child: 'sam' }));
    expect(kid.view._chips.hidden).toBe(true);
  });

  it('shows a failure with a way to try again', async () => {
    let fail = true;
    const { view, callWS } = make(() => (fail ? Promise.reject(new Error('x')) : Promise.resolve(answer())));
    await flush();
    expect(view._failed.hidden).toBe(false);
    fail = false;
    view._retry.click();
    await flush();
    expect(callWS).toHaveBeenCalledTimes(2);
    expect(view._failed.hidden).toBe(true);
    expect(view._grid.hidden).toBe(false);
  });

  it('builds the message from the state', () => {
    expect(statisticsMessage({ period: 'day', offset: 0, child: null })).toEqual({ type: 'lares/statistics', period: 'day', offset: 0 });
  });
});

describe('asking again', () => {
  const START = new Date(2027, 0, 7, 15, 0);
  const step = (ms) => vi.advanceTimersByTimeAsync(ms);
  beforeEach(() => vi.useFakeTimers({ now: START }));
  afterEach(() => vi.useRealTimers());

  it('asks the same again for another view of the family, at most once in 5 s', async () => {
    const { view, callWS } = make();
    await step(0);
    expect(callWS).toHaveBeenCalledTimes(1);
    for (let i = 0; i < 3; i += 1) view.update({ ...VIEW }, EN, 'en', { at: ALEX });
    await step(4999);
    expect(callWS).toHaveBeenCalledTimes(1);
    await step(1);
    expect(callWS).toHaveBeenCalledTimes(2);
    expect(callWS).toHaveBeenLastCalledWith({ type: 'lares/statistics', period: 'week', offset: 0, child: 'alex' });
    // Nothing new: nothing asked. Later: at once.
    await step(60000);
    expect(callWS).toHaveBeenCalledTimes(2);
    view.update({ ...VIEW }, EN, 'en', { at: ALEX });
    expect(callWS).toHaveBeenCalledTimes(3);
  });

  it('asks again on another day', async () => {
    const { view, callWS } = make();
    await step(0);
    view.update(VIEW, EN, 'en', { at: ALEX });
    expect(callWS).toHaveBeenCalledTimes(1);
    vi.setSystemTime(new Date(2027, 0, 8, 0, 1));
    view.update(VIEW, EN, 'en', { at: ALEX });
    expect(callWS).toHaveBeenCalledTimes(2);
  });

  it('keeps the old answer until the new one is there, and when there is none', async () => {
    const pending = [];
    const { view } = make(() => new Promise((resolve, reject) => pending.push({ resolve, reject })));
    pending[0].resolve(answer());
    await step(0);
    await step(5000);
    view.update({ ...VIEW }, EN, 'en', { at: ALEX });
    expect(pending).toHaveLength(2);
    expect(view._number.textContent).toBe('1 h 10');
    expect(view._grid.hidden).toBe(false);
    expect(view.root.getAttribute('aria-busy')).toBe('false');
    pending[1].reject(new Error('x'));
    await step(0);
    expect(view._failed.hidden).toBe(true);
    expect(view._number.textContent).toBe('1 h 10');
    await step(5000);
    view.update({ ...VIEW }, EN, 'en', { at: ALEX });
    pending[2].resolve(answer('week', {}, { average: 80 }));
    await step(0);
    expect(view._number.textContent).toBe('1 h 20');
  });

  it('asks nothing while another tab shows', async () => {
    const { view, callWS } = make();
    await step(0);
    view.update({ ...VIEW }, EN, 'en', { at: ALEX });
    view.update({ ...VIEW }, EN, 'en', { at: ALEX, active: false });
    await step(60000);
    expect(callWS).toHaveBeenCalledTimes(1);
    view.update({ ...VIEW }, EN, 'en', { at: ALEX });
    expect(callWS).toHaveBeenCalledTimes(2);
  });
});

describe('the focus', () => {
  const active = () => globalThis.document.activeElement;
  const one = { bookings: () => Promise.resolve({ bookings: [BOOKING], more: false, cursor: null }) };

  it('goes to the title of the list after Show all, and back to Show all', async () => {
    const { view } = make(undefined, one);
    await flush();
    await flush();
    view._latestBox._all.focus();
    view.update(VIEW, EN, 'en', { at: { child: 'alex', bookings: true } });
    expect(active()).toBe(view._bookings._way.heading);
    await flush();
    view._bookings._way.back.focus();
    view.update(VIEW, EN, 'en', { at: ALEX });
    expect(active()).toBe(view._latestBox._all);
  });

  it('goes to the title of the period after Try again, and to the title of the box after the one there', async () => {
    const { view } = make(() => Promise.reject(new Error('x')));
    await flush();
    view._retry.focus();
    view._retry.click();
    expect(active()).toBe(view._line.title);
    const box = make(undefined, { bookings: () => Promise.reject({ code: 3 }) }).view._latestBox;
    await flush();
    await flush();
    box._error._retry.focus();
    box._error._retry.click();
    expect(active()).toBe(box._title);
  });

  it('goes to the title of the period when a tile led to its child', async () => {
    const both = answer();
    both.children.push({ ...both.children[0], child: 'sam' });
    const { view } = make(() => Promise.resolve(both), { at: ALL });
    await flush();
    byClass(view._all.el, 'tile')[1].focus();
    view.update(VIEW, EN, 'en', { at: { child: 'sam', bookings: false } });
    expect(active()).toBe(view._line.title);
  });

  it('is left alone when it is somewhere else', async () => {
    const { view } = make(undefined, one);
    await flush();
    const elsewhere = new FakeElement('button');
    elsewhere.focus();
    view.update(VIEW, EN, 'en', { at: { child: 'alex', bookings: true } });
    view.update(VIEW, EN, 'en', { at: ALEX });
    expect(active()).toBe(elsewhere);
  });
});

describe('the words of the line', () => {
  it('are in the language of the page, also after it changed', async () => {
    const { view } = make();
    await flush();
    expect(view._line.radios.map((r) => r.textContent)).toEqual(['Day', 'Week', 'Month', 'Year']);
    view.update(VIEW, DE, 'de', { at: ALEX });
    expect(view._line.radios.map((r) => r.textContent)).toEqual(['Tag', 'Woche', 'Monat', 'Jahr']);
    expect(view._line.earlier.getAttribute('aria-label')).toBe('Früher');
  });
});

describe('the order of the boxes', () => {
  it('is screen time, devices, when, apps, account, bookings: two thirds and one third', async () => {
    const { view } = make(() => Promise.resolve(answer('week', {}, { nuces: NUCES_WEEK, apps: APPS, apps_since: '2027-01-02' })));
    await flush();
    expect(view._grid.children).toEqual([view._screen, view._devices, view._heat, view._apps, view._account, view._latestBox.el]);
    expect(view._grid.children.map((box) => box.className.split(' ')[1])).toEqual(['two-thirds', 'third', 'two-thirds', 'third', 'two-thirds', 'third']);
    expect(STYLE).toMatch(/\.stats-grid\s*{\s*display:\s*grid;\s*grid-template-columns:\s*minmax\(0, 2fr\) minmax\(0, 1fr\);/);
  });
});

describe('the chips', () => {
  it('show a photo or a letter, with the name', async () => {
    const { view } = make();
    await flush();
    const [everyone, alex, sam] = byClass(view._chips, 'chip');
    expect(byClass(everyone, 'chip-name')[0].textContent).toBe('All');
    expect(byClass(everyone, 'face')).toHaveLength(0);
    expect(everyone.children.map((n) => n.tagName)).toEqual(['SVG', 'SPAN']);
    expect(byClass(alex, 'face')).toHaveLength(1);
    expect(all(alex).some((n) => n.tagName === 'IMG' && n.src === '/local/alex.png')).toBe(true);
    expect(all(sam).some((n) => n.tagName === 'IMG')).toBe(false);
    expect(byClass(sam, 'person')[0].textContent).toBe('S');
    expect(byClass(sam, 'chip-name')[0].textContent).toBe('Sam');
  });

  it('are not there for a parent with one child', async () => {
    const { view } = make(undefined, { view: { parent: true, children: [VIEW.children[0]] } });
    await flush();
    expect(view._chips.hidden).toBe(true);
  });
});

describe('the sentences', () => {
  const entry = { average: 70, before: 78 };
  const cases = [
    ['day', 0, 'so far today, 8 min less than all of yesterday', 'heute bis jetzt, 8 min weniger als gestern den ganzen Tag'],
    ['day', -1, 'on this day, 8 min less than the day before', 'an diesem Tag, 8 min weniger als am Tag davor'],
    ['week', 0, 'a day on average, 8 min less than last week up to Thursday', 'im Schnitt pro Tag, 8 min weniger als letzte Woche bis Donnerstag'],
    ['week', -1, 'a day on average, 8 min less than the week before', 'im Schnitt pro Tag, 8 min weniger als in der Woche davor'],
    ['month', 0, 'a day on average, 8 min less than the 30 days before', 'im Schnitt pro Tag, 8 min weniger als in den 30 Tagen davor'],
    ['month', -1, 'a day on average, 8 min less than the month before', 'im Schnitt pro Tag, 8 min weniger als im Monat davor'],
    ['year', 0, 'a day on average, 8 min less than a year ago', 'im Schnitt pro Tag, 8 min weniger als vor einem Jahr'],
    ['year', -1, 'a day on average, 8 min less than the year before', 'im Schnitt pro Tag, 8 min weniger als im Jahr davor'],
  ];
  it.each(cases)('say it for %s at offset %i in both languages', (period, offset, en, de) => {
    const a = { period, offset, now: period === 'week' && offset === 0 ? 3 : null };
    expect(sentence(a, entry, EN, 'en')).toBe(en);
    expect(sentence(a, entry, DE, 'de')).toBe(de);
  });

  it('say more, the same and nothing to compare with', () => {
    const a = { period: 'month', offset: -1 };
    expect(sentence(a, { average: 90, before: 78 }, EN, 'en')).toBe('a day on average, 12 min more than the month before');
    expect(sentence(a, { average: 78, before: 78 }, EN, 'en')).toBe('a day on average, the same as the month before');
    expect(sentence(a, { average: 70, before: null }, EN, 'en')).toBe('a day on average, nothing to compare with');
    expect(sentence(a, { average: 70, before: null }, DE, 'de')).toBe('im Schnitt pro Tag, kein Vergleich');
  });

  it('write the big number as hours and minutes, and unknown as a dash', () => {
    expect(bigNumber(70, EN)).toBe('1 h 10');
    expect(bigNumber(60, EN)).toBe('1 h');
    expect(bigNumber(8, EN)).toBe('8 min');
    expect(bigNumber(null, EN)).toBe('–');
    expect(bigNumber(0, EN)).toBe('0 min');
  });

  it('put the sentence in the box and the title in the line', async () => {
    const { view } = make();
    await flush();
    expect(view._number.textContent).toBe('1 h 10');
    expect(view._sentence.textContent).toBe('a day on average, 8 min less than last week up to Thursday');
    expect(view._line.title.textContent).toMatch(/^Jan 4\s*–\s*10$/);
    view.update(VIEW, DE, 'de', { at: ALEX });
    expect(view._sentence.textContent).toBe('im Schnitt pro Tag, 8 min weniger als letzte Woche bis Donnerstag');
    expect(periodTitle({ period: 'day', start: '2027-01-07' }, EN, 'en')).toBe('Thursday, Jan 7');
    expect(periodTitle({ period: 'month', rolling: true }, EN, 'en')).toBe('Last 30 days');
    expect(periodTitle({ period: 'year', rolling: true }, DE, 'de')).toBe('Letzte 12 Monate');
    expect(periodTitle({ period: 'year', start: '2026-01-01' }, EN, 'en')).toBe('2026');
  });
});

describe('the bars', () => {
  it('stack only where always_allowed is known, in two colours', async () => {
    const { view } = make();
    await flush();
    const columns = byClass(view._bars.el, 'column');
    const bars = (c) => c.children.filter((n) => n.tagName === 'I');
    expect(columns).toHaveLength(7);
    // Monday and Wednesday know both, Tuesday only the total.
    expect(bars(columns[0]).map((c) => c.style['--c'])).toEqual(['var(--accent)', 'var(--present)']);
    expect(bars(columns[0]).map((c) => parseFloat(c.style['--v']))).toEqual([(50 / 90) * 100, (10 / 90) * 100]);
    expect(bars(columns[1])).toHaveLength(1);
    expect(bars(columns[1])[0].style['--c']).toBe('var(--accent)');
    // Friday is still to come: empty, not hatched, and nothing in the legend.
    expect(columns[4].className).toBe('column');
    expect(columns[4].children).toHaveLength(0);
    const legend = byClass(view._legend, 'legend')[0] ?? view._legend;
    expect(legend.children.map((c) => c.children[1].textContent)).toEqual(['other', 'always allowed apps', 'average']);
  });

  it('hatch a past day without data, and say what that means', async () => {
    const { view } = make(() => Promise.resolve(answer('week', {}, { minutes: [60, null, 70, 90, null, null, null] })));
    await flush();
    const columns = byClass(view._bars.el, 'column');
    expect(columns.map((c) => c.className.includes('unknown-area'))).toEqual([false, true, false, false, false, false, false]);
    expect(view._values.children.map((c) => c.textContent)).toEqual(['1 h', '–', '1 h 10', '1 h 30', '', '', '']);
    expect(view._legend.children.map((c) => c.children[1].textContent)).toContain('no data');
    // In a week that is over, nothing is still to come.
    const over = make(() => Promise.resolve(answer('week', { offset: -1, now: null })));
    await flush();
    expect(byClass(over.view._bars.el, 'column').slice(4).every((c) => c.className.includes('unknown-area'))).toBe(true);
  });

  it('have the line for now in a day only; a week names today in bold', async () => {
    const { view } = make();
    await flush();
    expect(view._bars._now.hidden).toBe(true);
    expect(view._bars._ticks.map((t) => t.textContent)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    expect(view._bars._ticks.map((t) => t.className)).toEqual(['', '', '', 'current', '', '', '']);
    // No minutes above the bars.
    expect(all(view._bars.el).some((n) => n.tagName === 'B')).toBe(false);
    const day = answer('day', { columns: [...Array(24).keys()], now: 9 }, { minutes: Array(24).fill(0), always_allowed: [], heat: [] });
    const today = make(() => Promise.resolve(day));
    await flush();
    expect(today.view._bars._now.hidden).toBe(false);
  });

  it('use one colour, and no stack legend, where it is never known', async () => {
    const { view } = make(() => Promise.resolve(answer('week', {}, { always_allowed: [null, null, null, null, null, null, null] })));
    await flush();
    expect(view._legend.children.map((c) => c.children[1].textContent)).toEqual(['average']);
    expect(byClass(view._bars.el, 'column')[0].children.filter((n) => n.tagName === 'I')).toHaveLength(1);
  });

  it('show the values of a week as a row below, and a dashed average', async () => {
    const { view } = make();
    await flush();
    expect(view._values.hidden).toBe(false);
    expect(view._values.children.map((c) => c.textContent)).toEqual(['1 h', '1 h 20', '1 h 10', '1 h 30', '', '', '']);
    expect(view._bars._average.hidden).toBe(false);
  });

  it('read a column into the number and the sentence', async () => {
    const { view } = make();
    await flush();
    view._bars.show(0);
    expect(view._number.textContent).toBe('1 h');
    expect(view._sentence.textContent).toBe('Monday, January 4: 10 min always allowed');
    view._bars.show(4);
    expect(view._number.textContent).toBe('–');
    expect(view._sentence.textContent).toBe('Friday, January 8: still to come');
    view._bars.leave();
    expect(view._number.textContent).toBe('1 h 10');
  });

  it('show a day as hours 6 to 22, widened by any hour with minutes, without an average', async () => {
    expect(dayHours(Array(24).fill(null))).toHaveLength(17);
    const minutes = Array(24).fill(0);
    minutes[3] = 5;
    minutes[23] = 1;
    expect(dayHours(minutes)[0]).toBe(3);
    expect(dayHours(minutes).at(-1)).toBe(23);
    const hours = Array(24).fill(0);
    hours[7] = 12;
    const day = answer('day', { start: '2027-01-08', end: '2027-01-08', columns: [...Array(24).keys()], now: 9 }, { minutes: hours, always_allowed: Array(24).fill(null), heat: [] });
    const { view } = make(() => Promise.resolve(day));
    await flush();
    expect(byClass(view._bars.el, 'column')).toHaveLength(17);
    expect(view._bars._average.hidden).toBe(true);
    expect(view._hourNote.hidden).toBe(false);
    expect(view._hourNote.textContent).toBe('Minutes count in the hour they were reported.');
    expect(view._values.hidden).toBe(true);
    expect(view._heat.hidden).toBe(true);
    expect(view._sentence.textContent).toMatch(/^so far today/);
  });
});

describe('Nuces released', () => {
  it('is a line with a note that released is not used', async () => {
    const { view } = make();
    await flush();
    expect(view._released.hidden).toBe(false);
    expect(view._releasedText.textContent).toBe('45 min released with Nuces');
    expect(view._releasedNote.textContent).toBe('Released is not the same as used.');
    view.update(VIEW, DE, 'de', { at: ALEX });
    expect(view._releasedText.textContent).toBe('45 min mit Nuces freigegeben');
  });

  it('is left out at 0 and when the server sends nothing', async () => {
    for (const nuces of [{ minutes_released: 0 }, undefined]) {
      const { view } = make(() => Promise.resolve(answer('week', {}, { nuces })));
      await flush();
      expect(view._released.hidden).toBe(true);
    }
  });
});

describe('no data', () => {
  it('is one hatched area in place of chart and grid, never zeros', async () => {
    const empty = { minutes: Array(7).fill(null), always_allowed: Array(7).fill(null), average: null, before: null, heat: heat(() => null) };
    const { view } = make(() => Promise.resolve(answer('week', {}, empty)));
    await flush();
    expect(view._noData.hidden).toBe(false);
    expect(view._noData.className).toContain('unknown-area');
    expect(view._noDataText.textContent).toBe('No data');
    expect(view._bars.el.hidden).toBe(true);
    expect(view._values.hidden).toBe(true);
    expect(view._heatGrid.hidden).toBe(true);
    expect(view._heatNoData.hidden).toBe(false);
    expect(view._devices.hidden).toBe(true);
    expect(view._number.textContent).toBe('–');
  });
});

describe('the devices', () => {
  it('show a share, percent and time from two devices on', async () => {
    const { view } = make();
    await flush();
    expect(view._devices.hidden).toBe(false);
    const rows = byClass(view._devicesList, 'device-row');
    expect(rows.map((r) => byClass(r, 'device-name')[0].textContent)).toEqual(['Tablet', 'Phone']);
    expect(rows.map((r) => byClass(r, 'value')[0].children.map((n) => n.textContent))).toEqual([
      ['67 %', '3 h 20'],
      ['33 %', '1 h 40'],
    ]);
    expect(view._screen.className).toBe('box two-thirds');
    expect(byClass(rows[0], 'bar')[0].children[0].style.width).toBe('67%');
  });

  it('leave the whole row to the screen time where they are not shown', async () => {
    const { view } = make(() => Promise.resolve(answer('week', {}, { devices: [{ name: 'Tablet', minutes: 300 }] })));
    await flush();
    expect(view._devices.hidden).toBe(true);
    expect(view._screen.className).toBe('box wide');
  });

  it('say that there is none in place of the chart, the grid and the apps', async () => {
    const none = { devices: [], minutes: Array(7).fill(null), always_allowed: [], average: null, before: null, heat: heat(() => null), apps: [], apps_since: null };
    const { view } = make(() => Promise.resolve(answer('week', {}, none)));
    await flush();
    expect(view._noDataText.textContent).toBe('No device');
    expect(view._heatNoDataText.textContent).toBe('No device');
    expect(view._appsNoDataText.textContent).toBe('No device');
    view.update(VIEW, DE, 'de', { at: ALEX });
    expect(view._noDataText.textContent).toBe('Kein Gerät');
  });

  it('are not shown with one device or none', () => {
    expect(devicesModel({ devices: [{ name: 'Tablet', minutes: 5 }] }, EN)).toBeNull();
    expect(devicesModel({ devices: [] }, EN)).toBeNull();
    expect(devicesModel({}, EN)).toBeNull();
  });
});

// A week that is over: what is not known is hatched.
const past = () => Promise.resolve(answer('week', { offset: -1, now: null }));
const STATE = { period: 'week', offset: 0, child: 'alex' };

describe('the heat grid', () => {
  it('has the levels 0, 1–9, 10–19, 20–29 and 30 and more, and unknown', () => {
    expect([0, 1, 9, 10, 19, 20, 29, 30, 200].map(heatLevel)).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4]);
    expect(heatLevel(null)).toBeNull();
  });

  it('draws a button per cell with the shared classes and a label', async () => {
    const { view } = make(past);
    await flush();
    const cells = byClass(view._heatGrid, 'cell');
    // Hours 6 to 22, and Tuesday has none.
    expect(cells).toHaveLength(6 * 17);
    expect(cells.every((c) => c.tagName === 'BUTTON')).toBe(true);
    expect(cells[8].getAttribute('aria-label')).toBe('Monday, 14 to 15: 20 min');
    expect(cells[8].className).toBe('cell l3');
    expect(cells[0].className).toBe('cell');
    expect(cells[0].getAttribute('aria-label')).toBe('Monday, 6 to 7: 0 min');
    // Tuesday is unknown: hatched in one piece, not empty.
    const gaps = byClass(view._heatGrid, 'gap');
    expect(gaps).toHaveLength(1);
    expect(gaps[0].className).toBe('gap unknown-area');
    expect(gaps[0].style['--span']).toBe('17');
    expect(gaps[0].getAttribute('aria-label')).toBe('Tuesday: No data');
    // The hours stand below the grid.
    const hours = byClass(view._heatGrid, 'hour');
    expect(hours.map((h) => h.textContent).filter(Boolean)).toEqual(['06', '09', '12', '15', '18', '21']);
    expect(view._heatGrid.children.slice(-17)).toEqual(hours);
    expect(view._heatGrid.className).toBe('heat');
    expect(STYLE).not.toMatch(/\.cell\.l[1-4]\s*{/);
  });

  it('shows an hour outside 6 to 22 too when it was used', () => {
    const grid = (fn) => statisticsModel(VIEW, STATE, answer('week', { offset: -1, now: null }, { heat: heat(fn) }), EN, 'en').heat.grid;
    expect(grid(() => 0).hours).toEqual(Array.from({ length: 17 }, (_, i) => i + 6));
    expect(grid((d, h) => (d === 6 && h === 23 ? 4 : 0)).hours.at(-1)).toBe(23);
    expect(grid((d, h) => (d === 2 && h === 4 ? 4 : 0)).hours[0]).toBe(4);
  });

  it('leaves what is still to come empty, and hatches only what is past', () => {
    // Thursday 15:00: the rest of the day and the days after are not known yet.
    const known = heat((d, h) => (d === 1 || d > 3 || (d === 3 && h >= 15) ? null : 0));
    const { rows } = statisticsModel(VIEW, STATE, answer('week', {}, { heat: known }), EN, 'en').heat.grid;
    expect(rows.map((r) => r.gaps.map((g) => [g.from, g.span, g.ahead]))).toEqual([[], [[0, 17, false]], [], [[9, 8, true]], [[0, 17, true]], [[0, 17, true]], [[0, 17, true]]]);
  });

  it('has a legend of its steps and of no data', () => {
    const { legend } = statisticsModel(VIEW, STATE, answer(), EN, 'en').heat;
    expect(legend.map((l) => l.text)).toEqual(['0', '1–9', '10–19', '20–29', '30+ min', 'no data']);
  });

  it('has one cell in the tab order and moves with the arrow keys', async () => {
    const { view } = make(past);
    await flush();
    const cells = byClass(view._heatGrid, 'cell');
    expect(cells.filter((c) => c.getAttribute('tabindex') === '0')).toHaveLength(1);
    expect(cells[0].getAttribute('tabindex')).toBe('0');
    const press = (from, key) => {
      const event = { key, preventDefault: vi.fn() };
      fire(cells[from], 'keydown', event);
      return event;
    };
    expect(press(0, 'ArrowRight').preventDefault).toHaveBeenCalled();
    expect(globalThis.document.activeElement).toBe(cells[1]);
    expect(cells[1].getAttribute('tabindex')).toBe('0');
    expect(cells[0].getAttribute('tabindex')).toBe('-1');
    // Tuesday has no cell: down from Monday is Wednesday.
    press(1, 'ArrowDown');
    expect(globalThis.document.activeElement).toBe(cells[18]);
    press(18, 'End');
    expect(globalThis.document.activeElement).toBe(cells[33]);
    press(33, 'Home');
    expect(globalThis.document.activeElement).toBe(cells[17]);
    press(17, 'ArrowUp');
    expect(globalThis.document.activeElement).toBe(cells[0]);
    // At an edge it stays.
    press(0, 'ArrowLeft');
    expect(globalThis.document.activeElement).toBe(cells[0]);
    expect(press(0, 'a').preventDefault).not.toHaveBeenCalled();
    const rows = [[1, 1], [null, 1], [1, null]];
    expect(heatMove('ArrowDown', 2, 0, rows)).toEqual([2, 0]);
    expect(heatMove('ArrowDown', 0, 0, rows)).toEqual([2, 0]);
    expect(heatMove('End', 2, 0, rows)).toEqual([2, 0]);
    expect(heatMove('Home', 1, 1, rows)).toEqual([1, 1]);
    expect(heatMove('x', 1, 1, rows)).toBeNull();
  });

  it('reads a cell into the readout line', async () => {
    const { view } = make();
    await flush();
    expect(view._readout.textContent).toBe('Minutes per hour. Press a field.');
    byClass(view._heatGrid, 'cell')[8].click();
    expect(view._readout.textContent).toBe('Monday, 14 to 15: 20 min');
  });

  it('is there for week, month and year, not for a day', () => {
    for (const period of ['week', 'month', 'year']) {
      const model = statisticsModel(VIEW, { period, offset: 0, child: 'alex' }, answer(period), EN, 'en');
      expect(model.heat.grid.rows).toHaveLength(7);
    }
    const day = statisticsModel(VIEW, { period: 'day', offset: 0, child: 'alex' }, answer('day', {}, { heat: [] }), EN, 'en');
    expect(day.heat).toBeNull();
  });

  it('says it in German', () => {
    const model = statisticsModel(VIEW, { period: 'week', offset: 0, child: 'alex' }, answer(), DE, 'de');
    expect(model.heat.grid.rows[0].cells[8].label).toBe('Montag, 14 bis 15 Uhr: 20 min');
  });
});

const APPS = [
  { name: 'Drawpad', minutes: 90, always_allowed: true, change: 5 },
  { name: 'Clips', minutes: 30, always_allowed: false, change: -3 },
  { name: 'Quiz', minutes: 10, always_allowed: false, change: 0 },
];
const appsOf = (more, period = 'week', answerMore = {}) => answer(period, answerMore, { apps: APPS, apps_since: '2027-01-02', ...more });
const appsBox = (view) => ({
  rows: byClass(view._appsList, 'app-row'),
  since: view._appsSince,
  note: view._appsNote,
  noData: view._appsNoData,
});

describe('the apps', () => {
  it('are rows with a bar relative to the most used, the time and the change', async () => {
    const { view } = make(() => Promise.resolve(appsOf()));
    await flush();
    const { rows, since, note, noData } = appsBox(view);
    expect(view._apps.hidden).toBe(false);
    expect(view._appsTitle.textContent).toBe('Apps');
    expect(rows.map((r) => byClass(r, 'app-name')[0].textContent)).toEqual(['Drawpad', 'Clips', 'Quiz']);
    // The time at the right, the change below it.
    expect(rows.map((r) => byClass(r, 'value')[0].children.map((n) => n.textContent))).toEqual([
      ['1 h 30', '+5 min'],
      ['30 min', '−3 min'],
      ['10 min', '±0 min'],
    ]);
    expect(rows.map((r) => byClass(r, 'bar')[0].children[0].style.width)).toEqual(['100%', '33%', '11%']);
    // The always allowed app says so on its row, in words beside the star.
    expect(rows.map((r) => byClass(r, 'named')[0].children.slice(1).map((n) => n.textContent))).toEqual([['always allowed'], [], []]);
    expect(view._model.apps.items.map((i) => i.icon)).toEqual(['star', 'apps', 'apps']);
    expect(note.hidden).toBe(false);
    expect(note.textContent).toBe('Change: a day on average, against last week up to Thursday.');
    // Kept since before the period: no sentence, no hatched area.
    expect(since.hidden).toBe(true);
    expect(noData.hidden).toBe(true);
  });

  it('say since when Lares wrote them down where the period starts earlier, and still list them', async () => {
    const { view } = make(() => Promise.resolve(appsOf({ apps_since: '2027-01-06' })));
    await flush();
    const { rows, since, noData } = appsBox(view);
    expect(rows).toHaveLength(3);
    expect(since.hidden).toBe(false);
    expect(since.textContent).toBe('Lares has written down apps since Jan 6. Older days are missing.');
    expect(noData.hidden).toBe(true);
    view.update(VIEW, DE, 'de', { at: ALEX });
    expect(since.textContent).toMatch(/^Lares hat Apps seit 6\. Jan/);
    expect(since.textContent).toMatch(/Ältere Tage fehlen\.$/);
  });

  it('are one hatched area only when the period ends before the first day', async () => {
    const { view } = make(() => Promise.resolve(appsOf({ apps: [], apps_since: '2027-01-11' })));
    await flush();
    const { rows, since, noData } = appsBox(view);
    expect(noData.hidden).toBe(false);
    expect(noData.className).toContain('unknown-area');
    expect(view._appsNoDataText.textContent).toBe('No data');
    expect(view._appsList.hidden).toBe(true);
    expect(view._appsEmpty.hidden).toBe(true);
    expect(rows).toHaveLength(0);
    expect(since.hidden).toBe(true);
    // The last day of the period is the first kept day: a list, not the area.
    expect(statisticsModel(VIEW, STATE, appsOf({ apps_since: '2027-01-10' }), EN, 'en').apps.hatched).toBe(false);
  });

  it('are hatched with no sentence when nothing is written down yet', async () => {
    const { view } = make(() => Promise.resolve(appsOf({ apps: [], apps_since: null })));
    await flush();
    const { since, noData } = appsBox(view);
    expect(noData.hidden).toBe(false);
    expect(since.hidden).toBe(true);
    expect(view._appsList.hidden).toBe(true);
  });

  it('leave out the change note without a change, and say so when no app was used', async () => {
    const { view } = make(() => Promise.resolve(appsOf({ apps: [{ name: 'Clips', minutes: 5, always_allowed: false, change: null }] })));
    await flush();
    expect(byClass(view._appsList, 'value')[0].children.map((n) => n.textContent)).toEqual(['5 min']);
    expect(view._appsNote.hidden).toBe(true);
    expect(statisticsModel(VIEW, STATE, appsOf({ apps: [] }), EN, 'en').apps.empty).toBe('No apps used.');
  });

  it('are not shown when the server sends none, and speak German', () => {
    expect(statisticsModel(VIEW, STATE, answer(), EN, 'en').apps).toBeNull();
    const de = statisticsModel(VIEW, STATE, appsOf(), DE, 'de').apps;
    expect(de.items.map((i) => i.change)).toEqual(['+5 min', '−3 min', '±0 min']);
    expect(de.items[0].allowed).toBe('immer erlaubt');
    expect(de.note).toBe('Veränderung: im Schnitt pro Tag, gegenüber der letzten Woche bis Donnerstag.');
  });
});

const NUCES_WEEK = {
  received: 6,
  taken: 0,
  tablet: 3,
  pocket_money: 1,
  minutes_released: 15,
  balance: 2,
  in: [2, 0, 4, 0, null, null, null],
  out: [1, 3, 0, 0, null, null, null],
  stand: [1, -2, 2, 2, null, null, null],
};
const account = (period, nuces, more = {}, language = 'en') =>
  statisticsModel(VIEW, { period, offset: 0, child: 'alex' }, answer(period, more, { nuces }), language === 'en' ? EN : DE, language).account;
const days = (n) => Array.from({ length: n }, (_, i) => new Date(Date.UTC(2027, 0, 1 + i)).toISOString().slice(0, 10));
const months = Array.from({ length: 12 }, (_, i) => `2027-${String(i + 1).padStart(2, '0')}`);

describe('the account of Nuces', () => {
  it('shows the balance with the nut and the sentence, and a chart of received and spent with the balance as a line', async () => {
    const { view } = make(() => Promise.resolve(answer('week', {}, { nuces: NUCES_WEEK })));
    await flush();
    expect(view._account.hidden).toBe(false);
    expect(view._accountTitle.textContent).toBe('Nuces account');
    expect(view._balanceText.textContent).toBe('2');
    expect(all(view._balance).filter((n) => n.getAttribute('class') === 'account-nut')).toHaveLength(1);
    expect(view._accountSentence.textContent).toBe('in the account · 6 received, 4 spent');
    expect(view._accountBars.el.hidden).toBe(false);
    expect(view._accountNoData.hidden).toBe(true);
    // Side by side, not stacked; days still to come are empty.
    const columns = view._accountBars._columns;
    expect(columns).toHaveLength(7);
    expect(columns[0].className).toBe('column');
    expect(columns[0].children.filter((c) => c.tagName === 'I')).toHaveLength(2);
    expect(columns[0].children.map((c) => c.style['--c'])).toEqual(['var(--accent)', 'var(--present)']);
    expect(columns[4].className).toBe('column');
    expect(columns[4].children).toHaveLength(0);
    // The balance of each day stands below it.
    expect(view._accountValues.hidden).toBe(false);
    expect(view._accountValues.children.map((c) => c.textContent)).toEqual(['1', '−2', '2', '2', '', '', '']);
    // The line follows the balance and is there for the known days only.
    expect(view._accountBars._series.hidden).toBe(false);
    expect(view._accountBars._series.children).toHaveLength(1);
    expect(view._accountLegend.children.map((c) => c.children[1].textContent)).toEqual(['received', 'spent', 'balance']);
    expect(view._accountLegend.children[2].children[0].className).toBe('line');
    expect(view._accountLegend.children[2].children[0].style['--k']).toBe('var(--primary-text-color)');
  });

  it('names what was taken away when it is not 0, and the day a past period ends', () => {
    expect(account('week', { ...NUCES_WEEK, taken: 2 }).sentence).toBe('in the account · 6 received, 4 spent, 2 taken away');
    expect(account('week', { ...NUCES_WEEK, taken: 2 }, {}, 'de').sentence).toBe('auf dem Konto · 6 erhalten, 4 ausgegeben, 2 weggenommen');
    expect(account('week', { ...NUCES_WEEK, taken: 0 }).sentence).not.toMatch(/taken/);
    expect(account('week', NUCES_WEEK, { offset: -1, now: null }).sentence).toMatch(/Jan 10.* · 6 received, 4 spent$/);
  });

  it('hatches a past day without an account, not one still to come', () => {
    const late = { ...NUCES_WEEK, in: [null, 0, 4, 0, null, null, null], out: [null, 3, 0, 0, null, null, null], stand: [null, 0, 2, 2, null, null, null] };
    const { chart, values } = account('week', late);
    expect(chart.missing).toEqual([0]);
    expect(chart.ahead).toEqual([4, 5, 6]);
    expect(chart.legend.at(-1)).toEqual({ text: 'no data', unknown: true });
    expect(values).toEqual(['–', '0', '2', '2', '', '', '']);
  });

  it('reads a touched column with the balance of that day', async () => {
    const { view } = make(() => Promise.resolve(answer('week', {}, { nuces: NUCES_WEEK })));
    await flush();
    view._accountBars.show(2);
    expect(view._balanceText.textContent).toBe('2');
    expect(view._accountSentence.textContent).toBe('Wednesday, January 6: 4 Nuces received, 0 Nuces spent');
    // Below 0 it is drawn at 0 and read as it is.
    view._accountBars.show(1);
    expect(view._balanceText.textContent).toBe('−2');
    const points = view._accountBars._series.children[0].getAttribute('points').split(' ');
    expect(points[1].split(',')[1]).toBe('100');
    view._accountBars.show(4);
    expect(view._balanceText.textContent).toBe('–');
    expect(view._accountSentence.textContent).toBe('Friday, January 8: still to come');
    view._accountBars.leave();
    expect(view._balanceText.textContent).toBe('2');
  });

  it('is the number and the sentence only for a day', () => {
    const model = account('day', { received: 3, tablet: 1, pocket_money: 0, balance: 5, in: [], out: [], stand: [] }, { columns: Array.from({ length: 24 }, (_, i) => i) });
    expect(model.chart).toBeNull();
    expect(model.hatched).toBe(false);
    expect(model.number).toBe('5');
    expect(model.sentence).toBe('in the account · 3 received, 1 spent');
  });

  it('has bars and a line for a month, over every day', () => {
    const n = 30;
    const nuces = {
      received: 5,
      tablet: 2,
      pocket_money: 0,
      balance: 3,
      in: Array.from({ length: n }, (_, i) => (i === 3 ? 5 : 0)),
      out: Array.from({ length: n }, (_, i) => (i === 9 ? 2 : 0)),
      stand: Array.from({ length: n }, (_, i) => (i < 3 ? null : i < 9 ? 5 : 3)),
    };
    const model = account('month', nuces, { columns: days(n), now: 29 });
    expect(model.chart.columns).toHaveLength(n);
    expect(model.chart.side).toBe(true);
    expect(model.chart.line).toEqual(nuces.stand);
    expect(model.chart.missing).toEqual([]);
    expect(model.chart.legend.map((l) => l.text)).toEqual(['received', 'spent', 'balance']);
  });

  it('has the balance at the end of each month for a year, and no line', () => {
    const stand = [null, null, 4, 6, 6, -3, 2, 2, 2, 2, 2, 2];
    const zero = stand.map(() => 0);
    const model = account('year', { received: 9, tablet: 7, pocket_money: 0, balance: 2, in: zero, out: zero, stand }, { columns: months, now: 11 });
    expect(model.chart.side).toBe(false);
    expect(model.chart.line).toBeUndefined();
    // The chart never goes below 0; the reading says -3.
    expect(model.chart.columns[5]).toEqual([0]);
    expect(model.chart.read(5).number).toBe('−3');
    expect(model.chart.missing).toEqual([0, 1]);
    expect(model.chart.legend.map((l) => l.text)).toEqual(['balance at the end of the month', 'no data']);
    expect(model.number).toBe('2');
  });

  it('shows a balance below 0 as it is in the big number', () => {
    expect(account('week', { ...NUCES_WEEK, balance: -4 }).number).toBe('−4');
  });

  it('is one hatched area when no day is known, and a dash without a balance', () => {
    const none = { ...NUCES_WEEK, balance: null, in: Array(7).fill(null), out: Array(7).fill(null), stand: Array(7).fill(null) };
    const model = account('week', none);
    expect(model.hatched).toBe(true);
    expect(model.chart).toBeNull();
    expect(model.number).toBe('–');
    expect(model.sentence).toBe('No data');
  });

  it('is left out when the server sends no account, and is in German', () => {
    expect(account('week', { minutes_released: 45 })).toBeNull();
    expect(account('week', undefined)).toBeNull();
    const de = account('week', NUCES_WEEK, {}, 'de');
    expect(de.sentence).toBe('auf dem Konto · 6 erhalten, 4 ausgegeben');
    expect(de.chart.legend.map((l) => l.text)).toEqual(['erhalten', 'ausgegeben', 'Guthaben']);
    expect(de.chart.read(2).text).toBe('Mittwoch, 6. Januar: 4 Nuces erhalten, 0 Nuces ausgegeben');
  });
});

describe('the addresses', () => {
  it('name the child and its bookings', () => {
    expect(statisticsAddress('/lares')).toBe('/lares/statistics');
    expect(statisticsAddress(undefined, 'alex')).toBe('/lares/statistics/alex');
    expect(statisticsAddress('/lares', 'alex', true)).toBe('/lares/statistics/alex/bookings');
    expect(statisticsAddress('/lares', 'a b/c')).toBe('/lares/statistics/a%20b%2Fc');
    expect(resolveStatisticsPath('/statistics')).toEqual({ child: null, bookings: false, canonical: [] });
    expect(resolveStatisticsPath('/statistics/alex')).toEqual({ child: 'alex', bookings: false, canonical: ['alex'] });
    expect(resolveStatisticsPath('/statistics/alex/bookings')).toEqual({ child: 'alex', bookings: true, canonical: ['alex', 'bookings'] });
    expect(resolveStatisticsPath('/statistics/a%20b%2Fc').child).toBe('a b/c');
  });

  it('cut off what is no page', () => {
    expect(resolveStatisticsPath('/statistics/alex/nothing').canonical).toEqual(['alex']);
    expect(resolveStatisticsPath('/statistics/alex/bookings/more').canonical).toEqual(['alex']);
    expect(resolveStatisticsPath('/today')).toEqual({ child: null, bookings: false, canonical: [] });
    expect(resolveStatisticsPath(undefined).child).toBeNull();
    // A broken escape is taken as it is, and then is no child.
    expect(resolveStatisticsPath('/statistics/%E0').child).toBe('%E0');
  });
});

const BOOKING = {
  id: 'b1',
  time: '2027-01-05T10:00:00+00:00',
  kind: 'given',
  lines: [{ child: 'alex', amount: 1 }],
  value: null,
  by: { name: 'Kim' },
};

describe('the latest bookings', () => {
  it('asks for five of the child up to the end of the period, after the statistics', async () => {
    const { bookings } = make();
    expect(bookings).not.toHaveBeenCalled();
    await flush();
    expect(bookings).toHaveBeenCalledTimes(1);
    expect(bookings).toHaveBeenCalledWith({ type: 'lares/bookings', limit: 5, child: 'alex', until: '2027-01-10' });
  });

  it('asks again for an earlier period and after a new view, not for every update', async () => {
    const { view, bookings } = make((msg) =>
      Promise.resolve(msg.offset === -1 ? answer('week', { offset: -1, start: '2026-12-28', end: '2027-01-03' }) : answer()),
    );
    await flush();
    view.update(view._view, EN, 'en', { prefix: '/lares', at: ALEX });
    expect(bookings).toHaveBeenCalledTimes(1);
    view._line.earlier.click();
    await flush();
    expect(bookings).toHaveBeenLastCalledWith(expect.objectContaining({ until: '2027-01-03' }));
    view.update({ ...VIEW }, EN, 'en', { prefix: '/lares', at: ALEX });
    await flush();
    expect(bookings).toHaveBeenCalledTimes(3);
  });

  it('are rows with the symbol of the kind, what, when and who, and Show all leads to the list', async () => {
    const { view, navigate } = make(undefined, { bookings: () => Promise.resolve({ bookings: [BOOKING], more: false, cursor: 'x' }) });
    await flush();
    await flush();
    const box = view._latestBox.el;
    expect(box.hidden).toBe(false);
    expect(box.className).toBe('box third latest');
    expect(box.children[0].textContent).toBe('Latest bookings');
    const rows = byClass(box, 'booking');
    expect(rows).toHaveLength(1);
    // All are of this child: the symbol says what kind, not who.
    expect(rows[0].children[0].className).toBe('round');
    expect(view._latestBox._list.children[0].children[0].children[0].tagName).toBe('SVG');
    expect(rows[0].children[1].children[0].textContent).toBe('Given');
    expect(rows[0].children[1].children[1].textContent).toMatch(/^Jan 5, .* · Kim$|^(today|yesterday) .* · Kim$/);
    const all = view._latestBox._all;
    expect(all.hidden).toBe(false);
    expect(all.textContent).toBe('Show all');
    all.click();
    expect(navigate).toHaveBeenLastCalledWith({ path: '/lares/statistics/alex/bookings' });
  });

  it('say so when there is none, and offer Try again after a failure', async () => {
    let fail = true;
    const { view, bookings } = make(undefined, {
      bookings: () => (fail ? Promise.reject({ code: 3 }) : Promise.resolve({ bookings: [], more: false, cursor: null })),
    });
    await flush();
    await flush();
    const texts = () => [...view._latestBox.el.visible()].map((el) => el.textContent);
    expect(texts()).toContain(EN.bookings.failed);
    fail = false;
    [...view._latestBox.el.visible()].find((el) => el.tagName === 'BUTTON' && el.textContent === 'Try again').click();
    await flush();
    expect(bookings).toHaveBeenCalledTimes(2);
    expect(texts()).toContain('No bookings yet.');
    expect(view._latestBox._all.hidden).toBe(true);
  });
});

describe('the list of bookings behind the statistics', () => {
  it('is a page of its own, with the full list of the child and no statistics', async () => {
    const { view, callWS, bookings } = make(undefined, {
      at: { child: 'sam', bookings: true },
      bookings: () => Promise.resolve({ bookings: [{ ...BOOKING, lines: [{ child: 'sam', amount: 1 }] }], more: false, cursor: null }),
    });
    await flush();
    expect(callWS).not.toHaveBeenCalled();
    expect(bookings).toHaveBeenCalledWith({ type: 'lares/bookings', limit: 20, child: 'sam' });
    expect(view._bookings.el.hidden).toBe(false);
    expect(view._grid.hidden).toBe(true);
    expect(view._line.el.hidden).toBe(true);
    expect(view._bookings._way.heading.textContent).toBe('Bookings of Sam');
    view._bookings._way.back.click();
    expect(view._navigate).toHaveBeenLastCalledWith({ path: '/lares/statistics/sam' });
    // Back at the statistics: the list goes, the statistics come.
    view.update(VIEW, EN, 'en', { prefix: '/lares', at: { child: 'sam', bookings: false } });
    await flush();
    expect(view._bookings.el.hidden).toBe(true);
    expect(callWS).toHaveBeenCalledWith(expect.objectContaining({ child: 'sam' }));
  });
});

describe('the texts and the style', () => {
  it('have the same keys in both languages', () => {
    const keys = (o, p = '') => Object.entries(o).flatMap(([k, v]) => (v && typeof v === 'object' ? keys(v, `${p}${k}.`) : [`${p}${k}`]));
    expect(keys(DE.stats).sort()).toEqual(keys(EN.stats).sort());
    expect(JSON.stringify(DE.stats)).not.toMatch(/ß/);
  });

  it('lets names shrink and break, rows wrap, and fixes no new width above 288 px', () => {
    const rule = (selector) => STYLE.match(new RegExp(`\\n${selector}\\s*{([^}]*)}`))[1];
    for (const selector of ['\\.chip-name', '\\.device-name', '\\.app-name', '\\.booking > \\.text']) {
      expect(rule(selector), selector).toMatch(/min-width:\s*0;/);
      expect(rule(selector), selector).toMatch(/overflow-wrap:\s*anywhere;/);
    }
    expect(rule('\\.statistics \\.stat > span')).toMatch(/min-width:\s*0;/);
    expect(rule('\\.chip')).toMatch(/min-width:\s*0;/);
    expect(rule('\\.device-row')).toMatch(/flex-wrap:\s*wrap;/);
    expect(rule('\\.app-row')).toMatch(/flex-wrap:\s*wrap;/);
    expect(rule('\\.row\\.booking')).toMatch(/flex-wrap:\s*wrap;/);
    const block =
      STYLE.slice(STYLE.indexOf('/* A booking:'), STYLE.indexOf('.problem-box strong')) + STYLE.slice(STYLE.indexOf('/* Statistics of one child'));
    const widths = [...block.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(?<![-\w])(?:min-|max-)?width:\s*(\d+)px/g)].map((m) => Number(m[1]));
    expect(widths.filter((w) => w > 288)).toEqual([]);
  });
});
