// The bookings of one child in the statistics (ADR-0006): the latest five up to
// the end of the period in a box, and behind Show all the full list by day at
// /lares/statistics/<child>/bookings, with who made them and Load more.
//
// The server decides who sees what (ADR-0004): it answers `lares/bookings`
// with the children the user may see, and only a parent gets names of parents.
// The page only reads; there is no way to edit or delete a booking (ADR-0003).
// The models decide what is shown, the classes put it into the DOM, so every
// rule can be tested in Node.

import { EmptyState, button, element, focusedIn, holds, roundSymbol, spoken, wayBack } from './blocks.js';
import {
  asLocale,
  childColor,
  errorCode,
  errorText,
  formatClock,
  formatDateTime,
  formatMinutes,
  formatMoney,
  letterOf,
} from './page-today.js';
import { fill } from './texts.js';

// A page of the full list, and the bookings of the box.
export const BOOKINGS_PAGE = 20;
export const LATEST = 5;
// The server takes at most this many in one page (page.py, BOOKINGS_PAGE_MAX).
const PAGE_MAX = 200;

/** "+2" and "−1", the number of a booking as the row shows it. */
export function signedNumber(amount) {
  return `${amount < 0 ? '−' : '+'}${Math.abs(amount)}`;
}

/** "+2 Nuces" and "−1 Nux", what screen readers get for it. */
function signed(amount, texts) {
  const n = Math.abs(amount);
  return fill(n === 1 ? texts.today.nuxOne : texts.today.nuxOther, { n: signedNumber(amount) });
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
  const b = texts.bookings;
  if (key === dayKey(now)) return b.today;
  // The day before by the calendar; the Date constructor handles the month.
  const before = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1);
  if (key === dayKey(before)) return b.yesterday;
  const [y, m, d] = key.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  if (Number.isNaN(date.getTime())) return '';
  const options = { weekday: 'long', day: 'numeric', month: 'long' };
  if (y !== now.getFullYear()) options.year = 'numeric';
  return new Intl.DateTimeFormat(asLocale(locale).language, options).format(date);
}

/** "today 14:02", "yesterday 14:02", else the date, for a list not grouped by day. */
export function whenText(iso, now, texts, locale) {
  const date = new Date(iso);
  const time = formatClock(iso, locale);
  if (time === null) return '';
  const b = texts.bookings;
  const key = dayKey(date);
  if (key === dayKey(now)) return fill(b.todayAt, { time });
  if (key === dayKey(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1))) return fill(b.yesterdayAt, { time });
  const options = { day: 'numeric', month: 'short' };
  if (date.getFullYear() !== now.getFullYear()) options.year = 'numeric';
  return fill(b.dateAt, { date: new Intl.DateTimeFormat(asLocale(locale).language, options).format(date), time });
}

// The symbol of each kind of booking; given has the nut of the page.
const KIND_SYMBOLS = { daily: 'calendar-today', given: 'hazelnut', taken: 'minus', tablet: 'tablet', pocket_money: 'cash' };

/** Who made a booking: a name, "a parent", "former user", or nobody. */
export function byText(by, texts) {
  if (!by) return '';
  if (by.former) return texts.bookings.formerUser;
  return by.name ? by.name : texts.bookings.aParent;
}

/** What a booking was for, with what it was worth where that is known. */
export function useText(entry, nux, texts, locale) {
  const k = texts.bookings.kinds;
  const total = entry.lines.reduce((sum, line) => sum + Math.abs(line.amount), 0);
  switch (entry.kind) {
    case 'daily':
      return k.daily;
    case 'given':
      return k.given;
    case 'taken':
      return k.taken;
    case 'tablet':
      return entry.value ? fill(k.tabletWorth, { minutes: formatMinutes(total * entry.value, texts) }) : k.tablet;
    case 'pocket_money':
      return entry.value
        ? fill(k.pocketMoneyWorth, { money: formatMoney(total * entry.value, nux?.currency, locale) })
        : k.pocket_money;
    default:
      return entry.kind;
  }
}

/**
 * The rows of an entry the server sent, one per child: the daily Nuces of a
 * day come as one entry for all children, and each child has its letter.
 * ``small`` is the time and who; ``when`` the day and time and who, for a
 * list that is not grouped by day.
 */
