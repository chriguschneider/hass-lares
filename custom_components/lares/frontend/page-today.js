// The tab Today (ADR-0006), in the order of the family design: the status
// field, what needs a parent, and a box per child; for parents each box has
// a slider of its own with a button per use.
//
// todayModel() decides everything that is shown from the view the server
// sent (ADR-0004) and the local state; TodayView only puts it into the DOM.
// So every rule can be tested in Node, without a browser.

import {
  LOADING_DELAY,
  element,
  spoken,
  button,
  setOff,
  setBusy,
  answerLine,
  showAnswer,
  wordsIn,
  showWords,
  Placeholder,
  EmptyState,
} from './blocks.js';
import { emptyOrFirstTime } from './first-time.js';
import { symbol } from './symbols.js';
import { nut } from './nut.js';
import { quipText } from './quips.js';
import { fill } from './texts.js';

const SVG_NS = 'http://www.w3.org/2000/svg';

export {
  LOADING_DELAY,
  element,
  spoken,
  button,
  setOff,
  setBusy,
  answerLine,
  showAnswer,
  wordsIn,
  showWords,
  Placeholder,
  EmptyState,
} from './blocks.js';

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
  return new Intl.DateTimeFormat(l.language, timeOptions(l, { hour: usesAmPm(l) ? 'numeric' : '2-digit', minute: '2-digit' })).format(date);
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

