// Statistics of all children (ADR-0010): the page a parent with two or
// more children sees at /lares/statistics, next to the pages of each child.
// allModel() decides everything that is shown from the one answer of
// `lares/statistics` without a child; AllBoxes puts the model into the DOM.
// Unknown is never 0: an unknown value is hatched or a dash, and a child
// without data stays in the comparison with a hatched place.

import { button, element, focusedIn, personLetter } from './blocks.js';
import { Bars, legendItems, shareRow } from './stats-blocks.js';
import { symbol } from './symbols.js';
import { fill } from './texts.js';
import { asLocale } from './page-today.js';
import { appsSince, bigNumber, columnNames, dayHours, gapsOf, isAhead, sentence } from './page-statistics.js';

// The apps a list of all children shows.
export const TOP_APPS = 5;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const known = (list) => (Array.isArray(list) ? list.filter(isNum) : []);

/** The photo of a child in a ring, or its letter; ``person`` is a chip model. */
export function faceOf(person) {
  const face = element('span', 'face');
  face.setAttribute('aria-hidden', 'true');
  face.style.setProperty('--c', person.color);
  const letter = personLetter(person.letter, person.color);
  if (!person.picture) {
    face.append(letter);
    return face;
  }
  const img = element('img');
  img.alt = '';
  img.src = person.picture;
  // A photo that fails to load leaves the letter.
  img.addEventListener('error', () => face.replaceChildren(letter));
  face.append(img);
  return face;
}

/** "+3", "−2" (a minus sign, not a hyphen) and "±0" for the sign of *saved*. */
export function signed(n) {
  return n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '±0';
}

const personOf = ({ id, name, color, picture, letter }) => ({ id, name, color, picture, letter });

// -- screen time ---------------------------------------------------------------

/** Why a child has no value: without a device there is none to measure. */
function nothingOf(person, texts) {
  const devices = person.entry?.devices;
  return Array.isArray(devices) && !devices.length ? texts.stats.noDevice : texts.stats.noData;
}

function ownChart(answer, person, at, names, scale, texts) {
  const minutes = person.minutes;
  const t = texts.stats;
  const now = at.indexOf(answer.now);
  const { missing, ahead } = gapsOf(answer, at, minutes);
  return {
    label: `${t.screenTime}: ${person.name}`,
    columns: at.map((i) => [isNum(minutes[i]) ? minutes[i] : null]),
    colors: [person.color],
    scale,
    // Only a day has a line for now; else the running column is named in bold.
    ...(now < 0 ? {} : answer.period === 'day' ? { now, current: null } : { current: now }),
    labels: names.map((n) => n.short),
    missing,
    ahead,
    rest: { number: '', text: '' },
    read: (c) => {
      const value = minutes[at[c]];
      const label = names[c].long;
      return { number: '', text: `${label}: ${isNum(value) ? bigNumber(value, texts) : ahead.includes(c) ? t.toCome : t.noData}` };
    },
  };
}

/**
 * The screen time of the children in one scale. Day, month and year: one
 * small chart each, below each other, the axis below the last; week: one chart
 * with the children side by side, and their values as a table (the colour is
 * never alone: names and photos say who).
 */
