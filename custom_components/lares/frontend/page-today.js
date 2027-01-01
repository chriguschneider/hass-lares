// The tab Today (ADR-0006): a sentence on how things are, a card per child,
// and for parents one slider with a button per use.
//
// todayModel() decides everything that is shown from the view the server
// sent (ADR-0004) and the local state; TodayView only puts it into the DOM.
// So every rule can be tested in Node, without a browser.

import { fill } from './texts.js';

// A colour per place in the family, from the theme of Home Assistant. Never
// the only sign: the name always stands next to it.
const CHILD_COLORS = [
  '--blue-color',
  '--orange-color',
  '--green-color',
  '--purple-color',
  '--pink-color',
  '--teal-color',
];

export function childColor(index) {
  const name = CHILD_COLORS[Math.abs(Number(index) || 0) % CHILD_COLORS.length];
  return `var(${name}, var(--primary-color))`;
}

export function nucesText(n, texts) {
  return fill(n === 1 || n === -1 ? texts.today.nuxOne : texts.today.nuxOther, { n });
}

/** "25 min", "1 h 5 min"; unknown for null, never 0. */
export function formatMinutes(minutes, texts) {
  if (minutes === null || minutes === undefined) return texts.today.unknown;
  const total = Math.max(0, Math.round(minutes));
  const h = Math.floor(total / 60);
  const m = total % 60;
  if (h === 0) return fill(texts.today.minutes, { m });
  if (m === 0) return fill(texts.today.hours, { h });
  return fill(texts.today.hoursMinutes, { h, m });
}

/** The time of day of an ISO timestamp, or null. */
export function formatClock(iso, language) {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(language, { hour: '2-digit', minute: '2-digit' }).format(date);
}

