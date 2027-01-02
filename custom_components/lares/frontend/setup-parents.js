// Setup, the page Parents (/lares/setup/parents): who is in control. One row
// per user of Home Assistant with a switch; the server does the choosing and
// the checking (`lares/setup/users`, `lares/setup/parents`, ADR-0004), the
// page only asks and shows. User IDs stay in closures: they are never written
// into the page's text or an address.
//
// Without a parent (`access: "setup"`) nothing is sent before the button: the
// own switch is on from the start and the parent chooses the others.

import {
  answerLine,
  button,
  element,
  personLetter,
  settingRow,
  showAnswer,
  switchControl,
  wayBack,
} from './blocks.js';
import { CHILD_COLORS, childColor, errorCode, errorText, letterOf } from './page-today.js';
import { behind, showQuip } from './quips.js';
import { symbol } from './symbols.js';
import { fill } from './texts.js';

export const USERS_PATH = '/config/users';

export function usersMessage() {
  return { type: 'lares/setup/users' };
}

/** The whole new list of parents: ids of every user whose switch is on. */
export function parentsMessage(parents) {
  return { type: 'lares/setup/parents', parents };
}

/** Adults take the last colour; the colours of children come first. */
export const ADULT_COLOR = CHILD_COLORS[CHILD_COLORS.length - 1];

/** Parents start at the fourth colour, so that they rarely share one with a child. */
export function parentColor(position) {
  return childColor(position + 3);
}

function listOf(names, locale, type) {
  const language = typeof locale === 'string' ? locale : (locale?.language ?? 'en');
  try {
    return new Intl.ListFormat(language, { type }).format(names);
  } catch {
    return names.join(', ');
  }
}

/**
 * The rows, in an order that stays while the page is open. `order` is the
 * list of user IDs in the order they were first shown; users the server lists
 * for the first time come last. Users of children are not listed.
 */
export function orderUsers(users, previous, selected) {
  const listed = users.filter((user) => user.role !== 'child');
  const byId = new Map(listed.map((user) => [user.id, user]));
  if (previous) {
    const kept = previous.order.filter((id) => byId.has(id));
    const added = listed.map((user) => user.id).filter((id) => !kept.includes(id));
    return { order: [...kept, ...added], split: previous.split };
  }
  const on = listed.filter((user) => selected.get(user.id));
  const off = listed.filter((user) => !selected.get(user.id));
  return { order: [...on, ...off].map((user) => user.id), split: on.length };
}

/** The switches as the server tells them, or (setup) only the own one on. */
export function initialSelection(users, setupMode) {
  const selected = new Map();
  for (const user of users) selected.set(user.id, setupMode ? user.you === true : user.role === 'parent');
  return selected;
}

export class ParentsPage {
  constructor(container, callWS, options = {}) {
    this._callWS = callWS;
    this._navigate = options.navigate;
    this._users = undefined; // undefined while loading
    this._failed = null;
    this._selected = new Map();
    this._names = new Map();
    this._layout = null;
    this._asking = null;
    this._saving = 0;
    this._requests = 0;
    this._rowKey = null;
    this._switches = new Map();

    this.root = element('div', 'view setup-page parents');
    this._back = wayBack({ label: '', title: '', onBack: () => this._navigate?.({ path: this._base }) });
    this._box = element('section', 'box');
    this._controlTitle = element('h2');
    this._controlQuip = element('span', 'quip');
    this._list = element('div', 'rows');
    this._empty = element('p', 'small');
    this._answer = answerLine();
    this._notAmong = element('p', 'small');
    const actions = element('div', 'actions');
    this._use = button('button main', () => this._useChosen());
    actions.append(this._use);
    this._actions = actions;
    this._problem = element('div', 'problem-box');
    this._what = element('strong');
    this._why = element('p', 'small');
    this._retry = button('button', () => this._load());
    const retryActions = element('div', 'actions');
    retryActions.append(this._retry);
    this._problem.append(this._what, this._why, retryActions);
    this._controlTitle.tabIndex = -1;
    this._sentence = element('p', 'small');
    this._box.append(this._controlTitle, this._sentence, this._problem, this._list, this._empty, this._notAmong, this._actions, this._answer);

    this._goodBox = element('section', 'box');
    this._goodTitle = element('h2');
    this._goodText = element('p', 'small');
    this._goodBox.append(this._goodTitle, this._goodText);

    const more = element('div', 'actions fit');
    this._addUser = button('button plain', () => this._navigate?.({ text: this._addUser.textContent, path: USERS_PATH }));
    more.append(this._addUser);
    this._more = more;

    this.root.append(this._back.el, this._box, this._goodBox, this._more);
    container.append(this.root);
  }

