// The tab Statistics (ADR-0006, ADR-0010): screen time of one child over a
// period, the devices, the apps, the account of Nuces, when on a device and
// the latest bookings. /lares/statistics/<child> names the child,
// /lares/statistics/<child>/bookings is the full list of its bookings.
//
// statisticsModel() decides everything that is shown from the answer of
// `lares/statistics`; StatisticsView asks, drops late answers and puts the
// model into the DOM. Unknown is never 0: an unknown value is hatched or a dash.

import { Placeholder, EmptyState, button, element, focusedIn, holds } from './blocks.js';
import { emptyOrFirstTime } from './first-time.js';
import { Bars, PERIODS, legendItems, periodLine, shareRow } from './stats-blocks.js';
import { nut } from './nut.js';
import { AllBoxes, allModel, faceOf } from './statistics-all.js';
import { asLocale, childColor, errorCode, formatMinutes, letterOf, nucesText } from './page-today.js';
import { BookingsPage, LATEST, LatestBookings, bookingsMessage, dayKey, latestModel } from './statistics-bookings.js';
import { symbol } from './symbols.js';
import { fill } from './texts.js';

export const STATISTICS = 'statistics';
const BOOKINGS = 'bookings';

/** The address of the statistics, of a child, or of the bookings of a child. */
export function statisticsAddress(prefix, child = null, bookings = false) {
  const base = ['', ...String(prefix || '/lares').split('/').filter(Boolean), STATISTICS].join('/');
  if (!child) return base;
  return `${base}/${encodeURIComponent(child)}${bookings ? `/${BOOKINGS}` : ''}`;
}