export function bookingRows(entry, children, nux, texts, locale, now = new Date()) {
  const names = new Map(children.map((child) => [child.id, child]));
  const use = useText(entry, nux, texts, locale);
  const by = byText(entry.by, texts);
  const time = formatClock(entry.time, locale) ?? '';
  const full = formatDateTime(entry.time, locale);
  const when = whenText(entry.time, now, texts, locale);
  return entry.lines.map((line) => {
    const child = names.get(line.child);
    const name = child?.name ?? texts.bookings.unknownChild;
    return {
      id: `${entry.id}|${line.child}`,
      entry: entry.id,
      name,
      letter: letterOf(name),
      color: childColor(child?.color),
      use,
      icon: KIND_SYMBOLS[entry.kind] ?? 'hazelnut',
      iso: entry.time,
      full,
      time,
      by,
      small: by ? fill(texts.bookings.timeBy, { time, by }) : time,
      when: by ? fill(texts.bookings.timeBy, { time: when, by }) : when,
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

/** The command for a page of bookings of one child, up to a day, after a cursor. */
export function bookingsMessage({ child, until, limit = BOOKINGS_PAGE, before } = {}) {
  const msg = { type: 'lares/bookings', limit };
  if (child) msg.child = child;
  if (until) msg.until = until;
  if (before) msg.before = before;
  return msg;
}

function failure(what, code, texts) {
  return { what, why: errorText(code, texts), retry: texts.tryAgain };
}

/**
 * The box of the latest bookings. ``entries`` is undefined while loading and
 * null after a failure (with ``code``); ``child`` the child shown.
 */
export function latestModel(entries, child, view, texts, locale, { code = null, offset = 0, now = new Date() } = {}) {
  const b = texts.bookings;
  const model = { title: b.latestTitle, loading: false, error: null, rows: [], empty: null, all: null };
  if (entries === undefined) return { ...model, loading: true };
  if (entries === null) return { ...model, error: failure(b.failed, code ?? 'other', texts) };
  const children = view?.children ?? [];
  model.rows = entries.flatMap((entry) => bookingRows(entry, children, view?.nux ?? {}, texts, locale, now)).slice(0, LATEST);
  if (!model.rows.length) {
    model.empty = offset === 0 ? b.noBookings : b.noBookingsThen;
    return model;
  }
  const name = children.find((c) => c.id === child)?.name ?? b.unknownChild;
  model.all = { text: b.showAll, label: fill(b.showAllLabel, { name }) };
  return model;
}

export const INITIAL_LIST = Object.freeze({
  bookings: undefined, // undefined while loading
  more: false,
  cursor: null,
  failed: null, // the code of the failure
});

const countRows = (bookings) => (bookings ?? []).reduce((sum, entry) => sum + entry.lines.length, 0);

/** The full list of one child: by day, with Load more. */
export function bookingsPageModel(view, child, state, texts, locale, now = new Date()) {
  const b = texts.bookings;
  const children = view?.children ?? [];
  const name = children.find((c) => c.id === child)?.name ?? b.unknownChild;
  const model = { title: fill(b.pageTitle, { name }), back: b.back, label: b.bookingsTitle };
  if (state.failed) return { ...model, error: failure(b.failed, state.failed, texts) };
  if (state.bookings === undefined) return { ...model, loading: true };
  const days = bookingDays(state.bookings, children, view?.nux ?? {}, texts, locale, now);
  const rows = days.flatMap((day) => day.rows);
  return {
    ...model,
    days,
    rows,
    empty: rows.length ? null : { text: b.noBookings, action: { text: b.toToday, tab: 'today' } },
    more: state.more ? b.more : null,
  };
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
    this.el.hidden = true;
  }

  show(error) {
    this.el.hidden = !error;
    if (!error) return;
    this._what.textContent = error.what;
    this._why.textContent = error.why;
    this._retry.textContent = error.retry;
  }
}

// The letter of a child in its colour. No name stands beside it, so the name
// is its label: never the colour alone.
function person(row) {
  const mark = element('span', 'person');
  mark.setAttribute('role', 'img');
  mark.setAttribute('aria-label', row.name);
  mark.style.setProperty('--person', row.color);
  mark.textContent = row.letter;
  return mark;
}

/** One booking: a mark, what it was for, when and who, and the Nuces. */
function bookingRow(row, small, mark, tag = 'strong') {
  const el = element('div', 'row booking');
  const text = element('div', 'text');
  const use = element(tag);
  use.textContent = row.use;
  const time = element('time', 'small');
  time.dateTime = row.iso;
  time.title = row.full;
  time.textContent = small;
  text.append(use, time);
  el.append(mark, text, spoken('value', row.amount, row.amountLabel));
  return el;
}

/** The box of the latest bookings in the statistics; ``onAll`` opens the list. */
export class LatestBookings {
  constructor(onAll, onRetry) {
    this.el = element('section', 'box third latest');
    this._title = element('h2');
    this._title.tabIndex = -1;
    this._error = new ErrorNote(() => onRetry?.());
    this._list = element('div', 'rows');
    this._none = element('p', 'small');
    this._all = button('button plain more', () => onAll?.());
    this.el.append(this._title, this._error.el, this._list, this._none, this._all);
  }

  focusTitle() {
    this._title.focus();
  }

  /** The focus to Show all; false when it is not there. */
  focusAll() {
    if (this.el.hidden || this._all.hidden) return false;
    this._all.focus();
    return true;
  }

  show(model) {
    this.el.hidden = !model;
    if (!model) return;
    this._title.textContent = model.title;
    this.el.setAttribute('aria-busy', String(model.loading));
    this._error.show(model.error);
    // textContent, never innerHTML: names are not trusted markup.
    this._list.hidden = !model.rows.length;
    this._list.replaceChildren(...model.rows.map((row) => bookingRow(row, row.when, roundSymbol(row.icon), 'span')));
    this._none.hidden = !model.empty;
    this._none.textContent = model.empty ?? '';
    this._all.hidden = !model.all;
    this._all.textContent = model.all?.text ?? '';
    if (model.all) this._all.setAttribute('aria-label', model.all.label);
  }
}

/**
 * The full list of one child, a page behind the tab. ``callWS`` as for the
 * views; ``options``: ``navigate`` and ``icon``.
 */
export class BookingsPage {
  constructor(callWS, options = {}) {
    this._callWS = callWS;
    this._navigate = options.navigate;
    this._state = { ...INITIAL_LIST };
    this._requests = 0;
    this.el = element('div', 'bookings-page');
    this._way = wayBack({ label: '', title: '', onBack: () => this._navigate?.({ path: this._back }) });
    // No title of its own: the first day is the title of the box, the next
    // days are titles of the same kind. Screen readers get its name.
    this._box = element('section', 'box bookings');
    this._error = new ErrorNote(() => this._retry());
    this._list = element('div', 'days');
    this._none = new EmptyState(options.icon, options.navigate);
    this._none.el.className = 'empty';
    this._moreButton = button('button plain more', () => this._load(false));
    this._rows = new Map();
    this._box.append(this._error.el, this._list, this._none.el, this._moreButton);
    this.el.append(this._way.el, this._box);
  }

  /** ``active`` while the page is shown; ``back`` the address of the way back. */
  update({ view, texts, locale, child, back, active }) {
    const changed = view !== this._view || child !== this._child || active !== this._active;
    if (child !== this._child) this._state = { ...INITIAL_LIST };
    this._view = view;
    this._texts = texts;
    this._locale = locale;
    this._child = child;
    this._back = back;
    this._active = active;
    this._render();
    // Loaded only while the page is open, and again after every change of the
    // view: a booking made on Today, or by a parent elsewhere, shows up.
    if (active && changed && child) this._load(true);
  }

  focusTitle() {
    this._way.heading.focus();
  }

  _retry() {
    this._state = { ...this._state, failed: null, bookings: undefined };
    this._render();
    this._load(true);
    // The button is gone while it asks.
    this.focusTitle();
  }

  // Reload from the top (keeping as many bookings as are shown), or add a page.
  async _load(reload) {
    const request = ++this._requests;
    const state = this._state;
    const wanted = reload ? Math.max(BOOKINGS_PAGE, state.bookings?.length ?? 0) : BOOKINGS_PAGE;
    const loaded = [];
    let cursor = reload ? null : state.cursor;
    let more = true;
    try {
      // More than the server gives at once: page by page.
      while (more && loaded.length < wanted) {
        const limit = Math.min(wanted - loaded.length, PAGE_MAX);
        const page = await this._callWS(bookingsMessage({ child: this._child, limit, before: cursor }));
        // Only the newest answer counts.
        if (request !== this._requests) return;
        loaded.push(...page.bookings);
        ({ more, cursor } = page);
        if (page.bookings.length < limit) break;
      }
      this._state = { bookings: reload ? loaded : [...(state.bookings ?? []), ...loaded], more, cursor, failed: null };
    } catch (error) {
      if (request !== this._requests) return;
      this._state = { ...this._state, failed: errorCode(error) ?? 'other' };
    }
    const last = !reload && !this._state.more && holds(this._moreButton, focusedIn(this.el));
    this._render();
    // The last Load more is gone: on to the first row it brought.
    if (last) (this._rows.get(this._model.rows?.[countRows(state.bookings)]?.id) ?? this._way.heading).focus();
  }

  _render() {
    if (!this._texts) return;
    const model = bookingsPageModel(this._view, this._child, this._state, this._texts, this._locale);
    this._model = model;
    this._way.update({ title: model.title });
    this._way.back.setAttribute('aria-label', model.back);
    this._box.setAttribute('aria-label', model.label);
    this._box.setAttribute('aria-busy', String(Boolean(model.loading)));
    this._error.show(model.error ?? null);
    const ready = Boolean(model.rows);
    this._list.hidden = !ready;
    // Built anew only when it changed; the focus goes to the same row.
    const key = JSON.stringify(model.days ?? []);
    if (key !== this._listKey) {
      this._listKey = key;
      const focused = focusedIn(this.el);
      const at = [...this._rows].find(([, row]) => row === focused)?.[0];
      this._rows.clear();
      this._list.replaceChildren(...(model.days ?? []).map((day) => this._day(day)));
      if (at !== undefined) (this._rows.get(at) ?? this._way.heading).focus();
    }
    this._none.show(ready ? model.empty : null);
    this._moreButton.hidden = !model.more;
    this._moreButton.textContent = model.more ?? '';
  }

  _day(day) {
    const el = element('div', 'day');
    const title = element('h2', 'day-title');
    title.textContent = day.title;
    el.append(
      title,
      ...day.rows.map((row) => {
        const line = bookingRow(row, row.small, person(row));
        // Focusable by script, for the first new one after Load more.
        line.tabIndex = -1;
        this._rows.set(row.id, line);
        return line;
      }),
    );
    return el;
  }
}
