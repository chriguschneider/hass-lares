// Setup, step by step (/lares/setup/start/1 to 4, and .../start/done): four
// questions that lead a new family through the setup (ADR-0008). It is a
// second view of the same settings: every step is stored at once, by the
// commands of the overview and the pages (`lares/setup/parents`,
// `child/add`, `child/save`, `child/remove`, `lares/rules`), and the server
// checks every one of them (ADR-0004). The page only asks and shows.
//
// Nothing is sent before the main button of a step; Back and the marks above
// save nothing. A step may be gone through again: a child is added once, and a
// value that is the same changes nothing. If one command of a step is refused,
// the step stays, says it at its row, and pressing again goes on. User and
// tablet IDs stay in closures: select options carry a position, never an ID.

import {
  answerLine,
  button,
  element,
  personLetter,
  selectControl,
  setBusy,
  setOff,
  settingRow,
  showAnswer,
  showWords,
  stepper,
  switchControl,
  wordsIn,
} from './blocks.js';
import { STEP_COUNT } from './first-time.js';
import { formatMinutes, formatMoney, childColor, errorCode, errorText, letterOf } from './page-today.js';
import { choices, offeredTablets, saveMessage, tabletsMessage } from './setup-child.js';
import { ParentsPage, usersMessage } from './setup-parents.js';
import { MAX_MINUTES, MIN_MINUTES, fieldsOf, nextLimit, nextMoney, rulesMessage, rulesSummary } from './setup-rules.js';
import { symbol } from './symbols.js';
import { fill } from './texts.js';

export { STEP_COUNT } from './first-time.js';

export const DONE = 'done';
// The Nuces a day a child gets when nothing says otherwise (const.py).
export const DEFAULT_NUCES = 6;

export function stepMessage(step) {
  return { type: 'lares/setup/step', step };
}

export function finishMessage() {
  return { type: 'lares/setup/finish' };
}

export function addMessage(name, userId) {
  return { type: 'lares/setup/child/add', name, user_id: userId, waiting: true };
}

export function removeMessage(child) {
  return { type: 'lares/setup/child/remove', child };
}

/** A step of the address ("2", "done") as a number or DONE; null when it is none. */
export function parseStep(value) {
  if (value === DONE) return DONE;
  const n = Number(value);
  return /^[1-4]$/.test(String(value ?? '')) && n >= 1 && n <= STEP_COUNT ? n : null;
}

/** The marks above the steps: done ones lead back, the current one is marked. */
export function marksModel(step, texts) {
  return texts.steps.names.map((name, index) => {
    const n = index + 1;
    const state = step === DONE || n < step ? 'done' : n === step ? 'current' : 'todo';
    return { n, name, state };
  });
}

/** What the end of the steps lists per step, with its value. */
export function doneRows(data, view, texts, locale) {
  const s = texts.steps;
  const children = data?.children ?? [];
  const summary = rulesSummary(view, texts, locale);
  const withTablet = children.filter((child) => child.tablet).map((child) => child.name);
  return [
    { n: 1, name: s.names[0], value: (data?.parents ?? []).join(', ') || s.noneSet },
    { n: 2, name: s.names[1], value: children.map((child) => child.name).join(', ') || s.noneSet },
    { n: 3, name: s.names[2], value: withTablet.join(', ') || s.noDevices },
    { n: 4, name: s.names[3], value: `${summary.nux.small} · ${summary.limit.name}: ${summary.limit.small}` },
  ];
}

