// The tab Activity (ADR-0006): chips to filter by child over the full width,
// then the bookings grouped by day, and beside them the week and the apps of
// today per child. On a narrow screen the week comes before the bookings.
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
  formatClock,
  formatMinutes,
  formatMoney,
  letterOf,
  spoken,
  timeOptions,
} from './page-today.js';
import { emptyOrFirstTime } from './first-time.js';
import { symbol } from './symbols.js';
import { fill } from './texts.js';

export const BOOKINGS_PAGE = 20;
export const ALL_CHILDREN = '';
// The apps of a child shown with a bar; the others behind Show all.
export const TOP_APPS = 5;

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

function nucesOf(n, texts) {
  return fill(n === 1 || n === -1 ? texts.today.nuxOne : texts.today.nuxOther, { n });
}

/** "+2" and "−1", the number of a booking as the row shows it. */
export function signedNumber(amount) {
  return `${amount < 0 ? '−' : '+'}${Math.abs(amount)}`;
}

/** "+2 Nuces" and "−1 Nux", what screen readers get for it. */
function signed(amount, texts) {
  const n = Math.abs(amount);
  return fill(n === 1 ? texts.today.nuxOne : texts.today.nuxOther, { n: signedNumber(amount) });
}

/** Date and time of a booking, with the hour cycle of the user (hass.locale). */
export function formatDateTime(iso, locale) {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const l = asLocale(locale);
  return new Intl.DateTimeFormat(l.language, timeOptions(l, { dateStyle: 'medium', timeStyle: 'short' })).format(date);
}

/** Day and month of a plain date; the year only when it is not this one. */
export function formatDay(iso, locale, now = new Date()) {
  // A plain date: read as local, so the day does not move with the time zone.
  const [y, m, d] = String(iso).split('-').map(Number);
  const date = new Date(y, (m || 1) - 1, d || 1);
  if (Number.isNaN(date.getTime())) return '';
  const options = { day: 'numeric', month: 'short' };
  if (y !== now.getFullYear()) options.year = 'numeric';
  return new Intl.DateTimeFormat(asLocale(locale).language, options).format(date);
}

const pad = (n) => String(n).padStart(2, '0');

/**
 * The calendar day of a moment where the browser is, as "2027-03-28". By the
 * calendar, never by 24 hours: a day with a change of the clock has 23 or 25.
 */
