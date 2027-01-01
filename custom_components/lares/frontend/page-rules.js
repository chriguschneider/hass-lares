// The tab Rules (ADR-0006): what a Nux is worth in minutes and in money,
// which uses are on, the most tablet time a day, and the Nuces per day of
// every child, with what a child has after 30 days if it saves everything.
//
// Parents change them; the server checks the user and every value again
// (ADR-0004) and keeps them. A new value applies to later bookings only
// (ADR-0003). rulesModel() decides what is shown, RulesView puts it into the
// DOM, so every rule can be tested in Node.

import {
  EmptyState,
  Placeholder,
  SETTINGS_PATH,
  button,
  childColor,
  element,
  errorCode,
  errorText,
  formatMinutes,
  formatMoney,
  letterOf,
  setOff,
  showAnswer,
  showWords,
  spoken,
  wordsIn,
} from './page-today.js';
import { fill } from './texts.js';

// The same bounds as the server (const.py): below 3 minutes a Nux could run
// down before a release is seen (ADR-0005, #16); Family Link takes at most
// 1440 bonus minutes (docs/upstream.md).
export const MIN_MINUTES = 3;
export const MAX_MINUTES = 1440;
export const DAYS_SAVED = 30;

/** A whole number from min to max written in a field, else null. */
export function parseWhole(text, min, max = Infinity) {
  const value = String(text ?? '').trim();
  if (!/^\d+$/.test(value)) return null;
  const n = Number(value);
  return n >= min && n <= max ? n : null;
}

/** Money written in a field, with a point or a comma, in cents; else null. */
export function parseMoney(text) {
  const value = String(text ?? '').trim().replace(',', '.');
  if (!/^\d+(\.\d+)?$/.test(value)) return null;
  const n = Math.round(Number(value) * 100) / 100;
  return n >= 0.01 ? n : null;
}

/** What a child has after DAYS_SAVED days if it spends nothing, in money. */
export function savedMoney(balance, perDay, money) {
  const nuces = (Number(balance) || 0) + DAYS_SAVED * (Number(perDay) || 0);
  return Math.max(0, nuces) * (Number(money) || 0);
}

/** The fields as the server's view has them, as text. */
export function draftOf(view) {
  const nux = view?.nux ?? {};
  const rules = view?.rules ?? {};
  return {
    minutes: String(nux.minutes ?? ''),
    money: String(nux.money ?? ''),
    tablet: rules.tablet !== false,
    pocket_money: rules.pocket_money !== false,
    tablet_limit: rules.tablet_limit == null ? '' : String(rules.tablet_limit),
    nuces: Object.fromEntries((view?.children ?? []).map((c) => [c.id, String(c.nuces_per_day ?? 0)])),
  };
}

/** The values of a draft, and which fields are wrong. */
export function checkDraft(draft) {
  const values = {
    minutes: parseWhole(draft.minutes, MIN_MINUTES, MAX_MINUTES),
    money: parseMoney(draft.money),
    tablet: Boolean(draft.tablet),
    pocket_money: Boolean(draft.pocket_money),
    tablet_limit: draft.tablet_limit.trim() === '' ? null : parseWhole(draft.tablet_limit, 1, MAX_MINUTES),
    nuces: Object.fromEntries(Object.entries(draft.nuces).map(([id, text]) => [id, parseWhole(text, 0)])),
  };
  const wrong = {
    minutes: values.minutes === null,
    money: values.money === null,
    tablet_limit: draft.tablet_limit.trim() !== '' && values.tablet_limit === null,
    nuces: Object.fromEntries(Object.entries(values.nuces).map(([id, n]) => [id, n === null])),
  };
  const ok = !wrong.minutes && !wrong.money && !wrong.tablet_limit && !Object.values(wrong.nuces).some(Boolean);
  return { values, wrong, ok };
}

/** The websocket message that saves checked values. */
export function rulesMessage(values) {
  return {
    type: 'lares/rules',
    minutes: values.minutes,
    money: values.money,
    tablet: values.tablet,
    pocket_money: values.pocket_money,
    tablet_limit: values.tablet_limit,
    nuces_per_day: values.nuces,
  };
}

export const INITIAL_STATE = Object.freeze({
  draft: null, // null: the fields show what the server has
  busy: false,
  status: null,
});

