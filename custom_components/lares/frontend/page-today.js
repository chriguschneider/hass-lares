// The tab Today (ADR-0006), in the order of the family design: the status
// field, what needs a parent, a box per child, and for parents one slider
// with a button per use.
//
// todayModel() decides everything that is shown from the view the server
// sent (ADR-0004) and the local state; TodayView only puts it into the DOM.
// So every rule can be tested in Node, without a browser.

import { symbol } from './symbols.js';
import { fill } from './texts.js';

// Pages of Home Assistant an empty state or an entry of Needs you leads to
// (docs/upstream.md, "The frontend of Home Assistant").
export const SETTINGS_PATH = '/config/integrations/integration/lares';
export const FAMILY_LINK_PATH = '/config/integrations/integration/familylink';

// The ten colours for people of the design rules, all dark enough for white
// text. Never the only sign: the name always stands next to it.
export const CHILD_COLORS = [
  '#C2185B',
  '#C62828',
  '#D84315',
  '#B26A00',
  '#2E7D32',
  '#00796B',
  '#1565C0',
  '#5E4BB5',
  '#6D4C41',
  '#546E7A',
];

// Neighbours in the list look alike, so children that follow each other are
// spread through this order (the first three: pink, teal, violet).
const COLOR_ORDER = [0, 5, 7, 3, 6, 1, 4, 2, 8, 9];

