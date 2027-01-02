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
// tablet IDs stay in closures: a switch knows its ID only in its handler.

import {
  wayBack,
  answerLine,
  button,
  element,
  focusedIn,
  personLetter,
  roundSymbol,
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
import { formatMinutes, formatMoney, childColor, errorCode, errorText, letterOf, nucesText } from './page-today.js';
import { deviceRows, devicesCount, offeredTablets, sameList, saveMessage, switched, tabletsMessage, tabletsOf } from './setup-child.js';
import { ParentsPage, USERS_PATH, parentColor, usersMessage } from './setup-parents.js';
import { MAX_MINUTES, MIN_MINUTES, fieldsOf, nextLimit, nextMoney, rulesMessage, rulesSummary } from './setup-rules.js';
import { behind, showQuip } from './quips.js';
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
  const counted = devicesCount(
    children.reduce((sum, child) => sum + tabletsOf(child).length, 0),
    texts,
  );
  return [
    { n: 1, name: s.names[0], value: (data?.parents ?? []).join(', ') || s.noneSet, symbol: null },
    { n: 2, name: s.names[1], value: children.map((child) => child.name).join(', ') || s.noneSet, symbol: 'account-group' },
    { n: 3, name: s.names[2], value: counted, symbol: 'tablet' },
    { n: 4, name: s.names[3], value: `${summary.nux.small} · ${summary.limit.name}: ${summary.limit.small}`, symbol: 'hazelnut' },
  ];
}

/**
 * The marks above the steps. `onLead(mark)` returns what a done mark does when
 * pressed, or null when it leads nowhere.
 */