export function screenAllModel(answer, people, texts, locale) {
  const t = texts.stats;
  const title = answer.period === 'year' ? t.screenTimeMean : t.screenTime;
  const model = { title, noData: t.noData, hatched: false, period: answer.period, note: null, charts: [], week: null, legend: [] };
  const withData = people.filter((p) => known(p.minutes).length);
  if (!withData.length) return { ...model, hatched: true };
  const scale = Math.max(...withData.flatMap((p) => known(p.minutes)));
  const period = answer.period;
  if (period === 'week') {
    const count = (answer.columns ?? []).length || 7;
    const at = Array.from({ length: count }, (_, i) => i);
    const names = columnNames(answer, at, texts, locale);
    const cell = (p, i) => (isNum(p.minutes[i]) ? p.minutes[i] : null);
    const unknown = (p, i) => cell(p, i) === null && !isAhead(answer, i);
    const nobody = at.filter((i) => people.every((p) => cell(p, i) === null));
    const value = (p, i) => (cell(p, i) !== null ? bigNumber(cell(p, i), texts) : isAhead(answer, i) ? t.toCome : t.noData);
    const order = new Intl.ListFormat(asLocale(locale).language, { type: 'unit', style: 'short' }).format(people.map((p) => p.name));
    model.week = {
      chart: {
        label: t.screenTime,
        columns: at.map((i) => people.map((p) => cell(p, i))),
        side: true,
        colors: people.map((p) => p.color),
        scale,
        current: at.includes(answer.now) ? answer.now : undefined,
        labels: names.map((n) => n.short),
        missing: nobody.filter((i) => !isAhead(answer, i)),
        ahead: nobody.filter((i) => isAhead(answer, i)),
        rest: { number: '', text: fill(t.barsOfDay, { names: order }) },
        read: (i) => ({ number: '', text: `${names[i].long}: ${people.map((p) => `${p.name} ${value(p, i)}`).join(', ')}` }),
      },
      label: t.weekValues,
      days: names.map((n) => n.short),
      rows: people.map((p) => ({
        ...personOf(p),
        // null is hatched, '' is still to come.
        values: at.map((i) => (unknown(p, i) ? null : cell(p, i) === null ? '' : bigNumber(cell(p, i), texts))),
      })),
    };
    if (people.some((p) => at.some((i) => unknown(p, i)))) model.legend.push({ text: t.legendNoData, unknown: true });
    return model;
  }
  // One range of hours for all, so that the charts line up.
  const hours = period === 'day' ? dayHours(Array.from({ length: 24 }, (_, h) => Math.max(0, ...people.map((p) => p.minutes[h] ?? 0)))) : null;
  const columnCount = (answer.columns ?? []).length;
  const at = hours ?? Array.from({ length: columnCount }, (_, i) => i);
  const names = columnNames(answer, at, texts, locale);
  model.charts = people.map((p) => {
    const has = known(p.minutes).length > 0;
    return {
      ...personOf(p),
      noData: nothingOf(p, texts),
      chart: has ? ownChart(answer, p, at, names, scale, texts) : null,
    };
  });
  // The charts line up, so one axis is enough; the last child may have none.
  const last = model.charts.findLast((c) => c.chart);
  for (const item of model.charts) if (item.chart && item !== last) item.chart.labels = [];
  model.note = period === 'day' ? t.sameScaleDay : fill(t.sameScale, { value: bigNumber(scale, texts) });
  if (model.charts.some((c) => c.chart?.missing.length)) model.legend.push({ text: t.legendNoData, unknown: true });
  return model;
}

// -- Nuces ---------------------------------------------------------------------

/**
 * One line per child: received, tablet, pocket money and what is saved
 * (received − taken − tablet − pocket money, with a sign), and a bar with the
 * shares of the received Nuces. ``null`` for a child the server sent no
 * account of.
 */
export function nucesAllModel(people, texts) {
  const t = texts.stats;
  const lines = people.map((p) => {
    const n = p.entry?.nuces;
    const base = personOf(p);
    if (!n || !isNum(n.received)) return { ...base, unknown: t.noData };
    const num = (v) => (isNum(v) ? v : 0);
    const tablet = num(n.tablet);
    const pocket = num(n.pocket_money);
    const saved = n.received - num(n.taken) - tablet - pocket;
    // Against what came in; when more went out than came in, against that.
    const whole = Math.max(n.received, tablet + pocket + Math.max(saved, 0));
    const share = (v) => (whole > 0 ? Math.max(0, v) / whole : 0);
    return {
      ...base,
      values: [String(n.received), String(tablet), String(pocket), signed(saved)],
      saved,
      shares: [
        { share: share(tablet), color: 'var(--accent)' },
        { share: share(pocket), color: 'var(--present)' },
        { share: share(saved), color: 'var(--soft-strong)' },
      ],
      label: fill(t.shareLabel, { name: p.name, received: String(n.received), tablet: String(tablet), pocket: String(pocket), saved: signed(saved) }),
    };
  });
  return {
    title: t.nucesAll,
    head: [t.factReceived, t.factTablet, t.factPocket, t.factSaved],
    lines,
    legend: [
      { text: t.factTablet, color: 'var(--accent)' },
      { text: t.factPocket, color: 'var(--present)' },
      { text: t.factSaved, color: 'var(--soft-strong)' },
    ],
    note: t.savedNote,
  };
}

// -- apps ----------------------------------------------------------------------

/**
 * The five most used apps over all children, each with its total time and who
 * used it. The same name is the same app. Hatched when no child has any app
 * written down for the period.
 */
