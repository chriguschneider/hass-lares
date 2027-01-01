// The tab Setup (ADR-0006): who may do what, and which connections there are,
// with a link to the settings of the integration for administrators.
//
// Only parents see it: the server answers `lares/setup` with `unauthorized`
// for anybody else (ADR-0004), and the page does not show the tab. Nothing is
// changed here; parents, children and tablets stay in the settings of Home
// Assistant. setupModel() decides what is shown, SetupView puts it into the
// DOM, so every rule can be tested in Node.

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

/** The second line of the connection: what it says, or what is wrong. */
export function connectionLine(connection, texts, locale) {
  const s = texts.setup;
  if (!connection.available) return s.connectionOff;
  const tablets = fill(connection.tablets === 1 ? s.tabletsOne : s.tabletsOther, { n: connection.tablets });
  const time = connection.last_value ? formatDateTime(connection.last_value, locale) : '';
  const last = time ? fill(s.lastValue, { time }) : s.noValueYet;
  return `${tablets}. ${last}`;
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
  const names = data.children.map((child) => child.name);
  const connection = data.connection;
  return {
    areas: [
      {
        key: 'parents',
        title: s.parentsTitle,
        line: data.parents.length ? listOf(data.parents, locale) : s.noParents,
        detail: s.parentsDetail,
        problem: false,
      },
      {
        key: 'children',
        title: s.childrenTitle,
        line: names.length ? listOf(names, locale) : s.noChildren,
        detail: s.childrenDetail,
        problem: false,
      },
      {
        key: 'tablets',
        title: s.connectionTitle,
        line: connection.problem ? s.connectionProblem : connectionLine(connection, texts, locale),
        // What is wrong, and how it looks like, follows the problem line.
        detail: connection.problem ? connectionLine(connection, texts, locale) : s.connectionDetail,
        problem: connection.problem,
      },
    ],
    // Administrators change things in the settings; for others it says who.
    settings: data.admin ? settings : null,
    note: data.admin ? null : s.askAdmin,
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

    this._box = element('section', 'box');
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
    this._settings = button('button', () => this._navigate?.({ path: SETTINGS_PATH }));
    this._box.append(this._title, this._error, this._list, this._note, this._settings);

    this.root.append(this._placeholder.el, this._empty.el, this._box);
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
    this._box.hidden = !shown;
    if (!shown) return;

    // textContent, never innerHTML: names are not trusted markup.
    this._title.textContent = this._texts.setup.title;
    this._error.hidden = !model.error;
    if (model.error) {
      this._what.textContent = model.error.what;
      this._why.textContent = model.error.why;
      this._retry.textContent = model.error.retry;
    }
    this._list.hidden = !model.areas;
    this._list.replaceChildren(...(model.areas ?? []).map((area) => this._row(area)));
    this._note.hidden = !model.note;
    this._note.textContent = model.note ?? '';
    this._settings.hidden = !model.settings;
    this._settings.textContent = model.settings?.text ?? '';
  }

  _row(area) {
    const row = element('div', area.problem ? 'row problem' : 'row');
    row.dataset.area = area.key;
    const text = element('div', 'text');
    const title = element('strong');
    title.textContent = area.title;
    const line = element('span');
    line.textContent = area.line;
    const detail = element('span', 'small');
    detail.textContent = area.detail;
    text.append(title, line, detail);
    row.append(text);
    return row;
  }
}