export function formatMoney(amount, currency, language) {
  const value = Math.round(amount * 100) / 100;
  if (currency) {
    try {
      return new Intl.NumberFormat(language, { style: 'currency', currency }).format(value);
    } catch {
      // An unknown code: the number and the code as they are.
    }
  }
  const number = new Intl.NumberFormat(language, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
  return currency ? `${number} ${currency}` : number;
}

function formatList(names, language) {
  try {
    return new Intl.ListFormat(language, { type: 'conjunction' }).format(names);
  } catch {
    return names.join(', ');
  }
}

/** The slider ends at the balance; a negative balance has nothing to use. */
export function sliderMax(balance) {
  return Math.max(0, Math.floor(Number(balance) || 0));
}

/** The number on the slider, kept between 1 and the balance; 0 when empty. */
export function clampNuces(value, balance) {
  const max = sliderMax(balance);
  if (max < 1) return 0;
  const n = Math.floor(Number(value) || 1);
  return Math.min(Math.max(n, 1), max);
}

/** Time is running on the child's tablet. */
export function timeRunning(child) {
  return (child?.tablet?.time_left ?? 0) > 0;
}

/**
 * The lock button of a card: 'lock', 'unlock', or null without a tablet or
 * while the lock state is unknown. Only the lock the server reports counts,
 * never whether time is left.
 */
export function lockKind(child) {
  const locked = child?.tablet?.locked;
  if (locked === true) return 'unlock';
  if (locked === false) return 'lock';
  return null;
}

export function errorText(code, texts) {
  return Object.hasOwn(texts.errors, code) ? texts.errors[code] : texts.errors.other;
}

/** Label and value for each line of a card. Without a tablet, no tablet lines. */
export function cardFacts(child, texts, language) {
  const t = texts.today;
  const facts = [{ key: 'balance', label: t.balance, value: nucesText(child.balance, texts) }];
  const tablet = child.tablet;
  if (!tablet) return facts;
  const left = formatMinutes(tablet.time_left, texts);
  const until = timeRunning(child) ? formatClock(tablet.ends_at, language) : null;
  facts.push(
    {
      key: 'timeLeft',
      label: t.timeLeft,
      value: until ? fill(t.timeLeftUntil, { left, time: until }) : left,
    },
    { key: 'screenTime', label: t.screenTime, value: formatMinutes(tablet.screen_time_today, texts) },
    { key: 'bedtime', label: t.bedtime, value: formatClock(tablet.bedtime, language) ?? t.unknown },
  );
  return facts;
}

/** One line on how things are, and what needs attention. */
export function summaryText(children, texts, language) {
  const t = texts.today;
  const parts = [];
  if (children.some((child) => child.tablet)) {
    const running = children.filter(timeRunning).map((child) => child.name);
    parts.push(
      running.length
        ? fill(t.summaryRunning, { names: formatList(running, language) })
        : t.summaryIdle,
    );
  }
  const empty = children.filter((child) => sliderMax(child.balance) < 1).map((child) => child.name);
  parts.push(empty.length ? fill(t.summaryEmpty, { names: formatList(empty, language) }) : t.summaryFine);
  return parts.join(' ');
}

export const INITIAL_STATE = Object.freeze({
  chosen: null,
  nuces: 1,
  busy: null,
  confirm: null,
  status: null,
});

/**
 * Everything the tab shows, from the server's view (undefined while loading,
 * null while Lares is not loaded) and the local state.
 */
export function todayModel(view, state, texts, language) {
  const t = texts.today;
  if (view === undefined) return { message: t.loading };
  if (view === null) return { message: t.notLoaded };
  const children = view.children ?? [];
  if (!children.length) return { message: t.noChildren };

  // Controls only for a parent, as the server says; the server checks again.
  const parent = view.parent === true;
  const busy = Boolean(state.busy);
  const chosen = parent ? (children.find((c) => c.id === state.chosen) ?? children[0]) : null;
  const cards = children.map((child) => {
    const lock = lockKind(child);
    return {
      id: child.id,
      name: child.name,
      color: childColor(child.color),
      facts: cardFacts(child, texts, language),
      chosen: child === chosen,
      controls: parent
        ? {
            take: { text: t.take, label: fill(t.takeLabel, { name: child.name }), disabled: busy },
            give: { text: t.give, label: fill(t.giveLabel, { name: child.name }), disabled: busy },
            use: { text: t.use, label: fill(t.useLabel, { name: child.name }) },
            lock: lock
              ? {
                  kind: lock,
                  text: t[lock],
                  label: fill(t[`${lock}Label`], { name: child.name }),
                  disabled: busy,
                }
              : null,
          }
        : null,
    };
  });
  return {
    summary: summaryText(children, texts, language),
    cards,
    panel: parent ? panelModel(chosen, view.nux ?? {}, state, texts, language) : null,
    status: state.status,
  };
}

function panelModel(child, nux, state, texts, language) {
  const t = texts.today;
  const max = sliderMax(child.balance);
  const nuces = clampNuces(state.nuces, child.balance);
  const busy = Boolean(state.busy);
  const off = max < 1 || busy;
  const uses = [];
  // Without a tablet there is no tablet button at all, not a dead one.
  if (child.tablet) {
    uses.push({
      use: 'release',
      text: fill(t.useTablet, { minutes: formatMinutes(nuces * (nux.minutes ?? 0), texts) }),
      disabled: off,
    });
  }
  uses.push({
    use: 'pay_out',
    text: fill(t.usePocketMoney, {
      money: formatMoney(nuces * (nux.money ?? 0), nux.currency, language),
    }),
    disabled: off,
  });
  const confirm =
    state.confirm && state.confirm.child === child.id
      ? {
          text: fill(t.confirmPayOut, {
            money: formatMoney(state.confirm.nuces * (nux.money ?? 0), nux.currency, language),
            name: child.name,
            nuces: nucesText(state.confirm.nuces, texts),
          }),
          yes: t.confirmYes,
          no: t.confirmNo,
          disabled: busy,
        }
      : null;
  return {
    child: child.id,
    title: fill(t.useFor, { name: child.name }),
    slider: max < 1 ? null : { label: t.slider, min: 1, max, value: nuces, valueText: nucesText(nuces, texts), disabled: busy },
    note: max < 1 ? fill(t.nothingToUse, { name: child.name }) : null,
    uses,
    stop: child.tablet && timeRunning(child) ? { text: t.stop, disabled: busy } : null,
    confirm,
    busy,
  };
}

// -- what a command does with the state ----------------------------------

/** The status line after a command answered; result or the reason. */
export function resultStatus(kind, child, detail, texts, language, nux = {}) {
  const t = texts.today;
  const name = child.name;
  if (detail.error) {
    const reason = errorText(detail.error.code, texts);
    const template =
      { release: t.notReleased, stop: t.notStopped, lock: t.notLocked, unlock: t.notUnlocked }[kind] ??
      t.notBooked;
    return { tone: 'error', text: fill(template, { reason }) };
  }
  const result = detail.result ?? {};
  switch (kind) {
    case 'release': {
      const minutes = formatMinutes(result.minutes, texts);
      const time = formatClock(result.ends_at, language);
      return {
        tone: 'ok',
        text: time
          ? fill(t.releasedUntil, { minutes, name, time })
          : fill(t.released, { minutes, name, left: formatMinutes(result.time_left, texts) }),
      };
    }
    case 'pay_out':
      return {
        tone: 'ok',
        text: fill(t.paidOut, {
          money: formatMoney(result.money ?? 0, nux.currency, language),
          name,
          balance: nucesText(result.balance, texts),
        }),
      };
    case 'stop':
      return { tone: 'ok', text: fill(t.stopped, { name }) };
    case 'lock':
      return { tone: 'ok', text: fill(t.lockedDone, { name }) };
    case 'unlock':
      return { tone: 'ok', text: fill(t.unlockedDone, { name }) };
    default:
      return { tone: 'ok', text: fill(t.booked, { name, balance: nucesText(result.balance, texts) }) };
  }
}

/** The status line while a command is under way. */
export function busyStatus(kind, child, nuces, texts, language, nux = {}) {
  const t = texts.today;
  const name = child.name;
  switch (kind) {
    case 'release':
      return {
        tone: 'busy',
        text: fill(t.releasing, { minutes: formatMinutes(nuces * (nux.minutes ?? 0), texts), name }),
      };
    case 'pay_out':
      return {
        tone: 'busy',
        text: fill(t.payingOut, { money: formatMoney(nuces * (nux.money ?? 0), nux.currency, language), name }),
      };
    case 'stop':
      return { tone: 'busy', text: fill(t.stopping, { name }) };
    // The server answers once the tablet reports the new state, or says
    // after 90 s that it is not confirmed; until then it is under way.
    case 'lock':
      return { tone: 'busy', text: fill(t.locking, { name }) };
    case 'unlock':
      return { tone: 'busy', text: fill(t.unlocking, { name }) };
    default:
      return { tone: 'busy', text: fill(t.booking, { name }) };
  }
}

/** The websocket message for a command of the page. */
export function commandMessage(kind, childId, nuces) {
  switch (kind) {
    case 'release':
      return { type: 'lares/release', child: childId, nuces };
    case 'stop':
      return { type: 'lares/stop_tablet', child: childId };
    case 'lock':
      return { type: 'lares/lock_tablet', child: childId };
    case 'unlock':
      return { type: 'lares/unlock_tablet', child: childId };
    default:
      return { type: 'lares/book', child: childId, use: kind, nuces };
  }
}

// -- the DOM ----------------------------------------------------------------

function element(tag, className) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  return el;
}

