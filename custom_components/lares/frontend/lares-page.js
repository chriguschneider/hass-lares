// The Lares page in the sidebar (ADR-0006). Registered by page.py with
// panel_custom and loaded only when somebody opens /lares; dashboards never
// load it.
//
// Plain ES modules, no build step: what is committed is what the browser
// runs. Pure helpers are exported so vitest can test them in Node, where
// HTMLElement and customElements do not exist.

import { ActivityView, firstDayOf } from './page-activity.js';
import { TodayView } from './page-today.js';
import { STYLE } from './style.js';
import { textsFor } from './texts.js';

export const PAGE_VERSION = '0.0.1';
export const PAGE_TAG = 'lares-page';
export const PAGE_PREFIX = '/lares';

// Every tab has an address of its own: /lares/<tab>.
export const TABS = ['today', 'activity', 'rules', 'setup'];
export const DEFAULT_TAB = 'today';

/** The tab a route path such as "/rules" points to, or null. */
export function tabFromPath(path) {
  const first = String(path ?? '').split('/').filter(Boolean)[0];
  return TABS.includes(first) ? first : null;
}

export function pathForTab(prefix, tab) {
  return `${prefix || PAGE_PREFIX}/${tab}`;
}

/** The tab a key moves to from tab (WAI-ARIA tabs pattern), or null. */
export function nextTab(tab, key) {
  const index = TABS.indexOf(tab);
  if (index < 0) return null;
  switch (key) {
    case 'ArrowRight':
      return TABS[(index + 1) % TABS.length];
    case 'ArrowLeft':
      return TABS[(index - 1 + TABS.length) % TABS.length];
    case 'Home':
      return TABS[0];
    case 'End':
      return TABS[TABS.length - 1];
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
    if (this._menu) this._menu.hass = hass;
    this._subscribe();
    const locale = localeOf(hass);
    const key = JSON.stringify(locale);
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
    const unsubscribe = this._unsubscribe;
    this._unsubscribe = null;
    unsubscribe?.then((stop) => stop()).catch(() => {});
  }

  set narrow(narrow) {
    this._narrow = narrow;
    if (this._menu) this._menu.narrow = narrow;
  }

  // Set by Home Assistant on every change of the address, also for the back
  // button and a reload, so the tab always follows the address.
  set route(route) {
    this._route = route;
    const tab = tabFromPath(route?.path);
    if (!tab) {
      // /lares alone, or an address that is no tab: show Today, and replace
      // the address so that back does not return to it.
      navigate(pathForTab(route?.prefix, DEFAULT_TAB), true);
      this._select(DEFAULT_TAB);
      return;
    }
    this._select(tab);
  }

  set panel(panel) {
    this._panel = panel;
  }

  connectedCallback() {
    this._build();
    this._subscribe();
    this._update();
  }

  _select(tab) {
    if (tab === this._tab) return;
    this._tab = tab;
    this._update();
  }

  _open(tab, focus) {
    if (tab !== this._tab) navigate(pathForTab(this._route?.prefix, tab), false);
    this._select(tab);
    if (focus) this._tabs?.[tab]?.focus();
  }

  _build() {
    if (this._root) return;
    this._root = this.attachShadow({ mode: 'open' });

    const style = document.createElement('style');
    style.textContent = STYLE;

    const header = document.createElement('header');
    const toolbar = document.createElement('div');
    toolbar.className = 'toolbar';
    // The button that opens the sidebar on a narrow screen; an element of
    // the frontend of Home Assistant.
    this._menu = document.createElement('ha-menu-button');
    this._menu.hass = this._hass;
    this._menu.narrow = this._narrow;
    this._title = document.createElement('h1');
    toolbar.append(this._menu, this._title);

    this._tablist = document.createElement('div');
    this._tablist.setAttribute('role', 'tablist');
    this._tabs = {};
    for (const tab of TABS) {
      const button = document.createElement('button');
      button.type = 'button';
      button.id = `tab-${tab}`;
      button.setAttribute('role', 'tab');
      button.setAttribute('aria-controls', 'panel');
      button.addEventListener('click', () => this._open(tab, false));
      this._tabs[tab] = button;
      this._tablist.append(button);
    }
    this._tablist.addEventListener('keydown', (event) => {
      const tab = nextTab(this._tab, event.key);
      if (!tab) return;
      event.preventDefault();
      this._open(tab, true);
    });
    header.append(toolbar, this._tablist);

    this._panelEl = document.createElement('section');
    this._panelEl.id = 'panel';
    this._panelEl.setAttribute('role', 'tabpanel');
    this._panelEl.tabIndex = 0;
    this._heading = document.createElement('h2');
    this._empty = document.createElement('p');
    this._empty.className = 'empty';
    this._panelEl.append(this._heading, this._empty);
    this._today = new TodayView(this._panelEl, (msg) => this._hass.callWS(msg));
    this._activity = new ActivityView(this._panelEl, (msg) => this._hass.callWS(msg));

    this._root.append(style, header, this._panelEl);
  }

  // Updates in place instead of building anew, so keyboard focus stays.
  _update() {
    if (!this._root) return;
    const texts = textsFor(this._language);
    const tab = this._tab ?? DEFAULT_TAB;
    // textContent, never innerHTML: names of children and apps are not
    // trusted markup.
    this._title.textContent = texts.title;
    this._tablist.setAttribute('aria-label', texts.tabsLabel);
    for (const name of TABS) {
      const button = this._tabs[name];
      const selected = name === tab;
      button.textContent = texts.tabs[name];
      button.setAttribute('aria-selected', String(selected));
      // Roving tabindex: Tab enters the tab list at the selected tab, the
      // arrow keys move inside it.
      button.tabIndex = selected ? 0 : -1;
    }
    this._panelEl.setAttribute('aria-labelledby', `tab-${tab}`);
    this._panelEl.dataset.tab = tab;
    this._heading.textContent = texts.tabs[tab];
    this._empty.textContent = texts.empty;
    this._empty.hidden = tab === 'today' || tab === 'activity';
    this._today.root.hidden = tab !== 'today';
    this._today.update(this._view, texts, this._locale ?? this._language);
    this._activity.root.hidden = tab !== 'activity';
    this._activity.update(
      this._view,
      texts,
      this._locale ?? this._language,
      tab === 'activity',
      firstDayOf(this._hass, this._language),
    );
  }
}

// Guarded: defining a custom element twice throws.
if (globalThis.customElements && !globalThis.customElements.get(PAGE_TAG)) {
  globalThis.customElements.define(PAGE_TAG, LaresPage);
  console.info(`%c${PAGE_TAG} ${PAGE_VERSION}`, 'font-weight: bold');
}
