// The statistics of all children, in Node with a fake DOM. Only invented names.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { StatisticsView, chipsModel, chosenChild, statisticsModel } from '../custom_components/lares/frontend/page-statistics.js';
import { allModel, appsAllModel, nucesAllModel, screenAllModel, signed } from '../custom_components/lares/frontend/statistics-all.js';
import { STYLE } from '../custom_components/lares/frontend/style.js';
import { TEXTS } from '../custom_components/lares/frontend/texts.js';
import { FakeElement, fakeDocument } from './fake-dom.js';

beforeEach(() => {
  globalThis.document = fakeDocument();
});

const EN = TEXTS.en;
const DE = TEXTS.de;
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));
const all = (el) => [el, ...el.children.flatMap(all)];
const byClass = (el, name) => all(el).filter((n) => n.className.split(' ').includes(name));

const NAMES = ['Alex', 'Sam', 'Mia', 'Robin', 'Kim', 'Noa'];
const children = (count) => NAMES.slice(0, count).map((name, i) => ({ id: name.toLowerCase(), name, color: i }));
const view = (count, parent = true) => ({ parent, children: children(count) });

const WEEK = ['2027-01-04', '2027-01-05', '2027-01-06', '2027-01-07', '2027-01-08', '2027-01-09', '2027-01-10'];
const SHAPE = {
  day: { columns: Array.from({ length: 24 }, (_, h) => h), start: '2027-01-06', end: '2027-01-06' },
  week: { columns: WEEK, start: '2027-01-04', end: '2027-01-10' },
  month: {
    columns: Array.from({ length: 30 }, (_, i) => `2026-12-${String(12 + i > 31 ? 12 + i - 31 : 12 + i).padStart(2, '0')}`),
    start: '2026-12-12',
    end: '2027-01-10',
  },
  year: { columns: Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`), start: '2026-01-01', end: '2026-12-31' },
};

const series = (period, fn) => Array.from({ length: SHAPE[period].columns.length }, (_, i) => fn(i));

function answer(period = 'week', entries = {}) {
  const shape = SHAPE[period];
  return {
    period,
    offset: 0,
    rolling: false,
    back: true,
    now: 3,
    ...shape,
    children: Object.entries(entries).map(([child, entry]) => ({ child, average: null, before: null, ...entry })),
  };
}

const people = (count) => chipsModel(view(count));
const withEntries = (list, answered) => list.map((p) => ({ ...p, entry: answered.children.find((c) => c.child === p.id), minutes: answered.children.find((c) => c.child === p.id)?.minutes ?? [] }));

describe('the chip All', () => {
  it('is first, and only for a parent with two or more children', () => {
    const line = (v, child = null) => statisticsModel(v, { period: 'week', offset: 0, child }, answer('week', {}), EN, 'en').line;
    expect(line(view(3)).chips.map((c) => c.name)).toEqual(['All', 'Alex', 'Sam', 'Mia']);
    expect(line(view(3)).chips.map((c) => c.pressed)).toEqual([true, false, false, false]);
    expect(line(view(3), 'sam').chips.map((c) => c.pressed)).toEqual([false, false, true, false]);
    // One child, a child: no chips at all, so no All.
    expect(line(view(1)).chips).toEqual([]);
    expect(line(view(2, false)).chips).toEqual([]);
  });

  it('is what /statistics shows to a parent with two or more children, else the first child', () => {
    expect(chosenChild(view(2), null)).toBeNull();
    expect(chosenChild(view(2), 'sam')).toBe('sam');
    expect(chosenChild(view(2), 'nobody')).toBeNull();
    expect(chosenChild(view(1), null)).toBe('alex');
    expect(chosenChild(view(2, false), null)).toBe('alex');
  });

  it('asks one command for all children, and a child never gets it', async () => {
    const callWS = vi.fn(() => Promise.resolve(answer('week', { alex: { minutes: [1] }, sam: { minutes: [2] } })));
    const v = new StatisticsView(new FakeElement('div'), callWS, { navigate: vi.fn() });
    v.update(view(2), EN, 'en', { prefix: '/lares', at: { child: null, bookings: false } });
    await flush();
    expect(callWS).toHaveBeenCalledTimes(1);
    expect(callWS).toHaveBeenCalledWith({ type: 'lares/statistics', period: 'week', offset: 0 });
    expect(v._all.el.hidden).toBe(false);
    expect(v._grid.hidden).toBe(true);
    const kid = new StatisticsView(new FakeElement('div'), vi.fn(() => Promise.resolve(answer('week', { alex: { minutes: [1] } }))), {
      navigate: vi.fn(),
    });
    kid.update(view(2, false), EN, 'en', { prefix: '/lares', at: { child: null, bookings: false } });
    await flush();
    expect(kid._callWS).toHaveBeenCalledWith(expect.objectContaining({ child: 'alex' }));
    expect(kid._chips.hidden).toBe(true);
    expect(kid._all.el.hidden).toBe(true);
  });
});

describe('the tiles', () => {
  it('are a button.box per child with photo, name, average and the sentence, leading to the child', async () => {
    const navigate = vi.fn();
    const v = new StatisticsView(
      new FakeElement('div'),
      vi.fn(() => Promise.resolve(answer('week', { alex: { minutes: [60], average: 70, before: 78 }, sam: { minutes: [null] } }))),
      { navigate },
    );
    const withPhoto = { parent: true, children: [{ id: 'alex', name: 'Alex', color: 0, picture: '/local/alex.png' }, ...children(2).slice(1)] };
    v.update(withPhoto, EN, 'en', { prefix: '/lares', at: { child: null, bookings: false } });
    await flush();
    const tiles = all(v._all.el).filter((n) => n.tagName === 'BUTTON' && n.className.split(' ').includes('box'));
    expect(tiles).toHaveLength(2);
    expect(byClass(tiles[0], 'kid-name')[0].textContent).toBe('Alex');
    expect(all(tiles[0]).some((n) => n.tagName === 'IMG' && n.src === '/local/alex.png')).toBe(true);
    expect(byClass(tiles[0], 'number')[0].textContent).toBe('1 h 10');
    expect(byClass(tiles[0], 'small')[0].textContent).toBe('a day on average · 8 min less than last week up to Thursday');
    // A child without a value: a dash, never 0.
    expect(byClass(tiles[1], 'number')[0].textContent).toBe('–');
    tiles[1].click();
    expect(navigate).toHaveBeenLastCalledWith({ path: '/lares/statistics/sam' });
  });
});

describe('screen time', () => {
  const entries = (period) => ({
    alex: { minutes: series(period, (i) => (i === 2 ? 120 : 30)) },
    sam: { minutes: series(period, (i) => (i === 5 ? 60 : null)) },
    mia: { minutes: series(period, () => null) },
  });

  it.each(['day', 'month', 'year'])('is one small chart per child on the same scale in %s', (period) => {
    // A period that is over: every gap is unknown.
    const a = { ...answer(period, entries(period)), offset: -1, now: null };
    const model = screenAllModel(a, withEntries(people(3), a), EN, 'en');
    expect(model.charts.map((c) => c.id)).toEqual(['alex', 'sam', 'mia']);
    const [alex, sam, mia] = model.charts;
    expect(alex.chart.scale).toBe(120);
    expect(sam.chart.scale).toBe(120);
    // A child without data is one hatched area, not a chart of zeros.
    expect(mia.chart).toBeNull();
    // Gaps are per child.
    expect(alex.chart.missing).toEqual([]);
    expect(sam.chart.missing.length).toBe(sam.chart.columns.length - 1);
    expect(alex.chart.colors).not.toEqual(sam.chart.colors);
  });

  it('names the highest value of a month and a year, not of a day', () => {
    const of = (period, texts = EN, language = 'en') => {
      const a = answer(period, entries(period));
      return screenAllModel(a, withEntries(people(3), a), texts, language);
    };
    // Once for all, as they share the scale.
    expect(of('month').note).toBe('Same scale for all, highest 2 h');
    expect(of('month', DE, 'de').note).toBe('Gleiche Skala für alle, höchster Wert 2 h');
    expect(of('year').note).toBe('Same scale for all, highest 2 h');
    expect(of('year').title).toBe('Screen time, a day on average');
    expect(of('day').note).toBe('Minutes by the hour, the same scale for all');
  });

  it('has one axis, below the last chart', () => {
    const a = answer('year', entries('year'));
    const { charts } = screenAllModel(a, withEntries(people(3), a), EN, 'en');
    expect(charts.map((c) => c.chart?.labels.length)).toEqual([0, 12, undefined]);
  });

  it('leaves days still to come empty, and hatches past ones without data', () => {
    const a = answer('week', { alex: { minutes: [60, null, 30, 20, null, null, null] }, sam: { minutes: [10, 20, 30, 40, null, null, null] } });
    const { week, legend } = screenAllModel(a, withEntries(people(2), a), EN, 'en');
    expect(week.chart.missing).toEqual([]);
    expect(week.chart.ahead).toEqual([4, 5, 6]);
    expect(week.rows[0].values).toEqual(['1 h', null, '30 min', '20 min', '', '', '']);
    expect(week.chart.read(5).text).toBe('Saturday, January 9: Alex still to come, Sam still to come');
    expect(legend).toEqual([{ text: 'no data', unknown: true }]);
  });

  it('says that a child has no device', () => {
    const a = answer('month', { alex: { minutes: series('month', () => 5) }, sam: { minutes: series('month', () => null), devices: [] } });
    expect(screenAllModel(a, withEntries(people(2), a), EN, 'en').charts[1].noData).toBe('No device');
  });

  it('lines up the hours of all children in a day', () => {
    const a = answer('day', { alex: { minutes: series('day', (i) => (i === 5 ? 10 : 0)) }, sam: { minutes: series('day', (i) => (i === 23 ? 10 : 0)) } });
    const { charts } = screenAllModel(a, withEntries(people(2), a), EN, 'en');
    expect(charts[0].chart.columns).toHaveLength(charts[1].chart.columns.length);
    expect(charts[1].chart.labels).toHaveLength(19);
    expect(charts[1].chart.read(0).text).toMatch(/^5 to 6: /);
    expect(charts[1].chart.read(18).text).toMatch(/^23 to 24: /);
  });

  it('is one chart side by side in the colours of the children, a table and the legend in a week', () => {
    const a = answer('week', entries('week'));
    const model = screenAllModel(a, withEntries(people(3), a), EN, 'en');
    const { week } = model;
    expect(model.charts).toEqual([]);
    expect(week.chart.side).toBe(true);
    expect(week.chart.columns[2]).toEqual([120, null, null]);
    expect(week.chart.colors).toHaveLength(3);
    expect(new Set(week.chart.colors).size).toBe(3);
    expect(week.chart.scale).toBe(120);
    expect(week.rows.map((r) => [r.name, r.values[2]])).toEqual([
      ['Alex', '2 h'],
      ['Sam', null],
      ['Mia', null],
    ]);
    expect(week.rows[1].values[5]).toBe('1 h');
    expect(week.days).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']);
    expect(week.chart.read(2).text).toBe('Wednesday, January 6: Alex 2 h, Sam No data, Mia No data');
  });

  it('is hatched when no child has any value', () => {
    const a = answer('week', { alex: { minutes: series('week', () => null) }, sam: { minutes: [] } });
    expect(screenAllModel(a, withEntries(people(2), a), EN, 'en')).toMatchObject({ hatched: true, noData: 'No data' });
  });

  it.each([3, 6])('draws %i children in the DOM with a legend, a table and no chart of zeros', async (count) => {
    const list = children(count);
    const entriesOf = Object.fromEntries(list.map((c, i) => [c.id, { minutes: series('week', (d) => (i === 1 ? null : 10 * (i + 1) + d)) }]));
    const v = new StatisticsView(new FakeElement('div'), vi.fn(() => Promise.resolve(answer('week', entriesOf))), { navigate: vi.fn() });
    v.update({ parent: true, children: list }, EN, 'en', { prefix: '/lares', at: { child: null, bookings: false } });
    await flush();
    // Each child, and what hatched means.
    expect(byClass(v._all.el, 'legend')[0].children).toHaveLength(count + 1);
    // The days for a screen reader, then a row per child.
    expect(byClass(v._all.el, 'week-row')).toHaveLength(count + 1);
    expect(byClass(v._all.el, 'week-row')[0].className).toBe('week-row sr');
    expect(byClass(v._all.el, 'week-who').map((w) => w.children[0].getAttribute('aria-label'))).toEqual(list.map((c) => c.name));
    const gaps = all(byClass(v._all.el, 'week-row')[2]).filter((n) => n.tagName === 'I');
    expect(gaps.map((g) => [g.className, g.getAttribute('aria-label')])).toEqual(Array(4).fill(['unknown-area', 'No data']));
    expect(byClass(v._all.el, 'tile')).toHaveLength(count);
  });

  it.each(['day', 'month', 'year'])('draws a small chart per child in %s', async (period) => {
    const a = answer(period, entries(period));
    const v = new StatisticsView(new FakeElement('div'), vi.fn(() => Promise.resolve(a)), { navigate: vi.fn() });
    v._state.period = period;
    v.update(view(3), EN, 'en', { prefix: '/lares', at: { child: null, bookings: false } });
    await flush();
    expect(byClass(v._all.el, 'small-chart')).toHaveLength(3);
    expect(byClass(v._all.el, 'bars')).toHaveLength(2);
    expect(byClass(v._all._screen, 'no-data')).toHaveLength(1);
  });
});

describe('Nuces', () => {
  const nuces = { received: 10, taken: 1, tablet: 3, pocket_money: 2 };
  const model = (entry) => {
    const a = answer('week', { alex: { nuces: entry }, sam: {} });
    return nucesAllModel(withEntries(people(2), a), EN);
  };

  it('has received, tablet, pocket money and saved with a sign', () => {
    const { head, lines: [alex] } = model(nuces);
    expect(head).toEqual(['received', 'tablet', 'pocket money', 'saved']);
    expect(alex.values).toEqual(['10', '3', '2', '+4']);
    expect(alex.saved).toBe(10 - 1 - 3 - 2);
    expect(alex.label).toBe('Alex: 10 received, 3 for the tablet, 2 for pocket money, +4 saved');
  });

  it('signs a negative and a zero', () => {
    expect(signed(4)).toBe('+4');
    expect(signed(-2)).toBe('−2');
    expect(signed(0)).toBe('±0');
    const [alex] = model({ received: 1, taken: 0, tablet: 3, pocket_money: 0 }).lines;
    expect(alex.values[3]).toBe('−2');
    expect(alex.shares.map((s) => s.share)).toEqual([1, 0, 0]);
    expect(model({ received: 2, taken: 0, tablet: 1, pocket_money: 1 }).lines[0].values[3]).toBe('±0');
  });

  it('is a share of what was received, and a child without an account says so', () => {
    const { lines } = model(nuces);
    expect(lines[0].shares.map((s) => s.share)).toEqual([0.3, 0.2, 0.4]);
    expect(lines[1].unknown).toBe('No data');
    expect(lines[1].values).toBeUndefined();
  });
});

describe('the apps', () => {
  const list = (names) => names.map(([name, minutes]) => ({ name, minutes, always_allowed: false, change: null }));
  const model = (a) => appsAllModel(a, withEntries(people(3), a), EN, 'en');

  it('are the five most used over all children with the total and who used them', () => {
    const a = answer('week', {
      alex: { apps_since: '2026-01-01', apps: list([['Video', 100], ['Drawing', 40], ['Maps', 5], ['Clock', 1]]) },
      sam: { apps_since: '2026-01-01', apps: list([['Video', 50], ['Music', 60], ['Chess', 30], ['Clock', 2]]) },
      mia: { apps_since: '2026-01-01', apps: list([['Drawing', 20], ['Puzzles', 3]]) },
    });
    const { items } = model(a);
    expect(items.map((i) => [i.name, i.time])).toEqual([
      ['Video', '2 h 30'],
      ['Drawing', '1 h'],
      ['Music', '1 h'],
      ['Chess', '30 min'],
      ['Maps', '5 min'],
    ]);
    expect(items[0].who.map((p) => p.name)).toEqual(['Alex', 'Sam']);
    expect(items[1].who.map((p) => p.name)).toEqual(['Alex', 'Mia']);
    expect(items[0].share).toBe(1);
    // A piece of the bar per child.
    expect(items[0].who.map((p) => p.share)).toEqual([100 / 150, 50 / 150]);
  });

  it('have a star and the word where the app is always allowed, and say since when they are kept', () => {
    const a = answer('week', {
      alex: { apps_since: '2027-01-06', apps: [{ name: 'Maps', minutes: 5, always_allowed: true, change: null }, { name: 'Video', minutes: 9, always_allowed: false, change: null }] },
    });
    const { items, since } = model(a);
    expect(items.map((i) => [i.name, i.icon, i.allowed])).toEqual([['Video', 'apps', null], ['Maps', 'star', 'always allowed']]);
    expect(since).toBe('Lares has written down apps since Jan 6. Older days are missing.');
  });

  it('are hatched with nothing written down, or before the first day, and empty without apps', () => {
    expect(model(answer('week', { alex: {}, sam: {} })).hatched).toBe(true);
    expect(model(answer('week', { alex: { apps_since: '2027-02-01', apps: [] } })).hatched).toBe(true);
    const none = model(answer('week', { alex: { apps_since: '2026-01-01', apps: [] } }));
    expect(none).toMatchObject({ hatched: false, empty: 'No apps used.' });
  });

  it('name who used them for a screen reader, not by the photo alone', async () => {
    const a = answer('week', { alex: { apps_since: '2026-01-01', apps: list([['Video', 10]]) }, sam: { apps_since: '2026-01-01', apps: list([['Video', 5]]) } });
    const v = new StatisticsView(new FakeElement('div'), vi.fn(() => Promise.resolve(a)), { navigate: vi.fn() });
    v.update(view(2), EN, 'en', { prefix: '/lares', at: { child: null, bookings: false } });
    await flush();
    const [who] = byClass(v._all.el, 'app-who');
    expect(who.getAttribute('aria-label')).toBe('Used by');
    expect(who.children.map((f) => f.getAttribute('aria-label'))).toEqual(['Alex', 'Sam']);
  });
});

describe('the whole model', () => {
  it('has a tile, a line and a place per child also when one has nothing, in English and German', () => {
    const a = answer('week', { alex: { minutes: [10, null], average: 10 } });
    for (const [texts, language] of [[EN, 'en'], [DE, 'de']]) {
      const model = allModel(people(3), a, texts, language);
      expect(model.tiles).toHaveLength(3);
      expect(model.nuces.lines).toHaveLength(3);
      expect(model.tiles[2].number).toBe('–');
    }
  });
});

describe('the style', () => {
  it('lets names shrink and break, rows wrap, and keeps every width at 288 px or less', () => {
    const block = STYLE.slice(STYLE.indexOf('/* Statistics of all children'));
    const rule = (selector) => block.match(new RegExp(`\\n${selector}\\s*{([^}]*)}`))[1];
    expect(rule('\\.kid-name')).toMatch(/min-width:\s*0;/);
    expect(rule('\\.kid-name')).toMatch(/overflow-wrap:\s*anywhere;/);
    // The days stay under their bars, so the row does not wrap: it shrinks.
    expect(rule('\\.week-row')).toMatch(/grid-template-columns:\s*30px repeat\(7, minmax\(0, 1fr\)\);/);
    expect(rule('\\.ledger')).toMatch(/grid-template-columns:\s*32px repeat\(4, minmax\(0, 1fr\)\);/);
    for (const selector of ['\\.of', '\\.app-who']) expect(rule(selector), selector).toMatch(/flex-wrap:\s*wrap;/);
    expect(rule('\\.kid')).toMatch(/min-width:\s*0;/);
    const widths = [...block.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(?<![-\w])(?:min-|max-)?width:\s*(\d+)px/g)].map((m) => Number(m[1]));
    expect(widths.filter((w) => w > 288)).toEqual([]);
    expect(block).not.toMatch(/#[0-9a-f]{3,8}\b/i);
  });

  it('has the same texts in both languages', () => {
    for (const key of ['all', 'sameScale', 'sameScaleDay', 'barsOfDay', 'savedNote', 'weekValues', 'nucesAll', 'factReceived', 'factTablet', 'factPocket', 'factSaved', 'shareLabel', 'appsAll', 'usedBy']) {
      expect(EN.stats[key], key).toBeTruthy();
      expect(DE.stats[key], key).toBeTruthy();
    }
    expect(JSON.stringify(DE.stats)).not.toMatch(/ß/);
  });
});

describe('what was removed', () => {
  it('is sent by nothing on the page: no lares/week, lares/apps or old tablet key', async () => {
    const { readdirSync, readFileSync } = await import('node:fs');
    const dir = new URL('../custom_components/lares/frontend/', import.meta.url);
    for (const file of readdirSync(dir).filter((f) => f.endsWith('.js'))) {
      const text = readFileSync(new URL(file, dir), 'utf8');
      expect(text, file).not.toMatch(/lares\/week|lares\/apps/);
      expect(text, file).not.toMatch(/child\??\.tablet\b/);
    }
  });
});
