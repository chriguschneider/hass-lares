// Setup, the rules for everybody (/lares/setup/rule/nux and .../rule/limit):
// what a Nux is worth, which uses are on, and the most tablet time a day.
// Every row works at once; the server checks the user and every value
// (`lares/rules`, ADR-0004, ADR-0007) and the page sends only the key that was
// changed. A new value applies to later bookings only (ADR-0003).
//
// One command at a time. A stepper sends its value STEPPER_DELAY after the
// last press; what was changed meanwhile goes after the running command, the
// last value wins, also when the parent leaves the page before it is sent.
// A refused change goes back to what the server has, with the reason.

import {
  STEPPER_DELAY,
  answerLine,
  element,
  roundSymbol,
  settingRow,
  showAnswer,
  stepper,
  switchControl,
  wayBack,
} from './blocks.js';
import { errorCode, errorText, formatMinutes, formatMoney } from './page-today.js';
import { fill } from './texts.js';

// The same bounds as the server (const.py): below 3 minutes a Nux could run
// down before a release is seen (ADR-0005, #16); Family Link takes at most
// 1440 bonus minutes (docs/upstream.md).
export const MIN_MINUTES = 3;
export const MAX_MINUTES = 1440;
export const LIMIT_STEP = 5;
// Money goes in steps of 0.05 (5 cents), from 0.05.
export const MONEY_STEP_CENTS = 5;

/** The next pocket money of a stepper: 5 cents up or down, undefined at the end. */
export function nextMoney(current, direction) {
  const cents = Math.round(Number(current) * 100);
  if (direction > 0) return ((Math.floor(cents / MONEY_STEP_CENTS) + 1) * MONEY_STEP_CENTS) / 100;
  const below = cents % MONEY_STEP_CENTS === 0 ? cents - MONEY_STEP_CENTS : Math.floor(cents / MONEY_STEP_CENTS) * MONEY_STEP_CENTS;
  return below < MONEY_STEP_CENTS ? undefined : below / 100;
}

/**
 * The next daily limit: steps of 5 minutes up to 1440; one step below 5 is no
 * limit (null), and from there + leads to 5. undefined at the ends.
 */
export function nextLimit(current, direction) {
  if (direction > 0) {
    if (current === null || current === undefined) return LIMIT_STEP;
    if (current >= MAX_MINUTES) return undefined;
    return Math.min(MAX_MINUTES, (Math.floor(current / LIMIT_STEP) + 1) * LIMIT_STEP);
  }
  if (current === null || current === undefined) return undefined;
  if (current <= LIMIT_STEP) return null;
  return current % LIMIT_STEP === 0 ? current - LIMIT_STEP : Math.floor(current / LIMIT_STEP) * LIMIT_STEP;
}

/** The rules as the server's view has them. */
export function fieldsOf(view) {
  const nux = view?.nux ?? {};
  const rules = view?.rules ?? {};
  return {
    minutes: nux.minutes,
    money: nux.money,
    tablet: rules.tablet !== false,
    pocket_money: rules.pocket_money !== false,
    tablet_limit: rules.tablet_limit ?? null,
  };
}

/** The message that changes one rule. */
export function rulesMessage(field, value) {
  return { type: 'lares/rules', [field]: value };
}

/**
 * The box of the overview: one row per page, and under the name what is set.
 * Only what is switched on is named in the row of a Nux.
 */
export function rulesSummary(view, texts, locale) {
  const s = texts.setup;
  const fields = fieldsOf(view);
  const worth = [];
  if (fields.tablet && fields.minutes !== undefined) worth.push(fill(s.minutesCount, { n: fields.minutes }));
  if (fields.pocket_money && fields.money !== undefined) worth.push(formatMoney(fields.money, view?.nux?.currency, locale));
  const limit = fields.tablet_limit === null ? s.noLimit : fill(s.limitPerChild, { n: fields.tablet_limit });
  return {
    title: s.rulesTitle,
    nux: {
      symbol: 'hazelnut',
      name: s.oneNux,
      small: worth.length ? worth.join(` ${s.orWord} `) : s.nothingOn,
      to: { page: 'nux' },
    },
    limit: { symbol: 'timer-sand', name: s.atMostDay, small: limit, to: { page: 'limit' } },
  };
}