/** Everything the tab shows, from the server's view and the local state. */
export function rulesModel(view, state, texts, locale) {
  const r = texts.rules;
  const t = texts.today;
  if (view === undefined) return { loading: true };
  const settings = { text: t.openSettings, path: SETTINGS_PATH };
  if (view === null) return { empty: { text: t.notLoaded, action: settings } };
  const children = view.children ?? [];
  if (!children.length) return { empty: { text: t.noChildren, action: settings } };

  // Fields only for a parent, as the server says; the server checks again.
  const parent = view.parent === true;
  const draft = parent && state.draft ? state.draft : draftOf(view);
  const check = checkDraft(draft);
  const saved = draftOf(view);
  const currency = view.nux?.currency;
  // What the fields say once they are right, what is stored otherwise.
  const money = check.values.money ?? view.nux?.money ?? 0;
  const field = (key, label, help, error) => ({
    key,
    label,
    value: draft[key],
    help,
    error: check.wrong[key] ? error : null,
  });
  return {
    parent,
    readOnly: parent ? null : r.onlyParents,
    worth: {
      title: r.worthTitle,
      fields: [
        field('minutes', r.minutes, fill(r.minutesHelp, { min: MIN_MINUTES }), fill(r.wrongMinutes, { min: MIN_MINUTES, max: MAX_MINUTES })),
        field('money', r.money, currency ? fill(r.moneyHelp, { currency }) : null, r.wrongMoney),
      ],
      shown: [
        { label: r.minutes, value: formatMinutes(Number(saved.minutes), texts) },
        { label: r.money, value: formatMoney(Number(saved.money), currency, locale) },
      ],
    },
    uses: {
      title: r.usesTitle,
      items: [
        { key: 'tablet', label: r.useTablet, on: draft.tablet, state: draft.tablet ? r.on : r.off },
        { key: 'pocket_money', label: r.usePocketMoney, on: draft.pocket_money, state: draft.pocket_money ? r.on : r.off },
      ],
    },
    limit: {
      title: r.limitTitle,
      field: field('tablet_limit', r.limit, r.limitHelp, fill(r.wrongLimit, { max: MAX_MINUTES })),
      shown: saved.tablet_limit === '' ? r.noLimit : formatMinutes(Number(saved.tablet_limit), texts),
    },
    daily: {
      title: r.dailyTitle,
      help: r.dailyHelp,
      children: children.map((child) => {
        const perDay = check.values.nuces[child.id] ?? child.nuces_per_day ?? 0;
        return {
          id: child.id,
          name: child.name,
          letter: letterOf(child.name),
          color: childColor(child.color),
          label: fill(r.nucesOf, { name: child.name }),
          value: draft.nuces[child.id] ?? '0',
          error: check.wrong.nuces[child.id] ? r.wrongNuces : null,
          after: fill(r.after30, { money: formatMoney(savedMoney(child.balance, perDay, money), currency, locale) }),
        };
      }),
    },
    save: parent
      ? {
          text: r.save,
          working: r.saveWorking,
          disabled: state.busy || !state.draft || !check.ok,
          busy: state.busy,
        }
      : null,
    status: parent ? (state.draft && !check.ok ? { tone: 'error', text: r.invalid } : state.status) : null,
    values: check.ok ? check.values : null,
  };
}

// -- the DOM ----------------------------------------------------------------

let fieldIds = 0;

/** A labelled input with its help and its error, as the family design has it. */
function fieldEl(onInput, mode = 'numeric') {
  const id = `rules-field-${++fieldIds}`;
  const el = element('label', 'field');
  const label = element('span');
  const input = element('input');
  input.id = id;
  // Text, not number: a number field drops what it cannot read, and the
  // parent would not see why the value is refused.
  input.type = 'text';
  input.inputMode = mode;
  input.addEventListener('input', () => onInput(input.value));
  const help = element('span', 'small');
  help.id = `${id}-help`;
  const error = element('span', 'error');
  error.id = `${id}-error`;
  el.append(label, input, help, error);
  return { el, label, input, help, error };
}