function button(className, onClick) {
  const el = element('button', className);
  el.type = 'button';
  el.addEventListener('click', onClick);
  return el;
}

/**
 * The tab in a container. ``callWS`` sends a command and resolves with its
 * result or rejects with ``{code, message}``, as ``hass.callWS`` does.
 */
export class TodayView {
  constructor(container, callWS) {
    this._callWS = callWS;
    this._state = { ...INITIAL_STATE };
    this._cards = new Map();

    this.root = element('div', 'today');
    this._message = element('p', 'empty');
    this._summary = element('p', 'summary');
    this._list = element('ul', 'cards');
    this._buildPanel();
    // Polite: the result of a release may take half a minute to come.
    this._status = element('p', 'status');
    this._status.setAttribute('role', 'status');
    this.root.append(this._message, this._summary, this._list, this._panel, this._status);
    container.append(this.root);
  }

  _buildPanel() {
    this._panel = element('section', 'use');
    this._panelTitle = element('h3');
    this._panelTitle.id = 'use-title';
    this._panel.setAttribute('aria-labelledby', 'use-title');

    this._sliderRow = element('div', 'slider');
    this._sliderLabel = element('label');
    this._sliderLabel.htmlFor = 'nuces';
    this._slider = element('input');
    this._slider.type = 'range';
    this._slider.id = 'nuces';
    this._slider.step = '1';
    this._sliderValue = element('output');
    this._sliderValue.htmlFor = 'nuces';
    this._slider.addEventListener('input', () => {
      this._set({ nuces: Number(this._slider.value), confirm: null });
    });
    this._sliderRow.append(this._sliderLabel, this._slider, this._sliderValue);

    this._note = element('p', 'note');
    this._uses = element('div', 'actions');
    this._useButtons = {};
    for (const use of ['release', 'pay_out']) {
      this._useButtons[use] = button('primary', () => this._use(use));
      this._uses.append(this._useButtons[use]);
    }
    this._stop = button('', () => this._run('stop', this._model.panel.child, 0));
    this._uses.append(this._stop);

    this._confirm = element('div', 'confirm');
    this._confirmText = element('p');
    this._confirmYes = button('primary', () => {
      const { child, nuces } = this._state.confirm;
      this._run('pay_out', child, nuces);
    });
    this._confirmNo = button('', () => {
      this._set({ confirm: null });
      this._useButtons.pay_out.focus();
    });
    const row = element('div', 'actions');
    row.append(this._confirmYes, this._confirmNo);
    this._confirm.append(this._confirmText, row);

    this._panel.append(this._panelTitle, this._sliderRow, this._note, this._uses, this._confirm);
  }