function marksItems(marks, onLead) {
  return marks.map((mark) => {
    const li = element('li');
    const number = element('i');
    const name = element('b');
    name.textContent = mark.name;
    number.setAttribute('aria-hidden', 'true');
    const lead = mark.state === 'done' ? onLead(mark) : null;
    if (mark.state === 'done') {
      li.className = 'done';
      number.append(symbol('check'));
    } else {
      number.textContent = String(mark.n);
      if (mark.state === 'current') li.setAttribute('aria-current', 'step');
    }
    const inner = lead ? button('', lead) : element('span');
    inner.append(number, name);
    li.append(inner);
    return li;
  });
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
    this._chosen = new Map(); // child id -> tablet ids, the main one first
    this._shownRows = new Set(); // "child\ndevice" rows shown in this visit of step 3
    this._rules = null;
    this._finished = null;
    this._requests = 0;

    this.root = element('div', 'view setup-page guide');
    // Marks first, then the note and the box of the parents (step 1).
    this._marks = element('ol', 'steps');
    this.root.append(this._marks);
    this._parents = new ParentsPage(this.root, callWS, options);
    this._saved = element('p', 'small');
    this._parents.putNote(this._saved);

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
    // Step 2 only: a way on for children without a user of their own. Back
    // from the page of adding, the stored step 2 shows again.
    this._withoutUser = button('button plain', () => this._navigate?.({ path: `${this._ctx.base}/add` }));
    this._withoutUserRow = element('div', 'actions fit');
    this._withoutUserRow.append(this._withoutUser);
    this._box.append(this._title, this._sentence, this._body, this._note, actions, this._withoutUserRow, this._answer);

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
    this._setQuip = element('span', 'quip');
    const toToday = element('div', 'actions');
    this._today = button('button main', () => this._navigate?.({ tab: 'today' }));
    toToday.append(this._today);
    this._setBox.append(this._setTitle, this._setRows, toToday);
    this._end.append(this._status, this._setBox);

    // Stands at the end of the row of the choice Overview / Step by step; the
    // page of Setup puts it there.
    this._of = element('span', 'small step-of');
    this.root.append(this._box, this._end);
    container.append(this.root);
    this.root.hidden = true;
  }

  /** True once the page has been shown: a null view does not close it. */
  get alive() {
    return this._active;
  }

  /** The line "Step n of m", for the row of the choice above the page. */
  get stepOf() {
    return this._of;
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
      this._of.hidden = true;
      this._users = undefined;
      this._tablets = undefined;
      this._selected = new Map();
      this._chosen = new Map();
      this._shownRows = new Set();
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
    if (step === 3) this._shownRows = new Set();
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

  // Step 3: only the children whose list changed; the others stay as they are.
  async _useDevices() {
    this._rowErrors = new Map();
    for (const child of this._ctx.data?.children ?? []) {
      if (!this._chosen.has(child.id)) continue;
      const wanted = this._chosen.get(child.id);
      if (sameList(wanted, tabletsOf(child))) continue;
      try {
        await this._callWS(saveMessage(child.id, { tablets: wanted }));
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
    this._withoutUserRow.hidden = step !== 2;
    this._withoutUser.textContent = s.childWithoutUser;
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
    const items = marksItems(marksModel(step, ctx.texts), (mark) => () => {
      if (!this._busy) this._go(mark.n);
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
    this._sentence.hidden = false;
    const users = (this._users ?? []).filter((user) => user.role !== 'parent');
    const waiting = new Set((ctx.data.children ?? []).filter((child) => child.waiting).map((child) => child.id));
    const state = (user) => (user.role === 'child' ? (waiting.has(user.child) ? 'waiting' : 'active') : null);
    const shown = this._users !== undefined;
    this._note.hidden = !(shown && !users.length);
    this._note.textContent = s.noUsers;
    const key = JSON.stringify([users.map((u) => [u.id, u.name, state(u)]), [...this._rowErrors], ctx.texts.steps.isChild]);
    if (key !== this._bodyKey) {
      this._bodyKey = key;
      // Built anew only when the rows differ; the focus goes to the same user.
      const focused = focusedIn(this.root);
      const focusedUser = [...(this._switches ?? [])].find(([, control]) => control.el === focused)?.[0];
      this._switches = new Map();
      this._body.replaceChildren(
        ...users.map((user, position) => {
          const kind = state(user);
          const control = switchControl({
            label: fill(s.childSwitch, { name: user.name }),
            checked: this._selected.get(user.id) === true,
            onChange: (next) => this._switch(user, kind, control, next),
          });
          this._switches.set(user.id, control);
          const small = this._rowErrors.get(user.id) ?? (kind === 'active' ? s.isChild : kind === 'waiting' ? s.isWaiting : '');
          const row = settingRow({ lead: personLetter(letterOf(user.name), childColor(position)), name: user.name, small, control: control.el });
          if (this._rowErrors.has(user.id)) row.el.className = 'row setting problem';
          return row.el;
        }),
      );
      if (focusedUser !== undefined) this._switches.get(focusedUser)?.el.focus?.();
    }
    for (const user of users) this._switches.get(user.id)?.set(this._selected.get(user.id) === true);
    const count = users.filter((user) => this._selected.get(user.id) === true).length;
    // With none switched on the step can still be gone through: the family has
    // a child already, nobody is offered, or a waiting child is to be removed.
    // Only a family without a child, with users to choose from, must choose one.
    const removing = (this._users ?? []).some(
      (user) => user.role === 'child' && waiting.has(user.child) && this._selected.get(user.id) !== true,
    );
    const goOn = count === 0 && ((ctx.data.children ?? []).length > 0 || !users.length || removing);
    this._mainOff = !shown || (count === 0 && !goOn);
    this._button(goOn ? s.next : count === 1 ? s.childrenUseOne : fill(s.childrenUse, { n: count }), s.working);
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
    this._render();
  }

  // -- step 3 ----------------------------------------------------------------

  _renderDevices(ctx) {
    const s = ctx.texts.steps;
    const t = ctx.texts.setup;
    this._title.textContent = s.devicesTitle;
    const children = ctx.data.children ?? [];
    for (const child of children) if (!this._chosen.has(child.id)) this._chosen.set(child.id, tabletsOf(child));
    const available = ctx.data.connection?.available === true;
    // "Read from Family Link" would contradict the note that there is none.
    this._sentence.textContent = available ? s.devicesSentence : '';
    this._sentence.hidden = !available;
    const tablets = this._tablets ?? [];
    const loaded = this._tablets !== undefined;
    const anyStored = children.some((child) => tabletsOf(child).length > 0);
    let note = '';
    if (!children.length) note = s.noChildrenYet;
    else if (!available) note = s.noFamilyLink;
    else if (loaded && !tablets.length && !anyStored) note = s.noTablets;
    this._note.hidden = !note;
    this._note.textContent = note;
    const list = available && (tablets.length > 0 || anyStored) ? children : [];

    // Who has a device switched on here.
    const ownerOf = (deviceId, except) => children.find((other) => other.id !== except && (this._chosen.get(other.id) ?? []).includes(deviceId));
    const groups = list.map((child) => {
      const offered = offeredTablets(tablets, child.id);
      // A lost device stays a row while it is stored, so it can be switched on again.
      const all = deviceRows(offered, [...tabletsOf(child), ...this._chosen.get(child.id)], t.notFound, loaded);
      // A device somebody else has is not offered, unless its row was shown
      // here already in this visit: then it stays, off and disabled, so the
      // list does not jump under the finger.
      const rows = [];
      for (const row of all) {
        const key = `${child.id}\n${row.id}`;
        if (ownerOf(row.id, child.id) && !this._shownRows.has(key)) continue;
        this._shownRows.add(key);
        rows.push(row);
      }
      return { child, rows };
    });
    const key = JSON.stringify([groups.map((g) => [g.child.id, g.child.name, g.child.color, g.rows]), [...this._rowErrors], t.deviceFor, t.deviceWith, t.noDevice]);
    if (key !== this._bodyKey) {
      this._bodyKey = key;
      // Built anew only when the rows differ; the focus goes to the same switch.
      const focused = focusedIn(this.root);
      const before = [...(this._deviceSwitches ?? [])].find(([, entry]) => entry.control.el === focused)?.[1];
      this._deviceSwitches = new Map();
      const rows = [];
      for (const { child, rows: devices } of groups) {
        const error = this._rowErrors.get(child.id);
        const head = settingRow({
          lead: personLetter(letterOf(child.name), childColor(child.color ?? 0)),
          name: child.name,
          small: error ?? '',
        });
        if (error) head.el.className = 'row setting problem';
        rows.push(head.el);
        if (!devices.length) {
          const none = element('p', 'small device-none');
          none.textContent = t.noDevice;
          rows.push(none);
        }
        for (const device of devices) {
          const control = switchControl({
            label: fill(t.deviceFor, { device: device.name, name: child.name }),
            checked: false,
            onChange: (on) => this._switchDevice(child.id, device.id, control, on),
          });
          const line = settingRow({ lead: roundSymbol('tablet'), name: device.name, small: '', control: control.el });
          line.el.className = 'row setting device';
          this._deviceSwitches.set(`${child.id}\n${device.id}`, { child: child.id, device: device.id, control, line, name: device.name });
          rows.push(line.el);
        }
      }
      this._body.replaceChildren(...rows);
      if (before) this._deviceSwitches.get(`${before.child}\n${before.device}`)?.control.el.focus?.();
    }
    for (const entry of this._deviceSwitches.values()) {
      const chosen = this._chosen.get(entry.child) ?? [];
      const on = chosen.includes(entry.device);
      const owner = on ? undefined : ownerOf(entry.device, entry.child);
      entry.control.set(on);
      setOff(entry.control.el, Boolean(owner));
      entry.line.update(entry.name, owner ? fill(t.deviceWith, { name: owner.name }) : chosen.length > 1 && chosen[0] === entry.device ? t.mainDevice : '');
    }
    this._mainOff = false;
    this._button(s.next, s.working);
    const stepError = this._rowErrors.get('step');
    this._answerStatus = stepError ? { text: stepError, tone: 'error' } : null;
  }

  _switchDevice(childId, deviceId, control, on) {
    // Busy, or the device is with another child: the switch goes back.
    const owner = on && (this._ctx.data.children ?? []).some((other) => other.id !== childId && (this._chosen.get(other.id) ?? []).includes(deviceId));
    if (this._busy || owner) {
      control.set(!on);
      return;
    }
    this._chosen.set(childId, switched(this._chosen.get(childId) ?? [], deviceId, on));
    this._rowErrors.delete(childId);
    this._render();
  }

  // -- step 4 ----------------------------------------------------------------

  _renderRules(ctx) {
    const s = ctx.texts.steps;
    const t = ctx.texts.setup;
    this._title.textContent = s.rulesTitle;
    this._sentence.textContent = s.rulesSentence;
    this._sentence.hidden = false;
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
      const row = (name, control, lead) => settingRow({ lead: roundSymbol(lead), name, control: control.el });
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
        minutes: row(t.worthTablet, this._steppers.minutes, 'tablet'),
        money: row(t.worthCash, this._steppers.money, 'cash'),
        nuces: row(t.nucesDay, this._steppers.nuces, 'hazelnut'),
        limit: row(t.atMostDay, this._steppers.limit, 'timer-sand'),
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

  // Parents: their letters; the others: the symbol of their page.
  _doneLead(item, data) {
    if (item.symbol) return roundSymbol(item.symbol);
    const pairs = element('div', 'pairs');
    pairs.append(...(data?.parents ?? []).map((name, index) => personLetter(letterOf(name), parentColor(index))));
    return pairs;
  }

  _renderEnd(ctx) {
    const s = ctx.texts.steps;
    this._statusTitle.textContent = s.doneTitle;
    const finished = this._finished;
    const n = finished?.nuces ?? 0;
    const line = finished && finished.started > 0 && n > 0 ? fill(s.firstNuces, { n }) : '';
    this._statusLine.textContent = line;
    this._statusLine.hidden = !line;
    showQuip(this._setQuip, 'setDone', ctx.locale, ctx.view?.plain);
    behind(this._setTitle, s.setTitle, this._setQuip);
    this._setRows.replaceChildren(
      ...doneRows(ctx.data, ctx.view, ctx.texts, ctx.locale).map((item) => {
        const change = button('button', () => this._go(item.n));
        change.textContent = s.change;
        change.setAttribute('aria-label', fill(s.changeLabel, { what: item.name }));
        return settingRow({ lead: this._doneLead(item, ctx.data), name: item.name, small: item.value, control: change }).el;
      }),
    );
    this._today.textContent = s.goToday;
  }
}

// -- adding a child, in three steps (#92) ------------------------------------------

export const ADD_STEPS = 3;
// The radio of "Without a user of their own"; no user of Home Assistant has this ID.
const WITHOUT = '';

/** A step of the address of a child being added: 2, 3 or DONE. */
export function parseAddStep(value) {
  if (value === DONE) return DONE;
  return value === '2' || value === '3' ? Number(value) : null;
}

/** The marks of the three steps. */
export function addMarksModel(step, texts) {
  return texts.steps.addNames.map((name, index) => {
    const n = index + 1;
    const state = step === DONE || n < step ? 'done' : n === step ? 'current' : 'todo';
    return { n, name, state };
  });
}

export class AddChildPage {
  constructor(container, callWS, options = {}) {
    this._callWS = callWS;
    this._navigate = options.navigate;
    this._active = false;
    this._key = null;
    this._step = null;
    this._busy = false;
    this._requests = 0;
    this._tabletRequests = 0;
    this._users = undefined;
    this._tablets = undefined;
    this._pick = null; // a user id, WITHOUT, or null: nobody is chosen from the start
    this._name = '';
    this._picked = undefined; // tablet ids once one was switched
    this._nuces = null;
    this._for = undefined;
    this._doneFor = null;
    this._leaving = null;
    this._answerStatus = null;

    this.root = element('div', 'view setup-page guide add');
    this._way = wayBack({ label: '', title: '', onBack: () => this._navigate?.({ path: this._ctx.base }) });
    this._marks = element('ol', 'steps');

    this._box = element('section', 'box step');
    this._title = element('h2');
    this._title.tabIndex = -1;
    this._sentence = element('p', 'small');
    this._choice = element('div', 'picks');
    this._choice.setAttribute('role', 'radiogroup');
    this._choice.addEventListener('keydown', (event) => this._keys(event));
    this._field = element('label', 'field');
    this._fieldLabel = element('span');
    this._input = element('input');
    this._input.type = 'text';
    this._input.id = 'add-child-name';
    this._input.addEventListener('input', () => {
      this._name = this._input.value;
      this._answerStatus = null;
      this._render();
    });
    this._input.addEventListener('keydown', (event) => {
      if (event.key === 'Enter') this._press();
    });
    this._field.append(this._fieldLabel, this._input);
    this._body = element('div', 'rows');
    this._note = element('p', 'small');
    this._main = button('button main', () => this._press());
    this._words = wordsIn(this._main);
    this._back = button('button plain', () => this._go(2));
    this._remove = button('button plain', () => this._removeChild());
    const actions = element('div', 'actions');
    actions.append(this._main, this._back, this._remove);
    this._answer = answerLine();
    this._box.append(this._title, this._sentence, this._choice, this._field, this._body, this._note, actions, this._answer);
    this._more = element('div', 'actions fit');
    this._addUser = button('button plain', () => this._navigate?.({ text: this._addUser.textContent, path: USERS_PATH }));
    this._more.append(this._addUser);

    // The end.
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
    this._setQuip = element('span', 'quip');
    const toToday = element('div', 'actions');
    this._today = button('button main', () => this._navigate?.({ tab: 'today' }));
    toToday.append(this._today);
    this._setBox.append(this._setTitle, this._setRows, toToday);
    this._end.append(this._status, this._setBox);

    // "Step n of m" is the fact at the end of the row with the way back.
    this._of = this._way.end;
    this._stepper = stepper({ value: 0, min: 0, onChange: (value) => (this._nuces = value) });
    this._stepperRow = settingRow({ name: '', control: this._stepper.el });

    this.root.append(this._way.el, this._marks, this._box, this._more, this._end);
    container.append(this.root);
    this.root.hidden = true;
  }

  /** True once the page has been shown: a null view does not close it. */
  get alive() {
    return this._active;
  }

  focusTitle() {
    if (this._step === DONE) this._setTitle.focus?.();
    else this._title.focus?.();
  }

  /**
   * ctx: { view, texts, locale, active, id (none at step 1), step ('2', '3',
   * 'done'), data, base, admin, reload }.
   */
  update(ctx) {
    const was = this._active;
    const before = this._key;
    this._ctx = ctx;
    this._active = Boolean(ctx.active);
    if (!ctx.active) {
      this.root.hidden = true;
      this._key = null;
      this._step = null;
      this._for = undefined;
      this._requests += 1;
      this._tabletRequests += 1;
      return;
    }
    const step = ctx.id === undefined ? 1 : (parseAddStep(ctx.step) ?? 2);
    const key = `${ctx.id ?? ''}/${step}`;
    this._step = step;
    this._key = key;
    this.root.hidden = false;
    if (!was || key !== before) this._enter(step, ctx.id);
    this._leave(ctx, step, key);
    this._render();
    if (was && key !== before) this.focusTitle();
  }

  _enter(step, id) {
    this._leaving = null;
    this._answerStatus = null;
    // Back from the end leads to the page of the child, not to step 3 again.
    if (step !== DONE) this._doneFor = null;
    if (this._for !== id) {
      // Another child, or the first visit: nothing of the last one stays.
      this._for = id;
      this._picked = undefined;
      this._nuces = null;
      this._stepperBuilt = false;
      this._doneFor = null;
    }
    if (step === 1) {
      this._users = undefined;
      this._pick = null;
      this._name = '';
      this._loadUsers();
    }
    this._tablets = undefined;
    // Step 3 fills the same rows; step 2 builds its switches again.
    this._devicesKey = null;
    if (step === 2 || step === DONE) this._loadTablets();
    if (step === DONE) this._loadUsers();
  }

  // An address of a child that is not waiting any more leads to its page, of
  // one that is gone to the overview; a finished one stays at the end.
  _leave(ctx, step, key) {
    if (step === 1 || ctx.data === undefined || this._leaving === key) return;
    const child = ctx.data.children?.find((item) => item.id === ctx.id);
    let path = null;
    if (!child) path = ctx.base;
    else if (step === DONE && child.waiting) path = `${ctx.base}/add/${ctx.id}/2`;
    else if (step !== DONE && !child.waiting && this._doneFor !== ctx.id) path = `${ctx.base}/child/${ctx.id}`;
    if (path === null) return;
    this._leaving = key;
    this._navigate?.({ path, replace: true });
  }

  _child() {
    return this._ctx?.data?.children?.find((item) => item.id === this._ctx.id) ?? null;
  }

  _go(step) {
    const { base, id } = this._ctx;
    this._navigate?.({ path: `${base}/add/${id}/${step}` });
  }

  async _loadUsers() {
    const request = ++this._requests;
    let users;
    try {
      users = (await this._callWS(usersMessage()))?.users ?? [];
    } catch {
      users = [];
    }
    if (request !== this._requests || !this._active) return;
    this._users = users;
    // Somebody else took the user meanwhile: the choice goes.
    if (this._pick && this._pick !== WITHOUT && !this._offered().some((user) => user.id === this._pick)) this._pick = null;
    this._render();
  }

  async _loadTablets() {
    const request = ++this._tabletRequests;
    let tablets;
    try {
      tablets = (await this._callWS(tabletsMessage()))?.tablets ?? [];
    } catch {
      tablets = [];
    }
    if (request !== this._tabletRequests || !this._active) return;
    this._tablets = tablets;
    this._render();
  }

  _offered() {
    return (this._users ?? []).filter((user) => (user.role ?? null) === null);
  }

  // -- the commands ----------------------------------------------------------

  _refused(error) {
    this._answerStatus = { text: errorText(errorCode(error) ?? 'other', this._ctx.texts), tone: 'error' };
    return null;
  }

  async _press() {
    if (this._busy || this._main.getAttribute('aria-disabled') === 'true') return;
    const step = this._step;
    const key = this._key;
    this._busy = true;
    this._answerStatus = null;
    this._render();
    let next = null;
    try {
      if (step === 1) next = await this._addChild();
      else if (step === 2) next = await this._useDevice();
      else if (step === 3) next = await this._finish();
    } finally {
      this._busy = false;
    }
    this._render();
    if (next !== null && this._key === key) this._navigate?.({ path: next });
  }

  async _addChild() {
    const { base } = this._ctx;
    const user = this._offered().find((item) => item.id === this._pick);
    const name = user ? user.name : this._pick === WITHOUT ? this._name.trim() : '';
    if (!name) return null;
    try {
      const { child } = await this._callWS(addMessage(name, user ? user.id : null));
      await this._ctx.reload?.();
      return `${base}/add/${child}/2`;
    } catch (error) {
      this._refused(error);
      await this._loadUsers();
      return null;
    }
  }

  async _useDevice() {
    const { base, id } = this._ctx;
    const wanted = this._devicesOf(this._child());
    try {
      await this._callWS(saveMessage(id, { tablets: wanted }));
      await this._ctx.reload?.();
      return `${base}/add/${id}/3`;
    } catch (error) {
      await this._ctx.reload?.();
      return this._refused(error);
    }
  }

  async _finish() {
    const { base, id } = this._ctx;
    try {
      await this._callWS(saveMessage(id, { nuces_per_day: this._nuces }));
      await this._callWS({ ...finishMessage(), child: id });
    } catch (error) {
      await this._ctx.reload?.();
      return this._refused(error);
    }
    // The child is not waiting any more: that is no reason to leave the end.
    this._doneFor = id;
    await this._ctx.reload?.();
    return `${base}/add/${id}/${DONE}`;
  }

  // Without an account there is nothing to lose, so it does not ask.
  async _removeChild() {
    if (this._busy) return;
    const { base, id } = this._ctx;
    const key = this._key;
    this._busy = true;
    this._answerStatus = null;
    this._render();
    let left = false;
    try {
      await this._callWS(removeMessage(id));
      this._leaving = key;
      await this._ctx.reload?.();
      left = true;
    } catch (error) {
      this._refused(error);
    } finally {
      this._busy = false;
    }
    this._render();
    if (left && this._key === key) this._navigate?.({ path: base });
  }

  // What step 2 shows: the switches since the visit, else what is stored.
  _devicesOf(child) {
    return this._picked ?? tabletsOf(child);
  }

  _switchDevice(deviceId, control, on) {
    if (this._busy) {
      control.set(!on);
      return;
    }
    this._picked = switched(this._devicesOf(this._child()), deviceId, on);
    this._answerStatus = null;
    this._render();
  }

  // -- the radio group of step 1 ---------------------------------------------

  _choose(key, focus) {
    if (this._busy) return;
    this._pick = key;
    this._answerStatus = null;
    this._render();
    if (focus) this._radios?.get(key)?.focus?.();
    else if (key === WITHOUT) this._input.focus?.();
  }

  _keys(event) {
    const order = [...(this._radios?.keys() ?? [])];
    if (!order.length) return;
    // With nothing chosen the move starts from the entry that has the focus.
    let at = order.indexOf(this._pick);
    if (at < 0) {
      const focused = focusedIn(this.root);
      at = order.findIndex((key) => this._radios.get(key) === focused);
    }
    const move = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    let next;
    if (move) next = order[(at < 0 ? (move > 0 ? 0 : order.length - 1) : (at + move + order.length) % order.length)];
    else if (event.key === 'Home') next = order[0];
    else if (event.key === 'End') next = order[order.length - 1];
    else return;
    event.preventDefault?.();
    this._choose(next, true);
  }

  // -- the DOM ---------------------------------------------------------------

  _renderMarks(ctx, step) {
    const marks = addMarksModel(step, ctx.texts);
    // Only step 2 can be gone back to: step 1 made the child, the end is the end.
    const items = marksItems(marks, (mark) => (mark.n === 2 && step === 3 ? () => !this._busy && this._go(2) : null));
    const key = JSON.stringify([step, ctx.texts.steps.addNames]);
    if (key !== this._marksKey) {
      this._marksKey = key;
      this._marks.replaceChildren(...items);
    }
    this._marks.setAttribute('aria-label', ctx.texts.steps.stepsLabel);
  }

  _button(text, off) {
    showWords(this._words, text, this._ctx.texts.steps.working, this._busy);
    setBusy(this._main, this._busy);
    setOff(this._main, this._busy || off);
  }

  _render() {
    const ctx = this._ctx;
    if (!ctx?.texts || !ctx.active) return;
    const s = ctx.texts.steps;
    const t = ctx.texts.setup;
    const step = this._step;
    const first = step === 1;
    const end = step === DONE;
    const child = first ? null : this._child();
    const shown = first || (ctx.data !== undefined && child !== null);
    const of = typeof step === 'number' && shown ? fill(s.stepOf, { n: step, total: ADD_STEPS }) : '';
    this._way.update({ title: t.addChild, fact: of });
    this._way.back.setAttribute('aria-label', t.back);
    this._renderMarks(ctx, step);
    this._marks.hidden = !shown;
    this._box.hidden = end || !shown;
    this._end.hidden = !end || !shown;
    this._more.hidden = !(first && ctx.admin);
    this._addUser.textContent = t.addUser;
    if (!shown) return;
    if (end) {
      this._renderEnd(ctx, child);
      return;
    }
    this._choice.hidden = !first;
    this._field.hidden = !(first && this._pick === WITHOUT);
    this._body.hidden = first;
    this._back.hidden = step !== 3;
    this._remove.hidden = step !== 2;
    setOff(this._back, this._busy);
    setOff(this._remove, this._busy);
    if (first) this._renderFirst(ctx);
    else if (step === 2) this._renderDevice(ctx, child);
    else this._renderRules(ctx, child);
    this._back.textContent = s.back;
    this._remove.textContent = fill(s.addRemove, { name: child?.name ?? '' });
    showAnswer(this._answer, this._answerStatus);
  }

  _renderFirst(ctx) {
    const s = ctx.texts.steps;
    const t = ctx.texts.setup;
    this._title.textContent = s.addChildTitle;
    this._sentence.textContent = s.addChildSentence;
    this._sentence.hidden = false;
    this._choice.setAttribute('aria-label', s.addChildTitle);
    const loaded = this._users !== undefined;
    const offered = this._offered();
    const items = [...offered.map((user) => ({ key: user.id, label: user.name })), { key: WITHOUT, label: s.addWithoutUser }];
    const signature = JSON.stringify(items);
    if (signature !== this._radioKey) {
      this._radioKey = signature;
      this._radios = new Map();
      this._choice.replaceChildren(
        ...items.map((item, position) => {
          const radio = button('row pick', () => this._choose(item.key, false));
          radio.setAttribute('role', 'radio');
          const text = element('span', 'text');
          const label = element('span');
          label.textContent = item.label;
          text.append(label);
          const dot = element('i');
          dot.setAttribute('aria-hidden', 'true');
          if (item.key !== WITHOUT) radio.append(personLetter(letterOf(item.label), childColor(position)));
          radio.append(text, dot);
          this._radios.set(item.key, radio);
          return radio;
        }),
      );
    }
    const order = [...this._radios.keys()];
    const focusable = order.includes(this._pick) ? this._pick : order[0];
    for (const [key, radio] of this._radios) {
      radio.setAttribute('aria-checked', String(key === this._pick));
      radio.tabIndex = key === focusable ? 0 : -1;
    }
    this._note.hidden = !(loaded && !offered.length);
    this._note.textContent = s.addNoUsers;
    this._fieldLabel.textContent = t.nameField;
    if (this._input.value !== this._name) this._input.value = this._name;
    const user = offered.find((item) => item.id === this._pick);
    const name = user ? user.name : this._pick === WITHOUT ? this._name.trim() : '';
    this._button(name ? fill(s.addUse, { name }) : s.next, !name || !loaded);
  }

  _renderDevice(ctx, child) {
    const s = ctx.texts.steps;
    const t = ctx.texts.setup;
    this._title.textContent = fill(s.addDeviceTitle, { name: child.name });
    const available = ctx.data.connection?.available === true;
    this._sentence.textContent = available ? s.devicesSentence : '';
    this._sentence.hidden = !available;
    const tablets = this._tablets ?? [];
    const loaded = this._tablets !== undefined;
    const stored = this._devicesOf(child);
    let note = '';
    if (!available) note = s.noFamilyLink;
    else if (loaded && !tablets.length && !stored.length) note = s.noTablets;
    this._note.hidden = !note;
    this._note.textContent = note;
    const list = available && (tablets.length > 0 || stored.length > 0);
    // A lost device stays a row while it is stored, so it can be switched on again.
    const rows = list ? deviceRows(offeredTablets(tablets, child.id), [...tabletsOf(child), ...stored], t.notFound, loaded) : [];
    // Built anew only when the rows differ; the focus goes to the same switch.
    const key = JSON.stringify([rows, child.name, t.deviceFor]);
    if (key !== this._devicesKey) {
      this._devicesKey = key;
      const focused = focusedIn(this.root);
      const before = this._deviceSwitches?.find((entry) => entry.control.el === focused)?.id;
      this._deviceSwitches = rows.map((row) => {
        const control = switchControl({
          label: fill(t.deviceFor, { device: row.name, name: child.name }),
          checked: false,
          onChange: (on) => this._switchDevice(row.id, control, on),
        });
        return { id: row.id, control, el: settingRow({ lead: roundSymbol('tablet'), name: row.name, control: control.el }).el };
      });
      this._body.replaceChildren(...this._deviceSwitches.map((entry) => entry.el));
      if (before !== undefined) this._deviceSwitches.find((entry) => entry.id === before)?.control.el.focus?.();
    }
    for (const entry of this._deviceSwitches) entry.control.set(stored.includes(entry.id));
    const n = stored.length;
    this._button(n === 0 ? s.next : n === 1 ? s.devicesUseOne : fill(s.devicesUse, { n }), false);
  }

  _renderRules(ctx, child) {
    const s = ctx.texts.steps;
    const t = ctx.texts.setup;
    this._title.textContent = fill(s.addRulesTitle, { name: child.name });
    this._sentence.textContent = s.addRulesSentence;
    this._sentence.hidden = false;
    if (this._nuces === null) this._nuces = child.nuces_per_day ?? DEFAULT_NUCES;
    if (!this._stepperBuilt) {
      this._stepperBuilt = true;
      this._stepper.set(this._nuces);
    }
    this._stepper.minus.setAttribute('aria-label', fill(t.nucesLess, { name: child.name }));
    this._stepper.plus.setAttribute('aria-label', fill(t.nucesMore, { name: child.name }));
    this._stepperRow.update(t.nucesDay, t.nucesDayAt);
    this._body.replaceChildren(this._stepperRow.el);
    this._note.hidden = true;
    this._button(s.finish, false);
  }

  _renderEnd(ctx, child) {
    const s = ctx.texts.steps;
    const t = ctx.texts.setup;
    this._statusTitle.textContent = fill(s.addDoneTitle, { name: child.name });
    const found = ctx.view?.children?.find((item) => item.id === child.id);
    const balance = Number(found?.balance ?? 0);
    const line = balance > 0 ? fill(balance === 1 ? s.addNucesOne : s.addNucesOther, { n: balance }) : '';
    this._statusLine.textContent = line;
    this._statusLine.hidden = !line;
    this._setTitle.textContent = s.setTitle;
    const user = (this._users ?? []).find((item) => item.id === child.user_id);
    // In the stored order; a device the adapter does not find is named so.
    const loaded = this._tablets !== undefined;
    const devices = tabletsOf(child)
      .map((id) => (this._tablets ?? []).find((item) => item.id === id)?.name ?? (loaded ? t.notFound : ''))
      .filter(Boolean);
    const rows = [
      { name: t.userRow, symbol: 'account', value: child.user_id ? (user?.name ?? '') : s.addNoUser },
      { name: s.addNames[1], symbol: 'tablet', value: tabletsOf(child).length ? devices.join(', ') : s.noDevices },
      { name: s.addNames[2], symbol: 'hazelnut', value: fill(s.addPerDay, { nuces: nucesText(child.nuces_per_day ?? 0, ctx.texts) }) },
    ];
    this._setRows.replaceChildren(
      ...rows.map((item) => {
        const change = button('button', () => this._navigate?.({ path: `${ctx.base}/child/${child.id}` }));
        change.textContent = s.change;
        change.setAttribute('aria-label', fill(s.changeLabel, { what: item.name }));
        return settingRow({ lead: roundSymbol(item.symbol), name: item.name, small: item.value, control: change }).el;
      }),
    );
    this._today.textContent = s.goToday;
  }
}