function showField(f, spec, readOnly) {
  f.label.textContent = spec.label;
  // Only when it differs: writing the value moves the cursor to the end.
  if (f.input.value !== spec.value) f.input.value = spec.value;
  f.input.readOnly = readOnly;
  f.help.textContent = spec.help ?? '';
  f.help.hidden = !spec.help;
  f.error.textContent = spec.error ?? '';
  f.error.hidden = !spec.error;
  f.el.className = spec.error ? 'field wrong' : 'field';
  f.input.setAttribute('aria-invalid', String(Boolean(spec.error)));
  const described = [spec.help && f.help.id, spec.error && f.error.id].filter(Boolean).join(' ');
  f.input.setAttribute('aria-describedby', described);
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
export class RulesView {
  constructor(container, callWS, options = {}) {
    this._callWS = callWS;
    this._state = { ...INITIAL_STATE };

    this.root = element('div', 'view rules');
    this._placeholder = new Placeholder(['bookings', 'week', 'week']);
    this._empty = new EmptyState(options.icon, options.navigate);
    this._readOnly = element('p', 'small');

    this._worth = element('section', 'box');
    this._worthTitle = element('h2');
    this._worthFields = [
      ['minutes', 'numeric'],
      ['money', 'decimal'],
    ].map(([key, mode]) => fieldEl((value) => this._edit({ [key]: value }), mode));
    this._worthShown = element('div');
    this._worth.append(this._worthTitle, ...this._worthFields.map((f) => f.el), this._worthShown);

    this._uses = element('section', 'box');
    this._usesTitle = element('h2');
    this._switches = {};
    const rows = ['tablet', 'pocket_money'].map((key) => {
      const row = element('div', 'row');
      const text = element('span', 'text');
      const state = element('span', 'small');
      const toggle = button('switch', () => {
        if (this._model?.parent) this._edit({ [key]: !this._draft()[key] });
      });
      toggle.setAttribute('role', 'switch');
      this._switches[key] = { text, state, toggle };
      row.append(text, state, toggle);
      return row;
    });
    this._uses.append(this._usesTitle, ...rows);

    this._limit = element('section', 'box');
    this._limitTitle = element('h2');
    this._limitField = fieldEl((value) => this._edit({ tablet_limit: value }));
    this._limitShown = element('div');
    this._limit.append(this._limitTitle, this._limitField.el, this._limitShown);

    this._daily = element('section', 'box');
    this._dailyTitle = element('h2');
    this._dailyHelp = element('p', 'small');
    this._dailyList = element('div', 'groups');
    this._childRows = new Map();
    this._daily.append(this._dailyTitle, this._dailyHelp, this._dailyList);

    this._actions = element('div', 'actions');
    this._save = button('button main', () => this._submit());
    this._saveWords = wordsIn(this._save);
    this._actions.append(this._save);
    this._answer = element('p', 'answer');
    this._answer.setAttribute('role', 'status');

    // Two columns on a wide screen (style.js): the worth and the uses at the
    // left, the limit and the Nuces per day at the right.
    this._columns = element('div', 'columns');
    const left = element('div', 'column');
    left.append(this._worth, this._uses);
    const right = element('div', 'column');
    right.append(this._limit, this._daily);
    this._columns.append(left, right);

    this.root.append(
      this._placeholder.el,
      this._empty.el,
      this._readOnly,
      this._columns,
      this._actions,
      this._answer,
    );
    container.append(this.root);
  }

  /** Called with every new view from the server and when the tab changes. */
  update(view, texts, locale) {
    this._view = view;
    this._texts = texts;
    this._locale = locale;
    this._matchDraft(view);
    this._render();
  }

  // A new view may have other children than the draft: the gone ones go, the
  // new ones come with their stored value, everything typed stays.
  _matchDraft(view) {
    const draft = this._state.draft;
    if (!draft || !view) return;
    const saved = draftOf(view).nuces;
    const nuces = {};
    for (const id of Object.keys(saved)) nuces[id] = id in draft.nuces ? draft.nuces[id] : saved[id];
    const same =
      Object.keys(nuces).length === Object.keys(draft.nuces).length &&
      Object.keys(nuces).every((id) => id in draft.nuces);
    if (!same) this._state = { ...this._state, draft: { ...draft, nuces } };
  }

  _draft() {
    return this._state.draft ?? draftOf(this._view);
  }

  _edit(change) {
    const draft = this._draft();
    const { nuces, ...rest } = change;
    this._state = {
      ...this._state,
      draft: { ...draft, ...rest, nuces: { ...draft.nuces, ...nuces } },
      status: null,
    };
    this._render();
  }

  async _submit() {
    const values = this._model?.values;
    if (!values || this._state.busy || !this._state.draft) return;
    const r = this._texts.rules;
    this._state = { ...this._state, busy: true, status: { tone: 'busy', text: r.saving } };
    this._render();
    this._reveal();
    try {
      await this._callWS(rulesMessage(values));
      // The fields show what the server has again; its new view follows.
      this._state = { draft: null, busy: false, status: { tone: 'ok', text: r.saved } };
    } catch (error) {
      const reason = errorText(errorCode(error), this._texts);
      this._state = { ...this._state, busy: false, status: { tone: 'error', text: fill(r.notSaved, { reason }) } };
    }
    this._render();
    this._reveal();
  }

  // As on Today: on a phone Save may sit right above the bar with the tabs,
  // and its answer below it, out of sight.
  _reveal() {
    if (this.root.hidden || this._answer.hidden || !this._answer.textContent) return;
    this._answer.scrollIntoView?.({ block: 'nearest' });
  }

  _render() {
    if (!this._texts) return;
    const model = rulesModel(this._view, this._state, this._texts, this._locale);
    this._model = model;
    this._placeholder.show(Boolean(model.loading), this._texts.loading);
    this._empty.show(model.empty ?? null);
    const ready = Boolean(model.worth);
    this._columns.hidden = !ready;
    this._readOnly.hidden = !model.readOnly;
    this._readOnly.textContent = model.readOnly ?? '';
    this._actions.hidden = !model.save;
    this._answer.hidden = !model.save;
    if (!ready) return;

    // textContent, never innerHTML: names are not trusted markup.
    const parent = model.parent;
    this._worthTitle.textContent = model.worth.title;
    model.worth.fields.forEach((spec, index) => {
      this._worthFields[index].el.hidden = !parent;
      if (parent) showField(this._worthFields[index], spec, false);
    });
    // Somebody who may not change the rules reads them as values.
    this._worthShown.hidden = parent;
    if (!parent) this._worthShown.replaceChildren(...model.worth.shown.map((s) => valueRow(s.label, s.value)));

    this._usesTitle.textContent = model.uses.title;
    for (const item of model.uses.items) {
      const { text, state, toggle } = this._switches[item.key];
      text.textContent = item.label;
      state.textContent = item.state;
      toggle.setAttribute('aria-label', item.label);
      toggle.setAttribute('aria-checked', String(item.on));
      setOff(toggle, !parent);
    }

    this._limitTitle.textContent = model.limit.title;
    this._limitField.el.hidden = !parent;
    if (parent) showField(this._limitField, model.limit.field, false);
    this._limitShown.hidden = parent;
    if (!parent) this._limitShown.replaceChildren(valueRow(model.limit.field.label, model.limit.shown));

    this._dailyTitle.textContent = model.daily.title;
    this._dailyHelp.textContent = model.daily.help;
    this._renderChildren(model.daily.children, parent);

    if (model.save) {
      showWords(this._saveWords, model.save.text, model.save.working, model.save.busy);
      setOff(this._save, model.save.disabled);
      this._save.dataset.busy = String(Boolean(model.save.busy));
      showAnswer(this._answer, model.status);
    }
  }

  // A row per child, kept while the child is there, so the focus stays in
  // the field that is being written.
  _renderChildren(children, parent) {
    const ids = children.map((c) => c.id);
    for (const [id, row] of this._childRows) {
      if (!ids.includes(id)) {
        row.el.remove();
        this._childRows.delete(id);
      }
    }
    children.forEach((spec, index) => {
      let row = this._childRows.get(spec.id);
      if (!row) {
        row = this._childRow(spec.id);
        this._childRows.set(spec.id, row);
      }
      const order = [...this._dailyList.children];
      if (order[index] !== row.el) this._dailyList.insertBefore(row.el, order[index] ?? null);
      row.person.style.setProperty('--person', spec.color);
      row.person.textContent = spec.letter;
      row.name.textContent = spec.name;
      row.field.el.hidden = !parent;
      if (parent) {
        showField(row.field, { label: spec.label, value: spec.value, error: spec.error }, false);
        // The name stands beside the field already; the label is for screen readers.
        row.field.input.setAttribute('aria-label', spec.label);
      }
      row.shown.hidden = parent;
      if (!parent) {
        row.shown.replaceChildren(
          spoken('value', spec.value, fill(this._texts.today.fact, { label: spec.label, value: spec.value })),
        );
      }
      row.after.textContent = spec.after;
    });
  }

  // One row per child: letter, name and field; the line of the 30 days below.
  _childRow(id) {
    const el = element('div', 'group');
    el.dataset.child = id;
    const line = element('div', 'child-row');
    const person = element('span', 'person');
    person.setAttribute('aria-hidden', 'true');
    const name = element('h3');
    const field = fieldEl((value) => this._edit({ nuces: { [id]: value } }));
    field.label.hidden = true;
    const shown = element('div', 'shown');
    line.append(person, name, field.el, shown);
    const after = element('p', 'small');
    el.append(line, after);
    return { el, person, name, field, shown, after };
  }
}
