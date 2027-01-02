// The Lares page in the sidebar (ADR-0006). Registered by page.py with
// panel_custom and loaded only when somebody opens /lares; dashboards never
// load it.
//
// Plain ES modules, no build step: what is committed is what the browser
// runs. Pure helpers are exported so vitest can test them in Node, where
// HTMLElement and customElements do not exist.

import { DESIGN } from './design.js';
import { SetupView, resolveSetupPath, setupPath } from './page-setup.js';
import { StatisticsView, resolveStatisticsPath, statisticsAddress } from './page-statistics.js';
import { EmptyState, SETTINGS_PATH, TodayView, element } from './page-today.js';
import { STYLE } from './style.js';
import { symbol } from './symbols.js';
import { textsFor } from './texts.js';

export const PAGE_VERSION = '0.1.0-beta.5';
export const PAGE_TAG = 'lares-page';
export const PAGE_PREFIX = '/lares';

// Every tab has an address of its own: /lares/<tab>.
export const TABS = ['today', 'statistics', 'setup'];
// The tab Rules went into Setup: its old address leads there.
export const RULES_PATH = 'rules';
// Statistics replaced the tab Activity: its old address leads there.
export const ACTIVITY_PATH = 'activity';
export const DEFAULT_TAB = 'today';
// The symbols of the tabs, as the family design names them.
export const TAB_SYMBOLS = {
  today: 'calendar-today',
  statistics: 'chart-bar',
  setup: 'cog',
};
// The colour icon, the same drawing as docs/images/icon.svg.
export const ICON_URL = new URL('./icon.svg', import.meta.url).href;

// The server sends the view every minute (page.py, TABLET_REFRESH); when
// three in a row are missing, what is shown is old and the status says so.
export const STALE_AFTER = 3 * 60 * 1000;
const CHECK_STALE = 30 * 1000;

/** The time of the last view when it is old, else null. */
export function staleSince(received, now) {
  return received && now - received > STALE_AFTER ? new Date(received) : null;
}

// What outlives an element: Home Assistant may build the page again, and
// the slider of each child and the filter stay as they were.
const MEMORY = {};

/** The tab a route path such as "/rules" points to, or null. */
export function tabFromPath(path) {
  const first = String(path ?? '').split('/').filter(Boolean)[0];
  return TABS.includes(first) ? first : null;
}

export function pathForTab(prefix, tab) {
  return `${prefix || PAGE_PREFIX}/${tab}`;
}

/**
 * True when the server says the user is neither a parent nor a child. An
 * administrator who may only choose the parents (`setup`) is not one of
 * them: the page shows them the tab Setup alone (visibleTabs).
 */
export function hasNoAccess(view) {
  return view?.access === 'none';
}

/** True while there is no parent and this user may choose them. */
export function isSetupOnly(view) {
  return view?.access === 'setup';
}

/** The box shown instead of the tabs; the settings button for administrators only. */
export function noAccessModel(view, texts) {
  if (!hasNoAccess(view)) return null;
  const empty = { text: texts.noAccess.text };
  if (view.admin === true) {
    empty.action = { text: texts.today.openSettings, path: SETTINGS_PATH };
  }
  return { empty };
}

/**
 * The tabs this user sees. Setup is for parents only, as the server says in
 * the view; while the view is not there yet it is not shown either.
 */
export function visibleTabs(view, open = null) {
  // Neither parent nor child: no tabs at all, only the box.
  if (hasNoAccess(view)) return [];
  // Without a parent the only thing to do is to choose them.
  if (isSetupOnly(view)) return ['setup'];
  // While Lares reloads the view is null for a moment: the open Setup stays.
  return TABS.filter((tab) => tab !== 'setup' || view?.parent === true || (view === null && open === 'setup'));
}

/** The tab a key moves to from tab (WAI-ARIA tabs pattern), or null. */
export function nextTab(tab, key, tabs = TABS) {
  const index = tabs.indexOf(tab);
  if (index < 0) return null;
  switch (key) {
    case 'ArrowRight':
      return tabs[(index + 1) % tabs.length];
    case 'ArrowLeft':
      return tabs[(index - 1 + tabs.length) % tabs.length];
    case 'Home':
      return tabs[0];
    case 'End':
      return tabs[tabs.length - 1];
    default:
      return null;
  }
}