/** The amount without its currency, for beside the symbol of cash. */
export function moneyNumber(amount, locale) {
  const value = Math.round(amount * 100) / 100;
  return numberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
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

/** The devices of a child: ``tablets``, else the one ``tablet``; maybe none. */
function devicesOf(child) {
  if (Array.isArray(child?.tablets)) return child.tablets;
  return child?.tablet ? [child.tablet] : [];
}

/**
 * The ring around the photo of a child: null without a device (no ring). The
 * device whose time ends last decides the arc; ``share`` is what is left of
 * its length, 0 to 1, or null when the length or the time left is unknown
 * (track only). ``state`` is open, locked, none or unknown, for the words;
 * ``locked`` only when every device says so, a device that does not say is
 * not locked.
 */
export function ringModel(child) {
  const devices = devicesOf(child);
  if (!devices.length) return null;
  const locked = devices.every((device) => device?.locked === true);
  const endOf = (device) => {
    const at = Date.parse(device.ends_at);
    return Number.isNaN(at) ? -Infinity : at;
  };
  const last = devices.filter((device) => device?.ends_at).sort((a, b) => endOf(b) - endOf(a))[0];
  if (!last) {
    const known = devices.some((device) => device?.time_left !== null && device?.time_left !== undefined);
    return { running: false, share: null, left: null, length: null, locked, state: locked ? 'locked' : known ? 'none' : 'unknown' };
  }
  const share = barShare(last);
  return {
    running: true,
    share,
    left: last.time_left,
    length: last.length,
    locked,
    state: locked ? 'locked' : share === null ? 'unknown' : 'open',
  };
}

/** What the ring says to a screen reader: "Alex: 20 of 30 min open". */
export function ringLabel(ring, name, texts) {
  const t = texts.today;
  const key = { open: 'ringOpen', locked: 'ringLocked', none: 'ringNone', unknown: 'ringUnknown' }[ring.state];
  return fill(t[key], {
    name,
    left: Math.max(0, Math.round(Number(ring.left))),
    length: Math.round(Number(ring.length)),
  });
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
          symbol: 'exclamation-thick',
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
export function statusModel(children, needs, texts, locale, since, plain, busy = false) {
  const t = texts.today;
  const line = summaryText(children, texts, locale);
  if (since) {
    const time = formatClock(since instanceof Date ? since.toISOString() : since, locale);
    return { tone: 'notice', symbol: 'clock-alert-outline', title: fill(t.stale, { time }), line };
  }
  if (needs.length) return { tone: 'notice', symbol: 'alert-circle-outline', title: t.needsSomething, line };
  // The expression is the title, and the plain statement starts the second
  // line, so it stays (#93). Only here: not while old or while something needs
  // a parent.
  // Never above a busy card.
  const quip = busy ? null : quipText('allWell', locale, plain);
  if (quip !== null) return { tone: 'ok', symbol: 'check', title: quip, line: line ? `${t.allWell}. ${line}` : t.allWell };
  return { tone: 'ok', symbol: 'check', title: t.allWell, line };
}

// The answer shows where the button was pressed, in the card of the child:
// − and + beside the balance, a release or a payment right below the use
// buttons, Stop, Lock and Unlock above the buttons at the bottom.
const BALANCE_COMMANDS = ['take', 'give'];
const CARD_COMMANDS = ['stop', 'lock', 'unlock'];
export function placeOf(kind) {
  if (BALANCE_COMMANDS.includes(kind)) return 'balance';
  return CARD_COMMANDS.includes(kind) ? 'card' : 'use';
}

// How long a good answer of a card stays; the balance or the lock shows it
// already. Errors stay until the next press.
export const ANSWER_FOR = 4000;

/**
 * Whether an answer goes away by itself after ANSWER_FOR. A stop stays,
 * though it stands where Lock answers: the tablet may not show it yet.
 */
export function fadesAway(status, kind) {
  if (kind === 'stop') return false;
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
 * ``nuces``, ``busy`` and ``status`` are per child: each card has a slider of
 * its own, and while a release for Alex waits for Google, Sam's buttons work
 * (ADR-0005). A status is {tone, text, place}. ``confirm`` is the one
 * question about pocket money on the page, {child, nuces}, or null.
 */
export const INITIAL_STATE = Object.freeze({
  nuces: Object.freeze({}),
  busy: Object.freeze({}),
  confirm: null,
  status: Object.freeze({}),
});

const isBusy = (state, childId) => Boolean(state.busy?.[childId]);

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
  const cards = children.map((child) => {
    const lock = lockKind(child);
    const busy = isBusy(state, child.id);
    const facts = cardFacts(child, texts, locale);
    const ring = ringModel(child);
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
      // Only a string is a picture; the server passes on safe addresses only.
      picture: typeof child.picture === 'string' && child.picture ? child.picture : null,
      ring: ring && { share: ring.share, locked: ring.locked, label: ringLabel(ring, child.name, texts) },
      balance: {
        number: numberFormat(locale).format(child.balance),
        label: fact('balance').value,
      },
      timeLeft: fact('timeLeft'),
      bar: cardBar(child),
      // The one line at the bottom of the card: bedtime, then screen time.
      // Without a tablet there are none, not empty ones.
      extras: [
        ['bedtime', 'weather-night'],
        ['screenTime', 'chart-bar'],
      ]
        .map(([key, name]) => ({ key, symbol: name, f: fact(key) }))
        .filter((e) => e.f)
        .map(({ key, symbol: name, f }) => ({
          key,
          symbol: name,
          label: f.label,
          value: f.value,
          title: fill(t.fact, { label: f.label, value: f.value }),
        })),
      locked: child.tablet?.locked === true ? t.locked : null,
      // Not while old, busy, in an error or while something needs a parent.
      lockedQuip:
        child.tablet?.locked === true && !since && !needs.length && !busy && !statusAt(state, child.id, 'card') && !balanceError
          ? quipText('locked', locale, view.plain)
          : null,
      // The button that was pressed turns while its command runs.
      pressed: parent ? (state.busy?.[child.id] ?? null) : null,
      controls: parent
        ? {
            take: { symbol: 'minus', label: fill(t.takeLabel, { name: child.name }), disabled: busy },
            give: { symbol: 'plus', label: fill(t.giveLabel, { name: child.name }), disabled: busy },
            // Stopping needs no Nuces and no use: it is there while time runs.
            stop: timeRunning(child)
              ? {
                  symbol: 'stop',
                  label: fill(t.stopLabel, { name: child.name }),
                  disabled: busy,
                }
              : null,
            lock: lock
              ? {
                  kind: lock,
                  symbol: lock === 'lock' ? 'lock' : 'lock-open-variant',
                  label: fill(t[`${lock}Label`], { name: child.name }),
                  // Locking ends the running bonus for good (docs/upstream.md),
                  // so the parent reads it before the tap, not after.
                  note: lock === 'lock' && timeRunning(child) ? t.lockEndsTime : null,
                  disabled: busy,
                }
              : null,
          }
        : null,
      spend: parent ? spendModel(child, view.nux ?? {}, rules, state, texts, locale) : null,
      answer: parent && !balanceError ? atBalance : null,
      status: parent ? (balanceError ?? statusAt(state, child.id, 'card')) : null,
    };
  });
  return {
    status: statusModel(children, needs, texts, locale, since, view.plain, children.some((child) => isBusy(state, child.id))),
    needs: needs.length ? { title: t.needsYou, items: needs } : null,
    cards,
    busy: children.some((child) => isBusy(state, child.id)),
  };
}

/**
 * The slider of a card and a button per use, or null when the rules leave
 * the child no use: then there is no slider, no button and no note.
 */
export function spendModel(child, nux, rules, state, texts, locale) {
  const t = texts.today;
  const name = child.name;
  const max = sliderMax(child.balance);
  const empty = max < 1;
  const nuces = clampNuces(state.nuces?.[child.id], child.balance);
  // Without Nuces the buttons keep their place and say what 1 Nux is worth,
  // so all cards keep their shape.
  const worth = Math.max(nuces, 1);
  const busy = isBusy(state, child.id);
  const uses = [];
  // A release counts only once the tablet shows more time than before
  // (ADR-0005), so without a known time left the server refuses it
  // (time_left_unknown): the button is off and the note says why.
  let tabletOff = false;
  // Without a tablet, or with the use off in the rules, there is no tablet
  // button at all, not a dead one. The server refuses it all the same.
  if (child.tablet && rules.tablet !== false) {
    tabletOff = child.tablet.time_left === null || child.tablet.time_left === undefined;
    const minutes = formatMinutes(worth * (nux.minutes ?? 0), texts);
    uses.push({
      use: 'release',
      symbol: 'tablet',
      text: minutes,
      label: fill(t.useTabletLabel, { minutes, name }),
      working: t.working.release,
      off: empty || tabletOff,
    });
  }
  if (rules.pocket_money !== false) {
    const money = formatMoney(worth * (nux.money ?? 0), nux.currency, locale);
    uses.push({
      use: 'pay_out',
      symbol: 'cash',
      // The currency is in the label, and in the question before paying.
      text: moneyNumber(worth * (nux.money ?? 0), locale),
      label: fill(t.usePocketMoneyLabel, { money, name }),
      working: t.working.pay_out,
      off: empty,
    });
  }
  if (!uses.length) return null;
  // No Nuces is the reason that covers every button, so it wins.
  const note = empty
    ? fill(t.nothingToUse, { name })
    : tabletOff
      ? fill(t.tabletNoTimeLeft, { name })
      : null;
  // One filled button per card: the first use that can be had, none if none.
  const main = uses.find((spec) => !spec.off) ?? null;
  const confirm =
    state.confirm && state.confirm.child === child.id
      ? {
          text: fill(t.confirmPayOut, {
            money: formatMoney(state.confirm.nuces * (nux.money ?? 0), nux.currency, locale),
            name,
            nuces: nucesText(state.confirm.nuces, texts),
          }),
          yes: t.confirmYes,
          no: t.confirmNo,
          disabled: busy,
        }
      : null;
  return {
    slider: {
      label: t.slider,
      name: fill(t.sliderLabel, { name }),
      min: empty ? 0 : 1,
      max,
      value: nuces,
      // Seen: the hazelnut and the number; read: valueText, the whole words.
      number: numberFormat(locale).format(nuces),
      valueText: nucesText(nuces, texts),
      fill: empty ? 0 : sliderFill(nuces, 1, max),
      disabled: busy || empty,
    },
    note,
    uses: uses.map(({ off, ...spec }) => ({
      ...spec,
      main: spec.use === main?.use,
      disabled: busy || off,
      // A button that is off for a reason reads the note that gives it.
      explained: off,
    })),
    confirm,
    // The question cleared the old answer (askedState); none stands under it.
    status: confirm ? null : statusAt(state, child.id, 'use'),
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

/**
 * The state once a command answered. The slider of that child starts again
 * at 1 after a booking, and stays after a refusal; the others stay.
 */
export function finishedState(state, kind, childId, status, ok) {
  const busy = { ...state.busy };
  delete busy[childId];
  const reset = ok && SLIDER_COMMANDS.includes(kind);
  return {
    ...state,
    busy,
    nuces: reset ? { ...state.nuces, [childId]: 1 } : state.nuces,
    status: { ...state.status, [childId]: status },
  };
}

/** The state once the slider of a child moved; its open question closes. */
export function slidState(state, childId, nuces) {
  return {
    ...state,
    nuces: { ...state.nuces, [childId]: nuces },
    confirm: state.confirm?.child === childId ? null : state.confirm,
  };
}

/**
 * The state once the question before paying out is asked. It is the one
 * question on the page, so one open in another card closes. It clears the
 * old answer below the uses, which would otherwise be back after Cancel.
 */
export function askedState(state, childId, nuces) {
  const status = { ...state.status };
  if (status[childId]?.place === 'use') delete status[childId];
  return { ...state, confirm: { child: childId, nuces }, status };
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

/**
 * The tab in a container. ``callWS`` sends a command and resolves with its
 * result or rejects, as ``hass.callWS`` does. ``options``: ``navigate`` for
 * the buttons that lead on, ``icon`` the address of the colour icon, and
 * ``memory``, an object that outlives the view, so the slider of each child
 * survives when Home Assistant builds the page again.
 */
export class TodayView {
  constructor(container, callWS, options = {}) {
    this._callWS = callWS;
    this._navigate = options.navigate;
    this._memory = options.memory ?? {};
    const saved = this._memory.today?.nuces;
    this._state = { ...INITIAL_STATE, nuces: saved && typeof saved === 'object' ? { ...saved } : {} };
    this._cards = new Map();
    this._since = null;

    this.root = element('div', 'view today');
    this._placeholder = new Placeholder(['status', 'child', 'child', 'child']);
    this._empty = new EmptyState(options.icon, this._navigate, callWS);
    this._buildStatus();
    this._buildNeeds();
    this._kids = element('div', 'kids');
    this.root.append(this._placeholder.el, this._empty.el, this._status, this._needs, this._kids);
    container.append(this.root);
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

  /** ``extra``: ``since`` when the view is old. */
  update(view, texts, locale, extra = {}) {
    this._view = view;
    this._texts = texts;
    this._locale = locale;
    this._since = extra.since ?? null;
    this._prefix = extra.prefix;
    this._render();
  }

  _child(id) {
    return this._view?.children?.find((child) => child.id === id);
  }

  _spendOf(childId) {
    return this._model?.cards?.find((card) => card.id === childId)?.spend ?? null;
  }

  _use(childId, use) {
    const spend = this._spendOf(childId);
    if (!spend) return;
    if (use === 'pay_out') {
      // Money leaves the house: asked once before it is booked.
      this._state = askedState(this._state, childId, spend.slider.value);
      this._render();
      this._cards.get(childId)?.confirmYes.focus();
      return;
    }
    this._run(use, childId, spend.slider.value);
  }

  // The answer line of a command, scrolled into view when it is not: on a
  // phone the button may sit right above the bar, and its answer below it.
  _reveal(kind, childId) {
    if (this.root.hidden) return;
    const card = this._cards.get(childId);
    if (!card) return;
    // An error after − or + stands with the answer to Lock (todayModel).
    const balance = card.answer.textContent ? card.answer : card.status;
    const el = { balance, card: card.status, use: card.useStatus }[placeOf(kind)];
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
    if (fadesAway(status, kind)) {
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
    this._memory.today = { nuces: this._state.nuces };
    this._placeholder.show(Boolean(model.loading), this._texts.loading);
    this._empty.show(emptyOrFirstTime(model, this._view, this._texts, this._prefix));
    this._renderStatus(model.status);
    this._renderNeeds(model.needs);
    this._kids.hidden = !model.cards?.length;
    this._renderCards(model.cards ?? []);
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
        const person = element('span', item.symbol ? 'round' : 'person');
        person.setAttribute('aria-hidden', 'true');
        if (item.symbol) {
          person.append(symbol(item.symbol));
        } else {
          person.style.setProperty('--person', item.color);
          person.textContent = item.letter;
        }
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
      const order = [...this._kids.children];
      if (order[index] !== card.el) this._kids.insertBefore(card.el, order[index] ?? null);
      this._updateCard(card, model);
    });
  }

  _buildCard(id) {
    const el = element('article', 'box child');
    el.dataset.child = id;
    const top = element('div', 'top');
    const who = element('div', 'who');
    // The photo in a ring that shows the open time. The letter is there for
    // a child without a photo and when the photo fails to load.
    const ringBox = element('span', 'ring');
    const ringSvg = document.createElementNS(SVG_NS, 'svg');
    ringSvg.setAttribute('class', 'arc');
    ringSvg.setAttribute('viewBox', '0 0 72 72');
    ringSvg.setAttribute('aria-hidden', 'true');
    const track = document.createElementNS(SVG_NS, 'circle');
    const arc = document.createElementNS(SVG_NS, 'circle');
    for (const [circle, cls] of [[track, 'track'], [arc, 'open']]) {
      circle.setAttribute('class', cls);
      circle.setAttribute('cx', '36');
      circle.setAttribute('cy', '36');
      circle.setAttribute('r', '33');
      circle.setAttribute('fill', 'none');
      circle.setAttribute('stroke-width', '6');
    }
    arc.setAttribute('pathLength', '100');
    arc.setAttribute('stroke-linecap', 'round');
    // From the top, clockwise like a clock.
    arc.setAttribute('transform', 'rotate(-90 36 36)');
    ringSvg.append(track, arc);
    const face = element('span', 'face');
    face.setAttribute('aria-hidden', 'true');
    const person = element('span', 'person');
    const picture = element('img');
    picture.alt = '';
    picture.hidden = true;
    picture.addEventListener('error', () => {
      // This address failed: the letter stays until the address changes.
      card.failedPicture = card.shownPicture;
      this._showFace(card);
    });
    face.append(person, picture);
    const badge = element('span', 'badge');
    badge.setAttribute('aria-hidden', 'true');
    badge.append(symbol('lock'));
    ringBox.append(ringSvg, face, badge);
    const name = element('h3');
    name.id = `child-${id}`;
    el.setAttribute('aria-labelledby', name.id);
    who.append(ringBox, name);
    top.append(who);

    // The nut and the balance at the left, − and + together at the right, and
    // between them the answer to those two: always there, so nothing moves
    // when it comes or goes. The nut and the number are one picture to a
    // screen reader: "9 Nuces".
    const amount = element('div', 'amount');
    const number = element('span', 'number');
    number.setAttribute('aria-hidden', 'true');
    const balance = element('span', 'balance');
    balance.setAttribute('role', 'img');
    balance.append(nut('purse'), number);
    const answer = answerLine();
    const steps = element('span', 'plus-minus');
    const take = button('button round-only', () => this._run('take', id, 1));
    const give = button('button round-only', () => this._run('give', id, 1));
    take.append(symbol('minus'));
    give.append(symbol('plus'));
    steps.append(take, give);
    amount.append(balance, answer, steps);

    // The line of the tablet (.dev): what it has left, whether it is locked,
    // and the round buttons for it. The symbol says what the line is about;
    // screen readers get the word.
    const left = element('div', 'dev');
    const leftLine = element('div', 'line dev-line');
    const leftMark = element('span', 'what');
    leftMark.setAttribute('role', 'img');
    leftMark.append(symbol('tablet'));
    const leftValue = element('span', 'time');
    // Never by colour alone: the lock and the word.
    const locked = element('span', 'small locked');
    const lockedText = element('span');
    const lockedQuip = element('span', 'quip');
    lockedQuip.hidden = true;
    locked.append(symbol('lock'), lockedText, lockedQuip);
    const controls = element('span', 'dev-buttons');
    leftLine.append(leftMark, leftValue, locked, controls);
    const bar = element('div', 'bar');
    bar.setAttribute('aria-hidden', 'true');
    const share = element('i');
    bar.append(share);
    left.append(leftLine, bar);

    // The answer to Stop, Lock and Unlock, and an error after − or +: above
    // the line of facts, in place of the note of Lock.
    const status = answerLine();
    const card = {
      el, person, picture, face, ringBox, arc, track, badge, name, balance, locked, lockedText, lockedQuip, amount, answer,
      steps, take, give, number, failedPicture: null, shownPicture: null,
      left, leftMark, leftValue, bar, share, controls, status, lockKind: null,
    };
    this._buildSpend(card, id);
    card.stop = button('button round-only', () => this._run('stop', id, 0));
    card.stop.append(symbol('stop'));
    // Sends what the button said when it was drawn: lock or unlock, no toggle.
    card.lock = button('button round-only', () => {
      if (card.lockKind) this._run(card.lockKind, id, 0);
    });
    card.lockSymbol = element('span', 'what');
    card.lock.append(card.lockSymbol);
    controls.append(card.stop, card.lock);
    // In the free part of the box, so the line of facts stays at the bottom,
    // level with those of the boxes beside it (style.js). An answer takes the
    // place of the note.
    card.lockNote = element('p', 'small lock-note');
    card.lockNote.id = `lock-note-${id}`;
    card.lockNote.hidden = true;
    const said = element('div', 'said');
    said.append(card.lockNote, status);
    // Bedtime, then screen time: a symbol and the value, the word as a label.
    card.facts = element('div', 'facts');
    card.factEls = {};
    for (const key of ['bedtime', 'screenTime']) {
      const fact = element('span', 'fact');
      const mark = element('span', 'what');
      mark.setAttribute('role', 'img');
      const value = element('span');
      fact.append(mark, value);
      card.factEls[key] = { fact, mark, value, symbol: null };
      card.facts.append(fact);
    }
    el.append(top, amount, card.spend, left, said, card.facts);
    return card;
  }

  // The slider of the child, its note, a button per use, the question before
  // paying out in their place, and the answer right below them.
  _buildSpend(card, id) {
    card.spend = element('div', 'spend');
    const row = element('div', 'slider line1');
    // Not seen: the hazelnut and the number say it; the slider is named by
    // its aria-label and read by its aria-valuetext.
    card.sliderLabel = element('label', 'sr');
    card.sliderLabel.htmlFor = `nuces-${id}`;
    card.slider = element('input');
    card.slider.type = 'range';
    card.slider.id = `nuces-${id}`;
    card.slider.step = '1';
    card.sliderValue = element('output', 'nut');
    card.sliderValue.htmlFor = card.slider.id;
    card.sliderValue.setAttribute('aria-hidden', 'true');
    card.sliderNumber = element('span');
    card.sliderNut = nut('chosen');
    card.sliderValue.append(card.sliderNut, card.sliderNumber);
    card.slider.addEventListener('input', () => {
      this._state = slidState(this._state, id, Number(card.slider.value));
      this._render();
    });
    row.append(card.sliderLabel, card.slider, card.sliderValue);
    card.sliderRow = row;

    card.note = element('p', 'small');
    card.note.id = `use-note-${id}`;
    // Two buttons beside each other, equally wide.
    card.uses = element('div', 'pair');
    card.useButtons = {};
    card.useWords = {};
    card.useMarks = {};
    for (const use of ['release', 'pay_out']) {
      card.useButtons[use] = button('button', () => this._use(id, use));
      card.useMarks[use] = element('span', 'what');
      card.useMarks[use].append(symbol(use === 'release' ? 'tablet' : 'cash'));
      card.useButtons[use].append(card.useMarks[use]);
      card.useWords[use] = wordsIn(card.useButtons[use]);
      card.uses.append(card.useButtons[use]);
    }

    // In place of the buttons: money that leaves the house cannot be undone.
    card.confirm = element('div', 'confirm');
    card.confirmText = element('p');
    card.confirmYes = button('button main', () => {
      const asked = this._state.confirm;
      if (!asked || asked.child !== id) return;
      this._run('pay_out', id, asked.nuces);
      // The question goes away: the focus goes back to where it came from.
      card.useButtons.pay_out.focus();
    });
    card.confirmNo = button('button', () => {
      this._state = { ...this._state, confirm: null };
      this._render();
      card.useButtons.pay_out.focus();
    });
    const answers = element('div', 'actions');
    answers.append(card.confirmYes, card.confirmNo);
    card.confirm.append(card.confirmText, answers);

    // Right below the buttons, so the answer is seen where it was asked for.
    card.useStatus = answerLine();
    card.spend.append(row, card.note, card.uses, card.confirm, card.useStatus);
  }

  // The photo when there is one that loads, else the letter.
  _showFace(card) {
    const photo = Boolean(card.shownPicture) && card.failedPicture !== card.shownPicture;
    card.picture.hidden = !photo;
    card.person.hidden = photo;
  }

  _updateCard(card, model) {
    card.person.style.setProperty('--person', model.color);
    card.person.textContent = model.letter;
    card.ringBox.style.setProperty('--c', model.color);
    if (card.shownPicture !== model.picture) {
      card.shownPicture = model.picture;
      // By property, never as markup.
      if (model.picture) card.picture.src = model.picture;
    }
    this._showFace(card);
    const ring = model.ring;
    // Not `hidden`: that is no property of an svg element.
    const display = (el, on) => (on ? el.removeAttribute('display') : el.setAttribute('display', 'none'));
    display(card.track, Boolean(ring));
    display(card.arc, Boolean(ring) && ring.share > 0);
    if (ring) {
      card.ringBox.setAttribute('role', 'img');
      card.ringBox.setAttribute('aria-label', ring.label);
      // pathLength 100: the dash is the share left.
      if (ring.share > 0) card.arc.setAttribute('stroke-dasharray', `${Math.round(ring.share * 1000) / 10} 100`);
    } else {
      card.ringBox.removeAttribute('role');
      card.ringBox.removeAttribute('aria-label');
    }
    card.badge.hidden = !ring?.locked;
    card.name.textContent = model.name;
    // A lock never says it by colour alone: the symbol and the word.
    card.locked.hidden = !model.locked;
    card.lockedText.textContent = model.locked ?? '';
    card.lockedQuip.textContent = model.lockedQuip ? ` · ${model.lockedQuip}` : '';
    card.lockedQuip.hidden = !model.lockedQuip;

    card.number.textContent = model.balance.number;
    card.balance.setAttribute('aria-label', model.balance.label);

    card.left.hidden = !model.timeLeft;
    if (model.timeLeft) {
      card.leftMark.setAttribute('aria-label', model.timeLeft.label);
      card.leftMark.title = model.timeLeft.label;
      card.leftValue.textContent = model.timeLeft.value;
    }
    card.bar.hidden = model.bar === null;
    if (model.bar !== null) card.share.style.setProperty('width', `${Math.round(model.bar * 100)}%`);
    // No tablet: no line of facts at all.
    card.facts.hidden = !model.extras.length;
    for (const [key, parts] of Object.entries(card.factEls)) {
      const spec = model.extras.find((e) => e.key === key);
      parts.fact.hidden = !spec;
      if (!spec) continue;
      if (parts.symbol !== spec.symbol) {
        parts.symbol = spec.symbol;
        parts.mark.replaceChildren(symbol(spec.symbol));
      }
      parts.mark.setAttribute('aria-label', spec.label);
      parts.fact.title = spec.title;
      parts.value.textContent = spec.value;
    }
    showAnswer(card.answer, model.answer);
    showAnswer(card.status, model.status);
    this._updateSpend(card, model.spend, model.pressed);

    // Without controls there is nothing to answer beside the balance either.
    const controls = model.controls;
    card.steps.hidden = !controls;
    card.answer.hidden = !controls;
    card.controls.hidden = !controls || (!controls.stop && !controls.lock);
    // The buttons are round and have no words: the answer line says what runs.
    const note = model.status?.text ? null : (controls?.lock?.note ?? null);
    card.lockNote.hidden = !note;
    card.lockNote.textContent = note ?? '';
    if (note) card.lock.setAttribute('aria-describedby', card.lockNote.id);
    else card.lock.removeAttribute('aria-describedby');
    if (!controls) return;
    for (const key of ['take', 'give']) {
      const spec = controls[key];
      card[key].setAttribute('aria-label', spec.label);
      setOff(card[key], spec.disabled);
      setBusy(card[key], model.pressed === key);
    }
    const stop = controls.stop;
    card.stop.hidden = !stop;
    if (stop) {
      card.stop.setAttribute('aria-label', stop.label);
      card.stop.title = stop.label;
      setOff(card.stop, stop.disabled);
      setBusy(card.stop, model.pressed === 'stop');
    }
    const lock = controls.lock;
    card.lock.hidden = !lock;
    if (lock) {
      if (lock.kind !== card.lockKind) card.lockSymbol.replaceChildren(symbol(lock.symbol));
      card.lock.setAttribute('aria-label', lock.label);
      card.lock.title = lock.label;
      setOff(card.lock, lock.disabled);
      setBusy(card.lock, model.pressed === lock.kind);
    }
    card.lockKind = lock?.kind ?? null;
  }

  _updateSpend(card, spend, pressed) {
    card.spend.hidden = !spend;
    if (!spend) return;
    const slider = spend.slider;
    card.sliderLabel.textContent = slider.label;
    card.slider.setAttribute('aria-label', slider.name);
    card.slider.min = String(slider.min);
    card.slider.max = String(slider.max);
    card.slider.value = String(slider.value);
    card.slider.disabled = slider.disabled;
    // Without Nuces the nut beside the number is only an outline.
    card.sliderNut.setAttribute('class', slider.disabled ? 'chosen off' : 'chosen');
    card.slider.setAttribute('aria-valuetext', slider.valueText);
    // The track left of the thumb in the accent colour (design.js).
    card.slider.style.setProperty('--filled', `${slider.fill}%`);
    card.sliderNumber.textContent = slider.number;
    card.note.hidden = !spend.note;
    card.note.textContent = spend.note ?? '';

    for (const [use, el] of Object.entries(card.useButtons)) {
      const spec = spend.uses.find((u) => u.use === use);
      el.hidden = !spec;
      if (!spec) continue;
      el.className = spec.main ? 'button main' : 'button';
      showWords(card.useWords[use], spec.text, spec.working, pressed === use);
      el.setAttribute('aria-label', spec.label);
      el.title = spec.label;
      setOff(el, spec.disabled);
      // A button that is off for a reason reads the note that gives it.
      el.setAttribute('aria-describedby', spec.explained && spend.note ? card.note.id : '');
      setBusy(el, pressed === use);
    }
    // The question stands in place of the buttons.
    card.uses.hidden = Boolean(spend.confirm);
    card.confirm.hidden = !spend.confirm;
    if (spend.confirm) {
      card.confirmText.textContent = spend.confirm.text;
      card.confirmYes.textContent = spend.confirm.yes;
      card.confirmNo.textContent = spend.confirm.no;
      setOff(card.confirmYes, spend.confirm.disabled);
    }
    showAnswer(card.useStatus, spend.status);
  }
}
