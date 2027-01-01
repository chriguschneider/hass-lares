// The tab Activity (ADR-0006): the bookings, newest first, with a filter by
// child, and below them the week per child in numbers.
//
// The server decides who sees what (ADR-0004): it answers `lares/bookings`
// and `lares/week` with the children the user may see, and only a parent gets
// names of parents. The page only reads; there is no way to edit or delete a
// booking (ADR-0003). activityModel() decides what is shown, ActivityView puts
// it into the DOM, so every rule can be tested in Node.

import { asLocale, childColor, formatMinutes, formatMoney, timeOptions } from './page-today.js';
import { fill } from './texts.js';

export const BOOKINGS_PAGE = 50;
export const ALL_CHILDREN = '';

const WEEKDAYS = ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'];

/**
 * The day the week begins with for this user, as an ISO weekday (1 Monday,
 * 7 Sunday): the setting of Home Assistant when it names a day, otherwise
 * what the language has; Monday when the browser does not know.
 */
export function firstDayOf(hass, language) {
  const setting = hass?.locale?.first_weekday;
  const named = WEEKDAYS.indexOf(String(setting));
  if (named >= 0) return named + 1;
  try {
    const locale = new Intl.Locale(language ?? 'en');
    const info = locale.getWeekInfo?.() ?? locale.weekInfo;
    if (info && Number.isInteger(info.firstDay)) return info.firstDay;
  } catch {
    // An unknown tag: Monday.
  }
  return 1;
}

function signed(amount, texts) {
  const n = Math.abs(amount);
  const sign = amount < 0 ? '−' : '+';
  return fill(n === 1 ? texts.today.nuxOne : texts.today.nuxOther, { n: `${sign}${n}` });
}

/** Date and time of a booking, with the hour cycle of the user (hass.locale). */
export function formatDateTime(iso, locale) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const l = asLocale(locale);
  return new Intl.DateTimeFormat(l.language, timeOptions(l, { dateStyle: 'medium', timeStyle: 'short' })).format(date);
}

function formatDay(iso, locale) {
  // A plain date: read as local, so the day does not move with the time zone.
  const [y, m, d] = String(iso).split('-').map(Number);
  const date = new Date(y, (m || 1) - 1, d || 1);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat(asLocale(locale).language, { dateStyle: 'medium' }).format(date);
}

/** Who made a booking: a name, "a parent", "former user", or nobody. */
export function byText(by, texts) {
  if (!by) return '';
  if (by.former) return texts.activity.formerUser;
  return by.name ? by.name : texts.activity.aParent;
}

/** What a booking was for, with what it was worth where that is known. */
export function useText(entry, nux, texts, locale) {
  const a = texts.activity;
  const total = entry.lines.reduce((sum, line) => sum + Math.abs(line.amount), 0);
  switch (entry.kind) {
    case 'daily':
      return a.kinds.daily;
    case 'given':
      return a.kinds.given;
    case 'taken':
      return a.kinds.taken;
    case 'tablet':
      return entry.value
        ? fill(a.kinds.tabletWorth, { minutes: formatMinutes(total * entry.value, texts) })
        : a.kinds.tablet;
    case 'pocket_money':
      return entry.value
        ? fill(a.kinds.pocketMoneyWorth, {
            money: formatMoney(total * entry.value, nux?.currency, locale),
          })
        : a.kinds.pocket_money;
    default:
      return entry.kind;
  }
}

/** One row of the list, from an entry the server sent. */
export function bookingRow(entry, children, nux, texts, locale) {
  const names = new Map(children.map((child) => [child.id, child]));
  return {
    id: entry.id,
    time: formatDateTime(entry.time, locale),
    iso: entry.time,
    use: useText(entry, nux, texts, locale),
    lines: entry.lines.map((line) => {
      const child = names.get(line.child);
      return {
        name: child?.name ?? texts.activity.unknownChild,
        color: childColor(child?.color),
        amount: signed(line.amount, texts),
      };
    }),
    by: byText(entry.by, texts),
  };
}