export function childColor(index) {
  const place = Math.abs(Number(index) || 0) % CHILD_COLORS.length;
  return CHILD_COLORS[COLOR_ORDER[place]];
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

// -- formats ------------------------------------------------------------------
//
// Numbers and times follow the settings of the user in Home Assistant
// (hass.locale), as the frontend does it (docs/upstream.md, "The frontend of
// Home Assistant"). A plain language tag stands for those settings at their
// default, "language".

/** {language, number_format, time_format} from a locale or a language tag. */
export function asLocale(locale) {
  if (typeof locale === 'string') return { language: locale };
  return { ...locale, language: locale?.language ?? 'en' };
}

// The locales the frontend formats numbers with, per number_format.
const NUMBER_LOCALES = {
  comma_decimal: ['en-US', 'en'],
  decimal_comma: ['de', 'es', 'it'],
  space_comma: ['fr', 'sv', 'cs'],
  quote_decimal: ['de-CH'],
};

export function numberFormat(locale, options = {}) {
  const l = asLocale(locale);
  switch (l.number_format) {
    case 'system':
      return new Intl.NumberFormat(undefined, options);
    case 'none':
      return new Intl.NumberFormat('en-US', { ...options, useGrouping: false });
    default:
      return new Intl.NumberFormat(NUMBER_LOCALES[l.number_format] ?? l.language, options);
  }
}

/** Whether times are written with AM and PM, as the frontend decides it. */
export function usesAmPm(locale) {
  const l = asLocale(locale);
  if (l.time_format === '12') return true;
  if (l.time_format === '24') return false;
  const test = l.time_format === 'system' ? undefined : l.language;
  return new Date('January 1, 2023 22:00:00').toLocaleString(test).includes('10');
}

/** Options for Intl.DateTimeFormat with the hour cycle of the user. */
export function timeOptions(locale, options) {
  return { ...options, hourCycle: usesAmPm(locale) ? 'h12' : 'h23' };
}

/** The time of day of an ISO timestamp, or null. */
export function formatClock(iso, locale) {
  if (!iso) return null;
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return null;
  const l = asLocale(locale);
  return new Intl.DateTimeFormat(l.language, timeOptions(l, { hour: '2-digit', minute: '2-digit' })).format(date);
}

export function formatMoney(amount, currency, locale) {
  const value = Math.round(amount * 100) / 100;
  if (currency) {
    try {
      return numberFormat(locale, { style: 'currency', currency }).format(value);
    } catch {
      // An unknown code: the number and the code as they are.
    }
  }
  const number = numberFormat(locale, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(value);
  return currency ? `${number} ${currency}` : number;
}

function formatList(names, locale) {
  try {
    return new Intl.ListFormat(asLocale(locale).language, { type: 'conjunction' }).format(names);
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

/**
 * Time given is running on the child's tablet: it has an end by the clock.
 * A daily limit with minutes left runs by use and has nothing to stop.
 */
export function timeRunning(child) {
  return Boolean(child?.tablet?.ends_at);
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

/** The text for the code of a refusal; values fill in its numbers. */
export function errorText(code, texts, values = {}) {
  return fill(Object.hasOwn(texts.errors, code) ? texts.errors[code] : texts.errors.other, values);
}

/**
 * The line of the time in words: what runs and until when, the rest of the
 * daily limit, no time, or unknown. Never 0 for unknown.
 */
export function timeLeftText(tablet, texts, locale) {
  const t = texts.today;
  const minutes = tablet?.time_left;
  if (minutes === null || minutes === undefined) return t.unknown;
  if (!tablet.ends_at) return minutes > 0 ? fill(t.leftOfLimit, { left: formatMinutes(minutes, texts) }) : t.noTime;
  const time = formatClock(tablet.ends_at, locale);
  const length = Number(tablet.length);
  // "20 of 30 min": both as plain minutes, so the two numbers compare.
  if (time && length > 0) {
    return fill(t.leftOfUntil, { left: Math.max(0, Math.round(minutes)), length: Math.round(length), time });
  }
  const left = formatMinutes(minutes, texts);
  return time ? fill(t.leftUntil, { left, time }) : fill(t.left, { left });
}

/** Label and value for each line of a card. Without a tablet, no tablet lines. */
export function cardFacts(child, texts, locale) {
  const t = texts.today;
  const facts = [{ key: 'balance', label: t.balance, value: nucesText(child.balance, texts) }];
  const tablet = child.tablet;
  if (!tablet) return facts;
  facts.push(
    { key: 'timeLeft', label: t.timeLeft, value: timeLeftText(tablet, texts, locale) },
    { key: 'screenTime', label: t.screenTime, value: formatMinutes(tablet.screen_time_today, texts) },
    { key: 'bedtime', label: t.bedtime, value: formatClock(tablet.bedtime, locale) ?? t.unknown },
  );
  return facts;
}

/**
 * How many tablets are on: with one the time it has left, with several when
 * the first of them ends. Without the number it needs, only the count.
 */
export function runningText(running, texts, locale) {
  const t = texts.today;
  if (!running.length) return t.summaryIdle;
  if (running.length === 1) {
    const left = running[0].tablet.time_left;
    return left === null || left === undefined
      ? t.summaryOneOn
      : fill(t.summaryOne, { left: formatMinutes(left, texts) });
  }
  const first = running
    .map((child) => new Date(child.tablet.ends_at))
    .filter((date) => !Number.isNaN(date.getTime()))
    .sort((a, b) => a - b)[0];
  const n = running.length;
  return first ? fill(t.summaryMany, { n, time: formatClock(first.toISOString(), locale) }) : fill(t.summaryManyOn, { n });
}

/**
 * The second line of the status field: what runs, and who has no Nuces. A
 * child without Nuces is normal, not something that needs a parent.
 */
export function summaryText(children, texts, locale) {
  const t = texts.today;
  const parts = [];
  if (children.some((child) => child.tablet)) parts.push(runningText(children.filter(timeRunning), texts, locale));
  const empty = children.filter((child) => sliderMax(child.balance) < 1).map((child) => child.name);
  if (empty.length) parts.push(fill(t.summaryEmpty, { names: formatList(empty, locale) }));
  return parts.join(' ');
}

/** The first letter of a name, for the round mark of a child. */
export function letterOf(name) {
  return (Array.from(String(name ?? '').trim())[0] ?? '?').toLocaleUpperCase();
}

/**
 * The share of the running release that is left, 0 to 1; null without a
 * release or when its length is not known, so no bar is drawn at all.
 */
export function barShare(tablet) {
  const length = Number(tablet?.length);
  if (!tablet?.ends_at || !(length > 0) || tablet.time_left === null || tablet.time_left === undefined) {
    return null;
  }
  return Math.min(1, Math.max(0, tablet.time_left / length));
}

/**
 * The bar of a card: empty while no time runs, so the boxes of children with
 * a tablet look alike; null without a tablet, while the time left is unknown
 * (an empty bar would say 0), or when the length of the running release is
 * not known.
 */
export function cardBar(child) {
  const left = child?.tablet?.time_left;
  if (left === null || left === undefined) return null;
  return timeRunning(child) ? barShare(child.tablet) : 0;
}

/**
 * The box This week of Today: what all children together received and spent
 * on what, from the answer of `lares/week`. Null while it loads; a line that
 * says so when it failed.
 */
export function weekBox(week, texts) {
  const t = texts.today;
  if (week === undefined) return null;
  if (week === null) return { title: t.weekTitle, rows: [], failed: t.weekFailed };
  const sum = (key) => (week.children ?? []).reduce((total, entry) => total + (Number(entry[key]) || 0), 0);
  return {
    title: t.weekTitle,
    rows: [
      { key: 'received', label: t.weekReceived, value: nucesText(sum('received'), texts) },
      { key: 'tablet', label: t.weekTablet, value: nucesText(sum('spent'), texts) },
      { key: 'pocket_money', label: t.weekPocketMoney, value: nucesText(sum('paid_out'), texts) },
    ],
    failed: null,
  };
}

/** A tablet that says nothing at all: every value unknown. */
export function givesNoValues(child) {
  const tablet = child?.tablet;
  if (!tablet) return false;
  return ['time_left', 'ends_at', 'screen_time_today', 'bedtime', 'locked'].every(
    (key) => tablet[key] === null || tablet[key] === undefined,
  );
}

/** The entries of Needs you, for a parent: tablets that give no values. */
export function needsModel(children, texts, connectionProblem = false) {
  const t = texts.today;
  const action = { text: t.openFamilyLink, path: FAMILY_LINK_PATH };
  // The whole connection first: it explains the tablets that follow.
  const connection = connectionProblem
    ? [
        {
          id: 'connection',
          letter: '!',
          color: childColor(0),
          title: t.connectionProblem,
          line: t.connectionProblemWhy,
          action,
        },
      ]
    : [];
  return [
    ...connection,
    ...children.filter(givesNoValues).map((child) => ({
      id: child.id,
      letter: letterOf(child.name),
      color: childColor(child.color),
      title: fill(t.noValues, { name: child.name }),
      line: t.noValuesWhy,
      action,
    })),
  ];
}

/**
 * The status field: how things are in one sentence, and the second line.
 * ``since`` is the time of the last view when it is old; then the status says
 * so, and what is shown stays.
 */
export function statusModel(children, needs, texts, locale, since) {
  const t = texts.today;
  const line = summaryText(children, texts, locale);
  if (since) {
    const time = formatClock(since instanceof Date ? since.toISOString() : since, locale);
    return { tone: 'notice', symbol: 'clock-alert-outline', title: fill(t.stale, { time }), line };
  }
  if (needs.length) return { tone: 'notice', symbol: 'alert-circle-outline', title: t.needsSomething, line };
  return { tone: 'ok', symbol: 'check', title: t.allWell, line };
}

// The answer shows where the button was pressed: − and + beside the balance,
// lock and unlock above the buttons of the card, the rest in the panel.
const BALANCE_COMMANDS = ['take', 'give'];
const CARD_COMMANDS = ['lock', 'unlock'];
export function placeOf(kind) {
  if (BALANCE_COMMANDS.includes(kind)) return 'balance';
  return CARD_COMMANDS.includes(kind) ? 'card' : 'panel';
}

// How long a good answer of a card stays; the balance or the lock shows it
// already. Errors stay until the next press.
export const ANSWER_FOR = 4000;

/** Whether an answer goes away by itself after ANSWER_FOR. */
export function fadesAway(status) {
  return (status?.place === 'balance' || status?.place === 'card') && status.tone === 'ok';
}

/** The state once an answer went away, unless a newer one took its place. */
export function fadedState(state, childId, status) {
  if (state.status?.[childId] !== status) return state;
  const next = { ...state.status };
  delete next[childId];
  return { ...state, status: next };
}

/** How far the slider is filled, 0 to 100, for the track left of the thumb. */
export function sliderFill(value, min, max) {
  if (!(max > min)) return 100;
  return Math.round((Math.min(Math.max(value, min), max) - min) / (max - min) * 100);
}
// Commands that book Nuces: when the answer is lost, nobody knows whether.
const BOOKING_COMMANDS = ['release', 'pay_out', 'give', 'take'];
// Uses of the slider; after one the slider starts again at 1.
const SLIDER_COMMANDS = ['release', 'pay_out'];

/**
 * ``busy`` and ``status`` are per child: while a release for Alex waits for
 * Google, Sam's buttons work (ADR-0005). A status is {tone, text, place}.
 */
export const INITIAL_STATE = Object.freeze({
  chosen: null,
  nuces: 1,
  busy: Object.freeze({}),
  confirm: null,
  status: Object.freeze({}),
  week: undefined, // the answer of lares/week; undefined while loading, null when it failed
});

const isBusy = (state, childId) => Boolean(state.busy?.[childId]);

/**
 * Whether the rules leave a child something to use Nuces for. Without one,
 * and without time to stop (hasPanel), there is no Use button and no box for
 * that child, rather than a button that only leads to a note.
 */
export function hasUse(child, rules = {}) {
  return (Boolean(child?.tablet) && rules.tablet !== false) || rules.pocket_money !== false;
}

/**
 * Whether a child gets the box to use Nuces: with a use, or while time runs
 * on its tablet, so that Stop stays within reach with both uses off.
 */
export function hasPanel(child, rules = {}) {
  return hasUse(child, rules) || timeRunning(child);
}

function statusAt(state, childId, place) {
  const status = state.status?.[childId];
  return status && status.place === place ? status : null;
}

/**
 * Everything the tab shows, from the server's view (undefined while loading,
 * null while Lares is not loaded), the local state, and the time of the last
 * view when it is old (``since``).
 */
export function todayModel(view, state, texts, locale, since = null) {
  const t = texts.today;
  if (view === undefined) return { loading: true };
  const settings = { text: t.openSettings, path: SETTINGS_PATH };
  if (view === null) return { empty: { text: t.notLoaded, action: settings } };
  const children = view.children ?? [];
  if (!children.length) return { empty: { text: t.noChildren, action: settings } };

  // Controls only for a parent, as the server says; the server checks again.
  const parent = view.parent === true;
  const needs = parent ? needsModel(children, texts, view.connection_problem === true) : [];
  const rules = view.rules ?? {};
  const usable = children.filter((c) => hasPanel(c, rules));
  const chosen = parent ? (usable.find((c) => c.id === state.chosen) ?? usable[0] ?? null) : null;
  const cards = children.map((child) => {
    const lock = lockKind(child);
    const busy = isBusy(state, child.id);
    const facts = cardFacts(child, texts, locale);
    const fact = (key) => facts.find((f) => f.key === key) ?? null;
    // An error after − or + is too long for beside the balance: it stands
    // where the answer to Lock does, above the buttons.
    const atBalance = statusAt(state, child.id, 'balance');
    const balanceError = atBalance?.tone === 'error' ? atBalance : null;
    return {
      id: child.id,
      name: child.name,
      letter: letterOf(child.name),
      color: childColor(child.color),
      facts,
      balance: {
        number: numberFormat(locale).format(child.balance),
        unit: child.balance === 1 || child.balance === -1 ? t.unitOne : t.unitOther,
        label: fact('balance').value,
      },
      timeLeft: fact('timeLeft'),
      bar: cardBar(child),
      lines: [fact('screenTime'), fact('bedtime')]
        .filter(Boolean)
        .map((f) => fill(t.fact, { label: f.label, value: f.value })),
      locked: child.tablet?.locked === true ? t.locked : null,
      chosen: child === chosen,
      // The button that was pressed turns while its command runs.
      pressed: parent ? (state.busy?.[child.id] ?? null) : null,
      controls: parent
        ? {
            take: { symbol: 'minus', label: fill(t.takeLabel, { name: child.name }), disabled: busy },
            give: { symbol: 'plus', label: fill(t.giveLabel, { name: child.name }), disabled: busy },
            use: usable.includes(child) ? { text: t.use, label: fill(t.useLabel, { name: child.name }) } : null,
            lock: lock
              ? {
                  kind: lock,
                  symbol: lock === 'lock' ? 'lock' : 'lock-open-variant',
                  text: t[lock],
                  working: t.working[lock],
                  label: fill(t[`${lock}Label`], { name: child.name }),
                  // Locking ends the running bonus for good (docs/upstream.md),
                  // so the parent reads it before the tap, not after.
                  note: lock === 'lock' && timeRunning(child) ? t.lockEndsTime : null,
                  disabled: busy,
                }
              : null,
          }
        : null,
      answer: parent && !balanceError ? atBalance : null,
      status: parent ? (balanceError ?? statusAt(state, child.id, 'card')) : null,
    };
  });
  return {
    status: statusModel(children, needs, texts, locale, since),
    needs: needs.length ? { title: t.needsYou, items: needs } : null,
    cards,
    panel: chosen ? panelModel(chosen, view.nux ?? {}, rules, state, texts, locale) : null,
    week: weekBox(state.week, texts),
    busy: children.some((child) => isBusy(state, child.id)),
  };
}

function panelModel(child, nux, rules, state, texts, locale) {
  const t = texts.today;
  const max = sliderMax(child.balance);
  const nuces = clampNuces(state.nuces, child.balance);
  const busy = isBusy(state, child.id);
  const uses = [];
  // A release counts only once the tablet shows more time than before
  // (ADR-0005), so without a known time left the server refuses it
  // (time_left_unknown): the button is off and the note says why.
  let tabletOff = false;
  // Nothing to spend: no use buttons at all, the note says why.
  if (max >= 1) {
    // Without a tablet, or with the use off in the rules, there is no tablet
    // button at all, not a dead one. The server refuses it all the same.
    if (child.tablet && rules.tablet !== false) {
      tabletOff = child.tablet.time_left === null || child.tablet.time_left === undefined;
      uses.push({
        use: 'release',
        text: fill(t.useTablet, { minutes: formatMinutes(nuces * (nux.minutes ?? 0), texts) }),
        working: t.working.release,
        disabled: busy || tabletOff,
        explained: tabletOff,
      });
    }
    if (rules.pocket_money !== false) {
      uses.push({
        use: 'pay_out',
        text: fill(t.usePocketMoney, {
          money: formatMoney(nuces * (nux.money ?? 0), nux.currency, locale),
        }),
        working: t.working.pay_out,
        disabled: busy,
      });
    }
  }
  const confirm =
    state.confirm && state.confirm.child === child.id
      ? {
          text: fill(t.confirmPayOut, {
            money: formatMoney(state.confirm.nuces * (nux.money ?? 0), nux.currency, locale),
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
    slider:
      max < 1 || !uses.length
        ? null
        : {
            label: t.slider,
            min: 1,
            max,
            value: nuces,
            valueText: nucesText(nuces, texts),
            fill: sliderFill(nuces, 1, max),
            disabled: busy,
          },
    // A child without any use and without time to stop has no box (hasPanel).
    note:
      max < 1
        ? fill(t.nothingToUse, { name: child.name })
        : tabletOff
          ? fill(t.tabletNoTimeLeft, { name: child.name })
          : null,
    uses,
    stop: child.tablet && timeRunning(child) ? { text: t.stop, working: t.working.stop, disabled: busy } : null,
    confirm,
    // The question cleared the old answer (askedState); none stands under it.
    status: confirm ? null : statusAt(state, child.id, 'panel'),
    busy,
    pressed: state.busy?.[child.id] ?? null,
  };
}

// -- what a command does with the state ----------------------------------

// What home-assistant-js-websocket rejects with when the connection is lost,
// for example by a restart (docs/upstream.md, "The frontend of Home
// Assistant").
const ERR_CONNECTION_LOST = 3;
export const CONNECTION_LOST = 'connection_lost';

/** The code of a rejected command: the server's code, or connection_lost. */
export function errorCode(error) {
  const code = typeof error === 'number' ? error : (error?.error?.code ?? error?.code);
  return code === ERR_CONNECTION_LOST ? CONNECTION_LOST : code;
}

/**
 * The numbers a refusal names, as the server sent them in
 * translation_placeholders (page.py): what is left of the limit of the day.
 */
export function refusalValues(placeholders, texts) {
  const values = {};
  const minutes = Number(placeholders?.minutes_left);
  const nuces = Number(placeholders?.nuces_left);
  if (Number.isFinite(minutes)) values.minutes = formatMinutes(minutes, texts);
  if (Number.isFinite(nuces)) values.nuces = nucesText(nuces, texts);
  return values;
}

/** The status line after a command answered; result or the reason. */
export function resultStatus(kind, child, detail, texts, locale, nux = {}) {
  const t = texts.today;
  const name = child.name;
  const place = placeOf(kind);
  if (detail.error) {
    const code = detail.error.code;
    if (code === CONNECTION_LOST && BOOKING_COMMANDS.includes(kind)) {
      return { tone: 'error', text: fill(t.unknownIfBooked, { name }), place };
    }
    const reason = errorText(code, texts, refusalValues(detail.error.placeholders, texts));
    const template =
      { release: t.notReleased, stop: t.notStopped, lock: t.notLocked, unlock: t.notUnlocked }[kind] ??
      t.notBooked;
    return { tone: 'error', text: fill(template, { reason }), place };
  }
  const result = detail.result ?? {};
  switch (kind) {
    case 'release': {
      const minutes = formatMinutes(result.minutes, texts);
      const time = formatClock(result.ends_at, locale);
      return {
        tone: 'ok',
        text: time
          ? fill(t.releasedUntil, { minutes, name, time })
          : fill(t.released, { minutes, name, left: formatMinutes(result.time_left, texts) }),
        place,
      };
    }
    case 'pay_out':
      return {
        tone: 'ok',
        text: fill(t.paidOut, {
          money: formatMoney(result.money ?? 0, nux.currency, locale),
          name,
          balance: nucesText(result.balance, texts),
        }),
        place,
      };
    case 'stop':
      // Only what the tablet reported: accepted is not yet stopped.
      return { tone: 'ok', text: fill(result.stopped === false ? t.stopNotSeen : t.stopped, { name }), place };
    case 'lock':
      return { tone: 'ok', text: fill(t.lockedDone, { name }), place };
    case 'unlock':
      return { tone: 'ok', text: fill(t.unlockedDone, { name }), place };
    // Short, beside the balance that shows the new number already.
    case 'take':
      return { tone: 'ok', text: t.taken, place };
    default:
      return { tone: 'ok', text: t.given, place };
  }
}

/** The status line while a command is under way. */
export function busyStatus(kind, child, nuces, texts, locale, nux = {}) {
  const t = texts.today;
  const name = child.name;
  const place = placeOf(kind);
  switch (kind) {
    case 'release':
      return {
        tone: 'busy',
        text: fill(t.releasing, { minutes: formatMinutes(nuces * (nux.minutes ?? 0), texts), name }),
        place,
      };
    case 'pay_out':
      return {
        tone: 'busy',
        text: fill(t.payingOut, { money: formatMoney(nuces * (nux.money ?? 0), nux.currency, locale), name }),
        place,
      };
    case 'stop':
      return { tone: 'busy', text: fill(t.stopping, { name }), place };
    // The server answers once the tablet reports the new state, or says
    // after 90 s that it is not confirmed; until then it is under way.
    case 'lock':
      return { tone: 'busy', text: fill(t.locking, { name }), place };
    case 'unlock':
      return { tone: 'busy', text: fill(t.unlocking, { name }), place };
    default:
      return { tone: 'busy', text: t.booking, place };
  }
}

/** The state once a command started. */
export function startedState(state, kind, childId, status) {
  return {
    ...state,
    busy: { ...state.busy, [childId]: kind },
    confirm: state.confirm?.child === childId ? null : state.confirm,
    status: { ...state.status, [childId]: status },
  };
}

/** The state once a command answered; a used slider starts again at 1. */
export function finishedState(state, kind, childId, status, ok) {
  const busy = { ...state.busy };
  delete busy[childId];
  const reset = ok && SLIDER_COMMANDS.includes(kind) && (state.chosen ?? childId) === childId;
  return {
    ...state,
    busy,
    nuces: reset ? 1 : state.nuces,
    status: { ...state.status, [childId]: status },
  };
}

/**
 * The state once the question before paying out is asked. It clears the old
 * answer of the panel, which would otherwise be back after Cancel.
 */
export function askedState(state, childId, nuces) {
  const status = { ...state.status };
  if (status[childId]?.place === 'panel') delete status[childId];
  return { ...state, confirm: { child: childId, nuces }, status };
}

/** The state once a parent picks a child with Use: another child starts at 1. */
export function chosenState(state, childId, current) {
  return {
    ...state,
    chosen: childId,
    nuces: childId === current ? state.nuces : 1,
    confirm: null,
  };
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

// Nothing for the first second, then quiet grey shapes (the family design):
// a quick answer does not flash.
export const LOADING_DELAY = 1000;

export function element(tag, className) {
  const el = document.createElement(tag);
  if (className) el.className = className;
  return el;
}

/**
 * Short text for the eye, whole words for screen readers: "+1" is shown and
 * "+1 Nux" is read (the class sr of style.js keeps it out of sight).
 */
export function spoken(className, shownText, saidText) {
  const el = element('span', className);
  const seen = element('span');
  seen.setAttribute('aria-hidden', 'true');
  seen.textContent = shownText;
  const said = element('span', 'sr');
  said.textContent = saidText;
  el.append(seen, said);
  return el;
}

export function button(className, onClick) {
  const el = element('button', className);
  el.type = 'button';
  el.addEventListener('click', () => {
    if (el.getAttribute('aria-disabled') !== 'true') onClick();
  });
  return el;
}

// Off without `disabled`: a disabled button loses the keyboard focus, and
// the focus must stay where the parent pressed (+ and − in a row).
export function setOff(el, off) {
  el.setAttribute('aria-disabled', String(Boolean(off)));
}

// The button that was pressed turns while its command runs; design.js draws it.
function setBusy(el, busy) {
  el.dataset.busy = String(Boolean(busy));
}

function answerLine() {
  // Polite: the result of a release may take half a minute to come.
  const el = element('p', 'answer');
  el.setAttribute('role', 'status');
  return el;
}

export function showAnswer(el, status) {
  el.textContent = status?.text ?? '';
  el.dataset.tone = status?.tone ?? '';
  // design.js marks an error with the class problem; style.js draws a cross
  // beside it and a check mark beside a good one, never colour alone.
  const tone = { error: ' problem', ok: ' done' }[status?.tone] ?? '';
  el.className = `answer${tone}`;
}

/**
 * The words of a button, and in the same place what it says while its
 * command runs. Only the one shown takes room (style.js), so the button is as
 * wide as what it says now; only that one is read out.
 */
export function wordsIn(el) {
  const words = element('span', 'words');
  const idle = element('span');
  const working = element('span', 'working');
  words.append(idle, working);
  el.append(words);
  return { words, idle, working };
}

export function showWords(w, text, working, busy) {
  w.idle.textContent = text;
  w.working.textContent = working;
  w.words.className = busy ? 'words running' : 'words';
  w.idle.setAttribute('aria-hidden', String(Boolean(busy)));
  w.working.setAttribute('aria-hidden', String(!busy));
}

/** Grey shapes while loading, shown only after LOADING_DELAY. */
export class Placeholder {
  constructor(shapes) {
    this.el = element('div', 'placeholder');
    this.el.hidden = true;
    this.el.setAttribute('aria-busy', 'true');
    for (const shape of shapes) this.el.append(element('div', `loading ${shape}`));
    this._timer = null;
  }

  show(loading, label) {
    this.el.setAttribute('aria-label', label ?? '');
    if (!loading) {
      clearTimeout(this._timer);
      this._timer = null;
      this.el.hidden = true;
      return;
    }
    if (this._timer || !this.el.hidden) return;
    this._timer = setTimeout(() => {
      this._timer = null;
      this.el.hidden = false;
    }, LOADING_DELAY);
  }
}

/** Empty: the colour icon, one sentence, one button that leads on. */
export class EmptyState {
  constructor(icon, navigate) {
    this.el = element('div', 'empty box');
    const img = element('img');
    img.alt = '';
    if (icon) img.src = icon;
    this._text = element('p');
    this._action = button('button main', () => {
      if (this._target) navigate?.(this._target);
    });
    this.el.append(img, this._text, this._action);
  }

  show(empty) {
    this.el.hidden = !empty;
    if (!empty) return;
    this._text.textContent = empty.text;
    this._target = empty.action ?? null;
    this._action.hidden = !empty.action;
    this._action.textContent = empty.action?.text ?? '';
  }
}

/**
 * The tab in a container. ``callWS`` sends a command and resolves with its
 * result or rejects, as ``hass.callWS`` does. ``options``: ``navigate`` for
 * the buttons that lead on, ``icon`` the address of the colour icon, and
 * ``memory``, an object that outlives the view, so the chosen child and the
 * slider survive when Home Assistant builds the page again.
 */
export class TodayView {
  constructor(container, callWS, options = {}) {
    this._callWS = callWS;
    this._navigate = options.navigate;
    this._memory = options.memory ?? {};
    const saved = this._memory.today ?? {};
    this._state = { ...INITIAL_STATE, chosen: saved.chosen ?? null, nuces: saved.nuces ?? 1 };
    this._cards = new Map();
    this._narrow = false;
    this._since = null;

    this.root = element('div', 'view today');
    this._placeholder = new Placeholder(['status', 'child', 'child', 'child']);
    this._empty = new EmptyState(options.icon, this._navigate);
    this._buildStatus();
    this._buildNeeds();
    this._kids = element('div', 'kids');
    this._buildPanel();
    this._buildWeek();
    // Below the children: the box to use Nuces and the week, beside each
    // other while both fit (style.js).
    this._bottom = element('div', 'bottom');
    this._bottom.append(this._panel, this._week);
    this._weekRequests = 0;
    this.root.append(this._placeholder.el, this._empty.el, this._status, this._needs, this._kids, this._bottom);
    container.append(this.root);
  }

  _buildWeek() {
    this._week = element('section', 'box week');
    this._weekTitle = element('h2');
    this._weekTitle.id = 'week-title';
    this._week.setAttribute('aria-labelledby', 'week-title');
    this._weekFailed = element('p', 'small');
    this._weekRows = element('div');
    this._week.append(this._weekTitle, this._weekFailed, this._weekRows);
  }

  /** The number of entries under Needs you, for the tab. */
  get needsCount() {
    return this._model?.needs?.items.length ?? 0;
  }

  _buildStatus() {
    this._status = element('div', 'status');
    this._statusMark = element('span', 'mark');
    this._statusMark.setAttribute('aria-hidden', 'true');
    const text = element('div');
    this._statusTitle = element('strong');
    this._statusLine = element('span', 'small');
    text.append(this._statusTitle, this._statusLine);
    this._status.append(this._statusMark, text);
  }

  _buildNeeds() {
    this._needs = element('section', 'box needs');
    this._needsTitle = element('h2');
    this._needsTitle.id = 'needs-title';
    this._needs.setAttribute('aria-labelledby', 'needs-title');
    this._needsList = element('div');
    this._needs.append(this._needsTitle, this._needsList);
  }

  _buildPanel() {
    this._panel = element('section', 'box use');
    this._panelTitle = element('h2');
    this._panelTitle.id = 'use-title';
    this._panel.setAttribute('aria-labelledby', 'use-title');

    this._sliderRow = element('div', 'slider');
    this._sliderLabel = element('label');
    this._sliderLabel.htmlFor = 'nuces';
    this._slider = element('input');
    this._slider.type = 'range';
    this._slider.id = 'nuces';
    this._slider.step = '1';
    this._sliderValue = element('output', 'value');
    this._sliderValue.htmlFor = 'nuces';
    this._slider.addEventListener('input', () => {
      this._set({ nuces: Number(this._slider.value), confirm: null });
    });
    this._sliderRow.append(this._sliderLabel, this._slider, this._sliderValue);

    this._note = element('p', 'small');
    this._note.id = 'use-note';
    this._uses = element('div', 'actions');
    this._useButtons = {};
    this._useWords = {};
    for (const use of ['release', 'pay_out']) {
      this._useButtons[use] = button('button', () => this._use(use));
      this._useWords[use] = wordsIn(this._useButtons[use]);
      this._uses.append(this._useButtons[use]);
    }
    this._stop = button('button', () => this._run('stop', this._model.panel.child, 0));
    this._stopWords = wordsIn(this._stop);
    this._uses.append(this._stop);

    // In place of the buttons: money that leaves the house cannot be undone.
    this._confirm = element('div', 'confirm');
    this._confirmText = element('p');
    this._confirmYes = button('button main', () => {
      const { child, nuces } = this._state.confirm;
      this._run('pay_out', child, nuces);
      // The question goes away: the focus goes back to where it came from.
      this._useButtons.pay_out.focus();
    });
    this._confirmNo = button('button', () => {
      this._set({ confirm: null });
      this._useButtons.pay_out.focus();
    });
    const row = element('div', 'actions');
    row.append(this._confirmYes, this._confirmNo);
    this._confirm.append(this._confirmText, row);

    // Right below the buttons, so the answer is seen where it was asked for.
    this._panelStatus = answerLine();
    this._panel.append(this._panelTitle, this._sliderRow, this._note, this._uses, this._confirm, this._panelStatus);
  }

  /**
   * ``extra``: ``narrow`` as Home Assistant says it, ``since`` when the view
   * is old, ``active`` while the tab is shown and ``firstDay`` of the week.
   */
  update(view, texts, locale, extra = {}) {
    const active = extra.active === true;
    const firstDay = extra.firstDay ?? 1;
    const changed = view !== this._view || firstDay !== this._firstDay || active !== this._active;
    this._view = view;
    this._texts = texts;
    this._locale = locale;
    this._narrow = Boolean(extra.narrow);
    this._since = extra.since ?? null;
    this._active = active;
    this._firstDay = firstDay;
    this._render();
    // As on Activity: only while the tab is open, and again with every view,
    // so a booking shows up in the week.
    if (active && changed && view?.children?.length) this._loadWeek();
  }

  async _loadWeek() {
    const request = ++this._weekRequests;
    let week;
    try {
      week = await this._callWS({ type: 'lares/week', first_day: this._firstDay });
    } catch {
      week = null;
    }
    if (request !== this._weekRequests) return;
    this._state = { ...this._state, week };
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
      this._state = askedState(this._state, child, slider.value);
      this._render();
      this._confirmYes.focus();
      return;
    }
    this._run(use, child, slider.value);
  }

  // The answer line of a command, scrolled into view when it is not: on a
  // phone the button may sit right above the bar, and its answer below it.
  _reveal(kind, childId) {
    if (this.root.hidden) return;
    const card = this._cards.get(childId);
    // An error after − or + stands with the answer to Lock (todayModel).
    const balance = card?.answer.textContent ? card.answer : card?.status;
    const el = { balance, card: card?.status, panel: this._panelStatus }[placeOf(kind)];
    if (el && !el.hidden && el.textContent) el.scrollIntoView?.({ block: 'nearest' });
  }

  async _run(kind, childId, nuces) {
    const child = this._child(childId);
    if (!child || isBusy(this._state, childId)) return;
    const nux = this._view.nux ?? {};
    const started = busyStatus(kind, child, nuces, this._texts, this._locale, nux);
    this._state = startedState(this._state, kind, childId, started);
    this._render();
    this._reveal(kind, childId);
    let detail;
    try {
      detail = { result: await this._callWS(commandMessage(kind, childId, nuces)) };
    } catch (error) {
      detail = { error: { code: errorCode(error), placeholders: error?.translation_placeholders } };
    }
    const status = resultStatus(kind, child, detail, this._texts, this._locale, nux);
    this._state = finishedState(this._state, kind, childId, status, !detail.error);
    this._render();
    // The answer may be longer than the line while it ran.
    this._reveal(kind, childId);
    if (fadesAway(status)) {
      setTimeout(() => {
        this._state = fadedState(this._state, childId, status);
        this._render();
      }, ANSWER_FOR);
    }
  }

  _render() {
    if (!this._texts) return;
    const model = todayModel(this._view, this._state, this._texts, this._locale, this._since);
    this._model = model;
    this._memory.today = { chosen: this._state.chosen, nuces: this._state.nuces };
    this._placeholder.show(Boolean(model.loading), this._texts.loading);
    this._empty.show(model.empty ?? null);
    this._renderStatus(model.status);
    this._renderNeeds(model.needs);
    this._kids.hidden = !model.cards?.length;
    this._renderCards(model.cards ?? []);
    this._renderPanel(model.panel);
    this._placePanel(model.panel);
    this._renderWeek(model.week ?? null);
    this._bottom.hidden = [...this._bottom.children].every((el) => el.hidden);
    this.root.setAttribute('aria-busy', String(Boolean(model.busy)));
  }

  _renderStatus(status) {
    this._status.hidden = !status;
    if (!status) return;
    this._status.className = `status ${status.tone}`;
    if (this._statusSymbol !== status.symbol) {
      this._statusSymbol = status.symbol;
      this._statusMark.replaceChildren(symbol(status.symbol));
    }
    // textContent, never innerHTML: names are not trusted markup.
    this._statusTitle.textContent = status.title;
    this._statusLine.textContent = status.line;
    this._statusLine.hidden = !status.line;
  }

  _renderNeeds(needs) {
    this._needs.hidden = !needs;
    if (!needs) return;
    this._needsTitle.textContent = needs.title;
    // Built anew only when it changed, so the focus stays on its button.
    const key = JSON.stringify(needs.items);
    if (key === this._needsKey) return;
    this._needsKey = key;
    this._needsList.replaceChildren(
      ...needs.items.map((item) => {
        const row = element('div', 'row');
        const person = element('span', 'person');
        person.setAttribute('aria-hidden', 'true');
        person.style.setProperty('--person', item.color);
        person.textContent = item.letter;
        const text = element('div', 'text');
        const title = element('strong');
        title.textContent = item.title;
        const line = element('span', 'small');
        line.textContent = item.line;
        text.append(title, line);
        const action = button('button', () => this._navigate?.(item.action));
        action.textContent = item.action.text;
        row.append(person, text, action);
        return row;
      }),
    );
  }

  _renderCards(cards) {
    const ids = cards.map((card) => card.id);
    for (const [id, card] of this._cards) {
      if (!ids.includes(id)) {
        card.el.remove();
        this._cards.delete(id);
      }
    }
    cards.forEach((model, index) => {
      let card = this._cards.get(model.id);
      if (!card) {
        card = this._buildCard(model.id);
        this._cards.set(model.id, card);
      }
      // Moved only when out of place, so focus stays on an unmoved button.
      const order = [...this._kids.children].filter((el) => el !== this._panel);
      if (order[index] !== card.el) this._kids.insertBefore(card.el, order[index] ?? null);
      this._updateCard(card, model);
    });
  }

  // On a wide screen the slider is a box below the children, beside the
  // week; on a narrow one directly below the child that was chosen. Moved
  // only when its place changes, so the focus stays in it otherwise.
  _placePanel(panel) {
    const chosen = panel && this._narrow ? this._cards.get(panel.child)?.el : null;
    if (chosen) {
      const siblings = [...this._kids.children];
      const next = siblings[siblings.indexOf(chosen) + 1] ?? null;
      if (next !== this._panel) this._kids.insertBefore(this._panel, next);
    } else if (this._panel.parentNode !== this._bottom) {
      this._bottom.insertBefore(this._panel, this._week);
    }
  }

  _renderWeek(week) {
    this._week.hidden = !week;
    if (!week) return;
    this._weekTitle.textContent = week.title;
    this._weekFailed.hidden = !week.failed;
    this._weekFailed.textContent = week.failed ?? '';
    const key = JSON.stringify(week.rows);
    if (key === this._weekKey) return;
    this._weekKey = key;
    this._weekRows.replaceChildren(
      ...week.rows.map((spec) => {
        const row = element('div', 'row');
        row.dataset.week = spec.key;
        const label = element('span', 'text');
        label.textContent = spec.label;
        const value = element('span', 'value');
        value.textContent = spec.value;
        row.append(label, value);
        return row;
      }),
    );
  }

  _buildCard(id) {
    const el = element('article', 'box child');
    el.dataset.child = id;
    const top = element('div', 'top');
    const who = element('div', 'who');
    const person = element('span', 'person');
    person.setAttribute('aria-hidden', 'true');
    const name = element('h3');
    name.id = `child-${id}`;
    el.setAttribute('aria-labelledby', name.id);
    who.append(person, name);
    const locked = element('span', 'small locked');
    const lockedText = element('span');
    locked.append(symbol('lock'), lockedText);
    top.append(who, locked);

    // The balance at the left, − and + together at the right, and between
    // them the answer to those two: always there, so nothing moves when it
    // comes or goes.
    const amount = element('div', 'amount');
    const number = element('span', 'number');
    const unit = element('span', 'small');
    const balance = element('span', 'balance');
    balance.append(number, unit);
    const answer = answerLine();
    const steps = element('span', 'steps');
    const take = button('button round-only', () => this._run('take', id, 1));
    const give = button('button round-only', () => this._run('give', id, 1));
    take.append(symbol('minus'));
    give.append(symbol('plus'));
    steps.append(take, give);
    amount.append(balance, answer, steps);

    const left = element('div', 'left');
    const leftLine = element('p', 'line');
    // The symbol says what the line is about; screen readers get the word.
    const leftMark = element('span', 'what');
    leftMark.setAttribute('role', 'img');
    leftMark.append(symbol('tablet'));
    const leftValue = element('span');
    leftLine.append(leftMark, leftValue);
    const bar = element('div', 'bar');
    bar.setAttribute('aria-hidden', 'true');
    const share = element('i');
    bar.append(share);
    left.append(leftLine, bar);
    const lines = element('div', 'lines');

    const controls = element('div', 'actions');
    const use = button('button main', () => {
      this._state = chosenState(this._state, id, this._model?.panel?.child);
      this._render();
      if (this._sliderRow.hidden) this._panel.focus();
      else this._slider.focus();
    });
    // The answer to Lock and Unlock, and an error after − or +: above the
    // buttons, in place of the note of Lock.
    const status = answerLine();
    const card = {
      el, person, name, locked, lockedText, amount, answer, steps, take, give, number, unit,
      left, leftMark, leftValue, bar, share, lines, controls, use, status, lockKind: null,
    };
    // Sends what the button said when it was drawn: lock or unlock, no toggle.
    card.lock = button('button', () => {
      if (card.lockKind) this._run(card.lockKind, id, 0);
    });
    card.lockSymbol = element('span', 'what');
    card.lock.append(card.lockSymbol);
    card.lockWords = wordsIn(card.lock);
    controls.append(use, card.lock);
    // Above the buttons, in the free part of the box: the buttons stay level
    // with those of the boxes beside it (style.js). An answer takes the place
    // of the note.
    card.lockNote = element('p', 'small lock-note');
    card.lockNote.id = `lock-note-${id}`;
    card.lockNote.hidden = true;
    const said = element('div', 'said');
    said.append(card.lockNote, status);
    el.append(top, amount, left, lines, said, controls);
    return card;
  }

  _updateCard(card, model) {
    card.person.style.setProperty('--person', model.color);
    card.person.textContent = model.letter;
    card.name.textContent = model.name;
    // The chosen child: .box.chosen of design.js, and aria-pressed on its Use button.
    card.el.className = model.chosen ? 'box child chosen' : 'box child';
    // A lock never says it by colour alone: the symbol and the word.
    card.locked.hidden = !model.locked;
    card.lockedText.textContent = model.locked ?? '';

    card.number.textContent = model.balance.number;
    card.unit.textContent = model.balance.unit;

    card.left.hidden = !model.timeLeft;
    if (model.timeLeft) {
      card.leftMark.setAttribute('aria-label', model.timeLeft.label);
      card.leftValue.textContent = model.timeLeft.value;
    }
    card.bar.hidden = model.bar === null;
    if (model.bar !== null) card.share.style.setProperty('width', `${Math.round(model.bar * 100)}%`);
    const key = model.lines.join('\n');
    if (key !== card.linesKey) {
      card.linesKey = key;
      card.lines.replaceChildren(
        ...model.lines.map((text) => {
          const line = element('p', 'small');
          line.textContent = text;
          return line;
        }),
      );
    }
    showAnswer(card.answer, model.answer);
    showAnswer(card.status, model.status);

    // Without controls there is nothing to answer beside the balance either.
    card.steps.hidden = !model.controls;
    card.answer.hidden = !model.controls;
    card.controls.hidden = !model.controls;
    const note = model.status?.text ? null : (model.controls?.lock?.note ?? null);
    card.lockNote.hidden = !note;
    card.lockNote.textContent = note ?? '';
    if (note) card.lock.setAttribute('aria-describedby', card.lockNote.id);
    else card.lock.removeAttribute('aria-describedby');
    if (!model.controls) return;
    card.use.hidden = !model.controls.use;
    for (const key of ['take', 'give', 'use']) {
      const spec = model.controls[key];
      if (!spec) continue;
      if (spec.text) card[key].textContent = spec.text;
      card[key].setAttribute('aria-label', spec.label);
      setOff(card[key], spec.disabled);
      setBusy(card[key], model.pressed === key);
    }
    card.use.setAttribute('aria-pressed', String(model.chosen));
    const lock = model.controls.lock;
    card.lock.hidden = !lock;
    if (lock) {
      if (lock.kind !== card.lockKind) card.lockSymbol.replaceChildren(symbol(lock.symbol));
      showWords(card.lockWords, lock.text, lock.working, model.pressed === lock.kind);
      card.lock.setAttribute('aria-label', lock.label);
      setOff(card.lock, lock.disabled);
      setBusy(card.lock, model.pressed === lock.kind);
    }
    card.lockKind = lock?.kind ?? null;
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
      // The track left of the thumb in the accent colour (design.js).
      this._slider.style.setProperty('--filled',`${panel.slider.fill}%`);
      this._sliderValue.textContent = panel.slider.valueText;
    }
    this._note.hidden = !panel.note;
    this._note.textContent = panel.note ?? '';

    // One filled button per box: the first use that can be had, the one most
    // likely wanted.
    const main = panel.uses.find((spec) => !spec.explained);
    panel.uses.forEach((spec) => {
      this._useButtons[spec.use].className = spec === main ? 'button main' : 'button';
    });
    for (const [use, el] of Object.entries(this._useButtons)) {
      const spec = panel.uses.find((u) => u.use === use);
      el.hidden = !spec;
      if (!spec) continue;
      showWords(this._useWords[use], spec.text, spec.working, panel.pressed === use);
      setOff(el, spec.disabled);
      // A button that is off for a reason reads the note that gives it.
      el.setAttribute('aria-describedby', spec.explained ? this._note.id : '');
      setBusy(el, panel.pressed === use);
    }
    this._stop.hidden = !panel.stop;
    if (panel.stop) {
      showWords(this._stopWords, panel.stop.text, panel.stop.working, panel.pressed === 'stop');
      setOff(this._stop, panel.stop.disabled);
      setBusy(this._stop, panel.pressed === 'stop');
    }
    // The question stands in place of the buttons.
    this._uses.hidden = Boolean(panel.confirm) || (!panel.uses.length && !panel.stop);

    this._confirm.hidden = !panel.confirm;
    if (panel.confirm) {
      this._confirmText.textContent = panel.confirm.text;
      this._confirmYes.textContent = panel.confirm.yes;
      this._confirmNo.textContent = panel.confirm.no;
      setOff(this._confirmYes, panel.confirm.disabled);
    }
    showAnswer(this._panelStatus, panel.status);
  }
}
