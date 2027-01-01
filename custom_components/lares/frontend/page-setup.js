// The tab Setup (ADR-0006): the areas of Lares, each a row that leads to the
// settings of the integration for administrators, and beside them how the
// connection to Family Link is.
//
// Only parents see it: the server answers `lares/setup` with `unauthorized`
// for anybody else (ADR-0004), and the page does not show the tab. Nothing is
// changed here; parents, children and tablets stay in the settings of Home
// Assistant, and who may change something is decided by ADR-0004, not by a
// choice on the page. setupModel() decides what is shown, SetupView puts it
// into the DOM, so every rule can be tested in Node.

import { formatDateTime } from './page-activity.js';
import {
  EmptyState,
  Placeholder,
  SETTINGS_PATH,
  button,
  element,
  errorCode,
  errorText,
} from './page-today.js';
import { symbol } from './symbols.js';
import { fill } from './texts.js';

export function setupMessage() {
  return { type: 'lares/setup' };
}

function listOf(names, locale) {
  const language = typeof locale === 'string' ? locale : (locale?.language ?? 'en');
  try {
    return new Intl.ListFormat(language, { type: 'conjunction' }).format(names);
  } catch {
    return names.join(', ');
  }
}

/** How many, in words: none, one or the number. */
function counted(n, none, one, other) {
  if (!n) return none;
  return fill(n === 1 ? one : other, { n });
}

/** The line of the box Family Link: the last value, or why there is none. */
export function connectionLine(connection, texts, locale) {
  const s = texts.setup;
  if (!connection.available) return s.connectionOff;
  const time = connection.last_value ? formatDateTime(connection.last_value, locale) : '';
  return time ? fill(s.lastValue, { time }) : s.noValueYet;
}

export const INITIAL_STATE = Object.freeze({
  data: undefined, // undefined while loading
  failed: null, // the code of the failure
});

/** Everything the tab shows, from the server's view and what was loaded. */
export function setupModel(view, state, texts, locale) {
  const s = texts.setup;
  const t = texts.today;
  if (view === undefined) return { loading: true };
  const settings = { text: t.openSettings, path: SETTINGS_PATH };
  if (view === null) return { empty: { text: t.notLoaded, action: settings } };
  // The server refuses anybody else; the page does not even ask.
  if (view.parent !== true) return { empty: { text: s.onlyParents } };
  if (state.failed) {
    return { error: { what: s.failed, why: errorText(state.failed, texts), retry: texts.tryAgain } };
  }
  const data = state.data;
  if (data === undefined) return { loading: true };
  const connection = data.connection;
  const tablets = connection.available ? connection.tablets : 0;
  return {
    areas: {
      title: s.title,
      rows: [
        {
          key: 'children',
          symbol: 'account-child',
          title: s.childrenTitle,
          line: counted(data.children.length, s.noChildren, s.childrenOne, s.childrenOther),
        },
        {
          key: 'tablets',
          symbol: 'tablet',
          title: s.tabletsTitle,
          line: counted(tablets, s.noTablets, s.tabletsOne, s.tabletsOther),
        },
        {
          key: 'parents',
          symbol: 'account-key',
          title: s.parentsTitle,
          line: data.parents.length ? listOf(data.parents, locale) : s.noParents,
        },
      ],
      // Administrators open the settings with a row; for others it says who.
      link: data.admin ? settings : null,
      note: data.admin ? null : s.askAdmin,
    },
    familyLink: {
      title: s.connectionTitle,
      line: connectionLine(connection, texts, locale),
      problem: connection.problem ? s.connectionProblem : null,
      detail: s.connectionDetail,
    },
  };
}

// -- the DOM ----------------------------------------------------------------