/** The numbers of one child's week; the sum of its bookings, from the server. */
export function weekRow(entry, children, texts) {
  const child = children.find((c) => c.id === entry.child);
  const a = texts.activity;
  const nuces = (n) => fill(n === 1 ? texts.today.nuxOne : texts.today.nuxOther, { n });
  return {
    id: entry.child,
    name: child?.name ?? a.unknownChild,
    color: childColor(child?.color),
    facts: [
      { key: 'received', label: a.received, value: nuces(entry.received) },
      { key: 'spent', label: a.spent, value: nuces(entry.spent) },
      { key: 'paid_out', label: a.paidOut, value: nuces(entry.paid_out) },
      { key: 'taken', label: a.taken, value: nuces(entry.taken) },
    ],
  };
}

/**
 * The apps of one child today from the server: two groups, each with the
 * sum the server worked out from its apps. Unknown (null) is said, never 0
 * minutes.
 */
export function appsRow(entry, children, texts) {
  const child = children.find((c) => c.id === entry.child);
  const a = texts.activity;
  const row = {
    id: entry.child,
    name: child?.name ?? a.unknownChild,
    color: childColor(child?.color),
    unknown: null,
    groups: [],
    note: null,
  };
  if (!entry.apps) {
    row.unknown = a.appsUnknown;
    return row;
  }
  const groups = [
    ['used', a.appsUsed, entry.apps.used],
    ['always_allowed', a.appsAlwaysAllowed, entry.apps.always_allowed],
  ];
  for (const [key, title, group] of groups) {
    if (!group.apps.length) continue;
    row.groups.push({
      key,
      title,
      sum: fill(a.appsSum, { minutes: formatMinutes(group.minutes, texts) }),
      apps: group.apps.map((app) => ({ name: app.name, minutes: formatMinutes(app.minutes, texts) })),
    });
  }
  if (!row.groups.length) row.unknown = a.appsNone;
  if (entry.apps.truncated) row.note = a.appsTruncated;
  return row;
}

export const INITIAL_STATE = Object.freeze({
  filter: ALL_CHILDREN,
  bookings: undefined, // undefined while loading
  more: false,
  cursor: null,
  week: undefined,
  apps: undefined, // undefined while loading, null when it failed
  failed: false,
});

/** Everything the tab shows, from the server's view and what was loaded. */
export function activityModel(view, state, texts, locale) {
  const a = texts.activity;
  if (view === undefined) return { message: texts.today.loading };
  if (view === null) return { message: texts.today.notLoaded };
  const children = view.children ?? [];
  if (!children.length) return { message: texts.today.noChildren };
  if (state.failed) return { message: a.failed };
  if (state.bookings === undefined || state.week === undefined) {
    return { message: texts.today.loading };
  }
  const filter = children.some((c) => c.id === state.filter) ? state.filter : ALL_CHILDREN;
  const nux = view.nux ?? {};
  const rows = state.bookings.map((entry) => bookingRow(entry, children, nux, texts, locale));
  return {
    // A filter only when there is a choice.
    filter:
      children.length > 1
        ? {
            label: a.filter,
            value: filter,
            options: [
              { value: ALL_CHILDREN, text: a.allChildren },
              ...children.map((c) => ({ value: c.id, text: c.name })),
            ],
          }
        : null,
    rows,
    empty: rows.length ? null : a.noBookings,
    more: state.more ? a.more : null,
    weekTitle: fill(a.week, {
      from: formatDay(state.week.start, locale),
      to: formatDay(state.week.end, locale),
    }),
    week: state.week.children.map((entry) => weekRow(entry, children, texts)),
    appsTitle: a.appsTitle,
    // Only children with a tablet are in the answer; the filter narrows them.
    apps:
      state.apps === undefined
        ? null
        : state.apps === null
          ? { message: a.appsFailed, rows: [] }
          : {
              message: null,
              rows: state.apps.children
                .filter((entry) => filter === ALL_CHILDREN || entry.child === filter)
                .map((entry) => appsRow(entry, children, texts)),
            },
  };
}