  /** Puts a line of the steps between the way back and the box. */
  putNote(el) {
    this.root.insertBefore(el, this._box);
  }

  /** Puts the focus on the title; the page does this when it opens. */
  focusTitle() {
    (this._ctx?.steps ? this._controlTitle : this._back.heading).focus?.();
  }

  /**
   * ctx: { view, texts, locale, active, admin, base }. `active` is true
   * while this page is the one shown. `steps`: the first of the steps (#91)
   * takes the page as its box: no way back, nothing is sent before the button,
   * and `onUsed` is called once the parents are stored.
   */
  update(ctx) {
    const wasActive = this._active;
    this._ctx = ctx;
    this._active = ctx.active;
    this._base = ctx.base;
    this._setupMode = ctx.view?.access === 'setup';
    // Nothing is sent before the button: without a parent, and in the steps.
    this._deferred = this._setupMode || ctx.steps === true;
    if (!ctx.active) {
      // Gone: the next visit shows the users as they are then.
      this._layout = null;
      this._users = undefined;
      this._rowKey = null;
      this._asking = null;
      this._requests += 1;
      this.root.hidden = true;
      return;
    }
    this.root.hidden = false;
    // Loaded on opening and after every new view, but never while a switch is
    // on its way: that would put an old answer over a new click.
    if (!this._saving && (!wasActive || ctx.view !== this._view)) this._load();
    this._view = ctx.view;
    this._render();
  }

  async _load() {
    const request = ++this._requests;
    let users;
    try {
      users = (await this._callWS(usersMessage()))?.users ?? [];
    } catch (error) {
      if (request !== this._requests) return;
      this._failed = errorCode(error) ?? 'other';
      this._render();
      return;
    }
    if (request !== this._requests || this._saving) return;
    this._failed = null;
    const fresh = initialSelection(users, this._setupMode);
    // Setup: what the parent chose stays; only unseen users start off.
    // Normal: the server's word is the truth.
    this._selected = this._deferred && this._users ? new Map([...fresh, ...this._selected].filter(([id]) => fresh.has(id))) : fresh;
    this._users = users;
    this._names = new Map(users.map((user) => [user.id, user.name]));
    this._layout = orderUsers(users, this._layout, this._selected);
    this._render();
  }

  // -- actions ---------------------------------------------------------------

  _you() {
    return this._users?.find((user) => user.you)?.id ?? null;
  }

  _chosenIds() {
    return (this._layout?.order ?? []).filter((id) => this._selected.get(id));
  }

  _toggle(id, next) {
    if (this._deferred) {
      // Nothing is saved before the button.
      this._selected.set(id, next);
      this._setAnswer(null);
      this._render();
      return;
    }
    if (!next && id === this._you()) {
      // Asks first, in place of the row; the switch stays on until answered.
      this._selected.set(id, true);
      this._asking = id;
      this._setAnswer(null);
      this._focusStay = true;
      this._render();
      return;
    }
    this._selected.set(id, next);
    this._save(() => this._selected.set(id, !next));
  }

  async _save(revert) {
    const t = this._ctx.texts.setup;
    this._saving += 1;
    this._setAnswer({ text: t.saving });
    this._render();
    let stored = false;
    try {
      await this._callWS(parentsMessage(this._chosenIds()));
      this._setAnswer({ text: t.saved, tone: 'ok' });
      stored = true;
    } catch (error) {
      revert?.();
      this._setAnswer({ text: errorText(errorCode(error) ?? 'other', this._ctx.texts), tone: 'error' });
    } finally {
      this._saving -= 1;
    }
    this._render();
    if (stored) this._ctx.onUsed?.();
  }

  _useChosen() {
    if (!this._chosenIds().length) return;
    this._save(null);
  }

  _setAnswer(status) {
    this._status = status;
    showAnswer(this._answer, status);
  }

  // -- the DOM ---------------------------------------------------------------

