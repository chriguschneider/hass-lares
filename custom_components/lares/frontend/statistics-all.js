// Statistics of all children (ADR-0010): the page a parent with two or
// more children sees at /lares/statistics, next to the pages of each child.
// allModel() decides everything that is shown from the one answer of
// `lares/statistics` without a child; AllBoxes puts the model into the DOM.
// Unknown is never 0: an unknown value is hatched or a dash, and a child
// without data stays in the comparison with a hatched place.

import { button, element, personLetter } from './blocks.js';
import { Bars } from './stats-blocks.js';
import { fill } from './texts.js';
import { formatMinutes } from './page-today.js';
import { bigNumber, columnNames, dayHours, sentence } from './page-statistics.js';

// The apps a list of all children shows.
export const TOP_APPS = 5;
const isNum = (v) => typeof v === 'number' && Number.isFinite(v);
const known = (list) => (Array.isArray(list) ? list.filter(isNum) : []);

/** The photo of a child in a ring, or its letter; ``person`` is a chip model. */
export function faceOf(person) {
  const face = element('span', 'face');
  face.setAttribute('aria-hidden', 'true');
  face.style.setProperty('--c', person.color);
  face.append(personLetter(person.letter, person.color));
  if (person.picture) {
    const img = element('img');
    img.alt = '';
    img.src = person.picture;
    // A photo that fails to load leaves the letter.
    img.addEventListener('error', () => img.remove());
    face.append(img);
  }
  return face;
}

/** "+3", "−2" (a minus sign, not a hyphen) and "0" for the sign of *saved*. */
export function signed(n) {
  return n > 0 ? `+${n}` : n < 0 ? `−${-n}` : '0';
}

// -- screen time ---------------------------------------------------------------

function ownChart(answer, person, at, names, scale, texts) {
  const minutes = person.minutes;
  const t = texts.stats;
  const first = at[0] ?? 0;
  const now = isNum(answer.now) ? (answer.period === 'day' ? answer.now - first : answer.now) : undefined;
  return {
    label: `${t.screenTime}: ${person.name}`,
    columns: at.map((i) => [isNum(minutes[i]) ? minutes[i] : null]),
    colors: [person.color],
    scale,
    now: now !== undefined && now >= 0 && now < at.length ? now : undefined,
    labels: names.map((n) => n.short),
    missing: at.flatMap((i, c) => (isNum(minutes[i]) ? [] : [c])),
    rest: { number: '', text: '' },
    read: (c) => {
      const value = minutes[at[c]];
      const label = names[c].long;
      return { number: '', text: isNum(value) ? `${label}: ${bigNumber(value, texts)}` : `${label}: ${t.noData}` };
    },
  };
}

function highest(person, names, texts) {
  const { minutes } = person;
  const top = Math.max(...known(minutes));
  const at = minutes.findIndex((m) => m === top);
  return fill(texts.stats.highest, { value: bigNumber(top, texts), label: names[at].long });
}

/**
 * The screen time of the children in one scale. Day, month and year: one
 * small chart each; week: one chart with the children side by side, and their
 * values as a table (the colour is never alone: names and photos say who).
 */
export function screenAllModel(answer, people, texts, locale) {
  const t = texts.stats;
  const model = { title: t.screenTime, noData: t.noData, hatched: false, period: answer.period, charts: [], week: null };
  const withData = people.filter((p) => known(p.minutes).length);
  if (!withData.length) return { ...model, hatched: true };
  const scale = Math.max(...withData.flatMap((p) => known(p.minutes)));
  const period = answer.period;
  if (period === 'week') {
    const count = (answer.columns ?? []).length || 7;
    const at = Array.from({ length: count }, (_, i) => i);
    const names = columnNames(answer, at, texts, locale);
    const cell = (p, i) => (isNum(p.minutes[i]) ? p.minutes[i] : null);
    const now = isNum(answer.now) && answer.now >= 0 && answer.now < count ? answer.now : undefined;
    model.week = {
      chart: {
        label: t.screenTime,
        columns: at.map((i) => people.map((p) => cell(p, i))),
        side: true,
        colors: people.map((p) => p.color),
        scale,
        now,
        labels: names.map((n) => n.short),
        missing: at.filter((i) => people.every((p) => cell(p, i) === null)),
        rest: { number: '', text: '' },
        read: (i) => ({
          number: '',
          text: `${names[i].long}: ${people.map((p) => `${p.name} ${cell(p, i) === null ? t.noValue : bigNumber(cell(p, i), texts)}`).join(', ')}`,
        }),
      },
      label: t.weekValues,
      days: names.map((n) => n.short),
      rows: people.map((p) => ({
        id: p.id,
        name: p.name,
        color: p.color,
        picture: p.picture,
        letter: p.letter,
        values: at.map((i) => (cell(p, i) === null ? t.noValue : bigNumber(cell(p, i), texts))),
      })),
    };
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
      id: p.id,
      name: p.name,
      color: p.color,
      picture: p.picture,
      letter: p.letter,
      chart: has ? ownChart(answer, p, at, names, scale, texts) : null,
      note: has && (period === 'month' || period === 'year') ? highest(p, names, texts) : null,
    };
  });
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
    const base = { id: p.id, name: p.name, color: p.color, picture: p.picture, letter: p.letter };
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
      facts: [
        { label: t.factReceived, value: String(n.received) },
        { label: t.factTablet, value: String(tablet) },
        { label: t.factPocket, value: String(pocket) },
        { label: t.factSaved, value: signed(saved) },
      ],
      saved,
      shares: [
        { share: share(tablet), color: 'var(--accent)' },
        { share: share(pocket), color: 'var(--cold)' },
        { share: share(saved), color: 'var(--present)' },
      ],
      label: fill(t.shareLabel, { name: p.name, tablet: String(tablet), pocket: String(pocket), saved: signed(saved) }),
    };
  });
  return { title: t.nucesAll, lines };
}