export function appsMessage() {
  return { type: 'lares/apps' };
}

/** The websocket messages of the tab. */
export function bookingsMessage(filter, limit, before) {
  const msg = { type: 'lares/bookings', limit };
  if (filter) msg.child = filter;
  if (before) msg.before = before;
  return msg;
}

export function weekMessage(firstDay) {
  return { type: 'lares/week', first_day: firstDay };
}

// -- the DOM ----------------------------------------------------------------

function element(tag, className) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  return el;
}

/**
 * The tab in a container. ``callWS`` sends a command and resolves with its
 * result, as ``hass.callWS`` does.
 */
export class ActivityView {
  constructor(container, callWS) {
    this._callWS = callWS;
    this._state = { ...INITIAL_STATE };
    this._requests = 0;
    this._appsRequests = 0;

    this.root = element('div', 'activity');
    this._message = element('p', 'empty');

    this._filterRow = element('div', 'filter');
    this._filterLabel = element('label');
    this._filterLabel.htmlFor = 'activity-filter';
    this._select = element('select');
    this._select.id = 'activity-filter';
    this._select.addEventListener('change', () => {
      this._state = { ...this._state, filter: this._select.value, bookings: undefined };
      this._render();
      this._load(true);
    });
    this._filterRow.append(this._filterLabel, this._select);

    this._list = element('ul', 'bookings');
    this._none = element('p', 'empty');
    this._moreButton = element('button', 'more');
    this._moreButton.type = 'button';
    this._moreButton.addEventListener('click', () => this._load(false));

    this._weekTitle = element('h3');
    this._weekList = element('ul', 'cards');
    this._weekSection = element('section', 'week');
    this._weekSection.append(this._weekTitle, this._weekList);

    this._appsTitle = element('h3');
    this._appsMessage = element('p', 'empty');
    this._appsList = element('ul', 'cards');
    this._appsSection = element('section', 'apps');
    this._appsSection.append(this._appsTitle, this._appsMessage, this._appsList);

    this.root.append(
      this._message,
      this._filterRow,
      this._list,
      this._none,
      this._moreButton,
      this._weekSection,
      this._appsSection,
    );
    container.append(this.root);
  }

  /** Called with every new view from the server and when the tab changes. */
  update(view, texts, locale, active, firstDay) {
    const changed = view !== this._view || firstDay !== this._firstDay || active !== this._active;
    this._view = view;
    this._texts = texts;
    this._locale = locale;
    this._firstDay = firstDay;
    this._active = active;
    this._render();
    // Loaded only while the tab is open, and again after every change of the
    // view: a booking made on Today, or by a parent elsewhere, shows up.
    if (active && changed && view?.children?.length) {
      this._load(true);
      this._loadApps();
    }
  }

  // Apart from the bookings: a tablet that says nothing must not hide them.
  async _loadApps() {
    const request = ++this._appsRequests;
    let apps;
    try {
      apps = await this._callWS(appsMessage());
    } catch {
      apps = null;
    }
    if (request !== this._appsRequests) return;
    this._state = { ...this._state, apps };
    this._render();
  }

  // Reload from the top (keeping as many rows as are shown), or add a page.
  async _load(reload) {
    const request = ++this._requests;
    const state = this._state;
    const shown = reload ? Math.max(BOOKINGS_PAGE, state.bookings?.length ?? 0) : BOOKINGS_PAGE;
    const limit = Math.min(shown, 200);
    try {
      const [page, week] = await Promise.all([
        this._callWS(bookingsMessage(state.filter, limit, reload ? null : state.cursor)),
        reload || !state.week ? this._callWS(weekMessage(this._firstDay)) : state.week,
      ]);
      // Only the newest answer counts.
      if (request !== this._requests) return;
      this._state = {
        ...this._state,
        bookings: reload ? page.bookings : [...(state.bookings ?? []), ...page.bookings],
        more: page.more,
        cursor: page.cursor,
        week,
        failed: false,
      };
    } catch {
      if (request !== this._requests) return;
      this._state = { ...this._state, failed: true };
    }
    this._render();
  }