/** The language of the signed-in user, as Home Assistant reports it. */
export function languageOf(hass) {
  return hass?.locale?.language ?? hass?.language ?? 'en';
}

/**
 * The settings for numbers and times of the signed-in user, as Home
 * Assistant reports them (hass.locale), with the language of languageOf.
 */
export function localeOf(hass) {
  return {
    language: languageOf(hass),
    number_format: hass?.locale?.number_format,
    time_format: hass?.locale?.time_format,
  };
}

// The way the frontend of Home Assistant navigates: change the address,
// then tell the app, which hands the page a new `route`.
function navigate(path, replace) {
  if (replace) globalThis.history.replaceState(globalThis.history.state, '', path);
  else globalThis.history.pushState(null, '', path);
  globalThis.dispatchEvent(new CustomEvent('location-changed', { detail: { replace } }));
}

const Base = globalThis.HTMLElement ?? class {};

export class LaresPage extends Base {
  set hass(hass) {
    this._hass = hass;
    this._subscribe();
    const locale = localeOf(hass);
    const key = JSON.stringify([locale, Boolean(hass?.themes?.darkMode)]);
    if (key !== this._localeKey) {
      this._localeKey = key;
      this._locale = locale;
      this._language = locale.language;
      this._update();
    }
  }

  // The view comes from the server (ADR-0004): now, after every change and
  // every minute; null while Lares is not loaded.
  _subscribe() {
    if (this._unsubscribe || !this.isConnected || !this._hass?.connection) return;
    this._unsubscribe = this._hass.connection
      .subscribeMessage(
        (view) => {
          this._view = view;
          this._received = Date.now();
          this._update();
        },
        { type: 'lares/subscribe' },
      )
      .catch(() => {
        this._unsubscribe = null;
        this._view = null;
        this._update();
        return () => {};
      });
  }

  disconnectedCallback() {
    clearInterval(this._staleTimer);
    this._staleTimer = null;
    const unsubscribe = this._unsubscribe;
    this._unsubscribe = null;
    unsubscribe?.then((stop) => stop()).catch(() => {});
  }

  set narrow(narrow) {
    if (Boolean(narrow) === this._narrow) return;
    this._narrow = Boolean(narrow);
    this._update();
  }

  // Set by Home Assistant on every change of the address, also for the back
  // button and a reload, so the tab always follows the address.
  set route(route) {
    this._route = route;
    const tab = tabFromPath(route?.path);
    const first = String(route?.path ?? '').split('/').filter(Boolean)[0];
    if (first === ACTIVITY_PATH) {
      // A bookmark of the old tab Activity: the statistics, for everybody.
      navigate(statisticsAddress(route.prefix), true);
      this._route = { ...route, path: '/statistics' };
      this._tab = 'statistics';
      this._update();
      return;
    }
    if (first === RULES_PATH) {
      // A bookmark of the old tab Rules: Setup for a parent; a child, who has
      // no Setup, is led on to Today once the view says so (_update).
      navigate(setupPath(route.prefix), true);
      this._route = { ...route, path: '/setup' };
      this._tab = 'setup';
      this._update();
      return;
    }
    if (!tab) {
      // /lares alone, or an address that is no tab: show Today, and replace
      // the address so that back does not return to it.
      navigate(pathForTab(route?.prefix, DEFAULT_TAB), true);
      this._select(DEFAULT_TAB);
      return;
    }
    if (tab === 'setup') {
      // An address below /setup that is no page leads to the overview.
      const { canonical } = resolveSetupPath(route.path);
      const given = String(route.path).split('/').filter(Boolean).slice(1);
      if (canonical.join('/') !== given.join('/')) navigate(setupPath(route.prefix, ...canonical), true);
    }
    if (tab === 'statistics') {
      // Below /statistics/<child> only the bookings are a page.
      const { canonical } = resolveStatisticsPath(route.path);
      const given = String(route.path).split('/').filter(Boolean).slice(1);
      if (canonical.join('/') !== given.join('/')) {
        navigate([statisticsAddress(route.prefix), ...canonical].join('/'), true);
        this._route = { ...route, path: ['', 'statistics', ...canonical].join('/') };
      }
    }
    // Also within a tab: the page of Setup follows the address too.
    this._tab = tab;
    this._update();
  }

