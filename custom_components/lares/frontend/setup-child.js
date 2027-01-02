// Setup, the page of a child (/lares/setup/child/<id>, and .../look for the
// name and colour): a parent changes and removes a child. Every row works at
// once; the server checks and refuses (`lares/setup/child/save`, ADR-0004),
// the page only sends one field per control and shows the answer.
//
// One command at a time per child. A stepper sends its value STEPPER_DELAY
// after the last press; what was changed meanwhile goes after the running
// command, and the last value wins, also when the parent leaves the page
// before it is sent (the session of the child outlives the page). User and
// tablet IDs stay in closures: select options carry a position, never an ID,
// and each device switch knows its ID only in its handler. The devices go as
// one list (`tablets`), the first is the main one (ADR-0009).

import {
  STEPPER_DELAY,
  answerLine,
  button,
  element,
  focusedIn,
  leadRow,
  personLetter,
  roundSymbol,
  selectControl,
  settingRow,
  showAnswer,
  stepper,
  switchControl,
  wayBack,
} from './blocks.js';
import { childColor, errorCode, errorText, letterOf, nucesText } from './page-today.js';
import { usersMessage } from './setup-parents.js';
import { fill } from './texts.js';

export const COLOR_COUNT = 10;

export function tabletsMessage() {
  return { type: 'lares/setup/tablets' };
}

/** One change of a child: only the fields given are sent. */
export function saveMessage(child, fields) {
  return { type: 'lares/setup/child/save', child, ...fields };
}

export function removeMessage(child) {
  return { type: 'lares/setup/child/remove', child };
}

// Which answer line below which box says what happened to a field.
const BOX_OF = { user_id: 'first', nuces_per_day: 'first', tablets: 'devices' };

/**
 * What a select offers: "None", what is free (or this child's own), and a
 * stored choice that is not listed as "not found right now". `value` is the
 * stored ID or null; `ids` maps the position of an option to its ID.
 */
export function choices(items, value, none, notFound, loaded = true) {
  const options = [{ value: '', label: none }];
  const ids = [null];
  for (const item of items) {
    ids.push(item.id);
    options.push({ value: String(ids.length - 1), label: item.name });
  }
  if (loaded && value && !ids.includes(value)) {
    ids.push(value);
    options.push({ value: String(ids.length - 1), label: notFound });
  }
  const at = value ? ids.indexOf(value) : 0;
  return { options, ids, selected: at === 0 ? '' : String(at) };
}

/** Users a child can be given: nobody's, or the child's own. */
export function offeredUsers(users, childId) {
  return users.filter((user) => (user.role ?? null) === null || (user.role === 'child' && user.child === childId));
}

/** Tablets a child can be given: nobody's, or the child's own. */
export function offeredTablets(tablets, childId) {
  return tablets.filter((tablet) => !tablet.child || tablet.child === childId);
}

/** The devices a child has, in the stored order; the first is the main one. */
export function tabletsOf(child) {
  if (Array.isArray(child?.tablets)) return child.tablets;
  return child?.tablet ? [child.tablet] : [];
}

/**
 * One switch row per offered device, then the stored ones that are not listed
 * as "not found right now": `lares/setup/tablets` only lists what the adapter
 * finds. Nothing before that list has loaded.
 */
export function deviceRows(offered, stored, notFound, loaded = true) {
  if (!loaded) return [];
  const rows = offered.map((item) => ({ id: item.id, name: item.name }));
  for (const id of stored) if (!rows.some((row) => row.id === id)) rows.push({ id, name: notFound });
  return rows;
}

/** A device switched on or off: the stored order stays, a new one goes last. */
export function switched(list, id, on) {
  if (!on) return list.filter((item) => item !== id);
  return list.includes(id) ? list : [...list, id];
}

export function sameList(a, b) {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}

/** "1 device", "2 devices", "no device". */
export function devicesCount(n, texts) {
  const s = texts.setup;
  return n === 0 ? s.noDevice : n === 1 ? s.devicesOne : fill(s.devicesOther, { n });
}