export class StepsPage {
  constructor(container, callWS, options = {}) {
    this._callWS = callWS;
    this._navigate = options.navigate;
    this._active = false;
    this._step = null;
    this._busy = false;
    this._users = undefined;
    this._selected = new Map(); // user id -> switched on
    this._rowErrors = new Map(); // user id or child id -> text
    this._tablets = undefined;
    this._chosen = new Map(); // child id -> tablet id or null
    this._rules = null;
    this._finished = null;
    this._requests = 0;

    this.root = element('div', 'view setup-page steps-page');
    this._marks = element('ol', 'steps');
    this._parents = new ParentsPage(this.root, callWS, options);

    this._box = element('section', 'box step');
    this._title = element('h2');
    this._title.tabIndex = -1;
    this._sentence = element('p', 'small');
    this._body = element('div', 'rows');
    this._note = element('p', 'small');
    this._answer = answerLine();
    const actions = element('div', 'actions');
    this._main = button('button main', () => this._press());
    this._words = wordsIn(this._main);
    this._back = button('button plain', () => this._goBack());
    actions.append(this._main, this._back);
    this._actions = actions;
    this._box.append(this._title, this._sentence, this._body, this._note, actions, this._answer);

    // The end: the status field and what is set.
    this._end = element('div', 'end-of-steps');
    this._status = element('div', 'status ok');
    const mark = element('span', 'mark');
    mark.setAttribute('aria-hidden', 'true');
    mark.append(symbol('check'));
    const text = element('div');
    this._statusTitle = element('strong');
    this._statusLine = element('span', 'small');
    text.append(this._statusTitle, this._statusLine);
    this._status.append(mark, text);
    this._setBox = element('section', 'box');
    this._setTitle = element('h2');
    this._setTitle.tabIndex = -1;
    this._setRows = element('div', 'rows');
    this._setBox.append(this._setTitle, this._setRows);
    const toToday = element('div', 'actions');
    this._today = button('button main', () => this._navigate?.({ tab: 'today' }));
    toToday.append(this._today);
    this._end.append(this._status, this._setBox, toToday);

    this._saved = element('p', 'small');
    this._of = element('p', 'small step-of');
    this.root.append(this._marks, this._box, this._end, this._saved, this._of);
    container.append(this.root);
    this.root.hidden = true;
  }

  /** True once the page has been shown: a null view does not close it. */
  get alive() {
    return this._active;
  }

  focusTitle() {
    if (this._step === 1) this._parents.focusTitle();
    else if (this._step === DONE) this._setTitle.focus?.();
    else this._title.focus?.();
  }

  /**
   * ctx: { view, texts, locale, active, step ('1'..'4' or 'done'), data, base,
   * admin, reload }. `data` is what `lares/setup` sent (undefined while it is
   * loading); `reload()` loads it again and resolves when it is there.
   */
  update(ctx) {
    const before = this._step;
    const was = this._active;
    this._ctx = ctx;
    this._active = Boolean(ctx.active);
    const step = parseStep(ctx.step) ?? 1;
    this._step = ctx.active ? step : null;
    // Gone: the next visit begins again with what the server has.
    if (!ctx.active) {
      this.root.hidden = true;
      this._users = undefined;
      this._tablets = undefined;
      this._selected = new Map();
      this._chosen = new Map();
      this._rowErrors = new Map();
      this._rules = null;
      this._requests += 1;
      this._parents.update({ ...ctx, active: false, steps: true });
      return;
    }
    this.root.hidden = false;
    if (!was || before !== step) this._enter(step);
    this._render();
    if (was && before !== step) this.focusTitle();
  }

  _enter(step) {
    this._rowErrors = new Map();
    this._answerStatus = null;
    if (step === 2 && this._users === undefined) this._loadUsers();
    if (step === 3 && this._tablets === undefined) this._loadTablets();
    if (step !== 2) this._users = undefined;
    if (step !== 3) this._tablets = undefined;
    if (step === 4) this._rules = null;
  }

  _go(step) {
    this._navigate?.({ path: `${this._ctx.base}/start/${step}` });
  }

  _goBack() {
    if (this._busy || typeof this._step !== 'number' || this._step < 2) return;
    this._go(this._step - 1);
  }

  async _loadUsers() {
    const request = ++this._requests;
    let users;
    try {
      users = (await this._callWS(usersMessage()))?.users ?? [];
    } catch {
      users = [];
    }
    if (request !== this._requests || this._step !== 2) return;
    this._users = users;
    const seen = this._selected;
    this._selected = new Map(users.map((user) => [user.id, seen.has(user.id) ? seen.get(user.id) : user.role === 'child']));
    this._render();
  }