  set panel(panel) {
    this._panel = panel;
  }

  connectedCallback() {
    this._build();
    this._subscribe();
    // An old view says so even when nothing else arrives.
    this._staleTimer ??= setInterval(() => this._update(), CHECK_STALE);
    this._update();
  }

  _select(tab) {
    if (tab === this._tab) return;
    this._tab = tab;
    this._update();
  }

  _open(tab, focus) {
    // The tab Setup, pressed on a page behind it, leads back to its overview.
    const behind = tab === 'setup' && resolveSetupPath(this._route?.path).page !== 'overview';
    // The tab Statistics, pressed on the list of bookings, leads back to the
    // statistics of the same child.
    const at = resolveStatisticsPath(this._route?.path);
    if (tab === 'statistics' && this._tab === 'statistics' && at.bookings) {
      navigate(statisticsAddress(this._route?.prefix, at.child), false);
    } else if (tab !== this._tab || behind) navigate(pathForTab(this._route?.prefix, tab), false);
    this._select(tab);
    if (focus) this._tabs?.[tab]?.button.focus();
  }

  // Where a button that leads on goes: a tab of the page, or a page of Home
  // Assistant.
  _lead(action) {
    if (action?.tab) this._open(action.tab, false);
    else if (action?.path) navigate(action.path, action.replace === true);
  }

  _build() {
    if (this._root) return;
    this._root = this.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = `${DESIGN}\n${STYLE}`;

    // `page` and `dark` go on the host (design.js): only there the page is as
    // high as the window and takes the family accent. `narrow` goes on this
    // element around the frame.
    this.classList.add('page');
    this._shell = element('div');
    const frame = element('div', 'frame');

    const brand = element('div', 'brand');
    // A button of its own: ha-menu-button is not a public interface and may
    // be missing when the page is opened directly.
    this._menu = element('button', 'menu');
    this._menu.type = 'button';
    this._menu.append(symbol('menu'));
    this._menu.addEventListener('click', () => {
      this.dispatchEvent(new Event('hass-toggle-menu', { bubbles: true, composed: true }));
    });
    const icon = element('img');
    icon.src = ICON_URL;
    icon.alt = '';
    this._title = element('span');
    brand.append(this._menu, icon, this._title);

    this._tablist = element('div', 'tabs');
    this._tablist.setAttribute('role', 'tablist');
    this._tabs = {};
    for (const tab of TABS) {
      const button = element('button');
      button.type = 'button';
      button.id = `tab-${tab}`;
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-controls', 'panel');
      button.addEventListener('click', () => this._open(tab, false));
      const word = element('span');
      const count = element('span', 'count');
      count.hidden = true;
      button.append(symbol(TAB_SYMBOLS[tab]), word, count);
      this._tabs[tab] = { button, word, count };
      this._tablist.append(button);
    }
    this._tablist.addEventListener('keydown', (event) => {
      const tab = nextTab(this._tab, event.key, visibleTabs(this._view, this._tab));
      if (!tab) return;
      event.preventDefault();
      this._open(tab, true);
    });

    this._content = element('div', 'content');
    this._content.id = 'panel';
    this._content.setAttribute('role', 'tabpanel');
    this._content.tabIndex = 0;
    const options = { navigate: (action) => this._lead(action), icon: ICON_URL, memory: MEMORY };
    this._today = new TodayView(this._content, (msg) => this._hass.callWS(msg), options);
    this._statistics = new StatisticsView(this._content, (msg) => this._hass.callWS(msg), options);
    this._setup = new SetupView(this._content, (msg) => this._hass.callWS(msg), options);
    this._noAccess = new EmptyState(ICON_URL, options.navigate);
    this._noAccess.el.hidden = true;
    this._content.append(this._noAccess.el);

    frame.append(brand, this._tablist, this._content);
    this._shell.append(frame);
    this._root.append(style, this._shell);
  }