export class ChildPage {
  constructor(container, callWS, options = {}) {
    this._callWS = callWS;
    this._navigate = options.navigate;
    this._session = null;
    this._active = false;
    this._asking = false;
    this._draft = null;
    this._answers = {};

    // Not `child`: that is the card of a child on Today.
    this.root = element('div', 'view setup-page child-page');
    this._back = wayBack({ label: '', title: '', onBack: () => this._goBack() });

    // -- the page of the child
    this._main = element('div', 'child-main');
    const first = element('section', 'box');
    this._letter = personLetter('?', null);
    this._nameRow = leadRow({ lead: this._letter, name: '', small: '', onClick: () => this._open('look') });
    this._userSelect = selectControl({ label: '', options: [], onChange: (value) => this._choose('user_id', this._userIds, value) });
    this._userRow = settingRow({ lead: roundSymbol('account'), name: '', small: '', control: this._userSelect.el });
    this._stepper = stepper({ value: 0, min: 0, onChange: (value) => this._press(value) });
    this._nucesRow = settingRow({ lead: roundSymbol('hazelnut'), name: '', small: '', control: this._stepper.el });
    this._answerFirst = answerLine();
    first.append(this._nameRow.el, this._userRow.el, this._nucesRow.el, this._answerFirst);

    this._devices = element('section', 'box');
    this._devicesTitle = element('h2');
    this._devicesTitle.tabIndex = -1;
    this._deviceList = element('div', 'rows');
    this._mainNote = element('p', 'small');
    this._answerDevices = answerLine();
    this._devices.append(this._devicesTitle, this._deviceList, this._mainNote, this._answerDevices);

    this._end = element('div', 'end');
    this._removeActions = element('div', 'actions');
    this._remove = button('button plain', () => this._ask(true));
    this._removeActions.append(this._remove);
    this._question = element('div', 'problem-box');
    this._questionTitle = element('strong');
    this._questionText = element('p', 'small');
    const choose = element('div', 'actions');
    this._keep = button('button main', () => this._ask(false));
    this._confirm = button('button danger', () => this._removeChild());
    choose.append(this._keep, this._confirm);
    this._question.append(this._questionTitle, this._questionText, choose);
    this._answerRemove = answerLine();
    this._end.append(this._removeActions, this._question, this._answerRemove);
    this._main.append(first, this._devices, this._end);

    // -- the form Name and colour
    this._form = element('form', 'form box');
    this._form.addEventListener('submit', (event) => {
      event.preventDefault?.();
      this._save();
    });
    this._field = element('label', 'field');
    this._fieldLabel = element('span');
    this._input = element('input');
    this._input.type = 'text';
    this._input.id = 'child-name';
    this._input.addEventListener('input', () => {
      if (!this._draft) return;
      this._draft.name = this._input.value;
      this._draft.missing = false;
      this._renderForm();
    });
    this._fieldError = element('span', 'error');
    this._fieldError.id = 'child-name-error';
    this._field.append(this._fieldLabel, this._input, this._fieldError);
    // Looks like the field Name: the same bold label and the same gap below it.
    this._colorField = element('div', 'field');
    this._group = element('div', 'colors');
    this._group.setAttribute('role', 'radiogroup');
    this._groupLabel = element('span');
    this._colors = [];
    for (let index = 0; index < COLOR_COUNT; index += 1) {
      const radio = button('', () => this._pick(index, false));
      radio.setAttribute('role', 'radio');
      const dot = element('i');
      dot.style.background = childColor(index);
      radio.append(dot);
      this._colors.push(radio);
    }
    this._group.addEventListener('keydown', (event) => this._keys(event));
    this._group.append(...this._colors);
    const actions = element('div', 'actions');
    this._save_ = button('button main', () => this._save());
    this._cancel = button('button', () => this._goBack());
    actions.append(this._cancel, this._save_);
    this._answerForm = answerLine();
    this._colorField.append(this._groupLabel, this._group);
    this._form.append(this._field, this._colorField, actions, this._answerForm);

    this.root.append(this._back.el, this._main, this._form);
    container.append(this.root);
    this.root.hidden = true;
  }

  /** True once the page has shown its child: a null view does not close it. */
  get alive() {
    return this._active && this._session !== null;
  }

  focusTitle() {
    this._back.heading.focus?.();
  }

  /**
   * ctx: { view, texts, locale, active, page ('child' | 'look'), id, data,
   * base }. `data` is what `lares/setup` sent; `active` is false while another
   * page is shown.
   */
  update(ctx) {
    const was = this._active;
    const session = this._session;
    // Leaving, or moving to another child: what was changed is sent now.
    if (session && (!ctx.active || ctx.id !== session.id)) this._flushAll(session);
    this._ctx = ctx;
    if (!ctx.active) {
      this._active = false;
      this._session = null;
      this.root.hidden = true;
      return;
    }
    if (!this._session || ctx.id !== this._session.id) this._begin(ctx.id);
    const s = this._session;
    const viewChanged = ctx.view !== this._view;
    this._view = ctx.view;
    this._active = true;
    this.root.hidden = false;
    const child = this._child();
    const found = ctx.view?.children?.find((c) => c.id === s.id);
    if (found && found.balance !== undefined) this._balance = found.balance;
    if (ctx.data !== undefined && !child && !s.leaving) {
      // Removed on another device: the overview opens.
      s.leaving = true;
      this._navigate?.({ path: ctx.base });
      return;
    }
    if (ctx.page !== this._page) {
      this._page = ctx.page;
      this._draft = null;
      if (ctx.page === 'look' && child) this._draft = { name: child.name, color: child.color ?? 0, missing: false };
      this._asking = false;
    }
    if (viewChanged && was && !s.running && !s.jobs.length) this._loadLists(s);
    this._render();
  }