  _render() {
    if (!this._texts) return;
    const model = activityModel(this._view, this._state, this._texts, this._locale);
    // textContent, never innerHTML: names are not trusted markup.
    this._message.hidden = !model.message;
    this._message.textContent = model.message ?? '';
    const ready = !model.message;
    this._filterRow.hidden = !model.filter;
    if (model.filter) {
      this._filterLabel.textContent = model.filter.label;
      this._select.replaceChildren(
        ...model.filter.options.map((o) => {
          const option = element('option');
          option.value = o.value;
          option.textContent = o.text;
          return option;
        }),
      );
      this._select.value = model.filter.value;
    }
    this._list.hidden = !ready;
    this._list.replaceChildren(...(model.rows ?? []).map((row) => this._row(row)));
    this._none.hidden = !model.empty;
    this._none.textContent = model.empty ?? '';
    this._moreButton.hidden = !model.more;
    this._moreButton.textContent = model.more ?? '';
    this._weekSection.hidden = !ready;
    if (ready) {
      this._weekTitle.textContent = model.weekTitle;
      this._weekList.replaceChildren(...model.week.map((row) => this._weekCard(row)));
    }
    // Only with a tablet to ask; a family without one sees no section.
    const apps = ready ? model.apps : null;
    this._appsSection.hidden = !apps || (!apps.message && !apps.rows.length);
    if (!this._appsSection.hidden) {
      this._appsTitle.textContent = model.appsTitle;
      this._appsMessage.hidden = !apps.message;
      this._appsMessage.textContent = apps.message ?? '';
      this._appsList.replaceChildren(...apps.rows.map((row) => this._appsCard(row)));
    }
  }

  _appsCard(row) {
    const li = element('li', 'card');
    const head = element('div', 'card-head');
    const dot = element('span', 'dot');
    dot.setAttribute('aria-hidden', 'true');
    dot.style.setProperty('background', row.color);
    const name = element('h4');
    name.textContent = row.name;
    head.append(dot, name);
    li.append(head);
    if (row.unknown) {
      const p = element('p', 'empty');
      p.textContent = row.unknown;
      li.append(p);
    }
    for (const group of row.groups) {
      const title = element('h5');
      title.textContent = `${group.title}: ${group.sum}`;
      const list = element('dl');
      for (const app of group.apps) {
        const dt = element('dt');
        dt.textContent = app.name;
        const dd = element('dd');
        dd.textContent = app.minutes;
        list.append(dt, dd);
      }
      li.append(title, list);
    }
    if (row.note) {
      const note = element('p', 'empty');
      note.textContent = row.note;
      li.append(note);
    }
    return li;
  }

  _row(row) {
    const li = element('li', 'booking');
    const time = element('time');
    time.dateTime = row.iso;
    time.textContent = row.time;
    const use = element('span', 'use-kind');
    use.textContent = row.use;
    const lines = element('ul', 'lines');
    for (const line of row.lines) {
      const item = element('li');
      const dot = element('span', 'dot');
      dot.setAttribute('aria-hidden', 'true');
      dot.style.setProperty('background', line.color);
      const text = element('span');
      text.textContent = `${line.name} ${line.amount}`;
      item.append(dot, text);
      lines.append(item);
    }
    li.append(time, use, lines);
    if (row.by) {
      const by = element('span', 'by');
      by.textContent = row.by;
      li.append(by);
    }
    return li;
  }

  _weekCard(row) {
    const li = element('li', 'card');
    const head = element('div', 'card-head');
    const dot = element('span', 'dot');
    dot.setAttribute('aria-hidden', 'true');
    dot.style.setProperty('background', row.color);
    const name = element('h4');
    name.textContent = row.name;
    head.append(dot, name);
    const facts = element('dl');
    for (const fact of row.facts) {
      const dt = element('dt');
      dt.textContent = fact.label;
      const dd = element('dd');
      dd.textContent = fact.value;
      facts.append(dt, dd);
    }
    li.append(head, facts);
    return li;
  }
}