export function appsAllModel(answer, people, texts, locale) {
  const t = texts.stats;
  const model = { title: t.appsAll, noData: t.noData, hatched: false, empty: null, items: [], usedBy: t.usedBy, since: null };
  const totals = new Map();
  let latest = '';
  for (const p of people) {
    const entry = p.entry;
    const since = typeof entry?.apps_since === 'string' && entry.apps_since ? entry.apps_since : null;
    if (!Array.isArray(entry?.apps) || since === null || String(answer.end) < since) continue;
    if (since > latest) latest = since;
    for (const app of entry.apps) {
      if (!isNum(app.minutes) || app.minutes <= 0) continue;
      const name = typeof app.name === 'string' && app.name.trim() ? app.name.trim() : t.noValue;
      const item = totals.get(name) ?? { name, minutes: 0, who: [], allowed: true };
      item.minutes += app.minutes;
      item.allowed &&= app.always_allowed === true;
      const before = item.who.find((w) => w.person === p);
      if (before) before.minutes += app.minutes;
      else item.who.push({ person: p, minutes: app.minutes });
      totals.set(name, item);
    }
  }
  if (!latest) return { ...model, hatched: true };
  const ranked = [...totals.values()].sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name)).slice(0, TOP_APPS);
  const most = ranked[0]?.minutes ?? 0;
  model.items = ranked.map((item) => ({
    name: item.name,
    icon: item.allowed ? 'star' : 'apps',
    allowed: item.allowed ? t.appAllowed : null,
    time: bigNumber(item.minutes, texts),
    share: most > 0 ? item.minutes / most : 0,
    who: item.who.map(({ person, minutes }) => ({ ...personOf(person), share: most > 0 ? minutes / most : 0 })),
  }));
  if (!model.items.length) model.empty = t.noApps;
  // The child whose apps are kept for the shortest time decides.
  if (String(answer.start) < latest) model.since = appsSince(latest, texts, locale);
  return model;
}

// -- the whole page ---------------------------------------------------------------

/** Everything the page of all children shows; ``people`` are the chip models. */
export function allModel(people, answer, texts, locale) {
  const list = people.map((p) => ({
    ...p,
    entry: (answer.children ?? []).find((c) => c.child === p.id),
    minutes: (answer.children ?? []).find((c) => c.child === p.id)?.minutes ?? [],
  }));
  return {
    tiles: list.map((p) => ({
      ...personOf(p),
      number: bigNumber(p.entry?.average, texts),
      sentence: sentence(answer, p.entry ?? {}, texts, locale, ' · '),
    })),
    screen: screenAllModel(answer, list, texts, locale),
    nuces: nucesAllModel(list, texts),
    apps: appsAllModel(answer, list, texts, locale),
  };
}

// -- the DOM -------------------------------------------------------------------

function textIn(tag, className, text) {
  const el = element(tag, className);
  el.textContent = text;
  return el;
}

/** The face and the name of a child. */
function nameRow(person, className = 'kid') {
  const row = element('span', className);
  row.append(faceOf(person), textIn('span', 'kid-name', person.name));
  return row;
}

/** A face that stands without the name: the name is its label. */
function saidFace(person) {
  const face = faceOf(person);
  face.removeAttribute('aria-hidden');
  face.setAttribute('role', 'img');
  face.setAttribute('aria-label', person.name);
  return face;
}

function noData(text) {
  const area = element('div', 'no-data unknown-area');
  area.append(textIn('span', '', text));
  return area;
}

function legend(items, ...first) {
  const el = element('div', 'legend');
  el.append(...first, ...legendItems(items));
  return el;
}

/** The boxes of all children in a container; ``open(id)`` leads to a child. */
export class AllBoxes {
  constructor(open) {
    this._open = open;
    this.el = element('div', 'stats-all');
    this._tiles = element('div', 'all-tiles');
    this._screen = element('section', 'box wide');
    this._nuces = element('section', 'box half');
    this._apps = element('section', 'box half');
    this.el.append(this._tiles, this._screen, this._nuces, this._apps);
    this._key = null;
    // What can have the focus, by what it is about.
    this._focusable = new Map();
    this._charts = new Map();
  }

  update(model) {
    const key = JSON.stringify(model);
    if (key === this._key) return;
    this._key = key;
    // Built anew: the focus and what is read in a chart go to the same place.
    const focused = focusedIn(this.el);
    const at = [...this._focusable].find(([, el]) => el === focused)?.[0];
    const read = [...this._charts].map(([name, bars]) => [name, bars.reading]);
    this._focusable.clear();
    this._charts.clear();
    this._renderTiles(model.tiles);
    this._renderScreen(model.screen);
    this._renderNuces(model.nuces);
    this._renderApps(model.apps);
    if (at !== undefined) this._focusable.get(at)?.focus();
    for (const [name, column] of read) if (column !== null) this._charts.get(name)?.show(column);
  }

  _chart(name, options, chart) {
    const bars = new Bars(options);
    bars.update(chart);
    this._charts.set(name, bars);
    this._focusable.set(`chart/${name}`, bars.el);
    return bars.el;
  }