  _begin(id) {
    this._session = {
      id,
      known: {}, // what the server has, per field
      wanted: {}, // what was chosen and is not sent yet
      sending: {}, // what is on its way
      data: undefined, // the data `known` was last taken from
      timers: {},
      jobs: [],
      running: false,
      leaving: false,
      lists: 0,
      users: undefined,
      tablets: undefined,
    };
    this._page = null;
    this._draft = null;
    this._asking = false;
    this._answers = {};
    this._balance = undefined;
    this._loadLists(this._session);
  }

  _child() {
    const s = this._session;
    return this._ctx?.data?.children?.find((child) => child.id === s?.id) ?? null;
  }

  _goBack() {
    const { base, page } = this._ctx;
    const id = this._session?.id;
    this._navigate?.({ path: page === 'look' ? `${base}/child/${id}` : base });
  }

  _open(page) {
    const { base } = this._ctx;
    this._navigate?.({ path: `${base}/child/${this._session.id}/${page}` });
  }

  // -- the lists the selects offer -------------------------------------------

  async _loadLists(s) {
    const request = ++s.lists;
    const [users, tablets] = await Promise.all([
      this._callWS(usersMessage()).then((answer) => answer?.users ?? [], () => []),
      this._callWS(tabletsMessage()).then((answer) => answer?.tablets ?? [], () => []),
    ]);
    if (request !== s.lists) return;
    s.users = users;
    s.tablets = tablets;
    if (s === this._session) this._render();
  }

  // -- changing a field ------------------------------------------------------

  _choose(field, ids, value) {
    this._want(this._session, field, ids[Number(value) || 0] ?? null, 0);
  }

  _switchDevice(id, on) {
    const s = this._session;
    this._want(s, 'tablets', switched(this._shown(s, 'tablets') ?? [], id, on), 0);
    this._render();
  }

  _press(value) {
    this._want(this._session, 'nuces_per_day', value, STEPPER_DELAY);
  }

  _want(s, field, value, delay) {
    s.wanted[field] = value;
    clearTimeout(s.timers[field]);
    delete s.timers[field];
    this._say(s, BOX_OF[field], null);
    if (delay) s.timers[field] = setTimeout(() => this._queue(s, field), delay);
    else this._queue(s, field);
  }

  _queue(s, field) {
    delete s.timers[field];
    // One job per field: it reads the last value when it runs.
    if (!s.jobs.some((job) => job.field === field)) s.jobs.push({ field });
    this._pump(s);
  }

  _flushAll(s) {
    for (const field of Object.keys(s.wanted)) {
      clearTimeout(s.timers[field]);
      this._queue(s, field);
    }
  }

  async _pump(s) {
    if (s.running) return;
    const job = s.jobs.shift();
    if (!job) return;
    s.running = true;
    try {
      await this._run(s, job);
    } finally {
      s.running = false;
    }
    if (s === this._session) this._render();
    this._pump(s);
  }

  async _run(s, job) {
    const texts = this._ctx.texts.setup;
    if (job.field) {
      const field = job.field;
      if (!(field in s.wanted)) return; // an earlier job sent it
      const value = s.wanted[field];
      delete s.wanted[field];
      s.sending[field] = value;
      this._say(s, BOX_OF[field], { text: texts.saving });
      try {
        await this._callWS(saveMessage(s.id, { [field]: value }));
        s.known[field] = value;
        this._say(s, BOX_OF[field], { text: texts.saved, tone: 'ok' });
        if (field !== 'nuces_per_day') this._loadLists(s);
        this._ctx.reload?.();
      } catch (error) {
        // The control goes back, unless something newer was chosen meanwhile.
        this._say(s, BOX_OF[field], { text: this._why(error), tone: 'error' });
      } finally {
        delete s.sending[field];
      }
      return;
    }
    if (job.look) {
      this._say(s, 'look', { text: texts.saving });
      try {
        await this._callWS(saveMessage(s.id, job.look));
        this._say(s, 'first', { text: texts.saved, tone: 'ok' });
        this._say(s, 'look', null);
        this._ctx.reload?.();
        if (s === this._session) this._navigate?.({ path: `${this._ctx.base}/child/${s.id}` });
      } catch (error) {
        this._say(s, 'look', { text: this._why(error), tone: 'error' });
      }
      return;
    }
    if (job.remove) {
      this._say(s, 'remove', { text: texts.removing });
      try {
        await this._callWS(removeMessage(s.id));
        s.leaving = true;
        this._say(s, 'remove', null);
        this._ctx.reload?.();
        if (s === this._session) this._navigate?.({ path: this._ctx.base });
      } catch (error) {
        this._asking = false;
        this._say(s, 'remove', { text: this._why(error), tone: 'error' });
        this._focusRemove = true;
      }
    }
  }