  async _loadTablets() {
    const request = ++this._requests;
    let tablets;
    try {
      tablets = (await this._callWS(tabletsMessage()))?.tablets ?? [];
    } catch {
      tablets = [];
    }
    if (request !== this._requests || this._step !== 3) return;
    this._tablets = tablets;
    this._render();
  }

  // -- the main button -------------------------------------------------------

  async _press() {
    if (this._busy) return;
    const step = this._step;
    this._busy = true;
    this._answerStatus = null;
    this._render();
    let next = null;
    try {
      if (step === 2) next = await this._useChildren();
      else if (step === 3) next = await this._useDevices();
      else if (step === 4) next = await this._finish();
    } finally {
      this._busy = false;
    }
    this._render();
    if (next !== null && this._step === step) this._go(next);
  }

  _refused(key, error) {
    this._rowErrors.set(key, errorText(errorCode(error) ?? 'other', this._ctx.texts));
    return null;
  }

  // Step 2: a waiting child per user switched on, and one less for a waiting
  // child that was switched off again. One at a time; the first refusal stops.
  async _useChildren() {
    this._rowErrors = new Map();
    const { data } = this._ctx;
    const waiting = new Set((data?.children ?? []).filter((child) => child.waiting).map((child) => child.id));
    for (const user of this._users ?? []) {
      const on = this._selected.get(user.id) === true;
      const has = user.role === 'child';
      try {
        if (on && !has) await this._callWS(addMessage(user.name, user.id));
        else if (!on && has && waiting.has(user.child)) await this._callWS(removeMessage(user.child));
      } catch (error) {
        await this._refresh();
        return this._refused(user.id, error);
      }
    }
    try {
      await this._callWS(stepMessage(3));
    } catch (error) {
      await this._refresh();
      return this._refused('step', error);
    }
    await this._ctx.reload?.();
    return 3;
  }

  async _refresh() {
    await this._ctx.reload?.();
    if (this._step === 2) this._users = undefined;
    if (this._step === 2) await this._loadUsers();
  }

  // Step 3: what changed, per child; the tablet of a child that has one stays.
  async _useDevices() {
    this._rowErrors = new Map();
    for (const child of this._ctx.data?.children ?? []) {
      if (!this._chosen.has(child.id)) continue;
      const wanted = this._chosen.get(child.id);
      if (wanted === (child.tablet ?? null)) continue;
      try {
        await this._callWS(saveMessage(child.id, { tablet: wanted }));
      } catch (error) {
        await this._ctx.reload?.();
        return this._refused(child.id, error);
      }
    }
    try {
      await this._callWS(stepMessage(4));
    } catch (error) {
      return this._refused('step', error);
    }
    await this._ctx.reload?.();
    return 4;
  }

  // Step 4: the rules, the Nuces a day of the waiting children, then the end.
  async _finish() {
    this._rowErrors = new Map();
    const rules = this._rules;
    const waiting = (this._ctx.data?.children ?? []).filter((child) => child.waiting);
    try {
      // One command with the three values: the server checks them together.
      await this._callWS({
        ...rulesMessage('minutes', rules.minutes),
        money: rules.money,
        tablet_limit: rules.tablet_limit,
      });
      for (const child of waiting) await this._callWS(saveMessage(child.id, { nuces_per_day: rules.nuces }));
      const result = await this._callWS(finishMessage());
      const started = result?.children?.length ?? 0;
      this._finished = { started, nuces: rules.nuces };
    } catch (error) {
      await this._ctx.reload?.();
      return this._refused('rules', error);
    }
    await this._ctx.reload?.();
    return DONE;
  }

  // -- the DOM ---------------------------------------------------------------