  _render() {
    const ctx = this._ctx;
    if (!ctx?.texts) return;
    const s = ctx.texts.setup;
    this._back.update({ title: s.parentsTitle });
    this._back.back.setAttribute('aria-label', s.back);
    // Without a parent there is no overview to go back to.
    this._back.back.hidden = this._setupMode;
    // Behind the title, on the page and in step 1; not while loading, saving
    // or after an error.
    const quiet = this._failed || this._users === undefined || this._saving > 0;
    showQuip(this._controlQuip, 'control', ctx.locale, quiet ? true : ctx.view?.plain);
    behind(this._controlTitle, s.controlTitle, this._controlQuip);
    this._goodTitle.textContent = s.goodToKnowTitle;
    this._goodText.textContent = s.goodToKnow;
    this._addUser.textContent = s.addUser;
    // As a step the page is the box alone, under the marks of the steps.
    const steps = ctx.steps === true;
    this._back.el.hidden = steps;
    this._goodBox.hidden = steps;
    this._more.hidden = !ctx.admin;
    this._sentence.hidden = !ctx.sentence;
    this._sentence.textContent = ctx.sentence ?? '';

    this._problem.hidden = !this._failed;
    if (this._failed) {
      this._what.textContent = s.failed;
      this._why.textContent = errorText(this._failed, ctx.texts);
      this._retry.textContent = ctx.texts.tryAgain;
    }
    const listed = this._users !== undefined && !this._failed;
    this._list.hidden = !listed;
    this._empty.hidden = !(listed && !this._layout.order.length);
    this._empty.textContent = s.noUsers;
    this._answer.hidden = !listed;
    if (listed) this._renderRows(ctx);
    this._renderChoice(ctx, listed);
  }

  _renderRows(ctx) {
    const s = ctx.texts.setup;
    const { order, split } = this._layout;
    const key = JSON.stringify([order, split, [...this._names], this._asking, this._you(), ctx.locale, s.mayBook]);
    if (key !== this._rowKey) {
      this._rowKey = key;
      this._switches = new Map();
      this._rowEls = new Map();
      const nodes = [];
      order.forEach((id, index) => {
        if (index === split && split > 0) {
          const sub = element('h3', 'sub');
          sub.textContent = s.otherUsers;
          nodes.push(sub);
        }
        nodes.push(this._row(id, ctx));
      });
      this._list.replaceChildren(...nodes);
    }
    // In place, so the focus stays on the switch that was pressed.
    order.forEach((id) => {
      const on = this._selected.get(id) === true;
      this._switches.get(id)?.set(on);
      const row = this._rowEls?.get(id);
      if (row) {
        row.el.className = on ? 'row setting' : 'row setting pale';
        row.update(this._shownName(id, s), on ? s.mayBook : s.seesNothing);
      }
    });
    if (this._focusStay) {
      this._focusStay = false;
      this._stay?.focus?.();
    }
  }

  _shownName(id, s) {
    const name = this._names.get(id) ?? '';
    return id === this._you() ? `${name} (${s.you})` : name;
  }

  _row(id, ctx) {
    const s = ctx.texts.setup;
    const name = this._names.get(id) ?? '';
    const shown = this._shownName(id, s);
    const lead = personLetter(letterOf(name), parentColor(this._layout?.order.indexOf(id) ?? 0));
    if (this._asking === id) {
      // In place of the row: the question and both answers.
      const ask = element('div', 'row ask');
      const text = element('div', 'text');
      const question = element('p');
      question.textContent = s.askYourself;
      const actions = element('div', 'actions');
      this._stay = button('button main', () => {
        this._asking = null;
        this._render();
        this._switches.get(id)?.el.focus?.();
      });
      this._stay.textContent = s.stayParent;
      const remove = button('button danger', () => {
        this._asking = null;
        this._selected.set(id, false);
        this._save(() => this._selected.set(id, true));
      });
      remove.textContent = s.removeMe;
      actions.append(this._stay, remove);
      text.append(question, actions);
      ask.append(text);
      this._rowEls.delete(id);
      return ask;
    }
    const control = switchControl({
      label: fill(s.switchLabel, { name: shown }),
      checked: this._selected.get(id) === true,
      onChange: (next) => this._toggle(id, next),
    });
    this._switches.set(id, control);
    const row = settingRow({ lead, name: shown, small: '', control: control.el });
    this._rowEls.set(id, row);
    return row.el;
  }

  // Setup without a parent: the button and the line for somebody not chosen.
  _renderChoice(ctx, listed) {
    const s = ctx.texts.setup;
    const show = this._deferred && listed;
    const ids = show ? this._chosenIds() : [];
    const names = ids.map((id) => this._names.get(id));
    this._actions.hidden = !(show && ids.length);
    this._use.textContent = fill(s.useNames, { names: listOf(names, ctx.locale, 'conjunction') });
    const left = show && ids.length > 0 && !this._selected.get(this._you());
    this._notAmong.hidden = !left;
    this._notAmong.textContent = left ? fill(s.notAmong, { names: listOf(names, ctx.locale, 'disjunction') }) : '';
  }
}