  _why(error) {
    return errorText(errorCode(error) ?? 'other', this._ctx.texts);
  }

  _say(s, box, status) {
    if (s !== this._session) return;
    this._answers[box] = status;
    this._showAnswers();
  }

  _showAnswers() {
    showAnswer(this._answerFirst, this._answers.first);
    showAnswer(this._answerDevices, this._answers.devices);
    showAnswer(this._answerRemove, this._answers.remove);
    showAnswer(this._answerForm, this._answers.look);
  }

  // -- removing --------------------------------------------------------------

  _ask(on) {
    this._asking = on;
    this._say(this._session, 'remove', null);
    this._focusNow = on ? this._keep : this._remove;
    this._render();
  }

  _removeChild() {
    const s = this._session;
    s.jobs.push({ remove: true });
    this._pump(s);
  }

  // -- the form Name and colour ----------------------------------------------

  _pick(index, focus) {
    if (!this._draft) return;
    this._draft.color = index;
    this._renderForm();
    if (focus) this._colors[index].focus?.();
  }

  _keys(event) {
    const current = this._draft?.color ?? 0;
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    let next;
    if (step) next = (current + step + COLOR_COUNT) % COLOR_COUNT;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = COLOR_COUNT - 1;
    else return;
    event.preventDefault?.();
    this._pick(next, true);
  }

  _save() {
    const draft = this._draft;
    const s = this._session;
    if (!draft || !s) return;
    const name = draft.name.trim();
    if (!name) {
      // Refused at the field; nothing is sent.
      draft.missing = true;
      this._renderForm();
      this._input.focus?.();
      return;
    }
    s.jobs.push({ look: { name, color: draft.color } });
    this._pump(s);
  }

  // -- the DOM ---------------------------------------------------------------

  _render() {
    const ctx = this._ctx;
    const s = this._session;
    if (!ctx?.texts || !s) return;
    const t = ctx.texts.setup;
    const child = this._child();
    const name = child?.name ?? '';
    const look = ctx.page === 'look';
    this._main.hidden = look;
    this._form.hidden = !look;
    this._back.update({ title: look ? t.nameAndColor : name });
    this._back.back.setAttribute('aria-label', look ? fill(t.backToChild, { name }) : t.back);
    this._showAnswers();
    if (look) {
      this._renderForm();
      return;
    }
    if (!child) return;

    this._letter.textContent = letterOf(name);
    this._letter.style.background = childColor(child.color ?? 0);
    this._nameRow.update(t.nameAndColor, name);

    // What the server has, taken from new data for every field that is not
    // being changed; a refused change goes back to it.
    if (ctx.data !== s.data) {
      s.data = ctx.data;
      for (const field of ['user_id', 'nuces_per_day', 'tablets']) {
        const busy = field in s.wanted || field in s.sending || s.jobs.some((job) => job.field === field);
        if (!busy || !(field in s.known)) s.known[field] = field === 'tablets' ? tabletsOf(child) : (child[field] ?? null);
      }
    }

    this._userRow.update(t.userRow, t.userFrom);
    const users = choices(offeredUsers(s.users ?? [], s.id), this._shown(s, 'user_id'), t.noUser, t.notFound, s.users !== undefined);
    this._userIds = users.ids;
    this._fillSelect(this._userSelect, 'user', users, fill(t.userLabel, { name }));

    this._nucesRow.update(t.nucesDay, t.nucesDayAt);
    this._stepper.minus.setAttribute('aria-label', fill(t.nucesLess, { name }));
    this._stepper.plus.setAttribute('aria-label', fill(t.nucesMore, { name }));
    this._stepper.set(Number(this._shown(s, 'nuces_per_day')) || 0);

    const stored = this._shown(s, 'tablets') ?? [];
    this._devices.hidden = !((s.tablets ?? []).length || stored.length);
    this._devicesTitle.textContent = t.devicesTitle;
    this._renderDevices(s, stored, name, t);

    this._remove.textContent = fill(t.removeChild, { name });
    this._removeActions.hidden = this._asking;
    this._question.hidden = !this._asking;
    this._questionTitle.textContent = fill(t.removeAsk, { name });
    this._questionText.textContent = fill(t.removeLost, { name, nuces: nucesText(this._balance ?? 0, ctx.texts) });
    this._keep.textContent = t.keep;
    this._confirm.textContent = fill(t.removeYes, { name });

    if (this._focusNow) {
      this._focusNow.focus?.();
      this._focusNow = null;
    } else if (this._focusRemove) {
      this._focusRemove = false;
      this._remove.focus?.();
    }
  }