  _render() {
    const ctx = this._ctx;
    if (!ctx?.texts || !ctx.active) return;
    const s = ctx.texts.steps;
    const step = this._step;
    this._renderMarks(ctx, step);

    const one = step === 1;
    this._parents.update({
      view: ctx.view,
      texts: ctx.texts,
      locale: ctx.locale,
      active: one,
      admin: ctx.admin,
      base: ctx.base,
      steps: true,
      sentence: s.parentsSentence,
      onUsed: () => this._parentsUsed(),
    });
    const ready = ctx.data !== undefined;
    const end = step === DONE;
    this._box.hidden = one || end || !ready;
    this._end.hidden = !end || !ready;
    this._saved.hidden = !one;
    this._saved.textContent = one ? s.savedAtOnce : '';
    this._of.hidden = end;
    this._of.textContent = typeof step === 'number' ? fill(s.stepOf, { n: step, total: STEP_COUNT }) : '';
    if (!ready || one) return;
    if (end) {
      this._renderEnd(ctx);
      return;
    }
    const render = { 2: () => this._renderChildren(ctx), 3: () => this._renderDevices(ctx), 4: () => this._renderRules(ctx) }[step];
    render();
    this._back.textContent = s.back;
    this._back.hidden = false;
    setOff(this._back, this._busy);
    showAnswer(this._answer, this._answerStatus ?? null);
  }

  async _parentsUsed() {
    try {
      await this._callWS(stepMessage(2));
    } catch {
      // Not a parent any more (the chosen did not include this user): the page
      // shows what it shows to anybody without access.
    }
    this._go(2);
  }

  _renderMarks(ctx, step) {
    const items = marksModel(step, ctx.texts).map((mark) => {
      const li = element('li');
      const number = element('i');
      const name = element('b');
      name.textContent = mark.name;
      if (mark.state === 'done') {
        li.className = 'done';
        const lead = button('', () => {
          if (!this._busy) this._go(mark.n);
        });
        number.setAttribute('aria-hidden', 'true');
        number.append(symbol('check'));
        lead.append(number, name);
        li.append(lead);
      } else {
        const inner = element('span');
        number.setAttribute('aria-hidden', 'true');
        number.textContent = String(mark.n);
        inner.append(number, name);
        li.append(inner);
        if (mark.state === 'current') li.setAttribute('aria-current', 'step');
      }
      return li;
    });
    // Built anew only when they change, so the focus on a mark stays.
    const key = JSON.stringify([step, ctx.texts.steps.names]);
    if (key !== this._marksKey) {
      this._marksKey = key;
      this._marks.replaceChildren(...items);
    }
    this._marks.setAttribute('aria-label', ctx.texts.steps.stepsLabel);
  }

  _button(text, working) {
    showWords(this._words, text, working, this._busy);
    setBusy(this._main, this._busy);
    setOff(this._main, this._busy || this._mainOff === true);
  }

  // -- step 2 ----------------------------------------------------------------

  _renderChildren(ctx) {
    const s = ctx.texts.steps;
    this._title.textContent = s.childrenTitle;
    this._sentence.textContent = s.childrenSentence;
    const users = (this._users ?? []).filter((user) => user.role !== 'parent');
    const waiting = new Set((ctx.data.children ?? []).filter((child) => child.waiting).map((child) => child.id));
    const state = (user) => (user.role === 'child' ? (waiting.has(user.child) ? 'waiting' : 'active') : null);
    const shown = this._users !== undefined;
    this._note.hidden = !(shown && !users.length);
    this._note.textContent = s.noUsers;
    const key = JSON.stringify([users.map((u) => [u.id, u.name, state(u)]), [...this._rowErrors], ctx.texts.steps.isChild]);
    if (key !== this._bodyKey) {
      this._bodyKey = key;
      this._switches = new Map();
      this._body.replaceChildren(
        ...users.map((user) => {
          const kind = state(user);
          const control = switchControl({
            label: fill(s.childSwitch, { name: user.name }),
            checked: this._selected.get(user.id) === true,
            onChange: (next) => this._switch(user, kind, control, next),
          });
          this._switches.set(user.id, control);
          const small = this._rowErrors.get(user.id) ?? (kind === 'active' ? s.isChild : kind === 'waiting' ? s.isWaiting : '');
          const row = settingRow({ lead: personLetter(letterOf(user.name), childColor(0)), name: user.name, small, control: control.el });
          if (this._rowErrors.has(user.id)) row.el.className = 'row setting problem';
          return row.el;
        }),
      );
    }
    for (const user of users) this._switches.get(user.id)?.set(this._selected.get(user.id) === true);
    const count = users.filter((user) => this._selected.get(user.id) === true).length;
    this._mainOff = count === 0 || !shown;
    this._button(count === 1 ? s.childrenUseOne : fill(s.childrenUse, { n: count }), s.working);
    const stepError = this._rowErrors.get('step');
    this._answerStatus = stepError ? { text: stepError, tone: 'error' } : null;
  }