// Which answer line says what happened to a field.
const BOX_OF = { minutes: 'nux', money: 'nux', tablet: 'nux', pocket_money: 'nux', tablet_limit: 'limit' };

export class RulesPage {
  constructor(container, callWS, options = {}) {
    this._callWS = callWS;
    this._navigate = options.navigate;
    this._active = false;
    this._answers = {};
    this._known = {};
    this._wanted = {};
    this._sending = {};
    this._timers = {};
    this._jobs = [];
    this._running = false;

    this.root = element('div', 'view setup-page rule');
    this._back = wayBack({ label: '', title: '', onBack: () => this._goBack() });

    // -- One Nux
    this._nuxBox = element('section', 'box');
    this._minutes = stepper({
      value: MIN_MINUTES,
      min: MIN_MINUTES,
      max: MAX_MINUTES,
      format: (v) => (this._ctx ? formatMinutes(v, this._ctx.texts) : String(v)),
      onChange: (v) => this._want('minutes', v, STEPPER_DELAY),
    });
    this._minutesRow = settingRow({ lead: roundSymbol('tablet'), name: '', control: this._minutes.el });
    this._tabletSwitch = switchControl({ label: '', checked: true, onChange: (v) => this._want('tablet', v, 0) });
    this._tabletRow = settingRow({ name: '', control: this._tabletSwitch.el });
    this._money = stepper({
      value: 0.05,
      next: nextMoney,
      format: (v) => (this._ctx ? formatMoney(v, this._ctx.view?.nux?.currency, this._ctx.locale) : String(v)),
      onChange: (v) => this._want('money', v, STEPPER_DELAY),
    });
    this._moneyRow = settingRow({ lead: roundSymbol('cash'), name: '', control: this._money.el });
    this._moneySwitch = switchControl({ label: '', checked: true, onChange: (v) => this._want('pocket_money', v, 0) });
    this._pocketRow = settingRow({ name: '', control: this._moneySwitch.el });
    this._note = element('p', 'small');
    this._answerNux = answerLine();
    this._nuxBox.append(this._minutesRow.el, this._tabletRow.el, this._moneyRow.el, this._pocketRow.el, this._note, this._answerNux);

    // -- At most a day
    this._limitBox = element('section', 'box');
    this._limit = stepper({
      value: null,
      next: nextLimit,
      format: (v) => (!this._ctx ? String(v) : v === null ? this._ctx.texts.setup.noLimit : formatMinutes(v, this._ctx.texts)),
      onChange: (v) => this._want('tablet_limit', v, STEPPER_DELAY),
    });
    this._limitRow = settingRow({ lead: roundSymbol('timer-sand'), name: '', control: this._limit.el });
    this._answerLimit = answerLine();
    this._limitBox.append(this._limitRow.el, this._answerLimit);

    this.root.append(this._back.el, this._nuxBox, this._limitBox);
    container.append(this.root);
    this.root.hidden = true;
  }

  /** True once the page has been shown: a null view does not close it. */
  get alive() {
    return this._active;
  }

  focusTitle() {
    this._back.heading.focus?.();
  }

  /**
   * ctx: { view, texts, locale, active, page ('nux' | 'limit'), base }.
   * `active` is false while another page is shown.
   */
  update(ctx) {
    const was = this._ctx;
    // Leaving: what was changed is sent now.
    if (this._active && !ctx.active) this._flushAll();
    this._ctx = ctx;
    this._active = Boolean(ctx.active);
    this.root.hidden = !ctx.active;
    if (!ctx.active) return;
    // What the server has, taken from every new view for each field that is
    // not being changed; a refused change goes back to it.
    if (ctx.view !== was?.view && ctx.view) {
      const fields = fieldsOf(ctx.view);
      for (const field of Object.keys(fields)) {
        if (!this._busy(field) || !(field in this._known)) this._known[field] = fields[field];
      }
    }
    this._render();
  }