  // One switch per device; the rows are built anew only when the devices
  // offered change, and the focus stays on the same device then.
  _renderDevices(s, stored, name, t) {
    // A lost device stays a row until the server no longer has it either.
    const rows = deviceRows(offeredTablets(s.tablets ?? [], s.id), [...(s.known.tablets ?? []), ...stored], t.notFound, s.tablets !== undefined);
    const signature = JSON.stringify([rows, name, t.deviceFor]);
    if (signature !== this._deviceSignature) {
      this._deviceSignature = signature;
      const focused = focusedIn(this.root);
      const old = this._deviceRows ?? [];
      const at = old.findIndex((row) => row.control.el === focused);
      const before = at >= 0 ? old[at].id : undefined;
      this._deviceRows = rows.map((row) => {
        const control = switchControl({
          label: fill(t.deviceFor, { device: row.name, name }),
          checked: false,
          onChange: (on) => this._switchDevice(row.id, on),
        });
        const line = settingRow({ lead: roundSymbol('tablet'), name: row.name, small: '', control: control.el });
        return { id: row.id, name: row.name, control, line };
      });
      this._deviceList.replaceChildren(...this._deviceRows.map((row) => row.line.el));
      if (before !== undefined) {
        const same = this._deviceRows.find((row) => row.id === before);
        if (same) same.control.el.focus?.();
        else {
          // The row that had the focus is gone: the switch before it, else the
          // one after it, else the title.
          const ids = new Set(this._deviceRows.map((row) => row.id));
          const prior = old.slice(0, at).reverse().find((row) => ids.has(row.id));
          const next = old.slice(at + 1).find((row) => ids.has(row.id));
          const target = prior ?? next;
          (target ? this._deviceRows.find((row) => row.id === target.id).control.el : this._devicesTitle).focus?.();
        }
      }
    }
    const several = stored.length > 1;
    for (const row of this._deviceRows) {
      row.control.set(stored.includes(row.id));
      row.line.update(row.name, several && stored[0] === row.id ? t.mainDevice : '');
    }
    // A box with nothing but its title would look broken.
    const none = !rows.length && s.tablets !== undefined;
    this._mainNote.textContent = several ? t.mainDeviceNote : none ? t.noFreeDevice : '';
    this._mainNote.hidden = !several && !none;
  }

  // What a select shows: the choice not sent yet, else what the server has.
  _shown(s, field) {
    if (field in s.wanted) return s.wanted[field];
    if (field in s.sending) return s.sending[field];
    return s.known[field] ?? null;
  }

  // Built anew only when what it offers changed, so the focus stays.
  _fillSelect(control, key, choice, label) {
    const signature = JSON.stringify([choice.options]);
    if (this._signatures?.[key] !== signature) {
      (this._signatures ??= {})[key] = signature;
      control.setOptions(choice.options, choice.selected);
    } else {
      control.set(choice.selected);
    }
    control.select.setAttribute('aria-label', label);
  }

  _renderForm() {
    const t = this._ctx.texts.setup;
    const draft = this._draft;
    if (!draft) return;
    this._fieldLabel.textContent = t.nameField;
    if (this._input.value !== draft.name) this._input.value = draft.name;
    this._fieldError.textContent = draft.missing ? t.nameMissing : '';
    this._fieldError.hidden = !draft.missing;
    this._field.className = draft.missing ? 'field wrong' : 'field';
    this._input.setAttribute('aria-invalid', String(draft.missing));
    this._input.setAttribute('aria-describedby', draft.missing ? this._fieldError.id : '');
    this._groupLabel.textContent = t.colorField;
    this._group.setAttribute('aria-label', t.colorField);
    this._colors.forEach((radio, index) => {
      const on = index === draft.color;
      radio.setAttribute('aria-checked', String(on));
      radio.setAttribute('aria-label', t.colors[index]);
      radio.tabIndex = on ? 0 : -1;
    });
    this._save_.textContent = t.formSave;
    this._cancel.textContent = t.formCancel;
  }
}