  _renderTiles(tiles) {
    this._tiles.replaceChildren(
      ...tiles.map((tile) => {
        const el = button('box tile', () => this._open(tile.id));
        const words = element('span', 'tile-words');
        words.append(textIn('span', 'kid-name', tile.name), textIn('span', 'number', tile.number), textIn('span', 'small', tile.sentence));
        el.append(faceOf(tile), words, symbol('chevron-right'));
        this._focusable.set(`tile/${tile.id}`, el);
        return el;
      }),
    );
  }

  _renderScreen(screen) {
    const nodes = [textIn('h2', '', screen.title)];
    if (screen.hatched) nodes.push(noData(screen.noData));
    else if (screen.week) nodes.push(...this._week(screen));
    else {
      nodes.push(textIn('p', 'small', screen.note));
      const list = element('div', 'small-charts');
      list.append(...screen.charts.map((item) => this._small(item)));
      nodes.push(list);
      if (screen.legend.length) nodes.push(legend(screen.legend));
    }
    this._screen.replaceChildren(...nodes);
  }

  _small(item) {
    const wrap = element('div', 'small-chart');
    const head = element('div', 'of');
    head.append(nameRow(item));
    wrap.append(head);
    if (!item.chart) {
      wrap.append(noData(item.noData));
      return wrap;
    }
    const readout = element('span', 'small');
    head.append(readout);
    wrap.append(this._chart(item.id, { small: true, sentence: readout }, item.chart));
    return wrap;
  }

  _week({ week, legend: more, noData: words }) {
    const chart = element('div', 'indent');
    const readout = element('p', 'readout small');
    chart.append(readout, this._chart('week', { sentence: readout }, week.chart));
    const table = element('div', 'week-table');
    table.setAttribute('role', 'table');
    table.setAttribute('aria-label', week.label);
    // The days stand on the axis above; a screen reader gets them as a row.
    const head = element('div', 'week-row sr');
    head.setAttribute('role', 'row');
    const cells = (values, role) =>
      values.map((value) => {
        const cell = element('span', 'week-cell');
        cell.setAttribute('role', role);
        if (value !== null) cell.textContent = value;
        else {
          const gap = element('i', 'unknown-area');
          gap.setAttribute('role', 'img');
          gap.setAttribute('aria-label', words);
          cell.append(gap);
        }
        return cell;
      });
    head.append(...cells(['', ...week.days], 'columnheader'));
    table.append(head);
    for (const row of week.rows) {
      const line = element('div', 'week-row');
      line.setAttribute('role', 'row');
      const who = element('span', 'week-who');
      who.setAttribute('role', 'rowheader');
      who.append(saidFace(row));
      line.append(who, ...cells(row.values, 'cell'));
      table.append(line);
    }
    return [chart, table, legend(more, ...week.rows.map((row) => nameRow(row)))];
  }

  _renderNuces(nuces) {
    const head = element('div', 'ledger head');
    head.setAttribute('aria-hidden', 'true');
    head.append(element('span'), ...nuces.head.map((text) => textIn('span', '', text)));
    const lines = nuces.lines.map((line) => {
      const row = element('div', 'ledger');
      row.setAttribute('role', 'group');
      row.setAttribute('aria-label', line.label ?? `${line.name}: ${line.unknown}`);
      if (line.unknown) {
        row.append(faceOf(line), textIn('span', 'small', line.unknown));
        return row;
      }
      const bar = element('div', 'bar');
      for (const part of line.shares) {
        const piece = element('i');
        piece.style.setProperty('--bar', part.color);
        piece.style.width = `${Math.round(part.share * 100)}%`;
        bar.append(piece);
      }
      row.append(faceOf(line), ...line.values.map((value) => textIn('span', '', value)), bar);
      return row;
    });
    this._nuces.replaceChildren(textIn('h2', '', nuces.title), head, ...lines, legend(nuces.legend), textIn('p', 'small', nuces.note));
  }

  _renderApps(apps) {
    const nodes = [textIn('h2', '', apps.title)];
    if (apps.hatched) nodes.push(noData(apps.noData));
    else if (apps.empty) nodes.push(textIn('p', 'small', apps.empty));
    else {
      const list = element('div', 'app-list');
      for (const item of apps.items) {
        const who = element('span', 'app-who');
        who.setAttribute('role', 'group');
        who.setAttribute('aria-label', apps.usedBy);
        who.append(...item.who.map(saidFace));
        list.append(shareRow({ kind: 'app', icon: item.icon, name: item.name, tag: item.allowed, parts: item.who, value: item.time, below: who }));
      }
      nodes.push(list);
    }
    if (apps.since) nodes.push(textIn('p', 'small', apps.since));
    this._apps.replaceChildren(...nodes);
  }
}