  // Updates in place instead of building anew, so keyboard focus stays.
  _update() {
    if (!this._root) return;
    const texts = textsFor(this._language);
    let tab = this._tab ?? DEFAULT_TAB;
    // A tab the user may not see is not there: its address leads to Today.
    // Only when a view is there and says so: before the first view and while
    // Lares reloads (null) a parent's bookmark must survive.
    const setupOnly = isSetupOnly(this._view);
    if (setupOnly) {
      // Without a parent every address leads to the first step.
      const at = resolveSetupPath(this._route?.path);
      if (tab !== 'setup' || at.page !== 'start' || at.params.step !== '1') {
        tab = 'setup';
        this._tab = tab;
        navigate(setupPath(this._route?.prefix, 'start', '1'), true);
      }
    } else if (this._view && !hasNoAccess(this._view) && !visibleTabs(this._view).includes(tab)) {
      tab = DEFAULT_TAB;
      this._tab = tab;
      navigate(pathForTab(this._route?.prefix, tab), true);
    }
    this.classList.toggle('dark', Boolean(this._hass?.themes?.darkMode));
    this._shell.className = this._narrow ? 'narrow' : '';
    // textContent, never innerHTML: names of children and apps are not
    // trusted markup.
    this._title.textContent = texts.title;
    this._menu.setAttribute('aria-label', texts.menu);
    this._tablist.setAttribute('aria-label', texts.tabsLabel);

    const locale = this._locale ?? this._language;
    const none = noAccessModel(this._view, texts);
    this._noAccess.show(none?.empty ?? null);
    if (none) {
      // The address stays (a bookmark works again once somebody is added);
      // no view is updated, so no command but the subscription is sent.
      for (const view of [this._today, this._statistics, this._setup]) {
        view.root.hidden = true;
      }
      this._tablist.hidden = true;
      this._content.removeAttribute('aria-labelledby');
      this._content.setAttribute('role', 'region');
      this._content.setAttribute('aria-label', texts.title);
      this._content.dataset.tab = 'none';
      return;
    }
    this._tablist.hidden = false;
    this._content.setAttribute('role', 'tabpanel');
    this._content.removeAttribute('aria-label');
    const since = staleSince(this._received, Date.now());
    const at = resolveStatisticsPath(this._route?.path);
    this._today.root.hidden = tab !== 'today';
    this._statistics.root.hidden = tab !== 'statistics';
    // Without a parent the other tabs have nothing to show and ask nothing.
    if (!setupOnly) {
      const prefix = this._route?.prefix;
      this._today.update(this._view, texts, locale, { since, prefix, active: tab === 'today' });
      this._statistics.update(this._view, texts, locale, { prefix, active: tab === 'statistics', at });
    }
    this._setup.root.hidden = tab !== 'setup';
    this._setup.update(this._view, texts, locale, tab === 'setup', this._route);

    // A number on a tab is the number of entries under Needs you.
    const needs = setupOnly ? 0 : this._today.needsCount;
    const shown = visibleTabs(this._view, tab);
    for (const name of TABS) {
      const { button, word, count } = this._tabs[name];
      button.hidden = !shown.includes(name);
      const selected = name === tab;
      word.textContent = texts.tabs[name];
      count.hidden = name !== 'today' || !needs;
      count.textContent = name === 'today' && needs ? String(needs) : '';
      button.setAttribute('aria-selected', String(selected));
      // Roving tabindex: Tab enters the tab list at the selected tab, the
      // arrow keys move inside it.
      button.tabIndex = selected ? 0 : -1;
    }
    this._content.setAttribute('aria-labelledby', `tab-${tab}`);
    // All tabs share the one scrolling content: a new tab starts at its top,
    // not where the last one was left.
    // Pages behind a tab do the same.
    const place =
      tab === 'setup'
        ? `setup/${resolveSetupPath(this._route?.path).page}`
        : tab === 'statistics' && at.bookings
          ? 'statistics/bookings'
          : tab;
    if (this._content.dataset.tab !== tab || this._content.dataset.place !== place) this._content.scrollTop = 0;
    this._content.dataset.tab = tab;
    this._content.dataset.place = place;
  }
}

// Guarded: defining a custom element twice throws.
if (globalThis.customElements && !globalThis.customElements.get(PAGE_TAG)) {
  globalThis.customElements.define(PAGE_TAG, LaresPage);
  console.info(`%c${PAGE_TAG} ${PAGE_VERSION}`, 'font-weight: bold');
}