// -- apps ----------------------------------------------------------------------

/**
 * The five most used apps over all children, each with its total time and who
 * used it. The same name is the same app. Hatched when no child has any app
 * written down for the period.
 */
export function appsAllModel(answer, people, texts) {
  const t = texts.stats;
  const model = { title: t.appsAll, noData: t.noData, hatched: false, empty: null, items: [], usedBy: t.usedBy };
  const totals = new Map();
  let any = false;
  for (const p of people) {
    const entry = p.entry;
    const since = typeof entry?.apps_since === 'string' && entry.apps_since ? entry.apps_since : null;
    if (!Array.isArray(entry?.apps) || since === null || String(answer.end) < since) continue;
    any = true;
    for (const app of entry.apps) {
      if (!isNum(app.minutes) || app.minutes <= 0) continue;
      const name = typeof app.name === 'string' && app.name.trim() ? app.name.trim() : t.noValue;
      const item = totals.get(name) ?? { name, minutes: 0, who: [] };
      item.minutes += app.minutes;
      if (!item.who.includes(p)) item.who.push(p);
      totals.set(name, item);
    }
  }
  if (!any) return { ...model, hatched: true };
  const ranked = [...totals.values()].sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name)).slice(0, TOP_APPS);
  const most = ranked[0]?.minutes ?? 0;
  model.items = ranked.map((item) => ({
    name: item.name,
    time: formatMinutes(item.minutes, texts),
    share: most > 0 ? item.minutes / most : 0,
    who: item.who.map((p) => ({ id: p.id, name: p.name, color: p.color, picture: p.picture, letter: p.letter })),
  }));
  if (!model.items.length) model.empty = t.noApps;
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
      id: p.id,
      name: p.name,
      color: p.color,
      picture: p.picture,
      letter: p.letter,
      number: bigNumber(p.entry?.average, texts),
      sentence: sentence(answer, p.entry ?? {}, texts, locale),
    })),
    screen: screenAllModel(answer, list, texts, locale),
    nuces: nucesAllModel(list, texts),
    apps: appsAllModel(answer, list, texts),
  };
}

// -- the DOM -------------------------------------------------------------------

function nameRow(person) {
  const row = element('span', 'kid');
  const name = element('span', 'kid-name');
  name.textContent = person.name;
  row.append(faceOf(person), name);
  return row;
}

function noData(text) {
  const area = element('div', 'no-data unknown-area');
  const span = element('span');
  span.textContent = text;
  area.append(span);
  return area;
}

/** The boxes of all children in a container; ``open(id)`` leads to a child. */
export class AllBoxes {
  constructor(open) {
    this._open = open;
    this.el = element('div', 'stats-all');
    this._tiles = element('div', 'all-tiles');
    this._screen = element('section', 'box wide');
    this._nuces = element('section', 'box wide');
    this._apps = element('section', 'box wide');
    this.el.append(this._tiles, this._screen, this._nuces, this._apps);
    this._key = null;
  }

  update(model) {
    const key = JSON.stringify(model);
    if (key === this._key) return;
    this._key = key;
    this._renderTiles(model.tiles);
    this._renderScreen(model.screen);
    this._renderNuces(model.nuces);
    this._renderApps(model.apps);
  }