  _busy(field) {
    return field in this._wanted || field in this._sending || this._jobs.includes(field);
  }

  _goBack() {
    this._navigate?.({ path: this._ctx.base });
  }

  // -- changing a field ------------------------------------------------------

  _want(field, value, delay) {
    this._wanted[field] = value;
    clearTimeout(this._timers[field]);
    delete this._timers[field];
    this._say(BOX_OF[field], null);
    if (delay) this._timers[field] = setTimeout(() => this._queue(field), delay);
    else this._queue(field);
  }

  _queue(field) {
    delete this._timers[field];
    // One job per field: it reads the last value when it runs.
    if (!this._jobs.includes(field)) this._jobs.push(field);
    this._pump();
  }

  _flushAll() {
    for (const field of Object.keys(this._wanted)) {
      clearTimeout(this._timers[field]);
      this._queue(field);
    }
  }

  async _pump() {
    if (this._running) return;
    const field = this._jobs.shift();
    if (field === undefined) return;
    this._running = true;
    try {
      await this._run(field);
    } finally {
      this._running = false;
    }
    if (this._active) this._render();
    this._pump();
  }

  async _run(field) {
    if (!(field in this._wanted)) return; // an earlier job sent it
    const texts = this._ctx.texts;
    const value = this._wanted[field];
    delete this._wanted[field];
    this._sending[field] = value;
    this._say(BOX_OF[field], { text: texts.setup.saving });
    try {
      await this._callWS(rulesMessage(field, value));
      this._known[field] = value;
      this._say(BOX_OF[field], { text: texts.setup.saved, tone: 'ok' });
    } catch (error) {
      // The control goes back, unless something newer was chosen meanwhile.
      this._say(BOX_OF[field], { text: errorText(errorCode(error) ?? 'other', texts), tone: 'error' });
    } finally {
      delete this._sending[field];
    }
  }

  _say(box, status) {
    this._answers[box] = status;
    showAnswer(this._answerNux, this._answers.nux);
    showAnswer(this._answerLimit, this._answers.limit);
  }

  // -- the DOM ---------------------------------------------------------------

  _shown(field) {
    if (field in this._wanted) return this._wanted[field];
    if (field in this._sending) return this._sending[field];
    return this._known[field];
  }

  _render() {
    const ctx = this._ctx;
    if (!ctx?.texts || !ctx.active) return;
    const t = ctx.texts.setup;
    const limit = ctx.page === 'limit';
    this._nuxBox.hidden = limit;
    this._limitBox.hidden = !limit;
    this._back.update({ title: limit ? t.atMostDay : t.oneNux });
    this._back.back.setAttribute('aria-label', t.back);
    showAnswer(this._answerNux, this._answers.nux);
    showAnswer(this._answerLimit, this._answers.limit);

    const label = (stepperOf, name) => {
      stepperOf.minus.setAttribute('aria-label', fill(t.stepLess, { what: name }));
      stepperOf.plus.setAttribute('aria-label', fill(t.stepMore, { what: name }));
    };
    if (limit) {
      this._limitRow.update(t.limitRow, '');
      label(this._limit, t.limitRow);
      this._limit.set(this._shown('tablet_limit') ?? null);
      return;
    }
    this._minutesRow.update(t.worthTablet, '');
    label(this._minutes, t.worthTablet);
    const minutes = this._shown('minutes');
    if (minutes !== undefined) this._minutes.set(minutes);
    this._tabletRow.update(t.useTabletTime, '');
    this._tabletSwitch.update(this._shown('tablet') !== false, t.useTabletTime);
    this._moneyRow.update(t.worthCash, '');
    label(this._money, t.worthCash);
    const money = this._shown('money');
    if (money !== undefined) this._money.set(money);
    this._pocketRow.update(t.usePocketMoney, '');
    this._moneySwitch.update(this._shown('pocket_money') !== false, t.usePocketMoney);
    this._note.textContent = t.laterBookings;
  }
}