  update(view, texts, language) {
    this._view = view;
    this._texts = texts;
    this._language = language;
    this._render();
  }

  _set(change) {
    this._state = { ...this._state, ...change };
    this._render();
  }

  _child(id) {
    return this._view?.children?.find((child) => child.id === id);
  }

  _use(use) {
    const { child, slider } = this._model.panel;
    if (!slider) return;
    if (use === 'pay_out') {
      // Money leaves the house: asked once before it is booked.
      this._set({ confirm: { child, nuces: slider.value } });
      this._confirmYes.focus();
      return;
    }
    this._run(use, child, slider.value);
  }

  async _run(kind, childId, nuces) {
    const child = this._child(childId);
    if (!child || this._state.busy) return;
    const nux = this._view.nux ?? {};
    this._set({
      busy: { kind, child: childId },
      confirm: null,
      status: busyStatus(kind, child, nuces, this._texts, this._language, nux),
    });
    let detail;
    try {
      detail = { result: await this._callWS(commandMessage(kind, childId, nuces)) };
    } catch (error) {
      detail = { error: { code: error?.code } };
    }
    this._set({
      busy: null,
      status: resultStatus(kind, child, detail, this._texts, this._language, nux),
    });
  }

  _render() {
    if (!this._texts) return;
    const model = todayModel(this._view, this._state, this._texts, this._language);
    this._model = model;
    // textContent, never innerHTML: names are not trusted markup.
    this._message.hidden = !model.message;
    this._message.textContent = model.message ?? '';
    this._summary.hidden = !model.summary;
    this._summary.textContent = model.summary ?? '';
    this._renderCards(model.cards ?? []);
    this._renderPanel(model.panel);
    const status = model.message ? null : model.status;
    this._status.textContent = status?.text ?? '';
    this._status.dataset.tone = status?.tone ?? '';
    this.root.setAttribute('aria-busy', String(Boolean(model.panel?.busy)));
  }

