// The statistics of one child, in Node with a fake DOM. Only invented names.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  StatisticsView,
  bigNumber,
  dayHours,
  devicesModel,
  heatLevel,
  heatMove,
  periodTitle,
  sentence,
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

function make(respond = () => Promise.resolve(answer()), options = {}) {
  const callWS = vi.fn(respond);
  const memory = options.memory ?? {};
  const container = new FakeElement('div');
  const view = new StatisticsView(container, callWS, { memory });
  view.update(options.view ?? VIEW, EN, 'en');
  return { view, callWS, memory, container };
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
    view.update({ ...VIEW }, EN, 'en');
    view.update({ ...VIEW }, DE, 'de');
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

  it('asks again when the child changes, and keeps period and offset', async () => {
    const { view, callWS } = make();
    await flush();
    view._line.earlier.click();
    await flush();
    const chips = byClass(view._chips, 'chip');
    expect(chips.map((c) => c.getAttribute('aria-pressed'))).toEqual(['true', 'false']);
    chips[1].click();
    await flush();
    expect(callWS).toHaveBeenLastCalledWith({ type: 'lares/statistics', period: 'week', offset: -1, child: 'sam' });
    expect(byClass(view._chips, 'chip').map((c) => c.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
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

  it('keeps the state in MEMORY and opens the page again where it was', async () => {
    const memory = {};
    const { view } = make(undefined, { memory });
    await flush();
    view._line.radios[3].click();
    await flush();
    view._line.earlier.click();
    expect(memory.statistics).toEqual({ period: 'year', offset: -1, child: 'alex' });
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

describe('the chips', () => {
  it('show a photo or a letter, with the name', async () => {
    const { view } = make();
    await flush();
    const [alex, sam] = byClass(view._chips, 'chip');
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
    ['day', 0, 'so far today, 8 min less than yesterday', 'bisher heute, 8 min weniger als gestern'],
    ['day', -1, 'on this day, 8 min less than the day before', 'an diesem Tag, 8 min weniger als am Tag davor'],
    ['week', 0, 'a day on average, 8 min less than last week by Thursday', 'pro Tag im Schnitt, 8 min weniger als in der letzten Woche bis Donnerstag'],
    ['week', -1, 'a day on average, 8 min less than the week before', 'pro Tag im Schnitt, 8 min weniger als in der Woche davor'],
    ['month', 0, 'a day on average, 8 min less than the 30 days before', 'pro Tag im Schnitt, 8 min weniger als in den 30 Tagen davor'],
    ['month', -1, 'a day on average, 8 min less than the month before', 'pro Tag im Schnitt, 8 min weniger als im Monat davor'],
    ['year', 0, 'a day on average, 8 min less than a year ago', 'pro Tag im Schnitt, 8 min weniger als vor einem Jahr'],
    ['year', -1, 'a day on average, 8 min less than the year before', 'pro Tag im Schnitt, 8 min weniger als im Jahr davor'],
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
    expect(sentence(a, { average: 70, before: null }, DE, 'de')).toBe('pro Tag im Schnitt, nichts zum Vergleichen');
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
    expect(view._sentence.textContent).toBe('a day on average, 8 min less than last week by Thursday');
    expect(view._line.title.textContent).toMatch(/^Jan 4\s*–\s*10$/);
    view.update(VIEW, DE, 'de');
    expect(view._sentence.textContent).toBe('pro Tag im Schnitt, 8 min weniger als in der letzten Woche bis Donnerstag');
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
    expect(columns[4].className).toContain('unknown-area');
    const legend = byClass(view._legend, 'legend')[0] ?? view._legend;
    expect(legend.children.map((c) => c.children[1].textContent)).toEqual(['Other', 'Always allowed apps', 'Average']);
  });

  it('use one colour, and no stack legend, where it is never known', async () => {
    const { view } = make(() => Promise.resolve(answer('week', {}, { always_allowed: [null, null, null, null, null, null, null] })));
    await flush();
    expect(view._legend.children.map((c) => c.children[1].textContent)).toEqual(['Average']);
    expect(byClass(view._bars.el, 'column')[0].children.filter((n) => n.tagName === 'I')).toHaveLength(1);
  });

  it('show the values of a week as a row below, and a dashed average', async () => {
    const { view } = make();
    await flush();
    expect(view._values.hidden).toBe(false);
    expect(view._values.children.map((c) => c.textContent)).toEqual(['1 h', '1 h 20', '1 h 10', '1 h 30', '–', '–', '–']);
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
    expect(view._sentence.textContent).toBe('Friday, January 8: No data');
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
    view.update(VIEW, DE, 'de');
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
    const rows = byClass(view._devicesList, 'device-share');
    expect(rows.map((r) => byClass(r, 'device-name')[0].textContent)).toEqual(['Tablet', 'Phone']);
    expect(rows.map((r) => byClass(r, 'value')[0].textContent)).toEqual(['67 % · 3 h 20 min', '33 % · 1 h 40 min']);
    expect(byClass(rows[0], 'bar')[0].children[0].style.width).toBe('67%');
  });

  it('are not shown with one device or none', () => {
    expect(devicesModel({ devices: [{ name: 'Tablet', minutes: 5 }] }, EN)).toBeNull();
    expect(devicesModel({ devices: [] }, EN)).toBeNull();
    expect(devicesModel({}, EN)).toBeNull();
  });
});

describe('the heat grid', () => {
  it('has the levels 0, 1–9, 10–19, 20–29 and 30 and more, and unknown', () => {
    expect([0, 1, 9, 10, 19, 20, 29, 30, 200].map(heatLevel)).toEqual([0, 1, 1, 2, 2, 3, 3, 4, 4]);
    expect(heatLevel(null)).toBeNull();
  });

  it('draws a button per cell with the shared classes and a label', async () => {
    const { view } = make();
    await flush();
    const cells = byClass(view._heatGrid, 'cell');
    expect(cells).toHaveLength(7 * 24);
    expect(cells.every((c) => c.tagName === 'BUTTON')).toBe(true);
    expect(cells[14].getAttribute('aria-label')).toBe('Monday, 14 to 15: 20 min');
    expect(cells[14].className).toBe('cell l3');
    expect(cells[0].className).toBe('cell');
    // Tuesday is unknown: hatched, not empty.
    expect(cells[24].className).toBe('cell unknown-area');
    expect(cells[24].getAttribute('aria-label')).toBe('Tuesday, 0 to 1: No data');
    expect(view._heatGrid.className).toBe('heat');
    expect(STYLE).not.toMatch(/\.cell\.l[1-4]\s*{/);
  });

  it('has one cell in the tab order and moves with the arrow keys', async () => {
    const { view } = make();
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
    press(1, 'ArrowDown');
    expect(globalThis.document.activeElement).toBe(cells[25]);
    press(25, 'End');
    expect(globalThis.document.activeElement).toBe(cells[47]);
    press(47, 'Home');
    expect(globalThis.document.activeElement).toBe(cells[24]);
    press(24, 'ArrowUp');
    expect(globalThis.document.activeElement).toBe(cells[0]);
    // At an edge it stays.
    press(0, 'ArrowLeft');
    expect(globalThis.document.activeElement).toBe(cells[0]);
    expect(press(0, 'a').preventDefault).not.toHaveBeenCalled();
    expect(heatMove('ArrowDown', 6, 3)).toEqual([6, 3]);
  });

  it('reads a cell into the readout line', async () => {
    const { view } = make();
    await flush();
    expect(view._readout.textContent).toBe('Average minutes per hour. Choose a cell to read it.');
    byClass(view._heatGrid, 'cell')[14].click();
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
    expect(model.heat.grid.rows[0].cells[14].label).toBe('Montag, 14 bis 15 Uhr: 20 min');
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
const STATE = { period: 'week', offset: 0, child: 'alex' };

describe('the apps', () => {
  it('are rows with a bar relative to the most used, the time and the change', async () => {
    const { view } = make(() => Promise.resolve(appsOf()));
    await flush();
    const { rows, since, note, noData } = appsBox(view);
    expect(view._apps.hidden).toBe(false);
    expect(view._appsTitle.textContent).toBe('Apps');
    expect(rows.map((r) => byClass(r, 'app-name')[0].textContent)).toEqual(['Drawpad', 'Clips', 'Quiz']);
    expect(rows.map((r) => byClass(r, 'value')[0].textContent)).toEqual(['1 h 30 min', '30 min', '10 min']);
    expect(rows.map((r) => byClass(r, 'bar')[0].children[0].style.width)).toEqual(['100%', '33%', '11%']);
    // The change is per day, and the always allowed app says so on its row.
    expect(rows.map((r) => byClass(r, 'app-note')[0].textContent)).toEqual(['+5 min a day · always allowed', '−3 min a day', 'no change']);
    expect(note.hidden).toBe(false);
    expect(note.textContent).toBe('Change a day against last week by Thursday.');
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
    view.update(VIEW, DE, 'de');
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
    expect(byClass(view._appsList, 'app-note')).toHaveLength(0);
    expect(view._appsNote.hidden).toBe(true);
    expect(statisticsModel(VIEW, STATE, appsOf({ apps: [] }), EN, 'en').apps.empty).toBe('No apps used.');
  });

  it('are not shown when the server sends none, and speak German', () => {
    expect(statisticsModel(VIEW, STATE, answer(), EN, 'en').apps).toBeNull();
    const de = statisticsModel(VIEW, STATE, appsOf(), DE, 'de').apps;
    expect(de.items.map((i) => i.change)).toEqual(['+5 min pro Tag', '−3 min pro Tag', 'keine Veränderung']);
    expect(de.items[0].allowed).toBe('immer erlaubt');
    expect(de.note).toBe('Veränderung pro Tag gegenüber in der letzten Woche bis Donnerstag.');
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
    expect(view._accountSentence.textContent).toBe('6 Nuces received, 4 Nuces spent');
    expect(view._accountBars.el.hidden).toBe(false);
    expect(view._accountNoData.hidden).toBe(true);
    // Side by side, not stacked; unknown days are hatched.
    const columns = view._accountBars._columns;
    expect(columns).toHaveLength(7);
    expect(columns[0].className).toBe('column');
    expect(columns[0].children.filter((c) => c.tagName === 'I')).toHaveLength(2);
    expect(columns[4].className).toContain('unknown-area');
    // The line follows the balance and is there for the known days only.
    expect(view._accountBars._series.hidden).toBe(false);
    expect(view._accountBars._series.children).toHaveLength(1);
    expect(view._accountLegend.children.map((c) => c.children[1].textContent)).toEqual(['Received', 'Spent', 'Balance']);
    expect(view._accountLegend.children[2].children[0].className).toBe('line');
  });

  it('reads a touched column with the balance of that day', async () => {
    const { view } = make(() => Promise.resolve(answer('week', {}, { nuces: NUCES_WEEK })));
    await flush();
    view._accountBars.show(2);
    expect(view._balanceText.textContent).toBe('2');
    expect(view._accountSentence.textContent).toBe('Wednesday, January 6: 4 Nuces received, 0 Nuces spent');
    // Below 0 it is drawn at 0 and read as it is.
    view._accountBars.show(1);
    expect(view._balanceText.textContent).toBe('-2');
    const points = view._accountBars._series.children[0].getAttribute('points').split(' ');
    expect(points[1].split(',')[1]).toBe('100');
    view._accountBars.show(4);
    expect(view._balanceText.textContent).toBe('–');
    expect(view._accountSentence.textContent).toBe('Friday, January 8: No data');
    view._accountBars.leave();
    expect(view._balanceText.textContent).toBe('2');
  });

  it('is the number and the sentence only for a day', () => {
    const model = account('day', { received: 3, tablet: 1, pocket_money: 0, balance: 5, in: [], out: [], stand: [] }, { columns: Array.from({ length: 24 }, (_, i) => i) });
    expect(model.chart).toBeNull();
    expect(model.hatched).toBe(false);
    expect(model.number).toBe('5');
    expect(model.sentence).toBe('3 Nuces received, 1 Nux spent');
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
    expect(model.chart.legend.map((l) => l.text)).toEqual(['Received', 'Spent', 'Balance']);
  });

  it('has the balance at the end of each month for a year, and no line', () => {
    const stand = [null, null, 4, 6, 6, -3, 2, 2, 2, 2, 2, 2];
    const zero = stand.map(() => 0);
    const model = account('year', { received: 9, tablet: 7, pocket_money: 0, balance: 2, in: zero, out: zero, stand }, { columns: months, now: 11 });
    expect(model.chart.side).toBe(false);
    expect(model.chart.line).toBeUndefined();
    // The chart never goes below 0; the reading says -3.
    expect(model.chart.columns[5]).toEqual([0]);
    expect(model.chart.read(5).number).toBe('-3');
    expect(model.chart.missing).toEqual([0, 1]);
    expect(model.chart.legend.map((l) => l.text)).toEqual(['Balance at the end of the month']);
    expect(model.number).toBe('2');
  });

  it('shows a balance below 0 as it is in the big number', () => {
    expect(account('week', { ...NUCES_WEEK, balance: -4 }).number).toBe('-4');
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
    expect(de.sentence).toBe('6 Nuces erhalten, 4 Nuces ausgegeben');
    expect(de.chart.legend.map((l) => l.text)).toEqual(['Erhalten', 'Ausgegeben', 'Guthaben']);
    expect(de.chart.read(2).text).toBe('Mittwoch, 6. Januar: 4 Nuces erhalten, 0 Nuces ausgegeben');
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
    for (const selector of ['\\.chip-name', '\\.device-name', '\\.app-name']) {
      expect(rule(selector), selector).toMatch(/min-width:\s*0;/);
      expect(rule(selector), selector).toMatch(/overflow-wrap:\s*anywhere;/);
    }
    expect(rule('\\.statistics \\.stat > span')).toMatch(/min-width:\s*0;/);
    expect(rule('\\.chip')).toMatch(/min-width:\s*0;/);
    expect(rule('\\.device-share')).toMatch(/flex-wrap:\s*wrap;/);
    expect(rule('\\.app-row')).toMatch(/flex-wrap:\s*wrap;/);
    const block = STYLE.slice(STYLE.indexOf('/* Statistics of one child'));
    const widths = [...block.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(?<![-\w])(?:min-|max-)?width:\s*(\d+)px/g)].map((m) => Number(m[1]));
    expect(widths.filter((w) => w > 288)).toEqual([]);
  });
});
