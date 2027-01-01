// The tab Activity (ADR-0006): chips to filter by child, the bookings as
// rows, newest first, and below them the week and the apps of today per child.
//
// The server decides who sees what (ADR-0004): it answers `lares/bookings`
// and `lares/week` with the children the user may see, and only a parent gets
// names of parents. The page only reads; there is no way to edit or delete a
// booking (ADR-0003). activityModel() decides what is shown, ActivityView puts
// it into the DOM, so every rule can be tested in Node.

import {
  EmptyState,
  Placeholder,
  SETTINGS_PATH,
  asLocale,
  button,
  childColor,
  element,
  errorCode,
  errorText,
  formatMinutes,
  formatMoney,
  letterOf,
  timeOptions,
} from './page-today.js';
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
  appsFailed: null, // the code of the failure
  failed: null, // the code of the failure of bookings and week
});

function failure(what, code, texts) {
  return { what, why: errorText(code, texts), retry: texts.tryAgain };
}

/** Everything the tab shows, from the server's view and what was loaded. */
export function activityModel(view, state, texts, locale) {
  const a = texts.activity;
  const t = texts.today;
  if (view === undefined) return { loading: true };
  const settings = { text: t.openSettings, path: SETTINGS_PATH };
  if (view === null) return { empty: { text: t.notLoaded, action: settings } };
  const children = view.children ?? [];
  if (!children.length) return { empty: { text: t.noChildren, action: settings } };
  const filter = children.some((c) => c.id === state.filter) ? state.filter : ALL_CHILDREN;
  // A filter only when there is a choice.
  const chips =
    children.length > 1
      ? {
          label: a.filter,
          value: filter,
          options: [
            { value: ALL_CHILDREN, text: a.allChildren },
            ...children.map((c) => ({ value: c.id, text: c.name })),
          ],
        }
      : null;
  if (state.failed) return { filter: chips, error: failure(a.failed, state.failed, texts) };
  if (state.bookings === undefined || state.week === undefined) return { filter: chips, loading: true };
  const nux = view.nux ?? {};
  const rows = state.bookings.map((entry) => bookingRow(entry, children, nux, texts, locale));
  return {
    filter: chips,
    bookingsTitle: a.bookingsTitle,
    rows,
    empty: rows.length ? null : { text: a.noBookings, action: { text: a.toToday, tab: 'today' } },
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
          ? { error: failure(a.appsFailed, state.appsFailed, texts), rows: [] }
          : {
              error: null,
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

/** Error: what does not work, why, and Try again, in its own box. */
class ErrorNote {
  constructor(retry) {
    this.el = element('div', 'problem-box');
    this._what = element('strong');
    this._why = element('p', 'small');
    this._retry = button('button', retry);
    const actions = element('div', 'actions');
    actions.append(this._retry);
    this.el.append(this._what, this._why, actions);
  }

  show(error) {
    this.el.hidden = !error;
    if (!error) return;
    this._what.textContent = error.what;
    this._why.textContent = error.why;
    this._retry.textContent = error.retry;
  }
}

function person(row) {
  const mark = element('span', 'person');
  mark.setAttribute('aria-hidden', 'true');
  mark.style.setProperty('--person', row.color);
  mark.textContent = letterOf(row.name);
  return mark;
}

function groupTop(row) {
  const top = element('div', 'top');
  const who = element('div', 'who');
  const name = element('h3');
  name.textContent = row.name;
  who.append(person(row), name);
  top.append(who);
  return top;
}

function valueRow(label, value) {
  const row = element('div', 'row');
  const text = element('span', 'text');
  text.textContent = label;
  const number = element('span', 'value');
  number.textContent = value;
  row.append(text, number);
  return row;
}

/**
 * The tab in a container. ``callWS`` sends a command and resolves with its
 * result, as ``hass.callWS`` does. ``options`` as for TodayView.
 */
export class ActivityView {
  constructor(container, callWS, options = {}) {
    this._callWS = callWS;
    this._memory = options.memory ?? {};
    this._state = { ...INITIAL_STATE, filter: this._memory.activity?.filter ?? ALL_CHILDREN };
    this._requests = 0;
    this._appsRequests = 0;

    this.root = element('div', 'view activity');
    this._placeholder = new Placeholder(['bookings', 'week', 'week', 'week']);
    this._empty = new EmptyState(options.icon, options.navigate);

    this._chips = element('div', 'chips');
    this._chips.setAttribute('role', 'group');

    this._bookings = element('section', 'box bookings');
    this._bookingsTitle = element('h2');
    this._error = new ErrorNote(() => this._retry());
    this._list = element('div', 'rows');
    this._none = new EmptyState(options.icon, options.navigate);
    this._none.el.className = 'empty';
    this._moreButton = button('button plain more', () => this._load(false));
    this._bookings.append(this._bookingsTitle, this._error.el, this._list, this._none.el, this._moreButton);

    this._week = element('section', 'box week');
    this._weekTitle = element('h2');
    this._weekList = element('div', 'groups');
    this._week.append(this._weekTitle, this._weekList);

    this._apps = element('section', 'box apps');
    this._appsTitle = element('h2');
    this._appsError = new ErrorNote(() => this._loadApps());
    this._appsList = element('div', 'groups');
    this._apps.append(this._appsTitle, this._appsError.el, this._appsList);

    this.root.append(this._placeholder.el, this._empty.el, this._chips, this._bookings, this._week, this._apps);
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

  _choose(filter) {
    if (filter === this._state.filter) return;
    this._memory.activity = { filter };
    this._state = { ...this._state, filter, bookings: undefined };
    this._render();
    this._load(true);
  }

  _retry() {
    this._state = { ...this._state, failed: null, bookings: undefined };
    this._render();
    this._load(true);
  }

  // Apart from the bookings: a tablet that says nothing must not hide them.
  async _loadApps() {
    const request = ++this._appsRequests;
    let apps;
    let code = null;
    try {
      apps = await this._callWS(appsMessage());
    } catch (error) {
      apps = null;
      code = errorCode(error);
    }
    if (request !== this._appsRequests) return;
    this._state = { ...this._state, apps, appsFailed: code };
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
        failed: null,
      };
    } catch (error) {
      if (request !== this._requests) return;
      this._state = { ...this._state, failed: errorCode(error) ?? 'other' };
    }
    this._render();
  }

  _render() {
    if (!this._texts) return;
    const model = activityModel(this._view, this._state, this._texts, this._locale);
    this._model = model;
    this._placeholder.show(Boolean(model.loading), this._texts.loading);
    this._empty.show(model.empty && !model.rows ? model.empty : null);
    this._renderChips(model.filter);

    // textContent, never innerHTML: names are not trusted markup.
    const ready = Boolean(model.rows);
    this._bookings.hidden = !ready && !model.error;
    this._bookingsTitle.textContent = this._texts.activity.bookingsTitle;
    this._error.show(model.error ?? null);
    this._list.hidden = !ready;
    this._list.replaceChildren(...(model.rows ?? []).map((row) => this._row(row)));
    this._none.show(ready ? model.empty : null);
    this._moreButton.hidden = !model.more;
    this._moreButton.textContent = model.more ?? '';

    this._week.hidden = !ready;
    if (ready) {
      this._weekTitle.textContent = model.weekTitle;
      this._weekList.replaceChildren(...model.week.map((row) => this._weekGroup(row)));
    }
    // Only with a tablet to ask; a family without one sees no box.
    const apps = ready ? model.apps : null;
    this._apps.hidden = !apps || (!apps.error && !apps.rows.length);
    if (!this._apps.hidden) {
      this._appsTitle.textContent = model.appsTitle;
      this._appsError.show(apps.error);
      this._appsList.replaceChildren(...apps.rows.map((row) => this._appsGroup(row)));
    }
  }

  // Single chips, the chosen one filled; built anew only when they change,
  // so the focus stays on the chip that was pressed.
  _renderChips(filter) {
    this._chips.hidden = !filter;
    if (!filter) return;
    this._chips.setAttribute('aria-label', filter.label);
    const key = JSON.stringify(filter.options);
    if (key !== this._chipsKey) {
      this._chipsKey = key;
      this._chipButtons = filter.options.map((option) => {
        const chip = button('chip', () => this._choose(option.value));
        chip.textContent = option.text;
        chip.dataset.value = option.value;
        return chip;
      });
      this._chips.replaceChildren(...this._chipButtons);
    }
    for (const chip of this._chipButtons) {
      chip.setAttribute('aria-pressed', String(chip.dataset.value === filter.value));
    }
  }

  _appsGroup(row) {
    const group = element('div', 'group');
    group.append(groupTop(row));
    if (row.unknown) {
      const p = element('p', 'small');
      p.textContent = row.unknown;
      group.append(p);
    }
    for (const part of row.groups) {
      const title = element('p');
      const strong = element('strong');
      strong.textContent = `${part.title}: ${part.sum}`;
      title.append(strong);
      group.append(title);
      for (const app of part.apps) group.append(valueRow(app.name, app.minutes));
    }
    if (row.note) {
      const note = element('p', 'small');
      note.textContent = row.note;
      group.append(note);
    }
    return group;
  }

  _row(row) {
    const el = element('div', 'row booking');
    const text = element('div', 'text');
    const use = element('strong');
    use.textContent = row.use;
    const time = element('time', 'small');
    time.dateTime = row.iso;
    time.textContent = row.time;
    text.append(use, time);
    if (row.by) {
      const by = element('span', 'small');
      by.textContent = row.by;
      text.append(by);
    }
    const amounts = element('div', 'value amounts');
    for (const line of row.lines) {
      const item = element('span');
      const dot = element('span', 'dot');
      dot.setAttribute('aria-hidden', 'true');
      dot.style.setProperty('--person', line.color);
      const words = element('span');
      // The name always stands next to the colour.
      words.textContent = `${line.name} ${line.amount}`;
      item.append(dot, words);
      amounts.append(item);
    }
    el.append(text, amounts);
    return el;
  }

  _weekGroup(row) {
    const group = element('div', 'group');
    group.append(groupTop(row));
    for (const fact of row.facts) group.append(valueRow(fact.label, fact.value));
    return group;
  }
}