  _renderCards(cards) {
    const ids = cards.map((card) => card.id);
    for (const [id, card] of this._cards) {
      if (!ids.includes(id)) {
        card.li.remove();
        this._cards.delete(id);
      }
    }
    const order = [...this._list.children];
    cards.forEach((model, index) => {
      let card = this._cards.get(model.id);
      if (!card) {
        card = this._buildCard(model.id);
        this._cards.set(model.id, card);
      }
      // Moved only when out of place, so focus stays on an unmoved button.
      if (order[index] !== card.li) this._list.insertBefore(card.li, this._list.children[index] ?? null);
      this._updateCard(card, model);
    });
  }

  _buildCard(id) {
    const li = element('li', 'card');
    const head = element('div', 'card-head');
    const dot = element('span', 'dot');
    dot.setAttribute('aria-hidden', 'true');
    const name = element('h3');
    head.append(dot, name);
    const facts = element('dl');
    const controls = element('div', 'actions');
    const take = button('', () => this._run('take', id, 1));
    const give = button('', () => this._run('give', id, 1));
    const use = button('', () => {
      this._set({ chosen: id, confirm: null });
      if (this._sliderRow.hidden) this._panel.focus();
      else this._slider.focus();
    });
    const card = { li, dot, name, facts, controls, take, give, use, lockKind: null };
    // Sends what the button said when it was drawn: lock or unlock, no toggle.
    card.lock = button('', () => {
      if (card.lockKind) this._run(card.lockKind, id, 0);
    });
    controls.append(take, give, use, card.lock);
    li.append(head, facts, controls);
    return card;
  }

  _updateCard(card, model) {
    card.dot.style.setProperty('background', model.color);
    card.name.textContent = model.name;
    card.li.dataset.chosen = String(model.chosen);
    const rows = [];
    for (const fact of model.facts) {
      const dt = element('dt');
      dt.textContent = fact.label;
      const dd = element('dd');
      dd.textContent = fact.value;
      rows.push(dt, dd);
    }
    card.facts.replaceChildren(...rows);
    card.controls.hidden = !model.controls;
    if (!model.controls) return;
    for (const key of ['take', 'give', 'use']) {
      const spec = model.controls[key];
      card[key].textContent = spec.text;
      card[key].setAttribute('aria-label', spec.label);
      card[key].disabled = Boolean(spec.disabled);
    }
    card.use.setAttribute('aria-pressed', String(model.chosen));
    const lock = model.controls.lock;
    card.lockKind = lock?.kind ?? null;
    card.lock.hidden = !lock;
    if (lock) {
      card.lock.textContent = lock.text;
      card.lock.setAttribute('aria-label', lock.label);
      card.lock.disabled = Boolean(lock.disabled);
    }
  }

  _renderPanel(panel) {
    this._panel.hidden = !panel;
    if (!panel) return;
    this._panel.tabIndex = -1;
    this._panelTitle.textContent = panel.title;

    this._sliderRow.hidden = !panel.slider;
    if (panel.slider) {
      this._sliderLabel.textContent = panel.slider.label;
      this._slider.min = String(panel.slider.min);
      this._slider.max = String(panel.slider.max);
      this._slider.value = String(panel.slider.value);
      this._slider.disabled = panel.slider.disabled;
      this._slider.setAttribute('aria-valuetext', panel.slider.valueText);
      this._sliderValue.textContent = panel.slider.valueText;
    }
    this._note.hidden = !panel.note;
    this._note.textContent = panel.note ?? '';

    for (const [use, el] of Object.entries(this._useButtons)) {
      const spec = panel.uses.find((u) => u.use === use);
      el.hidden = !spec;
      if (!spec) continue;
      el.textContent = spec.text;
      el.disabled = spec.disabled;
    }
    this._stop.hidden = !panel.stop;
    if (panel.stop) {
      this._stop.textContent = panel.stop.text;
      this._stop.disabled = panel.stop.disabled;
    }

    this._confirm.hidden = !panel.confirm;
    if (panel.confirm) {
      this._confirmText.textContent = panel.confirm.text;
      this._confirmYes.textContent = panel.confirm.yes;
      this._confirmNo.textContent = panel.confirm.no;
      this._confirmYes.disabled = panel.confirm.disabled;
    }
  }
}