function decoded(segment) {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

/**
 * What a route path below the panel names: the child (or null) and whether it
 * is the list of bookings. ``canonical`` are the segments after /statistics
 * the address should have; anything deeper that is no page is cut off.
 */
export function resolveStatisticsPath(path) {
  const [first, ...rest] = String(path ?? '').split('/').filter(Boolean);
  if (first !== STATISTICS || !rest.length) return { child: null, bookings: false, canonical: [] };
  const child = decoded(rest[0]);
  if (rest.length === 2 && rest[1] === BOOKINGS) return { child, bookings: true, canonical: rest };
  return { child, bookings: false, canonical: [rest[0]] };
}

const isNum = (v) => typeof v === 'number' && Number.isFinite(v);

export const DEFAULT_PERIOD = 'week';
// The hours a day shows at least; any hour with minutes widens it.
export const DAY_FROM = 6;
export const DAY_TO = 22;
export const WEEKDAYS = 7;
export const HOURS = 24;
// A chart of the hours of the week: where a level starts, in minutes.
export const HEAT_STEPS = [1, 10, 20, 30];
// The same question is asked again at most this often, however many views of
// the family arrive.
export const ASK_AGAIN = 5000;
// The labels under a month: the last 30 days by date, a month by its weeks.
const ROLLING_LABELS = [2, 15, 27];
const WEEK_STARTS = [0, 7, 14, 21, 28];

// -- words and dates -----------------------------------------------------------

const utc = (iso) => {
  const [y, m, d] = String(iso).split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
};
const format = (locale, options) => new Intl.DateTimeFormat(asLocale(locale).language, { ...options, timeZone: 'UTC' });

/** Monday is 0. */
export function weekdayName(index, locale, style = 'long') {
  return format(locale, { weekday: style }).format(new Date(Date.UTC(2024, 0, 1 + index)));
}

/** "1 h 10", "1 h", "8 min"; a dash for unknown, never 0. */
export function bigNumber(minutes, texts) {
  const t = texts.stats;
  if (!isNum(minutes)) return t.noValue;
  const total = Math.max(0, Math.round(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return fill(t.bigM, { m });
  return m === 0 ? fill(t.bigH, { h }) : fill(t.bigHM, { h, m });
}

/** The title between the arrows of the period line. */
export function periodTitle(answer, texts, locale) {
  const t = texts.stats;
  if (!answer) return '';
  const { period, rolling, start, end } = answer;
  if (rolling && period === 'month') return t.last30;
  if (rolling && period === 'year') return t.last12;
  if (period === 'day') return format(locale, { weekday: 'long', day: 'numeric', month: 'short' }).format(utc(start));
  if (period === 'week') {
    const f = format(locale, { day: 'numeric', month: 'short' });
    return f.formatRange ? f.formatRange(utc(start), utc(end)) : `${f.format(utc(start))} – ${f.format(utc(end))}`;
  }
  if (period === 'month') return format(locale, { month: 'long', year: 'numeric' }).format(utc(start));
  return format(locale, { year: 'numeric' }).format(utc(start));
}

/**
 * What a period is compared with: "yesterday", "the week before". ``words``:
 * German needs another case after "gegenüber".
 */
export function compareRef(answer, texts, locale, words = texts.stats.ref) {
  const { period, offset } = answer;
  const weekday = period === 'week' && offset === 0 && isNum(answer.now) ? weekdayName(answer.now, locale) : null;
  const key = `${period}${offset === 0 && (period !== 'week' || weekday) ? '0' : ''}`;
  return fill(words[key], { weekday });
}

/** The sentence after the number: "a day on average, 8 min less than …". */
export function sentence(answer, entry, texts, locale, comma = ', ') {
  const t = texts.stats;
  const { period, offset } = answer;
  const base = period === 'day' ? (offset === 0 ? t.soFarToday : t.onThisDay) : t.perDay;
  if (!isNum(entry.average) || !isNum(entry.before)) return `${base}${comma}${t.nothingToCompare}`;
  const ref = compareRef(answer, texts, locale);
  const diff = Math.round(entry.average) - Math.round(entry.before);
  const how = diff === 0 ? t.same : diff < 0 ? t.less : t.more;
  return `${base}${comma}${fill(how, { diff: formatMinutes(Math.abs(diff), texts), ref })}`;
}

// -- the chart -----------------------------------------------------------------

/** Whether a column of the running period is still to come: empty, not unknown. */
export function isAhead(answer, i) {
  return (answer.offset ?? 0) === 0 && isNum(answer.now) && i > answer.now;
}

const twoDigits = (hour) => String(hour).padStart(2, '0');
/** The name of an hour on an axis: every third, "06", "09". */
const hourTick = (hour) => (hour % 3 === 0 ? twoDigits(hour) : '');

/** The hours a day shows: 6 to 22, widened to any hour with minutes. */
export function dayHours(minutes) {
  let from = DAY_FROM;
  let to = DAY_TO;
  minutes.forEach((m, hour) => {
    if (isNum(m) && m > 0) {
      from = Math.min(from, hour);
      to = Math.max(to, hour);
    }
  });
  return Array.from({ length: to - from + 1 }, (_, i) => from + i);
}

export function columnNames(answer, at, texts, locale) {
  const { period, columns } = answer;
  const t = texts.stats;
  return at.map((i) => {
    const c = columns[i];
    if (period === 'day') {
      return { short: hourTick(c), long: fill(t.hourRange, { from: c, to: c + 1 }) };
    }
    if (period === 'year') {
      const d = utc(`${c}-01`);
      return {
        short: format(locale, { month: 'short' }).format(d),
        long: format(locale, { month: 'long', year: 'numeric' }).format(d),
      };
    }
    const d = utc(c);
    const long = format(locale, period === 'week' ? { weekday: 'long', day: 'numeric', month: 'long' } : { day: 'numeric', month: 'long' });
    // A month has too many days for a label each.
    const short =
      period === 'week'
        ? format(locale, { weekday: 'short' }).format(d)
        : answer.rolling
          ? ROLLING_LABELS.includes(i)
            ? format(locale, { day: 'numeric', month: 'short' }).format(d)
            : ''
          : WEEK_STARTS.includes(i)
            ? fill(t.dayOfMonth, { d: d.getUTCDate() })
            : '';
    return { short, long: long.format(d) };
  });
}

/**
 * The columns without a value: ``missing`` were there and are not known
 * (hatched), ``ahead`` are still to come (empty). Indexes into ``at``.
 */
export function gapsOf(answer, at, values) {
  const gaps = at.flatMap((i, c) => (isNum(values[i]) ? [] : [[i, c]]));
  return {
    missing: gaps.filter(([i]) => !isAhead(answer, i)).map(([, c]) => c),
    ahead: gaps.filter(([i]) => isAhead(answer, i)).map(([, c]) => c),
  };
}

/**
 * What the bars of the box need. A column is stacked (*other*, *always allowed
 * apps*) only where the server knows both; else it is one bar in one colour.
 */
export function chartModel(answer, entry, texts, locale) {
  const t = texts.stats;
  const minutes = entry.minutes ?? [];
  const always = entry.always_allowed ?? [];
  const at = answer.period === 'day' ? dayHours(minutes) : minutes.map((_, i) => i);
  const names = columnNames(answer, at, texts, locale);
  let stacked = false;
  const columns = at.map((i) => {
    const total = minutes[i];
    if (isNum(total) && isNum(always[i])) {
      stacked = true;
      const allowed = Math.min(Math.max(always[i], 0), total);
      return [total - allowed, allowed];
    }
    return [isNum(total) ? total : null];
  });
  const { missing, ahead } = gapsOf(answer, at, minutes);
  const now = at.indexOf(answer.now);
  const average = answer.period !== 'day' && isNum(entry.average) ? entry.average : undefined;
  const bigAverage = bigNumber(entry.average, texts);
  const rest = { number: bigAverage, text: sentence(answer, entry, texts, locale) };
  return {
    label: t.screenTime,
    columns,
    stacked,
    colors: ['var(--accent)', 'var(--present)'],
    average,
    // Only a day has a line for now; else the running column is named in bold.
    ...(now < 0 ? {} : answer.period === 'day' ? { now, current: null } : { current: now }),
    labels: names.map((n) => n.short),
    missing,
    ahead,
    rest,
    read: (c) => {
      const i = at[c];
      const value = minutes[i];
      const label = names[c].long;
      if (!isNum(value)) return { number: t.noValue, text: `${label}: ${ahead.includes(c) ? t.toCome : t.noData}` };
      const allowed = columns[c].length === 2 ? columns[c][1] : null;
      return {
        number: bigNumber(value, texts),
        text: allowed === null ? label : fill(t.readAllowed, { label, allowed: formatMinutes(allowed, texts) }),
      };
    },
    // A week also shows every day as a row below the bars.
    values: answer.period === 'week' ? minutes.map((m, i) => (isNum(m) ? bigNumber(m, texts) : ahead.includes(i) ? '' : t.noValue)) : null,
    legend: [
      ...(stacked
        ? [
            { text: t.legendOther, color: 'var(--accent)' },
            { text: t.legendAllowed, color: 'var(--present)' },
          ]
        : []),
      ...(average !== undefined ? [{ text: t.legendAverage, color: 'var(--primary-text-color)', dashed: true }] : []),
      ...(missing.length ? [{ text: t.legendNoData, unknown: true }] : []),
    ],
    hourNote: answer.period === 'day',
  };
}

// -- apps ------------------------------------------------------------------------

/** Since when the apps are written down, for a period that starts before. */
export function appsSince(since, texts, locale) {
  return fill(texts.stats.appsSince, { date: format(locale, { day: 'numeric', month: 'short' }).format(utc(since)) });
}

/**
 * The apps of the period. ``null`` when the server sent none (an answer
 * without the field). Hatched when nothing is written down at all or the
 * whole period lies before the first day; else the list, with the sentence
 * where the period starts earlier than that day.
 */
export function appsModel(answer, entry, texts, locale) {
  if (!Array.isArray(entry.apps)) return null;
  const t = texts.stats;
  const since = typeof entry.apps_since === 'string' && entry.apps_since ? entry.apps_since : null;
  const model = { title: t.apps, noData: t.noData, items: [], empty: null, since: null, note: null };
  if (since === null || String(answer.end) < since) return { ...model, hatched: true };
  const most = Math.max(0, ...entry.apps.map((app) => (isNum(app.minutes) ? app.minutes : 0)));
  model.hatched = false;
  model.items = entry.apps.map((app) => {
    const name = typeof app.name === 'string' && app.name.trim() ? app.name.trim() : t.noValue;
    const known = isNum(app.minutes);
    const change = isNum(app.change) ? Math.round(app.change) : null;
    const how =
      change === null
        ? null
        : change === 0
          ? t.changeSame
          : fill(change > 0 ? t.changeUp : t.changeDown, { diff: formatMinutes(Math.abs(change), texts) });
    return {
      name,
      share: known && most > 0 ? app.minutes / most : 0,
      icon: app.always_allowed === true ? 'star' : 'apps',
      time: bigNumber(app.minutes, texts),
      change: how,
      allowed: app.always_allowed === true ? t.appAllowed : null,
    };
  });
  if (!model.items.length) model.empty = t.noApps;
  if (String(answer.start) < since) {
    model.since = appsSince(since, texts, locale);
  }
  if (model.items.some((item) => item.change !== null)) model.note = fill(t.changeNote, { ref: compareRef(answer, texts, locale, t.against) });
  return model;
}

// -- the account of Nuces --------------------------------------------------------

/**
 * The account of the period: the balance at its end, what came in and went
 * out, and for week, month and year a chart. ``null`` when the server sent no
 * account. A day has the number and the sentence only. A balance below 0 is
 * read as it is; the chart draws it at 0.
 */
export function accountModel(answer, entry, texts, locale) {
  const n = entry.nuces;
  if (!n || !isNum(n.received)) return null;
  const t = texts.stats;
  const period = answer.period;
  // A minus sign, not a hyphen.
  const balance = (value) => (isNum(value) ? String(value).replace('-', '−') : t.noValue);
  const spent = (isNum(n.tablet) ? n.tablet : 0) + (isNum(n.pocket_money) ? n.pocket_money : 0);
  const where =
    (answer.offset ?? 0) === 0
      ? t.accountNow
      : fill(t.accountThen, { date: format(locale, { day: 'numeric', month: 'short' }).format(utc(answer.end)) });
  const plain = fill(t.accountSentence, { where, received: n.received, spent });
  const taken = isNum(n.taken) ? n.taken : 0;
  const rest = {
    number: balance(n.balance),
    // What was taken away is in no bar, so it is said.
    text: !isNum(n.balance) ? t.noData : taken ? fill(t.accountTaken, { sentence: plain, taken }) : plain,
  };
  const model = { title: t.account, number: rest.number, sentence: rest.text, chart: null, values: null, hatched: false, noData: t.noData };
  if (period === 'day') return model;
  const incoming = Array.isArray(n.in) ? n.in : [];
  const outgoing = Array.isArray(n.out) ? n.out : [];
  const stand = Array.isArray(n.stand) ? n.stand : [];
  const year = period === 'year';
  if (!(year ? stand : incoming).some(isNum)) return { ...model, hatched: true };
  const at = stand.map((_, i) => i);
  const names = columnNames(answer, at, texts, locale);
  const { missing, ahead } = gapsOf(answer, at, year ? stand : incoming);
  // The balance of each day under the days, as the time in the other chart.
  if (period === 'week') model.values = at.map((i) => (ahead.includes(i) ? '' : balance(stand[i])));
  model.chart = {
    label: t.account,
    columns: year
      ? stand.map((v) => [isNum(v) ? Math.max(v, 0) : null])
      : at.map((i) => [isNum(incoming[i]) ? incoming[i] : null, isNum(outgoing[i]) ? outgoing[i] : null]),
    side: !year,
    line: year ? undefined : stand,
    current: at.includes(answer.now) ? answer.now : undefined,
    labels: names.map((name) => name.short),
    missing,
    ahead,
    rest,
    colors: ['var(--accent)', 'var(--present)'],
    read: (c) => {
      const label = names[c].long;
      if (ahead.includes(c)) return { number: t.noValue, text: `${label}: ${t.toCome}` };
      if (missing.includes(c)) return { number: t.noValue, text: `${label}: ${t.noData}` };
      return {
        number: balance(stand[c]),
        text: fill(t.accountRead, { label, received: nucesText(incoming[c] ?? 0, texts), spent: nucesText(outgoing[c] ?? 0, texts) }),
      };
    },
    legend: [
      ...(year
        ? [{ text: t.legendMonthEnd, color: 'var(--accent)' }]
        : [
            { text: t.legendReceived, color: 'var(--accent)' },
            { text: t.legendSpent, color: 'var(--present)' },
            { text: t.legendBalance, color: 'var(--primary-text-color)', line: true },
          ]),
      ...(missing.length ? [{ text: t.legendNoData, unknown: true }] : []),
    ],
  };
  return model;
}

// -- devices and the hours of the week ------------------------------------------

/** Per device its share of the screen time; only with two or more devices. */
export function devicesModel(entry, texts) {
  const devices = Array.isArray(entry.devices) ? entry.devices : [];
  if (devices.length < 2) return null;
  const sum = devices.reduce((s, d) => s + (isNum(d.minutes) ? d.minutes : 0), 0);
  return devices.map((d) => {
    const known = isNum(d.minutes);
    const share = known && sum > 0 ? d.minutes / sum : 0;
    const name = typeof d.name === 'string' && d.name.trim() ? d.name.trim() : texts.today.tablet;
    return {
      name,
      share,
      percent: known ? fill(texts.stats.percent, { n: Math.round(share * 100) }) : texts.stats.noValue,
      time: bigNumber(d.minutes, texts),
    };
  });
}

/** 0 for no minutes, 1 to 4 for 1–9, 10–19, 20–29, 30 and more; null unknown. */
export function heatLevel(minutes) {
  if (!isNum(minutes)) return null;
  if (minutes < HEAT_STEPS[0]) return 0;
  return HEAT_STEPS.filter((step) => minutes >= step).length;
}

/** The weekday the running period ends with (today), Monday is 0; or null. */
function weekdayOfToday(answer) {
  if ((answer.offset ?? 0) !== 0) return null;
  return answer.period === 'week' ? answer.now : (utc(answer.end).getUTCDay() + 6) % 7;
}

/**
 * The grid weekday x hour, or null for a day or without any known hour. It
 * shows the hours of dayHours(). A row has its ``cells``, one per hour, null
 * where nothing is known, and ``gaps``, the runs of those: unknown (hatched) or
 * ``ahead``, still to come (empty).
 */
export function heatModel(answer, entry, texts, locale) {
  const grid = entry.heat;
  if (answer.period === 'day' || !Array.isArray(grid) || grid.length !== WEEKDAYS) return null;
  if (!grid.some((row) => row?.some(isNum))) return null;
  const t = texts.stats;
  const hours = dayHours(Array.from({ length: HOURS }, (_, hour) => Math.max(0, ...grid.map((row) => row?.[hour] ?? 0))));
  const today = weekdayOfToday(answer);
  const rows = grid.map((row, weekday) => {
    const name = weekdayName(weekday, locale);
    const cells = hours.map((hour) => {
      const minutes = row?.[hour];
      if (!isNum(minutes)) return null;
      const range = fill(t.hourRange, { from: hour, to: hour + 1 });
      const value = formatMinutes(minutes, texts);
      return {
        minutes,
        level: heatLevel(minutes),
        when: `${name}, ${range}`,
        value,
        label: fill(t.heatLabel, { weekday: name, hours: range, value }),
      };
    });
    // Today is known up to now: the rest of its row is still to come.
    const ahead = (answer.period === 'week' && isAhead(answer, weekday)) || (weekday === today && cells.some(Boolean));
    const gaps = [];
    cells.forEach((cell, c) => {
      if (cell) return;
      const last = gaps.at(-1);
      if (last && last.from + last.span === c) last.span += 1;
      else gaps.push({ from: c, span: 1, ahead, label: fill(t.heatRow, { weekday: name, value: t.noData }) });
    });
    return { weekday: name, short: weekdayName(weekday, locale, 'short'), cells, gaps };
  });
  return { hours, ticks: hours.map(hourTick), rows };
}

/** The steps of the grid: "0", "1–9" … "30+ min", and what hatched means. */
export function heatLegend(texts) {
  const t = texts.stats;
  const steps = HEAT_STEPS.map((from, i) => (i + 1 < HEAT_STEPS.length ? `${from}–${HEAT_STEPS[i + 1] - 1}` : fill(t.heatMost, { steps: `${from}+` })));
  return [
    { text: '0', level: 0, color: 'var(--soft)' },
    ...steps.map((text, i) => ({ text, level: i + 1 })),
    { text: t.legendNoData, unknown: true },
  ];
}

/**
 * The cell a key moves to in the grid, or null for a key that does not move.
 * ``rows`` are the rows of cells; a place without a cell is jumped over, and
 * without one further on the focus stays.
 */
export function heatMove(key, row, col, rows) {
  const width = rows[0].length;
  const [down, right, r, c] = {
    ArrowLeft: [0, -1, row, col - 1],
    ArrowRight: [0, 1, row, col + 1],
    ArrowUp: [-1, 0, row - 1, col],
    ArrowDown: [1, 0, row + 1, col],
    Home: [0, 1, row, 0],
    End: [0, -1, row, width - 1],
  }[key] ?? [0, 0];
  if (!down && !right) return null;
  for (let y = r, x = c; y >= 0 && y < rows.length && x >= 0 && x < width; y += down, x += right) {
    if (rows[y][x]) return [y, x];
  }
  return [row, col];
}

// -- the whole view ------------------------------------------------------------

export const INITIAL_STATE = Object.freeze({ period: DEFAULT_PERIOD, offset: 0, child: null });

/** The children a parent can choose from; a child sees no chips. */
export function chipsModel(view) {
  const children = view?.children ?? [];
  if (view?.parent !== true || children.length < 2) return [];
  return children.map((child) => ({
    id: child.id,
    name: child.name,
    letter: letterOf(child.name),
    color: childColor(child.color),
    picture: typeof child.picture === 'string' && child.picture ? child.picture : null,
  }));
}

/**
 * The child shown: the one of the address while it exists. None (*All*) for a
 * parent with two or more children who names no child; everybody else sees the
 * first, which for a child is itself.
 */
export function chosenChild(view, chosen) {
  const children = view?.children ?? [];
  const found = children.find((c) => c.id === chosen);
  if (found) return found.id;
  return chipsModel(view).length ? null : (children[0]?.id ?? null);
}

const statisticsKey = (state) => JSON.stringify(statisticsMessage(state));

/** The command for the state. */
export function statisticsMessage(state) {
  return { type: 'lares/statistics', period: state.period, offset: state.offset, ...(state.child ? { child: state.child } : {}) };
}

/**
 * Everything the view shows. ``answer`` is undefined while loading and null
 * after a failure; ``view`` is the view of the family.
 */
export function statisticsModel(view, state, answer, texts, locale) {
  const t = texts.stats;
  const line = {
    period: state.period,
    title: periodTitle(answer, texts, locale),
    back: Boolean(answer?.back),
    next: state.offset < 0,
    chips: chipsModel(view).map((chip) => ({ ...chip, pressed: chip.id === state.child })),
  };
  // *All* comes first, and only where there are chips at all.
  if (line.chips.length) line.chips.unshift({ all: true, id: null, name: t.all, pressed: state.child === null });
  if (view === undefined) return { loading: true, line };
  if (view === null) return { empty: { text: texts.today.notLoaded }, line };
  if (!(view.children ?? []).length) return { empty: { text: texts.today.noChildren }, line };
  if (answer === undefined) return { loading: true, line };
  if (answer === null) return { failed: t.failed, line };
  if (state.child === null && line.chips.length) {
    return { line, all: allModel(chipsModel(view), answer, texts, locale) };
  }
  const entry = (answer.children ?? []).find((c) => c.child === state.child) ?? answer.children?.[0];
  if (!entry) return { failed: t.failed, line };
  const none = !(entry.minutes ?? []).some(isNum);
  // Without a device there is nothing that could be measured.
  const noData = Array.isArray(entry.devices) && !entry.devices.length ? t.noDevice : t.noData;
  const nuces = entry.nuces;
  const released = isNum(nuces?.minutes_released) && nuces.minutes_released > 0 ? nuces.minutes_released : null;
  const apps = appsModel(answer, entry, texts, locale);
  return {
    line,
    none,
    noData,
    screen: {
      title: t.screenTime,
      number: bigNumber(entry.average, texts),
      sentence: sentence(answer, entry, texts, locale),
      chart: none ? null : chartModel(answer, entry, texts, locale),
      released: released === null ? null : { text: fill(t.released, { minutes: formatMinutes(released, texts) }), note: t.releasedNote },
    },
    apps: apps && { ...apps, noData },
    account: accountModel(answer, entry, texts, locale),
    devices: none ? null : devicesModel(entry, texts) && { title: t.devices, items: devicesModel(entry, texts) },
    heat:
      answer.period === 'day'
        ? null
        : { title: t.heatTitle, hint: t.heatHint, legend: heatLegend(texts), grid: none ? null : heatModel(answer, entry, texts, locale) },
  };
}

// -- the DOM ---------------------------------------------------------------------

/** One short text per column, below the chart. */
function valueCells(values) {
  return values.map((value) => {
    const cell = element('span');
    cell.textContent = value;
    return cell;
  });
}

/**
 * The view in a container. ``callWS`` sends a command and resolves with its
 * result or rejects, as ``hass.callWS`` does. ``options``: ``navigate`` and
 * ``icon`` for the empty state, ``memory`` an object that outlives the view
 * (only period and offset: the address decides the child).
 * ``update(view, texts, locale, extra)`` takes the view of the family.
 */
export class StatisticsView {
  constructor(container, callWS, options = {}) {
    this._callWS = callWS;
    this._navigate = options.navigate;
    this._memory = options.memory ?? {};
    const saved = this._memory.statistics ?? {};
    this._state = {
      period: PERIODS.includes(saved.period) ? saved.period : DEFAULT_PERIOD,
      offset: Number.isInteger(saved.offset) && saved.offset <= 0 ? saved.offset : 0,
      child: null,
    };
    this._address = { child: null, bookings: false };
    this._answer = undefined;
    this._asked = null;
    this._seq = 0;
    this._latest = undefined;
    this._latestCode = null;
    this._latestAsked = null;
    this._latestSeq = 0;
    this._title = '';
    this._words = null;

    this.root = element('div', 'view statistics');
    this._latestBox = new LatestBookings(
      () => this._navigate?.({ path: statisticsAddress(this._prefix, this._state.child, true) }),
      () => {
        this._askLatest(true);
        this._latestBox.focusTitle();
      },
    );
    this._bookings = new BookingsPage(callWS, options);
    this._placeholder = new Placeholder(['box', 'box']);
    this._empty = new EmptyState(options.icon, options.navigate, callWS);
    this._chips = element('div', 'chips');
    this._chips.setAttribute('role', 'group');
    this._line = periodLine({
      period: this._state.period,
      left: this._chips,
      onPeriod: (period) => this._go({ period, offset: 0 }),
      onStep: (step) => this._go({ offset: Math.min(0, this._state.offset + step) }),
    });
    this._buildBoxes();
    this._all = new AllBoxes((child) => this._navigate?.({ path: statisticsAddress(this._prefix, child) }));
    this.root.append(this._placeholder.el, this._empty.el, this._line.el, this._failed, this._grid, this._all.el, this._bookings.el);
    container.append(this.root);
  }

  _buildBoxes() {
    this._failed = element('div', 'box stats-failed');
    this._failedText = element('p');
    const retry = button('button', () => {
      this._ask();
      // The button is gone while it asks.
      this._line.title.focus();
    });
    this._failed.append(this._failedText, retry);
    this._retry = retry;

    this._grid = element('div', 'stats-grid');
    // Screen time
    this._screen = element('section', 'box two-thirds');
    this._screenTitle = element('h2');
    const stat = element('div', 'stat');
    this._number = element('span', 'number');
    this._sentence = element('span', 'small');
    stat.append(this._number, this._sentence);
    this._released = element('p', 'released small');
    this._releasedText = element('strong');
    this._releasedNote = element('span');
    this._released.append(this._releasedText, this._releasedNote);
    this._bars = new Bars({ number: this._number, sentence: this._sentence });
    this._values = element('div', 'values');
    this._legend = element('div', 'legend');
    this._hourNote = element('p', 'small');
    this._noData = element('div', 'no-data unknown-area');
    this._noDataText = element('span');
    this._noData.append(this._noDataText);
    this._screen.append(this._screenTitle, stat, this._noData, this._bars.el, this._values, this._legend, this._released, this._hourNote);
    // Devices
    this._devices = element('section', 'box third');
    this._devicesTitle = element('h2');
    this._devicesList = element('div', 'device-shares');
    this._devices.append(this._devicesTitle, this._devicesList);
    // Apps
    this._apps = element('section', 'box third');
    this._appsTitle = element('h2');
    this._appsList = element('div', 'app-list');
    this._appsNoData = element('div', 'no-data unknown-area');
    this._appsNoDataText = element('span');
    this._appsNoData.append(this._appsNoDataText);
    this._appsEmpty = element('p', 'small');
    this._appsSince = element('p', 'small');
    this._appsNote = element('p', 'small');
    this._apps.append(this._appsTitle, this._appsNoData, this._appsList, this._appsEmpty, this._appsNote, this._appsSince);
    // The account of Nuces
    this._account = element('section', 'box two-thirds');
    this._accountTitle = element('h2');
    const balance = element('div', 'stat');
    this._balance = element('span', 'number nut');
    this._balanceText = element('span');
    this._balance.append(nut('account-nut'), this._balanceText);
    this._accountSentence = element('span', 'small');
    balance.append(this._balance, this._accountSentence);
    this._accountBars = new Bars({ number: this._balanceText, sentence: this._accountSentence });
    this._accountValues = element('div', 'values');
    this._accountValues.setAttribute('role', 'group');
    this._accountLegend = element('div', 'legend');
    this._accountNoData = element('div', 'no-data unknown-area');
    this._accountNoDataText = element('span');
    this._accountNoData.append(this._accountNoDataText);
    this._account.append(this._accountTitle, balance, this._accountNoData, this._accountBars.el, this._accountValues, this._accountLegend);
    // When on a device
    this._heat = element('section', 'box two-thirds');
    this._heatTitle = element('h2');
    this._heatGrid = element('div', 'heat');
    this._heatGrid.setAttribute('role', 'group');
    this._readout = element('p', 'readout small');
    this._readout.setAttribute('aria-live', 'polite');
    this._heatLegend = element('div', 'legend');
    this._heatNoData = element('div', 'no-data unknown-area');
    this._heatNoDataText = element('span');
    this._heatNoData.append(this._heatNoDataText);
    this._heat.append(this._heatTitle, this._readout, this._heatNoData, this._heatGrid, this._heatLegend);
    // Two thirds and one third, pair by pair; on a phone in this order.
    this._grid.append(this._screen, this._devices, this._heat, this._apps, this._account, this._latestBox.el);
  }

  /**
   * ``extra``: ``active`` (false while another tab shows), ``prefix``, and
   * ``at``, what the address names (resolveStatisticsPath).
   */
  update(view, texts, locale, extra = {}) {
    const previous = this._view;
    this._view = view;
    this._texts = texts;
    this._locale = locale;
    this._prefix = extra.prefix;
    const active = extra.active !== false;
    let at = extra.at ?? { child: null, bookings: false };
    const children = view?.children ?? [];
    if (at.child && children.length && !children.some((c) => c.id === at.child)) {
      // An unknown child, or a sibling at the address of a child, who only
      // sees itself: the statistics without a child, in place of the address.
      if (active) this._navigate?.({ path: statisticsAddress(this._prefix), replace: true });
      at = { child: null, bookings: false };
    }
    this._address = at;
    const child = chosenChild(view, at.child);
    if (child !== this._state.child) this._state = { ...this._state, child };
    this._active = active && !at.bookings;
    if (this._active) {
      if (statisticsKey(this._state) !== this._asked) this._ask();
      else this._askAgain();
      // A booking made on Today, or by a parent elsewhere, shows up.
      if (view !== previous) this._askLatest(true);
    }
    this._bookings.update({
      view,
      texts,
      locale,
      child,
      back: statisticsAddress(this._prefix, child),
      active: active && at.bookings && Boolean(child),
    });
    this._render();
  }

  _go(change) {
    this._state = { ...this._state, ...change };
    if (statisticsKey(this._state) !== this._asked) this._ask();
    this._render();
  }

  // The address decides the child: a chip only navigates.
  _choose(child) {
    if (child !== this._state.child) this._navigate?.({ path: statisticsAddress(this._prefix, child) });
  }

  // The latest bookings up to the end of the period of the answer.
  async _askLatest(again) {
    const until = this._answer?.end;
    if (!until || !this._state.child) return;
    const message = bookingsMessage({ child: this._state.child, until, limit: LATEST });
    const key = JSON.stringify(message);
    if (!again && key === this._latestAsked) return;
    this._latestAsked = key;
    const mine = ++this._latestSeq;
    // A new question shows nothing old; asking the same again keeps the rows.
    if (this._latest === null || this._latestKey !== key) this._latest = undefined;
    this._latestKey = key;
    this._render();
    let entries;
    let code = null;
    try {
      entries = (await this._callWS(message))?.bookings ?? [];
    } catch (error) {
      entries = null;
      code = errorCode(error) ?? 'other';
    }
    if (mine !== this._latestSeq) return;
    this._latest = entries;
    this._latestCode = code;
    this._render();
  }

  // Another view of the family or another day: the same question may have
  // another answer. At once, or as soon as ASK_AGAIN has passed.
  _askAgain() {
    if (this._view === this._askedView && dayKey(new Date()) === this._askedDay) return;
    if (this._again) return;
    const wait = Math.max(0, this._askedAt + ASK_AGAIN - Date.now());
    if (!wait) {
      this._ask(true);
      return;
    }
    this._again = setTimeout(() => {
      this._again = null;
      // Another tab shows: the next update() asks.
      if (this._active) this._askAgain();
    }, wait);
  }

  // A late answer to an older question is dropped. ``again``: the same
  // question, so the old answer stays until the new one is there, also when
  // there is none.
  async _ask(again = false) {
    const children = this._view?.children ?? [];
    if (!children.length) return;
    clearTimeout(this._again);
    this._again = null;
    this._asked = statisticsKey(this._state);
    this._askedView = this._view;
    this._askedDay = dayKey(new Date());
    this._askedAt = Date.now();
    const mine = ++this._seq;
    if (!again) {
      this._answer = undefined;
      this._render();
    }
    let answer;
    try {
      answer = await this._callWS(statisticsMessage(this._state));
    } catch {
      answer = null;
    }
    if (mine !== this._seq) return;
    if (answer || !again || !this._answer) this._answer = answer ?? null;
    this._render();
    this._askLatest(false);
  }

  _render() {
    if (!this._texts) return;
    this._memory.statistics = { period: this._state.period, offset: this._state.offset };
    const model = statisticsModel(this._view, this._state, this._answer, this._texts, this._locale);
    this._model = model;
    this._empty.show(emptyOrFirstTime(model, this._view, this._texts, this._prefix));
    // The list of bookings is a page of its own: nothing of the statistics.
    const behind = this._address.bookings && !model.empty && Boolean(this._state.child);
    // What had the focus goes with its page: it moves on to the other one.
    const focused = focusedIn(this.root);
    const turned = behind !== !this._bookings.el.hidden && holds(this.root, focused);
    const onTile = !this._all.el.hidden && holds(this._all.el, focused);
    this._bookings.el.hidden = !behind;
    if (behind) {
      this._placeholder.show(false, this._texts.loading);
      this._line.el.hidden = true;
      this._failed.hidden = true;
      this._grid.hidden = true;
      this._all.el.hidden = true;
      this.root.setAttribute('aria-busy', 'false');
      if (turned) this._bookings.focusTitle();
      return;
    }
    this._placeholder.show(Boolean(model.loading), this._texts.loading);
    const shown = !model.empty;
    this._line.el.hidden = !shown;
    if (shown) this._renderLine(model.line);
    this._failed.hidden = !model.failed;
    if (model.failed) {
      this._failedText.textContent = model.failed;
      this._retry.textContent = this._texts.tryAgain;
    }
    this._grid.hidden = !model.screen;
    if (model.screen) this._renderBoxes(model);
    this._all.el.hidden = !model.all;
    if (model.all) this._all.update(model.all);
    this.root.setAttribute('aria-busy', String(Boolean(model.loading)));
    // Back from the list: to the button that led there, if it is there yet.
    if (turned && !(model.screen && this._latestBox.focusAll())) this._line.title.focus();
    // A tile led to its child and is gone.
    if (onTile && !model.all) this._line.title.focus();
  }

  _renderLine(line) {
    if (line.title || this._answer !== undefined) this._title = line.title;
    this._line.update({ language: asLocale(this._locale).language, period: line.period, title: this._title, back: line.back, next: line.next });
    this._chips.hidden = !line.chips.length;
    this._chips.setAttribute('aria-label', this._texts.stats.children);
    const key = JSON.stringify(line.chips.map(({ pressed, ...chip }) => chip));
    if (key !== this._chipsKey) {
      this._chipsKey = key;
      this._chipButtons = line.chips.map((chip) => {
        const el = button('chip', () => this._choose(chip.id));
        el.dataset.value = chip.all ? 'all' : chip.id;
        const name = element('span', 'chip-name');
        name.textContent = chip.name;
        el.append(chip.all ? symbol('account-group') : faceOf(chip), name);
        return el;
      });
      this._chips.replaceChildren(...this._chipButtons);
    }
    line.chips.forEach((chip, i) => this._chipButtons[i].setAttribute('aria-pressed', String(chip.pressed)));
  }

  _renderBoxes(model) {
    const { screen } = model;
    this._screenTitle.textContent = screen.title;
    this._released.hidden = !screen.released;
    if (screen.released) {
      this._releasedText.textContent = screen.released.text;
      this._releasedNote.textContent = screen.released.note;
    }
    const chart = screen.chart;
    this._noData.hidden = Boolean(chart);
    this._bars.el.hidden = !chart;
    this._values.hidden = !chart?.values;
    this._legend.hidden = !chart?.legend.length;
    this._hourNote.hidden = !chart?.hourNote;
    if (!chart) {
      // Never zeros: one hatched area in place of the chart.
      this._number.textContent = screen.number;
      this._sentence.textContent = screen.sentence;
      this._noDataText.textContent = model.noData;
    } else {
      this._bars.update({ ...chart, stack: true });
      if (chart.values) this._values.replaceChildren(...valueCells(chart.values));
      this._legend.replaceChildren(...legendItems(chart.legend));
      this._hourNote.textContent = chart.hourNote ? this._texts.stats.hourNote : '';
    }

    this._devices.hidden = !model.devices;
    // Nothing beside it: the box takes the whole row, without a hole.
    this._screen.className = model.devices ? 'box two-thirds' : 'box wide';
    if (model.devices) {
      this._devicesTitle.textContent = model.devices.title;
      this._devicesList.replaceChildren(
        ...model.devices.items.map((item) =>
          shareRow({ kind: 'device', icon: 'tablet', name: item.name, parts: [{ share: item.share }], value: item.percent, small: item.time }),
        ),
      );
    }

    // A day has no grid of weekdays beside the apps.
    this._apps.className = model.heat ? 'box third' : 'box wide';
    this._renderApps(model.apps);
    this._renderAccount(model.account);
    this._heat.hidden = !model.heat;
    if (model.heat) this._renderHeat(model.heat, model.noData);
    this._latestBox.show(
      latestModel(this._latest, this._state.child, this._view, this._texts, this._locale, {
        code: this._latestCode,
        offset: this._state.offset,
      }),
    );
  }

  _renderApps(apps) {
    this._apps.hidden = !apps;
    if (!apps) return;
    this._appsTitle.textContent = apps.title;
    this._appsNoData.hidden = !apps.hatched;
    this._appsNoDataText.textContent = apps.noData;
    this._appsList.hidden = apps.hatched;
    this._appsEmpty.hidden = apps.hatched || !apps.empty;
    this._appsEmpty.textContent = apps.empty ?? '';
    this._appsNote.hidden = !apps.note;
    this._appsNote.textContent = apps.note ?? '';
    this._appsSince.hidden = !apps.since;
    this._appsSince.textContent = apps.since ?? '';
    this._appsList.replaceChildren(
      ...apps.items.map((item) =>
        shareRow({ kind: 'app', icon: item.icon, name: item.name, tag: item.allowed, parts: [{ share: item.share }], value: item.time, small: item.change }),
      ),
    );
  }

  _renderAccount(account) {
    this._account.hidden = !account;
    if (!account) return;
    this._accountTitle.textContent = account.title;
    const chart = account.chart;
    this._accountNoData.hidden = !account.hatched;
    this._accountNoDataText.textContent = account.noData;
    this._accountBars.el.hidden = !chart;
    this._accountLegend.hidden = !chart;
    this._accountValues.hidden = !account.values;
    if (!chart) {
      this._balanceText.textContent = account.number;
      this._accountSentence.textContent = account.sentence;
      return;
    }
    this._accountBars.update(chart);
    if (account.values) {
      this._accountValues.setAttribute('aria-label', this._texts.stats.balanceByDay);
      this._accountValues.replaceChildren(...valueCells(account.values));
    }
    this._accountLegend.replaceChildren(...legendItems(chart.legend));
  }

  _renderHeat(heat, noData) {
    this._heatTitle.textContent = heat.title;
    this._heatNoData.hidden = Boolean(heat.grid);
    this._heatGrid.hidden = !heat.grid;
    this._heatLegend.hidden = !heat.grid;
    this._readout.hidden = !heat.grid;
    if (!heat.grid) {
      this._heatNoDataText.textContent = noData;
      return;
    }
    const key = JSON.stringify(heat);
    if (key !== this._heatKey) {
      this._heatKey = key;
      const focused = holds(this._heatGrid, focusedIn(this.root));
      const { rows, ticks } = heat.grid;
      this._readout.textContent = heat.hint;
      this._heatLegend.replaceChildren(...legendItems(heat.legend));
      this._cells = rows.map((row, r) => row.cells.map((cell, c) => cell && this._cell(cell, r, c)));
      this._heatGrid.style.setProperty('--hours', String(ticks.length));
      // A row per weekday: its name, its cells and gaps; the hours below.
      const nodes = rows.flatMap((row, r) => {
        const name = element('span', 'day-name');
        name.setAttribute('aria-hidden', 'true');
        name.textContent = row.short;
        const gaps = new Map(row.gaps.map((gap) => [gap.from, this._gap(gap)]));
        return [name, ...this._cells[r].map((cell, c) => cell ?? gaps.get(c)).filter(Boolean)];
      });
      nodes.push(
        element('span'),
        ...ticks.map((text) => {
          const tick = element('span', 'hour');
          tick.setAttribute('aria-hidden', 'true');
          tick.textContent = text;
          return tick;
        }),
      );
      this._heatGrid.replaceChildren(...nodes);
      const [row, col] = this._at ?? [0, 0];
      const first = this._cells.findIndex((cells) => cells.some(Boolean));
      const at = this._cells[row][col] ? [row, col] : [first, this._cells[first].findIndex(Boolean)];
      this._rove(...at);
      if (focused) this._cells[at[0]][at[1]].focus();
    }
    this._heatGrid.setAttribute('aria-label', heat.title);
  }

  // Hours without a value in one piece: hatched with its words, or empty.
  _gap(gap) {
    const el = element('span', gap.ahead ? 'gap ahead' : 'gap unknown-area');
    el.style.setProperty('--span', String(gap.span));
    if (!gap.ahead) {
      el.setAttribute('role', 'img');
      el.setAttribute('aria-label', gap.label);
    }
    return el;
  }

  _cell(cell, row, col) {
    const el = button(cell.level ? `cell l${cell.level}` : 'cell', () => this._read(row, col, true));
    el.setAttribute('aria-label', cell.label);
    el.dataset.level = String(cell.level);
    el.addEventListener('focus', () => this._read(row, col, false));
    el.addEventListener('keydown', (event) => {
      const to = heatMove(event.key, row, col, this._cells);
      if (!to) return;
      event.preventDefault?.();
      this._rove(...to);
      this._cells[to[0]][to[1]].focus();
    });
    return el;
  }

  // Roving tabindex: one cell is in the tab order, the rest by arrow keys.
  _rove(row, col) {
    this._at = [row, col];
    this._cells.forEach((cells, r) => cells.forEach((el, c) => el?.setAttribute('tabindex', r === row && c === col ? '0' : '-1')));
  }

  _read(row, col, focus) {
    const cell = this._model?.heat?.grid?.rows[row]?.cells[col];
    if (!cell) return;
    this._rove(row, col);
    if (focus) this._cells[row][col].focus();
    this._readout.textContent = `${cell.when}: ${cell.value}`;
  }
}