  _switch(user, kind, control, next) {
    if (this._busy) {
      control.set(!next);
      return;
    }
    // An active child is removed on its own page, not here.
    if (kind === 'active' && !next) {
      control.set(true);
      return;
    }
    this._selected.set(user.id, next);
    this._rowErrors.delete(user.id);
    this._bodyKey = null;
    this._render();
  }

  // -- step 3 ----------------------------------------------------------------

  _renderDevices(ctx) {
    const s = ctx.texts.steps;
    const t = ctx.texts.setup;
    this._title.textContent = s.devicesTitle;
    this._sentence.textContent = s.devicesSentence;
    const children = ctx.data.children ?? [];
    for (const child of children) if (!this._chosen.has(child.id)) this._chosen.set(child.id, child.tablet ?? null);
    const available = ctx.data.connection?.available === true;
    const tablets = this._tablets ?? [];
    const loaded = this._tablets !== undefined;
    const anyStored = children.some((child) => child.tablet);
    let note = '';
    if (!children.length) note = s.noChildrenYet;
    else if (!available) note = s.noFamilyLink;
    else if (loaded && !tablets.length && !anyStored) note = s.noTablets;
    this._note.hidden = !note;
    this._note.textContent = note;
    const list = available && (tablets.length > 0 || anyStored) ? children : [];

    // A tablet another child has chosen here is not offered twice.
    const takenBy = (childId) =>
      new Set([...this._chosen].filter(([id, tablet]) => id !== childId && tablet).map(([, tablet]) => tablet));
    const picks = list.map((child) => {
      const taken = takenBy(child.id);
      const offered = offeredTablets(tablets, child.id).filter((tablet) => !taken.has(tablet.id));
      return { child, ...choices(offered, this._chosen.get(child.id), t.noTablet, t.notFound, loaded) };
    });
    const key = JSON.stringify([picks.map((p) => [p.child.id, p.child.name, p.options]), [...this._rowErrors]]);
    if (key !== this._bodyKey) {
      this._bodyKey = key;
      this._selects = new Map();
      this._ids = new Map();
      this._body.replaceChildren(
        ...picks.map((pick) => {
          const select = selectControl({
            label: fill(s.tabletOf, { name: pick.child.name }),
            options: pick.options,
            value: pick.selected,
            onChange: (value) => {
              this._chosen.set(pick.child.id, this._ids.get(pick.child.id)[Number(value) || 0] ?? null);
              this._rowErrors.delete(pick.child.id);
              this._render();
            },
          });
          this._selects.set(pick.child.id, select);
          const error = this._rowErrors.get(pick.child.id);
          const row = settingRow({
            lead: personLetter(letterOf(pick.child.name), childColor(pick.child.color ?? 0)),
            name: pick.child.name,
            small: error ?? '',
            control: select.el,
          });
          if (error) row.el.className = 'row setting problem';
          return row.el;
        }),
      );
    }
    for (const pick of picks) {
      this._ids.set(pick.child.id, pick.ids);
      this._selects.get(pick.child.id)?.set(pick.selected);
    }
    this._mainOff = false;
    this._button(s.next, s.working);
    const stepError = this._rowErrors.get('step');
    this._answerStatus = stepError ? { text: stepError, tone: 'error' } : null;
  }

  // -- step 4 ----------------------------------------------------------------