export function dayKey(moment) {
  const date = moment instanceof Date ? moment : new Date(moment);
  if (Number.isNaN(date.getTime())) return '';
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Today, Yesterday, or the date, for the day of dayKey(). */
export function dayTitle(key, now, texts, locale) {
  const a = texts.activity;
  if (key === dayKey(now)) return a.today;
  // The day before by the calendar; the Date constructor handles the month.
  const before = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (key === dayKey(before)) return a.yesterday;
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  if (Number.isNaN(date.getTime())) return '';
  const options = { weekday: 'long', day: 'numeric', month: 'long' };
  if (y !== now.getFullYear()) options.year = 'numeric';
  return new Intl.DateTimeFormat(asLocale(locale).language, options).format(date);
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

/**
 * The rows of an entry the server sent, one per child: the daily Nuces of a
 * day come as one entry for all children, and each child has its letter.
 */
export function bookingRows(entry, children, nux, texts, locale) {
  const names = new Map(children.map((child) => [child.id, child]));
  const use = useText(entry, nux, texts, locale);
  const by = byText(entry.by, texts);
  const time = formatClock(entry.time, locale) ?? '';
  return entry.lines.map((line) => {
    const child = names.get(line.child);
    const name = child?.name ?? texts.activity.unknownChild;
    return {
      id: `${entry.id}|${line.child}`,
      entry: entry.id,
      name,
      letter: letterOf(name),
      color: childColor(child?.color),
      use,
      iso: entry.time,
      full: formatDateTime(entry.time, locale),
      time,
      by,
      small: by ? fill(texts.activity.timeBy, { time, by }) : time,
      amount: signedNumber(line.amount),
      amountLabel: signed(line.amount, texts),
    };
  });
}

/** The bookings by day, newest first, as the server sent them. */
export function bookingDays(entries, children, nux, texts, locale, now) {
  const days = [];
  for (const entry of entries) {
    const key = dayKey(entry.time);
    let day = days.at(-1);
    if (!day || day.key !== key) {
      day = { key, title: dayTitle(key, now, texts, locale), rows: [] };
      days.push(day);
    }
    day.rows.push(...bookingRows(entry, children, nux, texts, locale));
  }
  return days;
}

/**
 * The week of one child from the sums of the server: a row with the Nuces
 * spent (on the tablet and as pocket money) at the right, a bar of what was
 * spent against what came in, and one small line with what came in and what
 * it went to. Taken away is not spent.
 */
export function weekRow(entry, children, texts) {
  const child = children.find((c) => c.id === entry.child);
  const a = texts.activity;
  const name = child?.name ?? a.unknownChild;
  const tablet = entry.spent ?? 0;
  const money = entry.paid_out ?? 0;
  const spent = tablet + money;
  const received = entry.received ?? 0;
  const detail = [
    fill(a.weekReceived, { received: nucesOf(received, texts) }),
    spent > 0 ? fill(a.weekOn, { tablet: nucesOf(tablet, texts), money: nucesOf(money, texts) }) : a.weekNothing,
  ];
  if (entry.taken > 0) detail.push(fill(a.weekTaken, { taken: nucesOf(entry.taken, texts) }));
  return {
    id: entry.child,
    name,
    letter: letterOf(name),
    color: childColor(child?.color),
    value: nucesOf(spent, texts),
    valueLabel: fill(a.weekSpent, { spent: nucesOf(spent, texts) }),
    share: received > 0 ? Math.min(1, spent / received) : spent > 0 ? 1 : 0,
    detail: detail.join(' · '),
  };
}

function appLines(apps, texts) {
  const most = Math.max(0, ...apps.map((app) => app.minutes));
  return apps.map((app) => ({
    name: app.name,
    minutes: formatMinutes(app.minutes, texts),
    share: most > 0 ? app.minutes / most : 0,
  }));
}

/**
 * The apps of one child today from the server: the most used with a bar and
 * the others behind Show all, then the apps that are always allowed, closed,
 * with their sum. Unknown (null) is said, never 0 minutes.
 */
export function appsRow(entry, children, texts, open = false) {
  const child = children.find((c) => c.id === entry.child);
  const a = texts.activity;
  const name = child?.name ?? a.unknownChild;
  const row = {
    id: entry.child,
    name,
    letter: letterOf(name),
    color: childColor(child?.color),
    unknown: null,
    used: null,
    allowed: null,
    note: null,
  };
  if (!entry.apps) {
    row.unknown = a.appsUnknown;
    return row;
  }
  const used = entry.apps.used;
  if (used.apps.length) {
    // Most used first; the sort is stable, so equal minutes keep their order.
    const apps = appLines([...used.apps].sort((x, y) => y.minutes - x.minutes), texts);
    const others = apps.length - TOP_APPS;
    row.used = {
      title: fill(a.appsUsed, { minutes: formatMinutes(used.minutes, texts) }),
      apps: open || others <= 0 ? apps : apps.slice(0, TOP_APPS),
      more: others > 0 ? { text: open ? a.appsFewer : fill(a.appsAll, { n: others }), open } : null,
    };
  }
  const allowed = entry.apps.always_allowed;
  if (allowed.apps.length) {
    row.allowed = {
      title: fill(a.appsAlwaysAllowed, { minutes: formatMinutes(allowed.minutes, texts) }),
      apps: allowed.apps.map((app) => ({ name: app.name, minutes: formatMinutes(app.minutes, texts) })),
    };
  }
  if (!row.used && !row.allowed) row.unknown = a.appsNone;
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
  appsOpen: Object.freeze({}), // per child: Show all was pressed
  failed: null, // the code of the failure of bookings and week
});

function failure(what, code, texts) {
  return { what, why: errorText(code, texts), retry: texts.tryAgain };
}

/** Everything the tab shows, from the server's view and what was loaded. */
export function activityModel(view, state, texts, locale, now = new Date()) {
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
  const days = bookingDays(state.bookings, children, nux, texts, locale, now);
  const rows = days.flatMap((day) => day.rows);
  return {
    filter: chips,
    bookingsTitle: a.bookingsTitle,
    days,
    rows,
    empty: rows.length ? null : { text: a.noBookings, action: { text: a.toToday, tab: 'today' } },
    more: state.more ? a.more : null,
    weekTitle: a.weekTitle,
    weekDays: fill(a.weekDays, {
      from: formatDay(state.week.start, locale, now),
      to: formatDay(state.week.end, locale, now),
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
                .map((entry) => appsRow(entry, children, texts, Boolean(state.appsOpen?.[entry.child]))),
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

// The letter of a child in its colour. Where no name stands beside it, the
// name is its label: never the colour alone.
function person(row, named = true) {
  const mark = element('span', 'person');
  if (named) {
    mark.setAttribute('aria-hidden', 'true');
  } else {
    mark.setAttribute('role', 'img');
    mark.setAttribute('aria-label', row.name);
  }
  mark.style.setProperty('--person', row.color);
  mark.textContent = row.letter;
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

// A bar with its number in words beside it: never the length alone.
function barRow(label, value, share) {
  const row = element('div', 'measure');
  const line = element('div', 'line');
  const text = element('span', 'text');
  text.textContent = label;
  const number = element('span', 'value');
  number.textContent = value;
  line.append(text, number);
  const bar = element('div', 'bar');
  bar.setAttribute('aria-hidden', 'true');
  const part = element('i');
  part.style.setProperty('width', `${Math.round(share * 100)}%`);
  bar.append(part);
  row.append(line, bar);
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
    this._empty = new EmptyState(options.icon, options.navigate, callWS);

    this._chips = element('div', 'chips');
    this._chips.setAttribute('role', 'group');

    // No title of its own: the first day is the title of the box, the next
    // days are titles of the same kind. Screen readers get its name.
    this._bookings = element('section', 'box bookings');
    this._error = new ErrorNote(() => this._retry());
    this._list = element('div', 'days');
    this._none = new EmptyState(options.icon, options.navigate);
    this._none.el.className = 'empty';
    this._moreButton = button('button plain more', () => this._load(false));
    this._bookings.append(this._error.el, this._list, this._none.el, this._moreButton);

    // The week and the apps: one column beside the bookings.
    this._side = element('div', 'side');
    this._week = element('section', 'box week');
    this._weekTitle = element('h2');
    this._weekDays = element('p', 'small week-days');
    this._weekList = element('div', 'week-list');
    this._week.append(this._weekTitle, this._weekDays, this._weekList);

    this._apps = element('section', 'box apps');
    this._appsTitle = element('h2');
    this._appsError = new ErrorNote(() => this._loadApps());
    this._appsList = element('div', 'groups');
    this._apps.append(this._appsTitle, this._appsError.el, this._appsList);
    this._side.append(this._week, this._apps);

    // The week before the bookings, in the order that is read: below about
    // 760 px of page there is one column and the week comes first; above,
    // style.js puts the bookings at the left. The width of the page decides,
    // not whether Home Assistant calls the screen narrow.
    this.root.append(this._placeholder.el, this._empty.el, this._chips, this._side, this._bookings);
    container.append(this.root);
  }

  /** Called with every new view from the server and when the tab changes. */
  update(view, texts, locale, active, firstDay, prefix) {
    this._prefix = prefix;
    let changed = view !== this._view || firstDay !== this._firstDay || active !== this._active;
    // A filter chosen elsewhere (the chart on Today) waits in the memory.
    const wanted = this._memory.activity?.filter;
    if (wanted && wanted !== this._state.filter) {
      this._state = { ...this._state, filter: wanted, bookings: undefined };
      changed = true;
    }
    this._view = view;
    this._texts = texts;
    this._locale = locale;
    this._firstDay = firstDay;
    this._active = active;
    // A removed child cannot be asked for: back to all, in state and memory.
    const children = view?.children ?? [];
    if (children.length && this._state.filter !== ALL_CHILDREN && !children.some((c) => c.id === this._state.filter)) {
      this._memory.activity = { filter: ALL_CHILDREN };
      this._state = { ...this._state, filter: ALL_CHILDREN, bookings: undefined };
    }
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

  _toggleApps(childId) {
    const open = { ...this._state.appsOpen, [childId]: !this._state.appsOpen?.[childId] };
    this._state = { ...this._state, appsOpen: open };
    this._render();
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
    this._empty.show(model.empty && !model.rows ? emptyOrFirstTime(model, this._view, this._texts, this._prefix) : null);
    this._renderChips(model.filter);

    // textContent, never innerHTML: names are not trusted markup.
    const ready = Boolean(model.rows);
    this._bookings.hidden = !ready && !model.error;
    this._bookings.setAttribute('aria-label', this._texts.activity.bookingsTitle);
    this._error.show(model.error ?? null);
    this._list.hidden = !ready;
    this._list.replaceChildren(...(model.days ?? []).map((day) => this._day(day)));
    this._none.show(ready ? model.empty : null);
    this._moreButton.hidden = !model.more;
    this._moreButton.textContent = model.more ?? '';

    this._side.hidden = !ready;
    this._week.hidden = !ready;
    if (ready) {
      this._weekTitle.textContent = model.weekTitle;
      this._weekDays.textContent = model.weekDays;
      this._weekList.replaceChildren(...model.week.map((row) => this._weekGroup(row)));
    }
    // Only with a tablet to ask; a family without one sees no box.
    const apps = ready ? model.apps : null;
    this._apps.hidden = !apps || (!apps.error && !apps.rows.length);
    if (!this._apps.hidden) {
      this._appsTitle.textContent = model.appsTitle;
      this._appsError.show(apps.error);
      this._renderApps(apps.rows);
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

  // Built anew only when they change; after Show all the focus goes back to
  // the button that was pressed.
  _renderApps(rows) {
    const key = JSON.stringify(rows);
    if (key === this._appsKey) return;
    this._appsKey = key;
    this._appsButtons = new Map();
    this._appsList.replaceChildren(...rows.map((row) => this._appsGroup(row)));
    if (this._appsFocus) this._appsButtons.get(this._appsFocus)?.focus();
    this._appsFocus = null;
  }

  _appsGroup(row) {
    const group = element('div', 'group');
    group.append(groupTop(row));
    if (row.unknown) {
      const p = element('p', 'small');
      p.textContent = row.unknown;
      group.append(p);
    }
    if (row.used) {
      const title = element('p');
      const strong = element('strong');
      strong.textContent = row.used.title;
      title.append(strong);
      group.append(title);
      for (const app of row.used.apps) group.append(barRow(app.name, app.minutes, app.share));
      if (row.used.more) {
        const more = button('button plain more', () => {
          this._appsFocus = row.id;
          this._toggleApps(row.id);
        });
        more.textContent = row.used.more.text;
        more.setAttribute('aria-expanded', String(row.used.more.open));
        this._appsButtons.set(row.id, more);
        group.append(more);
      }
    }
    if (row.allowed) {
      // Closed, with the sum in the line that opens it.
      const details = element('details', 'allowed');
      // The arrow shows that the line opens; it turns when it is open.
      const summary = element('summary');
      const title = element('span');
      title.textContent = row.allowed.title;
      summary.append(symbol('chevron-right'), title);
      details.append(summary);
      for (const app of row.allowed.apps) details.append(valueRow(app.name, app.minutes));
      group.append(details);
    }
    if (row.note) {
      const note = element('p', 'small');
      note.textContent = row.note;
      group.append(note);
    }
    return group;
  }

  _day(day) {
    const el = element('div', 'day');
    const title = element('h2', 'day-title');
    title.textContent = day.title;
    el.append(title, ...day.rows.map((row) => this._row(row)));
    return el;
  }

  _row(row) {
    const el = element('div', 'row booking');
    const text = element('div', 'text');
    const use = element('strong');
    use.textContent = row.use;
    const time = element('time', 'small');
    time.dateTime = row.iso;
    time.title = row.full;
    time.textContent = row.small;
    text.append(use, time);
    el.append(person(row, false), text, spoken('value', row.amount, row.amountLabel));
    return el;
  }

  // A row per child: the letter, the name, a bar in the colour of the child
  // and the Nuces spent; below it what came in and what it went to.
  _weekGroup(row) {
    const group = element('div', 'week-child');
    const name = element('strong', 'name');
    name.textContent = row.name;
    const bar = element('div', 'bar');
    bar.setAttribute('aria-hidden', 'true');
    bar.style.setProperty('--bar', row.color);
    const part = element('i');
    part.style.setProperty('width', `${Math.round(row.share * 100)}%`);
    bar.append(part);
    const detail = element('p', 'small');
    detail.textContent = row.detail;
    group.append(person(row), name, bar, spoken('value', row.value, row.valueLabel), detail);
    return group;
  }
}