  _renderTiles(tiles) {
    this._tiles.replaceChildren(
      ...tiles.map((tile) => {
        const el = button('box tile', () => this._open(tile.id));
        const top = element('span', 'kid');
        const name = element('span', 'kid-name');
        name.textContent = tile.name;
        top.append(faceOf(tile), name);
        const number = element('span', 'number');
        number.textContent = tile.number;
        const text = element('span', 'small');
        text.textContent = tile.sentence;
        el.append(top, number, text);
        return el;
      }),
    );
  }

  _renderScreen(screen) {
    const title = element('h2');
    title.textContent = screen.title;
    const nodes = [title];
    if (screen.hatched) nodes.push(noData(screen.noData));
    else if (screen.week) nodes.push(...this._week(screen.week));
    else {
      const list = element('div', 'small-charts');
      for (const item of screen.charts) list.append(this._small(item, screen.noData));
      nodes.push(list);
    }
    this._screen.replaceChildren(...nodes);
  }

  _small(item, text) {
    const wrap = element('div', 'small-chart');
    wrap.append(nameRow(item));
    if (!item.chart) {
      wrap.append(noData(text));
      return wrap;
    }
    const readout = element('p', 'readout');
    const bars = new Bars({ small: true, sentence: readout });
    bars.update(item.chart);
    wrap.append(bars.el, readout);
    if (item.note) {
      const note = element('p', 'small');
      note.textContent = item.note;
      wrap.append(note);
    }
    return wrap;
  }

  _week(week) {
    const readout = element('p', 'readout');
    const bars = new Bars({ sentence: readout });
    bars.update(week.chart);
    const legend = element('div', 'legend');
    for (const row of week.rows) legend.append(nameRow(row));
    const table = element('div', 'week-table');
    table.setAttribute('role', 'table');
    table.setAttribute('aria-label', week.label);
    for (const row of week.rows) {
      const line = element('div', 'week-row');
      line.setAttribute('role', 'row');
      const name = element('span', 'kid-name');
      name.setAttribute('role', 'rowheader');
      name.textContent = row.name;
      line.append(name);
      row.values.forEach((value, i) => {
        const cell = element('span', 'week-cell');
        cell.setAttribute('role', 'cell');
        const day = element('span', 'small');
        day.textContent = week.days[i];
        const text = element('span');
        text.textContent = ` ${value}`;
        cell.append(day, text);
        line.append(cell);
      });
      table.append(line);
    }
    return [bars.el, readout, legend, table];
  }

  _renderNuces(nuces) {
    const title = element('h2');
    title.textContent = nuces.title;
    const list = element('div', 'nuces-lines');
    for (const line of nuces.lines) {
      const row = element('div', 'nuces-line');
      row.append(nameRow(line));
      if (line.unknown) {
        const text = element('span', 'small');
        text.textContent = line.unknown;
        row.append(text);
      } else {
        const facts = element('div', 'facts');
        for (const fact of line.facts) {
          const item = element('span', 'fact');
          const label = element('span', 'small');
          label.textContent = fact.label;
          const value = element('strong');
          value.textContent = ` ${fact.value}`;
          item.append(label, value);
          facts.append(item);
        }
        const bar = element('div', 'bar');
        bar.setAttribute('role', 'img');
        bar.setAttribute('aria-label', line.label);
        for (const part of line.shares) {
          const fillBar = element('i');
          fillBar.style.setProperty('--bar', part.color);
          fillBar.style.width = `${Math.round(part.share * 100)}%`;
          bar.append(fillBar);
        }
        row.append(facts, bar);
      }
      list.append(row);
    }
    this._nuces.replaceChildren(title, list);
  }

  _renderApps(apps) {
    const title = element('h2');
    title.textContent = apps.title;
    const nodes = [title];
    if (apps.hatched) nodes.push(noData(apps.noData));
    else if (apps.empty) {
      const text = element('p', 'small');
      text.textContent = apps.empty;
      nodes.push(text);
    } else {
      const list = element('div', 'app-list');
      for (const item of apps.items) {
        const row = element('div', 'app-row');
        const name = element('span', 'app-name');
        name.textContent = item.name;
        const value = element('span', 'value');
        value.textContent = item.time;
        const bar = element('div', 'bar');
        const fillBar = element('i');
        fillBar.style.width = `${Math.round(item.share * 100)}%`;
        bar.append(fillBar);
        const who = element('span', 'app-who');
        who.setAttribute('role', 'group');
        who.setAttribute('aria-label', apps.usedBy);
        for (const person of item.who) {
          const face = faceOf(person);
          // A photo alone says nothing to a screen reader: the name does.
          face.removeAttribute('aria-hidden');
          face.setAttribute('role', 'img');
          face.setAttribute('aria-label', person.name);
          who.append(face);
        }
        row.append(name, value, bar, who);
        list.append(row);
      }
      nodes.push(list);
    }
    this._apps.replaceChildren(...nodes);
  }
}