/** The tab in a container; ``options`` as for TodayView. */
export class SetupView {
  constructor(container, callWS, options = {}) {
    this._callWS = callWS;
    this._navigate = options.navigate;
    this._state = { ...INITIAL_STATE };
    this._requests = 0;

    this.root = element('div', 'view setup');
    this._placeholder = new Placeholder(['week', 'week']);
    this._empty = new EmptyState(options.icon, options.navigate);

    this._box = element('section', 'box areas');
    this._title = element('h2');
    this._error = element('div', 'problem-box');
    this._what = element('strong');
    this._why = element('p', 'small');
    this._retry = button('button', () => this._load());
    const actions = element('div', 'actions');
    actions.append(this._retry);
    this._error.append(this._what, this._why, actions);
    this._list = element('div', 'rows');
    this._note = element('p', 'small');
    this._box.append(this._title, this._error, this._list, this._note);

    this._link = element('section', 'box family-link');
    this._linkTitle = element('h2');
    this._linkLine = element('p');
    this._linkProblem = element('p', 'problem-line');
    this._linkDetail = element('p', 'small');
    this._link.append(this._linkTitle, this._linkLine, this._linkProblem, this._linkDetail);

    // Two columns on a wide screen (style.js).
    this._columns = element('div', 'columns');
    this._columns.append(this._box, this._link);
    this.root.append(this._placeholder.el, this._empty.el, this._columns);
    container.append(this.root);
  }

  /** Called with every new view from the server and when the tab changes. */
  update(view, texts, locale, active) {
    const changed = view !== this._view || active !== this._active;
    this._view = view;
    this._texts = texts;
    this._locale = locale;
    this._active = active;
    this._render();
    // Loaded only while the tab is open, and again after every view (every
    // minute), so the last value stays current.
    if (active && changed && view?.parent === true) this._load();
  }

  async _load() {
    const request = ++this._requests;
    let state;
    try {
      state = { data: await this._callWS(setupMessage()), failed: null };
    } catch (error) {
      state = { data: this._state.data, failed: errorCode(error) ?? 'other' };
    }
    if (request !== this._requests) return;
    this._state = state;
    this._render();
  }

  _render() {
    if (!this._texts) return;
    const model = setupModel(this._view, this._state, this._texts, this._locale);
    this._model = model;
    this._placeholder.show(Boolean(model.loading), this._texts.loading);
    this._empty.show(model.empty ?? null);
    const shown = Boolean(model.areas || model.error);
    this._columns.hidden = !shown;
    if (!shown) return;

    // textContent, never innerHTML: names are not trusted markup.
    this._title.textContent = this._texts.setup.title;
    this._error.hidden = !model.error;
    if (model.error) {
      this._what.textContent = model.error.what;
      this._why.textContent = model.error.why;
      this._retry.textContent = model.error.retry;
    }
    const areas = model.areas ?? null;
    this._list.hidden = !areas;
    this._note.hidden = !areas?.note;
    this._note.textContent = areas?.note ?? '';
    // Built anew only when it changed, so the focus stays on its row.
    const key = JSON.stringify(areas);
    if (key !== this._areasKey) {
      this._areasKey = key;
      this._list.replaceChildren(...(areas?.rows ?? []).map((row) => this._row(row, areas.link)));
    }

    const link = model.familyLink ?? null;
    this._link.hidden = !link;
    if (!link) return;
    this._linkTitle.textContent = link.title;
    this._linkLine.textContent = link.line;
    this._linkProblem.hidden = !link.problem;
    this._linkProblem.textContent = link.problem ?? '';
    this._linkDetail.textContent = link.detail;
  }

  // A symbol in a circle, the title, a small line, and for somebody who may
  // open the settings the whole row leads there, with an arrow.
  _row(spec, link) {
    const row = link ? button('row link', () => this._navigate?.(link)) : element('div', 'row');
    row.dataset.area = spec.key;
    const round = element('span', 'round');
    round.append(symbol(spec.symbol));
    const text = element('span', 'text');
    const title = element('strong');
    title.textContent = spec.title;
    const line = element('span', 'small');
    line.textContent = spec.line;
    text.append(title, line);
    row.append(round, text);
    if (link) {
      // Screen readers hear where the row leads; the arrow shows it.
      const where = element('span', 'sr');
      where.textContent = link.text;
      text.append(where);
      row.append(symbol('chevron-right'));
    }
    return row;
  }
}