  _renderRules(ctx) {
    const s = ctx.texts.steps;
    const t = ctx.texts.setup;
    this._title.textContent = s.rulesTitle;
    this._sentence.textContent = s.rulesSentence;
    const waiting = (ctx.data.children ?? []).filter((child) => child.waiting);
    if (!this._rules) {
      const fields = fieldsOf(ctx.view);
      this._rules = {
        minutes: fields.minutes ?? MIN_MINUTES,
        money: fields.money ?? 0.05,
        tablet_limit: fields.tablet_limit ?? null,
        nuces: waiting[0]?.nuces_per_day ?? DEFAULT_NUCES,
      };
      this._rulesBuilt = false;
    }
    const rules = this._rules;
    if (!this._rulesBuilt) {
      this._rulesBuilt = true;
      this._steppers = {};
      const row = (name, control) => settingRow({ name, control: control.el });
      const label = (stepperOf, name) => {
        stepperOf.minus.setAttribute('aria-label', fill(t.stepLess, { what: name }));
        stepperOf.plus.setAttribute('aria-label', fill(t.stepMore, { what: name }));
      };
      this._steppers.minutes = stepper({
        value: rules.minutes,
        min: MIN_MINUTES,
        max: MAX_MINUTES,
        format: (v) => formatMinutes(v, this._ctx.texts),
        onChange: (v) => (this._rules.minutes = v),
      });
      this._steppers.money = stepper({
        value: rules.money,
        next: nextMoney,
        format: (v) => formatMoney(v, this._ctx.view?.nux?.currency, this._ctx.locale),
        onChange: (v) => (this._rules.money = v),
      });
      this._steppers.nuces = stepper({
        value: rules.nuces,
        min: 0,
        onChange: (v) => (this._rules.nuces = v),
      });
      this._steppers.limit = stepper({
        value: rules.tablet_limit,
        next: nextLimit,
        format: (v) => (v === null ? this._ctx.texts.setup.noLimit : formatMinutes(v, this._ctx.texts)),
        onChange: (v) => (this._rules.tablet_limit = v),
      });
      this._rowsOf = {
        minutes: row(t.worthTablet, this._steppers.minutes),
        money: row(t.worthCash, this._steppers.money),
        nuces: row(t.nucesDay, this._steppers.nuces),
        limit: row(t.atMostDay, this._steppers.limit),
      };
      label(this._steppers.minutes, t.worthTablet);
      label(this._steppers.money, t.worthCash);
      label(this._steppers.nuces, t.nucesDay);
      label(this._steppers.limit, t.atMostDay);
    }
    // The Nuces a day only while children wait, and for all of them.
    const rows = [this._rowsOf.minutes, this._rowsOf.money, ...(waiting.length ? [this._rowsOf.nuces] : []), this._rowsOf.limit];
    this._body.replaceChildren(...rows.map((r) => r.el));
    this._note.hidden = true;
    const error = this._rowErrors.get('rules');
    this._answerStatus = error ? { text: error, tone: 'error' } : null;
    this._mainOff = false;
    this._button(s.finish, s.working);
  }

  // -- the end ---------------------------------------------------------------

  _renderEnd(ctx) {
    const s = ctx.texts.steps;
    this._statusTitle.textContent = s.doneTitle;
    const finished = this._finished;
    const n = finished?.nuces ?? 0;
    const line = finished && finished.started > 0 && n > 0 ? fill(s.firstNuces, { n }) : '';
    this._statusLine.textContent = line;
    this._statusLine.hidden = !line;
    this._setTitle.textContent = s.setTitle;
    this._setRows.replaceChildren(
      ...doneRows(ctx.data, ctx.view, ctx.texts, ctx.locale).map((item) => {
        const change = button('button plain', () => this._go(item.n));
        change.textContent = s.change;
        change.setAttribute('aria-label', fill(s.changeLabel, { what: item.name }));
        return settingRow({ name: item.name, small: item.value, control: change }).el;
      }),
    );
    this._today.textContent = s.goToday;
  }
}
