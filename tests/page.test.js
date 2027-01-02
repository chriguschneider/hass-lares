// The page in Node: pure helpers, texts, styles and version sync. No browser.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DESIGN } from '../custom_components/lares/frontend/design.js';
import {
  DEFAULT_TAB,
  ICON_URL,
  LaresPage,
  PAGE_PREFIX,
  PAGE_TAG,
  PAGE_VERSION,
  STALE_AFTER,
  TABS,
  TAB_SYMBOLS,
  languageOf,
  localeOf,
  nextTab,
  pathForTab,
  staleSince,
  tabFromPath,
} from '../custom_components/lares/frontend/lares-page.js';
import {
  ANSWER_FOR,
  FAMILY_LINK_PATH,
  INITIAL_STATE,
  LOADING_DELAY,
  SETTINGS_PATH,
  TodayView,
  barShare,
  cardFacts,
  childColor,
  givesNoValues,
  needsModel,
  chartModel,
  chartTarget,
  weekAfterError,
  letterOf,
  statusModel,
  clampNuces,
  errorCode,
  errorText,
  fadedState,
  fadesAway,
  formatClock,
  formatMinutes,
  formatMoney,
  lockKind,
  placeOf,
  resultStatus,
  ringModel,
  sliderFill,
  timeLeftText,
  timeRunning,
  usesAmPm,
  sliderMax,
  summaryText,
  runningText,
  todayModel,
  chosenDevice,
  commandMessage,
  defaultDevice,
  devicesOf,
  earliestBedtime,
  keptChoices,
  screenTimeSum,
} from '../custom_components/lares/frontend/page-today.js';
import { NUT_THUMB, nut } from '../custom_components/lares/frontend/nut.js';
import { STYLE } from '../custom_components/lares/frontend/style.js';
import { DRAWN, SYMBOLS } from '../custom_components/lares/frontend/symbols.js';
import { TEXTS, fill, textsFor } from '../custom_components/lares/frontend/texts.js';
import { FakeElement, fakeClassList, fakeDocument, wordsOf } from './fake-dom.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const FRONTEND = 'custom_components/lares/frontend';

const leafKeys = (obj, prefix = '') =>
  Object.entries(obj).flatMap(([key, value]) =>
    value && typeof value === 'object' ? leafKeys(value, `${prefix}${key}.`) : [`${prefix}${key}`],
  );

describe('metadata', () => {
  it('keeps PAGE_VERSION, package.json and manifest.json in sync', () => {
    const pkg = JSON.parse(read('package.json'));
    const manifest = JSON.parse(read('custom_components/lares/manifest.json'));
    expect(PAGE_VERSION).toBe(pkg.version);
    expect(PAGE_VERSION).toBe(manifest.version);
  });

  it('uses the element and address of ADR-0006', () => {
    expect(PAGE_TAG).toBe('lares-page');
    expect(PAGE_TAG).toMatch(/^[a-z][a-z0-9._]*-[a-z0-9._-]*$/);
    expect(PAGE_PREFIX).toBe('/lares');
  });

  it('loads in Node without defining an element', () => {
    expect(globalThis.customElements).toBeUndefined();
  });

  it('never writes markup from text', () => {
    for (const name of readdirSync(new URL(`../${FRONTEND}`, import.meta.url))) {
      expect(read(`${FRONTEND}/${name}`), name).not.toMatch(/\.(innerHTML|outerHTML)\s*=|insertAdjacentHTML\(/);
    }
  });
});

describe('tabs and addresses', () => {
  it('has the three tabs, Today first', () => {
    expect(TABS).toEqual(['today', 'statistics', 'setup']);
    expect(DEFAULT_TAB).toBe('today');
  });

  it('reads the tab from the address', () => {
    expect(tabFromPath('/today')).toBe('today');
    expect(tabFromPath('/statistics')).toBe('statistics');
    expect(tabFromPath('/statistics/')).toBe('statistics');
    expect(tabFromPath('/statistics/alex/bookings')).toBe('statistics');
    // Activity is no tab any more.
    expect(tabFromPath('/activity')).toBeNull();
    // Rules is no tab any more.
    expect(tabFromPath('/rules')).toBeNull();
    expect(tabFromPath('/setup/more')).toBe('setup');
  });

  it('knows no tab for the bare page or an unknown address', () => {
    expect(tabFromPath('')).toBeNull();
    expect(tabFromPath('/')).toBeNull();
    expect(tabFromPath(undefined)).toBeNull();
    expect(tabFromPath('/nothing')).toBeNull();
    expect(tabFromPath('/constructor')).toBeNull();
  });

  it('gives every tab an address of its own that leads back to it', () => {
    for (const tab of TABS) {
      const path = pathForTab('/lares', tab);
      expect(path).toBe(`/lares/${tab}`);
      expect(tabFromPath(path.slice('/lares'.length))).toBe(tab);
    }
    expect(pathForTab(undefined, 'setup')).toBe('/lares/setup');
  });
});

describe('tabs scroll on their own', () => {
  beforeEach(() => {
    globalThis.document = fakeDocument();
  });
  afterEach(() => {
    delete globalThis.document;
  });

  it('starts a new tab at its top, and keeps the place within a tab', () => {
    const page = new LaresPage();
    page.attachShadow = () => new FakeElement('shadow');
    page.classList = fakeClassList();
    page.connectedCallback();
    page.route = { prefix: '/lares', path: '/today' };
    const content = page._content;
    content.scrollTop = 800;
    page.narrow = true;
    expect(content.scrollTop).toBe(800);
    page.route = { prefix: '/lares', path: '/statistics' };
    expect(content.scrollTop).toBe(0);
    expect(content.dataset.tab).toBe('statistics');
    // The list of bookings is a page of its own: it starts at its top too.
    content.scrollTop = 500;
    page.route = { prefix: '/lares', path: '/statistics/alex/bookings' };
    expect(content.scrollTop).toBe(0);
    expect(content.dataset.tab).toBe('statistics');
    page.disconnectedCallback();
  });
});

describe('the old address of the tab Rules', () => {
  beforeEach(() => {
    globalThis.document = fakeDocument();
  });
  afterEach(() => {
    delete globalThis.document;
    vi.unstubAllGlobals();
  });

  const open = (view) => {
    const replaced = [];
    vi.stubGlobal('history', { state: null, replaceState: (...args) => replaced.push(args[2]) });
    vi.stubGlobal('dispatchEvent', () => true);
    const page = new LaresPage();
    page.attachShadow = () => new FakeElement('shadow');
    page.classList = fakeClassList();
    page.connectedCallback();
    page._view = view;
    page.route = { prefix: '/lares', path: '/rules' };
    return { page, replaced };
  };

  it('leads a parent to Setup, replacing the address', () => {
    const { page, replaced } = open({ parent: true, children: [] });
    expect(replaced[0]).toBe('/lares/setup');
    expect(page._tab).toBe('setup');
    page.disconnectedCallback();
  });

  it('leads a child, who has no Setup, on to Today', () => {
    const { page, replaced } = open({ parent: false, access: 'child', children: [] });
    expect(replaced).toEqual(['/lares/setup', '/lares/today']);
    expect(page._tab).toBe('today');
    page.disconnectedCallback();
  });

  it('keeps a parent on Setup while the view is not there yet', () => {
    const { page } = open(undefined);
    expect(page._tab).toBe('setup');
    page.disconnectedCallback();
  });
});

describe('the tab Statistics and its addresses', () => {
  beforeEach(() => {
    globalThis.document = fakeDocument();
  });
  afterEach(() => {
    delete globalThis.document;
    vi.unstubAllGlobals();
  });

  const CHILDREN = [
    { id: 'alex', name: 'Alex', color: 0 },
    { id: 'sam', name: 'Sam', color: 1 },
  ];
  const open = (view, path) => {
    const moves = [];
    vi.stubGlobal('history', {
      state: null,
      replaceState: (...args) => moves.push(['replace', args[2]]),
      pushState: (...args) => moves.push(['push', args[2]]),
    });
    vi.stubGlobal('dispatchEvent', () => true);
    const sent = [];
    const page = new LaresPage();
    page.attachShadow = () => new FakeElement('shadow');
    page.classList = fakeClassList();
    page._hass = { callWS: (msg) => sent.push(msg) && new Promise(() => {}) };
    page.connectedCallback();
    page._view = view;
    page.route = { prefix: '/lares', path };
    return { page, moves, sent };
  };
  // Home Assistant hands the page the new route after every move.
  const follow = (page, moves) => {
    page.route = { prefix: '/lares', path: moves.at(-1)[1].slice('/lares'.length) };
  };

  it('leads the old address of Activity to Statistics, replacing it', () => {
    const { page, moves } = open({ parent: true, children: CHILDREN }, '/activity');
    expect(moves).toEqual([['replace', '/lares/statistics']]);
    expect(page._tab).toBe('statistics');
    expect(page._tabs.statistics.button.getAttribute('aria-selected')).toBe('true');
    page.disconnectedCallback();
  });

  it('shows the child of the address, and all children without one', () => {
    const { page, moves, sent } = open({ parent: true, children: CHILDREN }, '/statistics/sam');
    expect(moves).toEqual([]);
    expect(sent.find((m) => m.type === 'lares/statistics').child).toBe('sam');
    const bare = open({ parent: true, children: CHILDREN }, '/statistics');
    expect(bare.moves).toEqual([]);
    // Two children and no child in the address: all of them, with no child named.
    expect(bare.sent.find((m) => m.type === 'lares/statistics')).toEqual({ type: 'lares/statistics', period: 'week', offset: 0 });
    page.disconnectedCallback();
    bare.page.disconnectedCallback();
  });

  it('leads an unknown child, and a sibling for a child, to the statistics', () => {
    const { page, moves } = open({ parent: true, children: CHILDREN }, '/statistics/mia');
    expect(moves).toEqual([['replace', '/lares/statistics']]);
    page.disconnectedCallback();
    const kid = open({ parent: false, access: 'child', children: [CHILDREN[1]] }, '/statistics/alex/bookings');
    expect(kid.moves).toEqual([['replace', '/lares/statistics']]);
    follow(kid.page, kid.moves);
    const asked = kid.sent.filter((m) => m.child);
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.every((m) => m.child === 'sam')).toBe(true);
    kid.page.disconnectedCallback();
  });

  it('cuts off an address below a child that is no page', () => {
    const { page, moves } = open({ parent: true, children: CHILDREN }, '/statistics/alex/nothing');
    expect(moves).toEqual([['replace', '/lares/statistics/alex']]);
    page.disconnectedCallback();
  });

  it('keeps the tab on the list of bookings, follows the back button, and the tab leads back to the child', () => {
    const { page, moves, sent } = open({ parent: true, children: CHILDREN }, '/statistics/sam/bookings');
    expect(page._tab).toBe('statistics');
    expect(page._tabs.statistics.button.getAttribute('aria-selected')).toBe('true');
    expect(page._statistics._bookings.el.hidden).toBe(false);
    expect(sent).toContainEqual({ type: 'lares/bookings', limit: 20, child: 'sam' });
    // Back: Home Assistant sets the route of before.
    page.route = { prefix: '/lares', path: '/statistics/sam' };
    expect(page._statistics._bookings.el.hidden).toBe(true);
    page.route = { prefix: '/lares', path: '/statistics/sam/bookings' };
    page._tabs.statistics.button.click();
    expect(moves.at(-1)).toEqual(['push', '/lares/statistics/sam']);
    page.disconnectedCallback();
  });
});

describe('setup through a reload', () => {
  beforeEach(() => {
    globalThis.document = fakeDocument();
  });
  afterEach(() => {
    delete globalThis.document;
  });

  const mount = (path) => {
    const page = new LaresPage();
    page.attachShadow = () => new FakeElement('shadow');
    page.classList = fakeClassList();
    page.connectedCallback();
    page.route = { prefix: '/lares', path };
    return page;
  };

  it('keeps a parent on Setup while the view is null, and shows its tab', () => {
    const page = mount('/setup');
    page._view = { parent: true, children: [] };
    page._update();
    page._view = null;
    page._update();
    expect(page._tab).toBe('setup');
    expect(page._content.dataset.tab).toBe('setup');
    expect(page._tabs.setup.button.hidden).toBe(false);
    page._view = { parent: true, children: [] };
    page._update();
    expect(page._tab).toBe('setup');
    page.disconnectedCallback();
  });

  it('still leads a user who is no parent to Today', () => {
    const page = mount('/setup');
    const replaced = [];
    vi.stubGlobal('history', { state: null, replaceState: (...args) => replaced.push(args) });
    vi.stubGlobal('dispatchEvent', () => true);
    page._view = { parent: false, children: [] };
    try {
      page._update();
    } finally {
      vi.unstubAllGlobals();
    }
    expect(replaced.at(-1)[2]).toBe('/lares/today');
    expect(page._tab).toBe('today');
    expect(page._tabs.setup.button.hidden).toBe(true);
    page.disconnectedCallback();
  });
});

describe('keyboard', () => {
  it('moves with the arrow keys and wraps around', () => {
    expect(nextTab('today', 'ArrowRight')).toBe('statistics');
    expect(nextTab('setup', 'ArrowRight')).toBe('today');
    expect(nextTab('today', 'ArrowLeft')).toBe('setup');
    expect(nextTab('setup', 'ArrowLeft')).toBe('statistics');
  });

  it('jumps with Home and End', () => {
    expect(nextTab('setup', 'Home')).toBe('today');
    expect(nextTab('statistics', 'End')).toBe('setup');
  });

  it('ignores other keys', () => {
    expect(nextTab('today', 'Enter')).toBeNull();
    expect(nextTab('today', 'a')).toBeNull();
    expect(nextTab(undefined, 'ArrowRight')).toBeNull();
  });
});

describe('texts', () => {
  it('has English and German with the same keys', () => {
    expect(Object.keys(TEXTS).sort()).toEqual(['de', 'en']);
    expect(leafKeys(TEXTS.de).sort()).toEqual(leafKeys(TEXTS.en).sort());
    for (const value of [...Object.values(TEXTS.en.tabs), ...Object.values(TEXTS.de.tabs)]) {
      expect(value).toBeTruthy();
    }
  });

  it('names every tab', () => {
    for (const texts of Object.values(TEXTS)) {
      expect(Object.keys(texts.tabs).sort()).toEqual([...TABS].sort());
    }
  });

  it('follows the language of the user, English otherwise', () => {
    expect(textsFor('de')).toBe(TEXTS.de);
    expect(textsFor('de-CH')).toBe(TEXTS.de);
    expect(textsFor('en-GB')).toBe(TEXTS.en);
    expect(textsFor('fr')).toBe(TEXTS.en);
    expect(textsFor(undefined)).toBe(TEXTS.en);
  });

  it('reads the language from Home Assistant', () => {
    expect(languageOf({ locale: { language: 'de' }, language: 'en' })).toBe('de');
    expect(languageOf({ language: 'de' })).toBe('de');
    expect(languageOf(undefined)).toBe('en');
  });

  it('reads the formats for numbers and times from Home Assistant', () => {
    const hass = { locale: { language: 'de', number_format: 'comma_decimal', time_format: '12' } };
    expect(localeOf(hass)).toEqual({ language: 'de', number_format: 'comma_decimal', time_format: '12' });
    expect(localeOf(undefined)).toEqual({ language: 'en', number_format: undefined, time_format: undefined });
  });
});

describe('the design of the family', () => {
  // design.css of repo-standard at 6892710, as the owner approved it. A new
  // version is copied in whole, with this hash and the first line changed.
  const DESIGN_SHA256 = 'f0bf7438899495ff2ece0e8e10539caa53ad7eec116b34b7a01f38a86bdbcf47';

  it('goes in unchanged', () => {
    expect(createHash('sha256').update(DESIGN).digest('hex')).toBe(DESIGN_SHA256);
    expect(read(`${FRONTEND}/design.js`).split('\n')[0]).toMatch(
      /^\/\/ design\.css of chriguschneider\/repo-standard, docs\/home-assistant-design\/design\.css at commit 6892710/,
    );
  });

  it('is what the page puts in first, and Lares only adds to it', () => {
    const source = read(`${FRONTEND}/lares-page.js`);
    expect(source).toMatch(/style\.textContent = `\$\{DESIGN\}\\n\$\{STYLE\}`/);
  });

  it('gives every tab its symbol and a word, Setup last', () => {
    expect(TAB_SYMBOLS).toEqual({
      today: 'calendar-today',
      statistics: 'chart-bar',
      setup: 'cog',
    });
    for (const name of Object.values(TAB_SYMBOLS)) expect(SYMBOLS[name]).toMatch(/^M/);
    expect(TABS.at(-1)).toBe('setup');
    expect(TEXTS.de.tabs.today).toBe('Heute');
    expect(TEXTS.de.tabs.setup).toBe('Einrichten');
  });

  it('serves the colour icon from frontend/, the drawing of docs/images/icon.svg', () => {
    expect(ICON_URL).toMatch(/\/frontend\/icon\.svg$/);
    expect(read(`${FRONTEND}/icon.svg`)).toBe(read('docs/images/icon.svg'));
  });
});

// The two rules that give the slider a nut for a thumb, and the rule of the disabled slider.
const THUMBS = /\.spend input\[type="range"\](::-webkit-slider-thumb|::-moz-range-thumb|:disabled)\s*{[^}]*}/g;

describe('style', () => {
  // The only fixed colours may be the ones for people; everything else comes
  // from the theme or from design.js.
  const FIXED = /#[0-9a-f]{3,8}\b|\b(rgb|rgba|hsl|hsla)\(/i;

  const PEOPLE = [
    '#C2185B', '#C62828', '#D84315', '#B26A00', '#2E7D32',
    '#00796B', '#1565C0', '#5E4BB5', '#6D4C41', '#546E7A',
  ];

  it('takes every colour from the theme, for light and dark', () => {
    expect(STYLE).not.toMatch(FIXED);
    // Every module of the folder but the two that hold colours on purpose.
    const modules = readdirSync(new URL(`../${FRONTEND}`, import.meta.url)).filter(
      (name) => name.endsWith('.js') && !['design.js', 'style.js', 'page-today.js', 'nut.js'].includes(name),
    );
    expect(modules).toContain('setup-rules.js');
    expect(modules).not.toContain('page-rules.js');
    for (const name of modules) {
      expect(read(`${FRONTEND}/${name}`), name).not.toMatch(FIXED);
    }
    // page-today.js holds exactly the ten colours for people and no other.
    const found = read(`${FRONTEND}/page-today.js`).match(/#[0-9a-f]{3,8}\b/gi) ?? [];
    expect(found).toEqual(PEOPLE);
    // nut.js holds exactly the three colours of the nut: line, shell, cup.
    // style.js takes them from it as a data URL, in which # is %23.
    const nutSource = read(`${FRONTEND}/nut.js`);
    expect(nutSource.match(/#[0-9a-f]{3,8}\b/gi)).toEqual(['#8a5200', '#ff9800', '#f3dcb4']);
    expect(nutSource).not.toMatch(/\b(rgb|rgba|hsl|hsla)\(/i);
  });

  it('gives children that follow each other colours that are not neighbours', () => {
    expect([0, 1, 2].map(childColor)).toEqual(['#C2185B', '#00796B', '#5E4BB5']);
    expect(childColor(10)).toBe(childColor(0));
    expect(new Set(Array.from({ length: 10 }, (_, i) => childColor(i))).size).toBe(10);
  });

  it('switches to dark with the theme of Home Assistant', () => {
    const source = read(`${FRONTEND}/lares-page.js`);
    expect(source).toMatch(/themes\?\.darkMode/);
    expect(DESIGN).toMatch(/:host\(\.dark\),/);
  });

  it('puts page and dark on the host, following the theme, and narrow inside', () => {
    globalThis.document = fakeDocument();
    try {
      const page = new LaresPage();
      page.attachShadow = () => new FakeElement('shadow');
      page.classList = fakeClassList();
      page.connectedCallback();
      expect([...page.classList]).toEqual(['page']);
      page.hass = { themes: { darkMode: true } };
      expect([...page.classList]).toEqual(['page', 'dark']);
      page.narrow = true;
      expect([...page.classList]).toEqual(['page', 'dark']);
      expect(page._shell.className).toBe('narrow');
      expect(page._shell.children.map((el) => el.className)).toEqual(['frame']);
      page.hass = { themes: { darkMode: false } };
      page.narrow = false;
      expect([...page.classList]).toEqual(['page']);
      expect(page._shell.className).toBe('');
      page.disconnectedCallback();
    } finally {
      delete globalThis.document;
    }
  });

  it('leaves to design.js what it does: height, [hidden], the slider, the busy mark, centring', () => {
    // :host(.page) .frame is as high as the window (docs/upstream.md), and
    // .frame keeps head and content in the middle, at most 1240 px wide.
    expect(DESIGN).toMatch(/:host\(\.page\) \.frame \{ height: calc\(var\(--screen\) - var\(--safe-area-inset-top, 0px\) - var\(--safe-area-inset-bottom, 0px\)\); \}/);
    expect(DESIGN).toMatch(/--page-width, 1240px/);
    // The one exception: the track of the ring is darker in the dark (#127).
    expect(STYLE.replace(/:host\(\.dark\) \.ring \.track\s*{[^}]*}/, '')).not.toMatch(/:host/);
    expect(STYLE).toMatch(/:host\(\.dark\) \.ring \.track\s*{\s*opacity:\s*0\.35;/);
    expect(STYLE).not.toMatch(/\b(100dvh|100vh)\b/);
    expect(STYLE).not.toMatch(/safe-area-inset/);
    expect(STYLE).not.toMatch(/height:\s*100%/);
    // The rows of the family are 100% wide: what is indented gives that back.
    expect(STYLE).toMatch(/\.guide \.rows > \.row\.device\s*{\s*width:\s*calc\(100% - min\(20px, 4vw\)\);/);
    expect(STYLE).not.toMatch(/\[hidden\]/);
    expect(STYLE.replace(THUMBS, '')).not.toMatch(/range|slider-thumb|slider-runnable-track/);
    // design.js hides only a direct child symbol of a busy button; the one rule
    // here hides the span.what that holds ours (#102).
    const ownStyle = STYLE.replace(/\.button\[data-busy="true"\] > \.what\s*{[^}]*}/, '').replace(/\.needs \.row > \.button\s*{[^}]*}/, '');
    expect(STYLE).toMatch(/\.button\[data-busy="true"\] > \.what\s*{\s*display:\s*none;/);
    expect(ownStyle).not.toMatch(/data-busy|data-tone|data-chosen/);
    expect(STYLE).not.toMatch(/\.design\b/);
    expect(ownStyle).not.toMatch(/margin(-inline|-left|-right)?:[^;]*auto|justify-self:\s*center|--edge|--page-width/);
    expect(STYLE.match(/\.content\s*{[^}]*}/)).toBeNull();
  });

  it('is never wider than a phone of 320 px', () => {
    const widths = [...STYLE.matchAll(/(?:^|[\s;{])(min-width|width)\s*:\s*(\d+)px/g)];
    for (const [, property, px] of widths) {
      expect(Number(px), property).toBeLessThanOrEqual(320);
    }
    expect(STYLE).toMatch(/\.frame\s*{[^}]*overflow-x:\s*hidden/);
  });

  it('keeps the names of the tabs whole in both languages at 320 px', () => {
    // Seen on a real page: "Einrichtung" broke inside the word at 360 px.
    const tab = STYLE.match(/\.tabs button\s*{([^}]*)}/)[1];
    expect(tab).not.toMatch(/overflow-wrap:\s*anywhere/);
    expect(tab).not.toMatch(/word-break:\s*break-all/);
    expect(STYLE).not.toMatch(/text-transform:\s*uppercase/);
    expect(DESIGN).toMatch(/\.tabs :is\(button, a\) \{[^}]*white-space: nowrap/);
    // On a narrow screen the three tabs share the width equally: 106 px each
    // at 320 px, 12 px type, about 7 px a letter at most.
    expect(DESIGN).toMatch(/\.narrow \.tabs :is\(button, a\) \{ flex: 1; min-width: 0;[^}]*font-size: 12px/);
    for (const texts of Object.values(TEXTS)) {
      for (const name of Object.values(texts.tabs)) expect(name.length * 7, name).toBeLessThanOrEqual(320 / TABS.length);
    }
  });

  it('hides nothing at the end of the page behind the bar at the bottom', () => {
    // The bar is a row of the frame below the content, not laid over it, and
    // only the content scrolls.
    expect(DESIGN).toMatch(/\.narrow \.frame \{ grid-template: "brand" auto "content" 1fr "tabs" auto/);
    expect(DESIGN).toMatch(/\.content \{\s*grid-area: content; overflow: auto;/);
  });

  it('is as high as the window, not as its content', () => {
    // Seen in a browser: ha-panel-custom has no height, so 100% let the whole
    // document scroll, and the bar of a phone lay below the content.
    expect(DESIGN).toMatch(/:host\(\.page\) \{ display: block; --screen: 100vh; \}/);
    expect(DESIGN).toMatch(/--screen: 100dvh/);
    expect(DESIGN).toMatch(/:host\(\.page\) \.frame \{ height: calc\(var\(--screen\) - /);
    expect(read(`${FRONTEND}/lares-page.js`)).toMatch(/this\.classList\.add\('page'\)/);
  });

  it('keeps head and content to the same edges, in the middle of a very wide screen', () => {
    // Seen in a browser at 1600 px: the content was centred under a head at
    // the left. Now .frame of design.js moves both by the same --edge.
    expect(DESIGN).toMatch(/grid-template: "\. brand tabs action \." auto "content content content content content" 1fr \/ var\(--edge\) auto 1fr auto var\(--edge\);/);
    expect(DESIGN).toMatch(/\.brand \{[^}]*padding: 12px 16px;/);
    expect(DESIGN).toMatch(/\.content \{[^}]*padding: 4px calc\(16px \+ var\(--edge\)\) 24px;/);
    expect(DESIGN).toMatch(/\.narrow \.brand \{ padding: 8px 12px; \}/);
    expect(DESIGN).toMatch(/\.narrow \.content \{[^}]*padding: 4px 12px 88px;/);
  });

  it('keeps an answer line clear of the edge when it is scrolled into view', () => {
    expect(STYLE).toMatch(/\.answer\s*{[^}]*scroll-margin-bottom:/);
  });
});

// -- the tab Today ------------------------------------------------------------

const en = TEXTS.en;
const NUX = { minutes: 5, money: 0.25, currency: 'EUR' };
const ENDS = '2027-01-01T17:30:00+00:00';
const TABLET = { time_left: 25, ends_at: ENDS, screen_time_today: 65, bedtime: null };
// A child with one device of its own (tab-<child>) unless ``tablets`` is
// given; ``tablet`` stands for the values of that one device.
const alex = ({ tablet, ...over } = {}) => {
  const child = { id: 'alex', name: 'Alex', balance: 10, color: 0, ...over };
  if ('tablets' in over) return child;
  return { ...child, tablets: [{ id: `tab-${child.id}`, name: null, ...(tablet ?? TABLET) }] };
};
const only = (child) => child.tablets[0];
const mia = (over = {}) => ({ id: 'mia', name: 'Mia', balance: 4, color: 2, ...over });
const parentView = (children = [alex(), mia()]) => ({ parent: true, children, nux: NUX });
// What the card of a child has to spend Nuces: the slider and the uses.
const spendOf = (model, id = 'alex') => model.cards.find((card) => card.id === id).spend;
// The row of a device in the card of a child; a child without one has none.
const rowOf = (model, id = 'alex', n = 0) => model.cards.find((card) => card.id === id).rows[n] ?? null;
const controlsOf = (model, id = 'alex') => rowOf(model, id) ?? { stop: null, lock: null, note: null };

describe('today: texts and numbers', () => {
  it('fills in values as text and leaves unknown keys', () => {
    expect(fill('{name} has {n}', { name: 'Alex', n: 3 })).toBe('Alex has 3');
    expect(fill('{name} {other}', { name: '<b>' })).toBe('<b> {other}');
  });

  it('writes minutes, and unknown never as 0', () => {
    expect(formatMinutes(25, en)).toBe('25 min');
    expect(formatMinutes(60, en)).toBe('1 h');
    expect(formatMinutes(65, en)).toBe('1 h 5 min');
    expect(formatMinutes(0, en)).toBe('0 min');
    expect(formatMinutes(null, en)).toBe('unknown');
    expect(formatMinutes(65, TEXTS.de)).toBe('1 h 5 min');
  });

  it('names every reason of the server in both languages', () => {
    // The reasons come from strings.json, so a new one cannot be forgotten;
    // no_child is the error of a service call, the page never asks for it.
    const strings = JSON.parse(read('custom_components/lares/strings.json'));
    const codes = [
      'connection_lost', 'unauthorized', 'not_found',
      ...Object.keys(strings.exceptions).filter((code) => code !== 'no_child'),
    ];
    for (const texts of Object.values(TEXTS)) {
      for (const code of codes) expect(errorText(code, texts)).not.toBe(texts.errors.other);
      expect(errorText('something_new', texts)).toBe(texts.errors.other);
      expect(errorText(undefined, texts)).toBe(texts.errors.other);
    }
  });
});

describe('today: the slider', () => {
  it('ends at the balance', () => {
    expect(sliderMax(10)).toBe(10);
    expect(sliderMax(0)).toBe(0);
    expect(sliderMax(-3)).toBe(0);
    expect(clampNuces(12, 10)).toBe(10);
    expect(clampNuces(0, 10)).toBe(1);
    expect(clampNuces(3, 10)).toBe(3);
    expect(clampNuces(3, 0)).toBe(0);
    const spend = spendOf(todayModel(parentView(), { ...INITIAL_STATE, nuces: { alex: 99 } }, en, 'en'));
    expect(spend.slider).toMatchObject({ min: 1, max: 10, value: 10 });
    // Each child has its own number; one not moved yet starts at 1.
    const model = todayModel(parentView(), { ...INITIAL_STATE, nuces: { alex: 3 } }, en, 'en');
    expect(spendOf(model, 'alex').slider.value).toBe(3);
    expect(spendOf(model, 'mia').slider.value).toBe(1);
  });

  it('keeps the buttons without Nuces, off, at the worth of 1 Nux, and says why', () => {
    for (const balance of [0, -3]) {
      const spend = spendOf(todayModel(parentView([alex({ balance })]), INITIAL_STATE, en, 'en'));
      // The slider is off and says 0 Nuces.
      expect(spend.slider).toMatchObject({ value: 0, valueText: '0 Nuces', disabled: true });
      // The buttons stay, so all cards keep their shape.
      expect(spend.uses.map((u) => [u.text, u.disabled, u.explained, u.main])).toEqual([
        ['5 min', true, true, false],
        ['0.25', true, true, false],
      ]);
      expect(spend.note).toBe(fill(en.today.nothingToUse, { name: 'Alex' }));
    }
    // No Nuces wins over a time left that is unknown: it covers every button.
    const unknown = alex({ balance: 0, tablet: { ...TABLET, time_left: null } });
    expect(spendOf(todayModel(parentView([unknown]), INITIAL_STATE, en, 'en')).note).toBe(
      fill(en.today.nothingToUse, { name: 'Alex' }),
    );
    // Stopping needs no Nuces.
    expect(controlsOf(todayModel(parentView([alex({ balance: 0 })]), INITIAL_STATE, en, 'en')).stop).not.toBeNull();
  });

  it('fills the first use that can be had, and none when none can', () => {
    const main = (child, rules) =>
      spendOf(todayModel({ ...parentView([child]), rules }, INITIAL_STATE, en, 'en')).uses.filter((u) => u.main).map((u) => u.use);
    expect(main(alex())).toEqual(['release']);
    expect(main(alex({ tablet: { ...TABLET, time_left: null } }))).toEqual(['pay_out']);
    expect(main(alex(), { tablet: false })).toEqual(['pay_out']);
    expect(main(alex({ balance: 0 }))).toEqual([]);
    expect(main(alex({ tablet: { ...TABLET, time_left: null } }), { pocket_money: false })).toEqual([]);
  });

  it('names the child on the slider and on every button', () => {
    const model = todayModel(parentView(), INITIAL_STATE, en, 'en');
    expect(spendOf(model).slider.name).toBe('Nuces to use for Alex');
    expect(spendOf(model).uses.map((u) => u.label)).toEqual(['Tablet time for Alex: 5 min', 'Pocket money for Alex: €0.25']);
    expect(spendOf(model, 'mia').uses.map((u) => u.label)).toEqual(['Pocket money for Mia: €0.25']);
    expect(controlsOf(model).stop.label).toBe('Stop Tablet of Alex');
  });

  it('says what the number is worth for each use', () => {
    const spend = spendOf(todayModel(parentView(), { ...INITIAL_STATE, nuces: { alex: 3 } }, en, 'en'));
    expect(spend.uses.map((u) => u.use)).toEqual(['release', 'pay_out']);
    // The symbol says tablet or cash; the currency is in the label.
    expect(spend.uses.map((u) => [u.symbol, u.text])).toEqual([['tablet', '15 min'], ['cash', '0.75']]);
    expect(spend.uses[1].label).toBe('Pocket money for Alex: €0.75');
    expect(spend.slider).toMatchObject({ number: '3', valueText: '3 Nuces' });
    const de = spendOf(todayModel(parentView(), { ...INITIAL_STATE, nuces: { alex: 3 } }, TEXTS.de, 'de'));
    expect(de.uses[1].text).toBe('0,75');
    expect(de.uses[1].label).toMatch(/^Sackgeld für Alex: 0,75\s€$/);
  });
});

describe('today: without a tablet', () => {
  it('leaves out its values and its button instead of showing them empty', () => {
    const facts = cardFacts(mia(), en, 'en');
    expect(facts.map((f) => f.key)).toEqual(['balance']);
    const model = todayModel(parentView(), INITIAL_STATE, en, 'en');
    expect(spendOf(model, 'mia').uses.map((u) => u.use)).toEqual(['pay_out']);
    expect(controlsOf(model, 'mia').stop).toBeNull();
  });

  it('shows screen time and bedtime with a tablet, and the time left in its row', () => {
    const facts = cardFacts(alex(), en, 'en');
    expect(facts.map((f) => f.key)).toEqual(['balance', 'screenTime', 'bedtime']);
    expect(facts[1].value).toBe('1 h 5 min');
    expect(facts[2].value).toBe('unknown');
    expect(rowOf(todayModel(parentView(), INITIAL_STATE, en, 'en')).value).toMatch(/^25 min left, until \d?\d:\d\d/);
    const stopped = parentView([alex({ tablet: { ...TABLET, time_left: 0, ends_at: null } })]);
    expect(rowOf(todayModel(stopped, INITIAL_STATE, en, 'en')).value).toBe('no time open');
  });

  it('says the time in words: running, the daily limit, no time, or unknown, in both languages', () => {
    const at = (tablet) => ({ screen_time_today: null, bedtime: null, ...tablet });
    const evening = new Date(2027, 0, 1, 17, 30).toISOString();
    const locale = { language: 'en', time_format: '24' };
    expect(timeLeftText(at({ time_left: 20, ends_at: evening, length: 30 }), en, locale)).toBe(
      '20 of 30 min, until 17:30',
    );
    expect(timeLeftText(at({ time_left: 20, ends_at: evening, length: null }), en, locale)).toBe(
      '20 min left, until 17:30',
    );
    expect(timeLeftText(at({ time_left: 25, ends_at: null }), en, locale)).toBe('25 min left of the daily limit');
    expect(timeLeftText(at({ time_left: 0, ends_at: null }), en, locale)).toBe('no time open');
    expect(timeLeftText(at({ time_left: null, ends_at: evening, length: 30 }), en, locale)).toBe('unknown');
    const de = TEXTS.de;
    expect(timeLeftText(at({ time_left: 20, ends_at: evening, length: 30 }), de, 'de')).toBe(
      '20 von 30 min, bis 17:30',
    );
    expect(timeLeftText(at({ time_left: 25, ends_at: null }), de, 'de')).toBe('Noch 25 min vom Tageslimit');
    expect(timeLeftText(at({ time_left: 0, ends_at: null }), de, 'de')).toBe('keine Zeit offen');
    expect(timeLeftText(at({ time_left: null }), de, 'de')).toBe('unbekannt');
  });

  it('offers Stop tablet only while time is running', () => {
    expect(controlsOf(todayModel(parentView(), INITIAL_STATE, en, 'en')).stop).not.toBeNull();
    const idle = parentView([alex({ tablet: { ...TABLET, time_left: 0, ends_at: null } })]);
    expect(controlsOf(todayModel(idle, INITIAL_STATE, en, 'en')).stop).toBeNull();
  });

  it('counts minutes of the daily limit as time left, not as running', () => {
    // Seen in a browser: 25 minutes of the daily limit and no bonus showed
    // "running" and a Stop tablet with nothing to stop.
    const limit = alex({ tablet: { ...TABLET, time_left: 25, ends_at: null } });
    expect(timeRunning(only(limit))).toBe(false);
    expect(rowOf(todayModel(parentView([limit]), INITIAL_STATE, en, 'en')).value).toBe('25 min left of the daily limit');
    expect(controlsOf(todayModel(parentView([limit]), INITIAL_STATE, en, 'en')).stop).toBeNull();
    expect(summaryText([limit], en, 'en')).toBe('No tablet time is running.');
    expect(timeRunning(only(alex()))).toBe(true);
  });
});

describe('today: lock and unlock', () => {
  const withLock = (locked, time_left = 25) => alex({ tablet: { ...TABLET, time_left, locked } });

  it('follows the real lock, not whether time is left', () => {
    expect(lockKind(only(withLock(false)))).toBe('lock');
    // Used up or in bedtime, but not locked: still Lock.
    expect(lockKind(only(withLock(false, 0)))).toBe('lock');
    expect(lockKind(only(withLock(true)))).toBe('unlock');
    expect(lockKind(only(withLock(true, 0)))).toBe('unlock');
  });

  it('offers no button while the state is unknown or without a tablet', () => {
    expect(lockKind(only(withLock(null)))).toBeNull();
    expect(lockKind(only(alex()))).toBeNull();
    expect(lockKind(undefined)).toBeNull();
    const model = todayModel(parentView([withLock(null), mia()]), INITIAL_STATE, en, 'en');
    expect(model.cards.map((card) => card.rows.map((row) => row.lock))).toEqual([[null], []]);
  });

  it('is for parents only', () => {
    const model = todayModel({ parent: false, children: [withLock(false)], nux: NUX }, INITIAL_STATE, en, 'en');
    expect(model.cards[0].controls).toBeNull();
    // A child sees the row, without buttons.
    expect(rowOf(model)).toMatchObject({ name: 'Tablet', value: expect.any(String), stop: null, lock: null, note: null });
  });

  it('names the device and the child for screen readers', () => {
    const row = rowOf(todayModel(parentView([withLock(true)]), INITIAL_STATE, en, 'en'));
    expect(row.lock).toEqual({
      kind: 'unlock',
      symbol: 'lock-open-variant',
      label: 'Unlock Tablet of Alex',
      disabled: false,
    });
    expect(row.note).toBeNull();
  });

  it('says before Lock that it ends the running time, in every language', () => {
    // Locking deletes the running bonus (docs/upstream.md, measured on a tablet).
    for (const [lang, texts] of Object.entries(TEXTS)) {
      expect(texts.today.lockEndsTime).toBeTruthy();
      const running = rowOf(todayModel(parentView([withLock(false)]), INITIAL_STATE, texts, lang));
      expect(running.lock.kind).toBe('lock');
      expect(running.note).toBe(texts.today.lockEndsTime);
    }
    expect(en.today.lockEndsTime).toMatch(/Nuces stay booked/);
    // Nothing runs: nothing to warn about; Unlock ends nothing.
    const idle = alex({ tablet: { ...TABLET, ends_at: null, locked: false } });
    expect(rowOf(todayModel(parentView([idle]), INITIAL_STATE, en, 'en')).note).toBeNull();
    expect(rowOf(todayModel(parentView([withLock(true)]), INITIAL_STATE, en, 'en')).note).toBeNull();
  });

  it('names the new reasons of an unlock', () => {
    for (const code of ['limit_unknown', 'unlock_in_bedtime', 'limit_not_set', 'maybe_open']) {
      const status = resultStatus('unlock', alex(), { error: { code } }, en, 'en');
      expect(status).toEqual({ tone: 'error', text: `Tablet of Alex not unlocked: ${en.errors[code]}`, place: 'card' });
    }
    expect(en.errors.unlock_in_bedtime).toMatch(/after bedtime/);
    expect(en.errors.limit_not_set).toMatch(/locked again/);
    expect(en.errors.maybe_open).toMatch(/may be open/);
  });

  it('says the result, or that it is not confirmed', () => {
    expect(resultStatus('lock', alex(), { result: { locked: true } }, en, 'en')).toEqual({
      tone: 'ok',
      text: 'Tablet of Alex is locked.',
      place: 'card',
    });
    const late = resultStatus('unlock', alex(), { error: { code: 'lock_not_confirmed' } }, en, 'en');
    expect(late).toEqual({ tone: 'error', text: `Tablet of Alex not unlocked: ${en.errors.lock_not_confirmed}`, place: 'card' });
    // A device with a name is named.
    const named = { id: 'tab-alex', name: 'Blue tablet' };
    expect(resultStatus('lock', alex(), { result: {} }, en, 'en', {}, named).text).toBe('Blue tablet of Alex is locked.');
    expect(resultStatus('lock', alex(), { result: {} }, TEXTS.de, 'de', {}, named).text).toBe('Blue tablet von Alex ist gesperrt.');
  });
});

describe('today: the status field', () => {
  it('says in its second line what runs and who has no Nuces', () => {
    expect(summaryText([alex(), mia({ balance: 0 })], en, 'en')).toBe(
      'One tablet is on, 25 min left. No Nuces left: Mia.',
    );
    // A child without Nuces is normal: the second line, not Needs you.
    expect(summaryText([mia()], en, 'en')).toBe('');
    const idle = alex({ tablet: { ...TABLET, time_left: 0, ends_at: null } });
    expect(summaryText([idle, mia()], en, 'en')).toBe('No tablet time is running.');
  });

  it('counts the tablets that are on: the time left of one, when the first of several ends', () => {
    const locale = { language: 'en', time_format: '24' };
    const sam = alex({ id: 'sam', name: 'Sam', tablet: { ...TABLET, time_left: 50, ends_at: '2027-01-01T18:00:00+00:00' } });
    const first = formatClock(ENDS, locale);
    expect(runningText([{ ...TABLET, time_left: 20 }], en, locale)).toBe('One tablet is on, 20 min left.');
    expect(runningText([only(sam), TABLET], en, locale)).toBe(`2 tablets are on, the first ends at ${first}.`);
    expect(runningText([only(sam), TABLET], TEXTS.de, { ...locale, language: 'de' })).toBe(
      `2 Tablets sind an, das erste endet um ${formatClock(ENDS, { ...locale, language: 'de' })}.`,
    );
    expect(runningText([{ ...TABLET, time_left: 20 }], TEXTS.de, 'de')).toBe('Ein Tablet ist an und hat noch 20 min Zeit.');
    // Without the number it needs, only the count; never a made-up time.
    expect(runningText([{ ...TABLET, time_left: null }], en, locale)).toBe('One tablet is on.');
    const nowhen = (d) => ({ ...d, ends_at: 'soon' });
    expect(runningText([nowhen(only(sam)), nowhen(TABLET)], en, locale)).toBe('2 tablets are on.');
    expect(runningText([], en, locale)).toBe('No tablet time is running.');
  });
});

describe('today: how things are, and what needs you', () => {
  const silent = (over = {}) =>
    alex({ tablet: { time_left: null, ends_at: null, screen_time_today: null, bedtime: null, locked: null }, ...over });

  it('says All is well, with what runs in the second line', () => {
    // Plain: the expressions are tested in quips.test.js.
    const model = todayModel({ ...parentView(), plain: true }, INITIAL_STATE, en, 'en');
    expect(model.status).toEqual({
      tone: 'ok',
      symbol: 'check',
      title: 'All is well',
      line: 'One tablet is on, 25 min left.',
    });
    expect(model.needs).toBeNull();
  });

  it('names a tablet that gives no values under Needs you, for parents only', () => {
    expect(givesNoValues(only(silent()))).toBe(true);
    expect(givesNoValues(only(alex()))).toBe(false);
    expect(givesNoValues(undefined)).toBe(false); // no tablet is not a tablet without values
    const model = todayModel(parentView([silent(), mia()]), INITIAL_STATE, en, 'en');
    expect(model.status.tone).toBe('notice');
    expect(model.status.title).toBe(en.today.needsSomething);
    expect(model.needs.title).toBe('Needs you');
    expect(model.needs.items).toEqual([
      {
        id: 'alex/tab-alex',
        letter: 'A',
        color: childColor(0),
        picture: null,
        title: 'Tablet of Alex gives no values',
        line: en.today.noValuesWhy,
        action: { text: 'Open Family Link', path: FAMILY_LINK_PATH },
      },
    ]);
    const child = todayModel({ parent: false, children: [silent()], nux: NUX }, INITIAL_STATE, en, 'en');
    expect(child.needs).toBeNull();
    expect(child.status.tone).toBe('ok');
  });

  it('says since when the data is old, and keeps it', () => {
    const since = new Date(2027, 0, 1, 17, 30);
    const status = statusModel([alex()], [], en, 'en', since);
    expect(status.tone).toBe('notice');
    expect(status.title).toBe(`Not updated since ${formatClock(since.toISOString(), 'en')}`);
    expect(staleSince(null, Date.now())).toBeNull();
    expect(staleSince(1000, 1000 + STALE_AFTER)).toBeNull();
    expect(staleSince(1000, 1001 + STALE_AFTER)).toEqual(new Date(1000));
  });

  it('marks a child with its first letter', () => {
    expect(letterOf('alex')).toBe('A');
    expect(letterOf('Émile')).toBe('É');
    expect(letterOf('')).toBe('?');
  });

  it('never writes unknown as 0 or empty on the card', () => {
    const card = todayModel(parentView([silent()]), INITIAL_STATE, en, 'en').cards[0];
    expect(card.rows[0].value).toBe('unknown');
    expect(card.extras.map((e) => [e.symbol, e.label, e.value])).toEqual([
      ['weather-night', 'Bedtime', 'unknown'],
      ['chart-bar', 'Screen time today', 'unknown'],
    ]);
    expect(card.rows[0].locked).toBeNull();
  });
});

describe('words', () => {
  it('says du and Sackgeld in German, and ss instead of ß', () => {
    const german = leafKeys(TEXTS.de).map((key) => key.split('.').reduce((obj, part) => obj[part], TEXTS.de));
    for (const text of german) {
      expect(text).not.toMatch(/Taschengeld|ß|\bSie\b|\bIhr(e|en)?\b/);
    }
    expect(TEXTS.de.today.usePocketMoneyLabel).toMatch(/^Sackgeld/);
  });
});

describe('today: only parents get controls', () => {
  it('gives a child or anybody else cards without controls', () => {
    for (const parent of [false, undefined]) {
      const model = todayModel({ parent, children: [alex()], nux: NUX }, INITIAL_STATE, en, 'en');
      expect(model.cards[0].spend).toBeNull();
      expect(model.cards[0].controls).toBeNull();
      expect(model.cards[0].facts.length).toBe(3);
      expect(model.cards[0].rows.map((row) => [row.key, row.stop, row.lock])).toEqual([['tab-alex', null, null]]);
    }
  });

  it('knows loading, not loaded and no children', () => {
    expect(todayModel(undefined, INITIAL_STATE, en, 'en')).toEqual({ loading: true });
    // Empty: one sentence and one button that leads on.
    const settings = { text: en.today.openSettings, path: SETTINGS_PATH };
    expect(todayModel(null, INITIAL_STATE, en, 'en')).toEqual({ empty: { text: en.today.notLoaded, action: settings } });
    expect(todayModel({ parent: true, children: [], nux: NUX }, INITIAL_STATE, en, 'en')).toEqual({
      empty: { text: en.today.noChildren, action: settings },
    });
  });
});

describe('today: results', () => {
  it('tells the result of a release, or the reason', () => {
    const ok = resultStatus('release', alex(), { result: { minutes: 15, ends_at: null, time_left: 40 } }, en, 'en');
    expect(ok).toEqual({ tone: 'ok', text: 'Released 15 min for Alex. 40 min left.', place: 'use' });
    const failed = resultStatus('release', alex(), { error: { code: 'tablet_locked' } }, en, 'en');
    expect(failed.tone).toBe('error');
    // In words, not in colour only.
    expect(failed.text).toBe(`Not released: ${en.errors.tablet_locked}`);
  });

  it('says a stop only once the tablet shows it', () => {
    expect(resultStatus('stop', alex(), { result: { stopped: true } }, en, 'en').text).toBe(
      'Tablet of Alex is stopped. The account stays as it is.',
    );
    expect(resultStatus('stop', alex(), { result: { stopped: false } }, en, 'en').text).toBe(
      fill(en.today.stopNotSeen, { device: 'Tablet of Alex' }),
    );
  });

  it('says that nobody knows whether Nuces were booked when the connection is lost', () => {
    // What home-assistant-js-websocket rejects with (docs/upstream.md).
    const lost = { type: 'result', success: false, error: { code: 3, message: 'Connection lost' } };
    expect(errorCode(lost)).toBe('connection_lost');
    expect(errorCode(3)).toBe('connection_lost');
    expect(errorCode({ code: 'no_more_time', message: 'x' })).toBe('no_more_time');
    for (const kind of ['release', 'pay_out', 'give', 'take']) {
      const status = resultStatus(kind, alex(), { error: { code: 'connection_lost' } }, en, 'en');
      expect(status.text).toBe(fill(en.today.unknownIfBooked, { name: 'Alex' }));
      expect(status.text).not.toContain(en.errors.other);
    }
    const stop = resultStatus('stop', alex(), { error: { code: 'connection_lost' } }, en, 'en');
    expect(stop.text).toBe(`Tablet of Alex not stopped: ${en.errors.connection_lost}`);
  });
});

describe('today: the formats of the user', () => {
  // 17:30 where the test runs, so the hour does not depend on the time zone.
  const evening = new Date(2027, 0, 1, 17, 30).toISOString();

  it('writes numbers as set in Home Assistant, not by the language alone', () => {
    expect(formatMoney(1234.5, 'EUR', 'de')).toMatch(/^1\.234,50\s€$/);
    expect(formatMoney(1234.5, 'EUR', { language: 'de', number_format: 'comma_decimal' })).toBe('€1,234.50');
    expect(formatMoney(1234.5, 'EUR', { language: 'en', number_format: 'decimal_comma' })).toMatch(/^1\.234,50\s€$/);
    expect(formatMoney(1234.5, 'EUR', { language: 'en', number_format: 'none' })).toBe('€1234.50');
    expect(formatMoney(0.75, 'EUR', { language: 'en', number_format: 'language' })).toBe('€0.75');
    const spend = spendOf(
      todayModel(parentView(), { ...INITIAL_STATE, nuces: { alex: 3 } }, TEXTS.de, {
        language: 'de',
        number_format: 'comma_decimal',
      }),
    );
    expect(spend.uses[1].text).toBe('0.75');
    expect(spend.uses[1].label).toBe('Sackgeld für Alex: €0.75');
  });

  it('writes times as set in Home Assistant', () => {
    expect(usesAmPm({ language: 'de', time_format: '12' })).toBe(true);
    expect(usesAmPm({ language: 'en', time_format: '24' })).toBe(false);
    expect(usesAmPm({ language: 'en-US', time_format: 'language' })).toBe(true);
    expect(usesAmPm('de')).toBe(false);
    expect(formatClock(evening, { language: 'en-US', time_format: '24' })).toBe('17:30');
    expect(formatClock(evening, { language: 'de', time_format: '12' })).toMatch(/^5:30\s?(PM|nachm\.)$/);
    expect(formatClock(evening, 'de')).toBe('17:30');
    const card = todayModel(
      parentView([alex({ tablet: { ...TABLET, ends_at: evening } })]),
      INITIAL_STATE,
      en,
      { language: 'en-US', time_format: '24' },
    ).cards[0];
    expect(card.rows[0].value).toBe('25 min left, until 17:30');
  });
});

describe('today: the view in a page', () => {
  let calls;
  let answers;

  beforeEach(() => {
    globalThis.document = fakeDocument();
    calls = [];
    answers = [];
    led = [];
  });
  afterEach(() => {
    delete globalThis.document;
    vi.useRealTimers();
  });

  let led;
  const send = (msg) => {
    calls.push(msg);
    return new Promise((resolve, reject) => answers.push({ resolve, reject }));
  };
  const mount = (view, { memory = {}, since = null, texts = en, lang = 'en' } = {}) => {
    const container = new FakeElement('section');
    const today = new TodayView(container, send, { memory, navigate: (action) => led.push(action), icon: '/icon.svg' });
    today.update(view, texts, lang, { since });
    return today;
  };
  const buttons = (root) => [...(root.root ?? root).visible()].filter((el) => el.tagName === 'BUTTON');
  // What a button says: its words, or its label when it is a symbol only.
  // The words it keeps for the other state take room but are not shown.
  const words = wordsOf;
  const nameOf = (el) => el.getAttribute('aria-label') || words(el);
  // A button by what it meant before it had symbols: the uses show a symbol
  // and a value, the round buttons only a label with the child in it.
  const isNamed = (el, text) => {
    const label = el.getAttribute('aria-label') ?? '';
    const use = /^(Tablet|Pocket money): (?:€)?(.*)$/.exec(text);
    if (use) {
      const prefix = use[1] === 'Tablet' ? 'Tablet time for ' : 'Pocket money for ';
      return label.startsWith(prefix) && words(el) === use[2];
    }
    if (text === 'Stop tablet') return label.startsWith('Stop ') && label.includes(' of ');
    if (text === 'Lock' || text === 'Unlock') return label.startsWith(`${text} `) && label.includes(' of ');
    return words(el) === text;
  };
  // A use by the start of its label, in the language of the texts.
  const useOf = (root, tx, key) =>
    buttons(root).find((el) =>
      (el.getAttribute('aria-label') ?? '').startsWith(fill(tx.today[`${key}Label`], { name: 'Alex', minutes: '', money: '' })),
    );
  const buttonNamed = (root, text) => buttons(root).find((el) => isNamed(el, text));
  const isGive = (el) => (el.getAttribute('aria-label') ?? '').startsWith('Give');
  const isTake = (el) => (el.getAttribute('aria-label') ?? '').startsWith('Take');
  const statuses = (root) => [...root.visible()].filter((el) => el.getAttribute('role') === 'status');
  // The one status line that says something.
  const status = (today) => statuses(today.root).find((el) => el.textContent) ?? { textContent: '', dataset: {} };
  const cardOf = (today, name) =>
    [...today.root.visible()].find(
      (el) => el.tagName === 'ARTICLE' && [...el.visible()].some((c) => c.tagName === 'H3' && c.textContent === name),
    );
  // The part of a card to spend Nuces: slider, note, uses, question, answer.
  const spendIn = (today, name) => cardOf(today, name).children.find((el) => el.className === 'spend');
  const useAnswer = (today, name) => spendIn(today, name).children.at(-1);
  const texts = (el) => [...el.visible()].map((c) => c.textContent).filter(Boolean);
  const off = (el) => el.getAttribute('aria-disabled') === 'true';
  const sliderOf = (today, name) => [...cardOf(today, name).visible()].find((el) => el.tagName === 'INPUT');
  const slide = (today, name, value) => {
    const input = sliderOf(today, name);
    input.value = String(value);
    for (const listener of input.listeners.input) listener();
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const sam = (over = {}) => alex({ id: 'sam', name: 'Sam', color: 1, ...over });

  it('shows a release under way until the server answers, then the result', async () => {
    const today = mount(parentView());
    buttonNamed(cardOf(today, 'Alex'), 'Tablet: 5 min').click();
    expect(calls).toEqual([{ type: 'lares/release', child: 'alex', nuces: 1, tablet: 'tab-alex' }]);
    expect(status(today).textContent).toContain('Releasing 5 min');
    expect(today.root.getAttribute('aria-busy')).toBe('true');
    // Everything that changes something for Alex is off while it runs;
    // Mia is not held up (ADR-0005: one release per child).
    expect(buttons(today).filter((el) => !off(el)).map(nameOf)).toEqual([
      'Take 1 Nux from Mia',
      'Give Mia 1 Nux',
      'Pocket money for Mia: €0.25',
    ]);
    expect(sliderOf(today, 'Alex').disabled).toBe(true);
    expect(sliderOf(today, 'Mia').disabled).toBe(false);

    answers[0].resolve({ minutes: 5, ends_at: null, time_left: 30, balance: 9 });
    await settle();
    expect(status(today).textContent).toBe('Released 5 min for Alex. 30 min left.');
    expect(today.root.getAttribute('aria-busy')).toBe('false');
  });

  it('shows the reason when a release fails', async () => {
    const today = mount(parentView());
    buttonNamed(today, 'Tablet: 5 min').click();
    answers[0].reject({ code: 'no_more_time', message: 'x' });
    await settle();
    expect(status(today).textContent).toBe(`Not released: ${en.errors.no_more_time}`);
    expect(status(today).dataset.tone).toBe('error');
    // .answer.problem of design.js draws it.
    expect(status(today).className).toBe('answer problem');
  });

  it('has no box to choose a child, no Use button and no week any more', () => {
    const today = mount(parentView());
    expect(today.root.children.filter((el) => !el.hidden).map((el) => el.className)).toEqual(['status ok', 'kids']);
    expect(buttons(today).some((el) => words(el) === 'Use')).toBe(false);
    expect([...today.root.visible()].some((el) => el.tagName === 'SECTION' || el.className.includes('chosen'))).toBe(false);
    for (const tx of Object.values(TEXTS)) {
      for (const key of ['use', 'useLabel', 'useFor', 'weekTitle', 'weekReceived', 'weekTablet', 'weekPocketMoney', 'weekFailed']) {
        expect(tx.today, key).not.toHaveProperty(key);
      }
    }
    // ``chosen`` is the device per child now (#128), never a child.
    expect(INITIAL_STATE.chosen).toEqual({});
    expect(INITIAL_STATE).not.toHaveProperty('week');
    expect(STYLE).not.toMatch(/\.bottom|\.kids > \.use|\.use \.actions/);
  });

  it('sends no lares/week from Today', () => {
    const today = mount(parentView());
    today.update(parentView(), en, 'en', {});
    today.update({ ...parentView(), parent: false }, en, 'en', {});
    expect(calls.map((msg) => msg.type)).not.toContain('lares/week');
  });

  it('asks once before it pays out, in the card', async () => {
    const today = mount(parentView());
    const alexCard = cardOf(today, 'Alex');
    const money = buttonNamed(alexCard, 'Pocket money: €0.25');
    money.click();
    expect(calls).toEqual([]);
    const yes = buttonNamed(alexCard, 'Pay out');
    expect(globalThis.document.activeElement).toBe(yes);
    expect(texts(alexCard)).toContain('Hand €0.25 to Alex and book 1 Nux?');
    // The question stands in place of the two buttons; Mia keeps hers.
    expect(buttonNamed(alexCard, 'Pocket money: €0.25')).toBeUndefined();
    expect(buttonNamed(alexCard, 'Tablet: 5 min')).toBeUndefined();
    expect(buttonNamed(cardOf(today, 'Mia'), 'Pocket money: €0.25')).toBeDefined();
    // While it is open, Pay out is the one filled button of the card.
    expect(buttons(alexCard).filter((el) => el.className.includes('main')).map(words)).toEqual(['Pay out']);
    yes.click();
    expect(calls).toEqual([{ type: 'lares/book', child: 'alex', use: 'pay_out', nuces: 1 }]);
    // The focus goes back to where it came from.
    expect(globalThis.document.activeElement).toBe(money);
    answers[0].resolve({ nuces: 1, balance: 9, money: 0.25, value: 0.25 });
    await settle();
    expect(useAnswer(today, 'Alex').textContent).toBe('Paid out €0.25 to Alex. Alex has 9 Nuces left.');
    expect(buttonNamed(today, 'Pay out')).toBeUndefined();
  });

  it('cancels a pay out without booking, and the focus goes back', () => {
    const today = mount(parentView());
    const money = buttonNamed(cardOf(today, 'Alex'), 'Pocket money: €0.25');
    money.click();
    buttonNamed(today, 'Cancel').click();
    expect(calls).toEqual([]);
    expect(buttonNamed(today, 'Pay out')).toBeUndefined();
    expect(globalThis.document.activeElement).toBe(money);
    expect(money.hidden).toBe(false);
  });

  it('asks one question at a time: a second one closes the first', () => {
    const today = mount(parentView());
    buttonNamed(cardOf(today, 'Alex'), 'Pocket money: €0.25').click();
    slide(today, 'Mia', 3);
    buttonNamed(cardOf(today, 'Mia'), 'Pocket money: €0.75').click();
    expect(buttons(today).filter((el) => words(el) === 'Pay out')).toHaveLength(1);
    expect(buttonNamed(cardOf(today, 'Alex'), 'Pay out')).toBeUndefined();
    expect(buttonNamed(cardOf(today, 'Alex'), 'Pocket money: €0.25')).toBeDefined();
    const yes = buttonNamed(cardOf(today, 'Mia'), 'Pay out');
    expect(globalThis.document.activeElement).toBe(yes);
    yes.click();
    expect(calls).toEqual([{ type: 'lares/book', child: 'mia', use: 'pay_out', nuces: 3 }]);
  });

  it('closes the question of a child when its slider moves, not that of another', () => {
    const today = mount(parentView());
    buttonNamed(cardOf(today, 'Alex'), 'Pocket money: €0.25').click();
    slide(today, 'Mia', 2);
    expect(buttonNamed(cardOf(today, 'Alex'), 'Pay out')).toBeDefined();
    slide(today, 'Alex', 2);
    expect(buttonNamed(today, 'Pay out')).toBeUndefined();
  });

  it('gives and takes one Nux from a card', () => {
    const today = mount(parentView());
    const [, mias] = buttons(today).filter((el) => isGive(el));
    mias.click();
    expect(calls).toEqual([{ type: 'lares/book', child: 'mia', use: 'give', nuces: 1 }]);
    answers[0].resolve({ balance: 5 });
    // Mia has no tablet: no tablet button, no stop.
    const card = cardOf(today, 'Mia');
    expect(buttons(card).some((el) => words(el).startsWith('Tablet'))).toBe(false);
    expect(buttonNamed(card, 'Stop tablet')).toBeUndefined();
  });

  const locked = (value) => alex({ tablet: { ...TABLET, locked: value } });

  it('shows a lock under way until the tablet reports it, then the new button', async () => {
    const today = mount(parentView([locked(false), mia()]));
    buttonNamed(today, 'Lock').click();
    expect(calls).toEqual([{ type: 'lares/lock_tablet', child: 'alex', tablet: 'tab-alex' }]);
    expect(status(today).textContent).toBe('Locking Tablet of Alex. This usually takes 5 to 25 seconds.');
    expect(today.root.getAttribute('aria-busy')).toBe('true');
    // The round button turns while it runs, and takes no second press; the
    // answer line says what is going on.
    const busy = buttonNamed(today, 'Lock');
    expect(busy.dataset.busy).toBe('true');
    expect(off(busy)).toBe(true);

    // The server sends the new view before it answers.
    today.update(parentView([locked(true), mia()]), en, 'en');
    answers[0].resolve({ locked: true });
    await settle();
    expect(status(today).textContent).toBe('Tablet of Alex is locked.');
    expect(buttonNamed(today, 'Lock')).toBeUndefined();
    buttonNamed(today, 'Unlock').click();
    expect(calls[1]).toEqual({ type: 'lares/unlock_tablet', child: 'alex', tablet: 'tab-alex' });
  });

  it('says after 90 s that a lock is not confirmed', async () => {
    const today = mount(parentView([locked(false)]));
    buttonNamed(today, 'Lock').click();
    answers[0].reject({ code: 'lock_not_confirmed', message: 'x' });
    await settle();
    expect(status(today).textContent).toBe(`Tablet of Alex not locked: ${en.errors.lock_not_confirmed}`);
    expect(status(today).dataset.tone).toBe('error');
  });

  it('offers no lock button while the lock state is unknown', () => {
    const today = mount(parentView([locked(null)]));
    expect(buttonNamed(today, 'Lock')).toBeUndefined();
    expect(buttonNamed(today, 'Unlock')).toBeUndefined();
  });

  it('gives a child, and a view without parent, no slider, no button and no note', () => {
    // Notes that a parent would see: no Nuces, no known time left, Lock.
    const empty = alex({ balance: 0, tablet: { ...TABLET, time_left: null, locked: false } });
    const unknown = sam({ tablet: { ...TABLET, time_left: null, locked: false } });
    const notes = [
      fill(en.today.nothingToUse, { name: 'Alex' }),
      fill(en.today.tabletNoTimeLeft, { name: 'Sam' }),
      en.today.lockEndsTime,
    ];
    for (const view of [
      { parent: false, children: [empty, unknown], nux: NUX },
      { children: [empty, unknown], nux: NUX },
    ]) {
      const today = mount(view);
      expect(buttons(today)).toEqual([]);
      expect([...today.root.visible()].some((el) => el.tagName === 'INPUT')).toBe(false);
      for (const note of notes) expect(texts(today.root)).not.toContain(note);
      // The card itself stays, with its balance and its time.
      expect(texts(cardOf(today, 'Alex'))).toContain('unknown');
    }
  });

  it('answers a release right below the use buttons of its card, not somewhere out of sight', () => {
    const today = mount(parentView());
    buttonNamed(today, 'Tablet: 5 min').click();
    const spend = spendIn(today, 'Alex');
    const [line] = statuses(spend);
    expect(line.textContent).toContain('Releasing 5 min');
    const actions = spend.children.findIndex((el) => el.children.includes(buttonNamed(today, 'Releasing')));
    const visibleAfter = spend.children.slice(actions + 1).filter((el) => !el.hidden);
    expect(visibleAfter).toEqual([line]);
    // Nothing at the end of the page or of the card.
    expect(today.root.children.some((el) => el.getAttribute('role') === 'status')).toBe(false);
    expect(useAnswer(today, 'Mia').textContent).toBe('');
  });

  const amountOf = (today, name) => cardOf(today, name).children.find((el) => el.className === 'amount');
  // Below all rows, above the bottom line: an error after − or +.
  const saidOf = (today, name) => cardOf(today, name).children.find((el) => el.className === 'said');
  const cardAnswer = (today, name) => saidOf(today, name).children[0];
  // A row per device: its line, the note of Lock and the answer to its buttons.
  const rowsOf = (today, name) => cardOf(today, name).children.find((el) => el.className === 'dev').children;
  const lockNote = (today, name, n = 0) => rowsOf(today, name)[n].children[1];
  const rowAnswer = (today, name, n = 0) => rowsOf(today, name)[n].children[2];
  const bottomOf = (today, name) => cardOf(today, name).children.at(-1);

  it('answers − and + beside the balance, a use below the uses, Stop and Lock above the bottom buttons', async () => {
    expect(placeOf('give')).toBe('balance');
    expect(placeOf('take')).toBe('balance');
    expect(placeOf('lock')).toBe('card');
    expect(placeOf('stop')).toBe('card');
    expect(placeOf('release')).toBe('use');
    expect(placeOf('pay_out')).toBe('use');
    const today = mount(parentView([locked(false), mia()]));
    buttons(today).filter((el) => isGive(el))[1].click();
    const amount = amountOf(today, 'Mia');
    // Balance, answer, − and +: the answer between them, beside the balance.
    expect(amount.children.map((el) => el.className)).toEqual(['balance', 'answer', 'plus-minus']);
    const answer = amount.children[1];
    expect(answer.getAttribute('role')).toBe('status');
    expect(answer.textContent).toBe('Booking…');
    answers[0].resolve({ balance: 5 });
    await settle();
    expect(answer.textContent).toBe('+1 Nux');
    expect(useAnswer(today, 'Mia').textContent).toBe('');
    expect(cardAnswer(today, 'Mia').textContent).toBe('');
    // Lock answers below its row, not beside the balance.
    buttonNamed(today, 'Lock').click();
    expect(rowAnswer(today, 'Alex').getAttribute('role')).toBe('status');
    expect(rowAnswer(today, 'Alex').textContent).toBe(fill(en.today.locking, { device: 'Tablet of Alex' }));
    expect(cardAnswer(today, 'Alex').textContent).toBe('');
    expect(amountOf(today, 'Alex').children[1].textContent).toBe('');
    expect(useAnswer(today, 'Alex').textContent).toBe('');
  });

  it('puts Stop with Lock at the bottom of the card, and its answer stays until the next press', async () => {
    vi.useFakeTimers();
    const today = mount(parentView([locked(false), mia()]));
    // Round buttons in the row of the device, no words on them.
    const line = rowsOf(today, 'Alex')[0].children[0];
    expect(buttons(line).map(nameOf)).toEqual(['Stop Tablet of Alex', 'Lock Tablet of Alex']);
    expect(buttons(line).map(words)).toEqual(['', '']);
    expect(buttons(line).every((el) => el.className === 'button round-only')).toBe(true);
    buttonNamed(line, 'Stop tablet').click();
    expect(calls).toEqual([{ type: 'lares/stop_tablet', child: 'alex', tablet: 'tab-alex' }]);
    expect(rowAnswer(today, 'Alex').textContent).toBe(fill(en.today.stopping, { device: 'Tablet of Alex' }));
    // The answer takes the place of the note of Lock.
    expect(lockNote(today, 'Alex').hidden).toBe(true);
    answers[0].resolve({ stopped: true });
    await vi.advanceTimersByTimeAsync(ANSWER_FOR * 3);
    expect(rowAnswer(today, 'Alex').textContent).toBe(fill(en.today.stopped, { device: 'Tablet of Alex' }));
    expect(useAnswer(today, 'Alex').textContent).toBe('');
    expect(fadesAway({ tone: 'ok', place: 'card' }, 'stop')).toBe(false);
    expect(fadesAway({ tone: 'ok', place: 'card' }, 'lock')).toBe(true);
    // The next press takes its place.
    buttons(today).find(isGive).click();
    expect(rowAnswer(today, 'Alex').textContent).toBe('');
    // Mia has no tablet: no rows and no line of facts.
    const mias = cardOf(today, 'Mia').children.map((el) => [el.className, el.hidden]);
    expect(mias.filter(([cls]) => cls === 'dev' || cls === 'facts')).toEqual([['dev', true], ['facts', true]]);
  });

  it('puts the answer to Lock below its row, in place of the note, and lets a good one go (#62)', async () => {
    vi.useFakeTimers();
    const today = mount(parentView([locked(false), mia()]));
    const card = cardOf(today, 'Alex');
    expect(card.children.map((el) => el.className)).toEqual(['top', 'amount', 'spend', 'dev', 'said', 'facts', 'week-chart', 'week-chart pending']);
    expect(saidOf(today, 'Alex').children.map((el) => el.className)).toEqual(['answer']);
    expect(rowsOf(today, 'Alex')[0].children.map((el) => el.className)).toEqual(['line dev-line', 'small lock-note', 'answer']);
    expect(lockNote(today, 'Alex').hidden).toBe(false);
    expect(buttonNamed(today, 'Lock').getAttribute('aria-describedby')).toBe(lockNote(today, 'Alex').id);
    buttonNamed(today, 'Lock').click();
    // The answer takes the place of the note.
    expect(lockNote(today, 'Alex').hidden).toBe(true);
    expect(buttonNamed(today, 'Lock').getAttribute('aria-describedby')).toBeNull();
    expect(rowAnswer(today, 'Alex').textContent).toBe(fill(en.today.locking, { device: 'Tablet of Alex' }));
    answers[0].resolve({ locked: false });
    await vi.advanceTimersByTimeAsync(0);
    expect(rowAnswer(today, 'Alex').textContent).toBe(fill(en.today.lockedDone, { device: 'Tablet of Alex' }));
    expect(rowAnswer(today, 'Alex').className).toBe('answer done');
    // A good answer goes after 4 s, as the one to − and +; the note comes back.
    await vi.advanceTimersByTimeAsync(ANSWER_FOR);
    expect(rowAnswer(today, 'Alex').textContent).toBe('');
    expect(lockNote(today, 'Alex').hidden).toBe(false);
    // An error stays.
    buttonNamed(today, 'Lock').click();
    answers[1].reject({ code: 'lock_not_confirmed', message: 'x' });
    await vi.advanceTimersByTimeAsync(ANSWER_FOR * 3);
    expect(rowAnswer(today, 'Alex').textContent).toBe(`Tablet of Alex not locked: ${en.errors.lock_not_confirmed}`);
    expect(fadesAway({ place: 'card', tone: 'ok' })).toBe(true);
    expect(fadesAway({ place: 'card', tone: 'error' })).toBe(false);
    expect(fadesAway({ place: 'use', tone: 'ok' })).toBe(false);
    // In the free part of the box, right above the buttons.
    expect(STYLE).toMatch(/\.child > \.said\s*{\s*margin-top:\s*auto;/);
    expect(STYLE).toMatch(/\.child > \.said \+ \.facts\s*{\s*margin-top:\s*0;/);
  });

  it('puts an error after − or + on a line of its own below all rows, not below the balance (#62)', async () => {
    // Seen in a browser: the error below the balance made the box 41 px
    // higher and moved the buttons.
    const today = mount(parentView([locked(false)]));
    buttons(today).find(isGive).click();
    answers[0].reject({ code: 'unauthorized', message: 'x' });
    await settle();
    expect(amountOf(today, 'Alex').children[1].textContent).toBe('');
    expect(cardAnswer(today, 'Alex').textContent).toBe(`Not booked: ${en.errors.unauthorized}`);
    expect(cardAnswer(today, 'Alex').className).toBe('answer problem');
    // Not the line of Lock: that one stays with its row, and its note too.
    expect(rowAnswer(today, 'Alex').textContent).toBe('');
    expect(lockNote(today, 'Alex').hidden).toBe(false);
    const order = cardOf(today, 'Alex').children.map((el) => el.className);
    expect(order.indexOf('said')).toBe(order.indexOf('dev') + 1);
    expect(order.indexOf('facts')).toBe(order.indexOf('said') + 1);
    // The amount keeps no line for it.
    expect(STYLE).not.toMatch(/\.amount > \.answer\.problem/);
    // The next press answers beside the balance again.
    buttons(today).find(isGive).click();
    expect(amountOf(today, 'Alex').children[1].textContent).toBe('Booking…');
    expect(cardAnswer(today, 'Alex').textContent).toBe('');
  });

  it('lets the answer to − and + go away after 4 seconds, but not an error or a release', async () => {
    vi.useFakeTimers();
    const today = mount(parentView());
    const answer = () => amountOf(today, 'Alex').children[1];
    buttons(today).find(isTake).click();
    answers[0].resolve({ balance: 9 });
    await vi.advanceTimersByTimeAsync(0);
    expect(answer().textContent).toBe('−1 Nux');
    // Always in the row, also when empty: nothing moves when it comes or goes.
    expect(answer().hidden).toBe(false);
    await vi.advanceTimersByTimeAsync(ANSWER_FOR - 1);
    expect(answer().textContent).toBe('−1 Nux');
    await vi.advanceTimersByTimeAsync(1);
    expect(answer().textContent).toBe('');
    expect(answer().hidden).toBe(false);
    // design.css takes an empty answer out of the flow; style.js hides none,
    // so the room beside the balance comes from the grid.
    expect(DESIGN).toMatch(/\.answer:empty \{ position: absolute; margin: 0; \}/);
    expect(STYLE).not.toMatch(/\.answer:empty/);

    // An error stays until the next press, above the buttons (#62).
    buttons(today).find(isGive).click();
    answers[1].reject({ code: 'unauthorized', message: 'x' });
    await vi.advanceTimersByTimeAsync(ANSWER_FOR * 3);
    expect(cardAnswer(today, 'Alex').textContent).toBe(`Not booked: ${en.errors.unauthorized}`);
    buttons(today).find(isGive).click();
    expect(answer().textContent).toBe('Booking…');

    // A release keeps its answer where it is, below the uses of the card.
    answers[2].resolve({ balance: 10 });
    await vi.advanceTimersByTimeAsync(0);
    buttonNamed(today, 'Tablet: 5 min').click();
    answers[3].resolve({ minutes: 5, ends_at: null, time_left: 30, balance: 9 });
    await vi.advanceTimersByTimeAsync(ANSWER_FOR * 3);
    expect(useAnswer(today, 'Alex').textContent).toBe('Released 5 min for Alex. 30 min left.');
  });

  it('keeps the answers beside the balance short enough for one line at 320 px', () => {
    // At 320 px the answer has about 60 px between the balance and − and +:
    // at 13 px some nine letters, so a good answer does not wrap and move the row.
    for (const tx of Object.values(TEXTS)) {
      for (const key of ['given', 'taken', 'booking']) expect(tx.today[key].length, key).toBeLessThanOrEqual(9);
    }
  });

  it('lets only an answer go that is still the one shown', () => {
    const first = { tone: 'ok', text: '+1 Nux', place: 'balance' };
    const newer = { tone: 'busy', text: 'Booking…', place: 'balance' };
    expect(fadesAway(first)).toBe(true);
    expect(fadesAway({ ...first, tone: 'error' })).toBe(false);
    expect(fadesAway({ ...first, place: 'use' })).toBe(false);
    const state = { ...INITIAL_STATE, status: { alex: newer } };
    expect(fadedState(state, 'alex', first)).toBe(state);
    expect(fadedState({ ...INITIAL_STATE, status: { alex: first } }, 'alex', first).status).toEqual({});
  });

  it('keeps the focus on + while it books, and takes no second click meanwhile', async () => {
    const today = mount(parentView());
    const give = buttons(today).find((el) => isGive(el));
    give.focus();
    give.click();
    // A disabled button loses the keyboard focus; this one only says it is off.
    expect(give.disabled).toBe(false);
    expect(off(give)).toBe(true);
    expect(globalThis.document.activeElement).toBe(give);
    give.click();
    expect(calls.length).toBe(1);
    answers[0].resolve({ balance: 11 });
    await settle();
    expect(off(give)).toBe(false);
    expect(globalThis.document.activeElement).toBe(give);
    give.click();
    expect(calls.length).toBe(2);
  });

  it('keeps the focus on a round button of the tablet while it runs, and takes no second press', async () => {
    const today = mount(parentView([locked(false)]));
    for (const [word, message] of [
      ['Lock', { type: 'lares/lock_tablet', child: 'alex', tablet: 'tab-alex' }],
      ['Stop tablet', { type: 'lares/stop_tablet', child: 'alex', tablet: 'tab-alex' }],
    ]) {
      calls.length = 0;
      const round = buttonNamed(today, word);
      round.focus();
      round.click();
      expect(round.disabled).toBe(false);
      expect(off(round)).toBe(true);
      expect(round.dataset.busy).toBe('true');
      expect(globalThis.document.activeElement).toBe(round);
      round.click();
      expect(calls).toEqual([message]);
      answers.at(-1).resolve({ locked: true, stopped: true });
      await settle();
      expect(round.dataset.busy).toBe('false');
    }
  });

  // The chart of the last seven days (#129). 2027-01-01 is a Friday.
  const WEEK = {
    days: ['2026-12-26', '2026-12-27', '2026-12-28', '2026-12-29', '2026-12-30', '2026-12-31', '2027-01-01'],
    children: [{ child: 'alex', minutes: [30, null, 120, 60, 0, 45, 70] }],
  };
  const chartOf = (today, name) =>
    cardOf(today, name).children.find((el) => el.className === 'week-chart');
  const openAt = (view, { texts: tx = en, lang = 'en', now = () => 0, memory = {} } = {}) => {
    const today = new TodayView(new FakeElement('section'), send, {
      memory,
      navigate: (action) => led.push(action),
      icon: '/icon.svg',
      now,
    });
    today.update(view, tx, lang, { active: true });
    return today;
  };

  it('draws seven bars with the scale of the highest day, today bold, a missing day hatched', async () => {
    const today = openAt(parentView([alex(), mia()]));
    // While loading: no chart, and the screen time fact stays as it was.
    expect(calls).toEqual([{ type: 'lares/screen_week' }]);
    expect(chartOf(today, 'Alex').hidden).toBe(true);
    const facts = cardOf(today, 'Alex').children.find((el) => el.className === 'facts');
    expect(facts.children.map((el) => el.hidden)).toEqual([false, false]);
    answers[0].resolve(WEEK);
    await settle();
    const chart = chartOf(today, 'Alex');
    expect(chart.hidden).toBe(false);
    // The fact goes, bedtime stays on its own line.
    expect(facts.children.map((el) => el.hidden)).toEqual([false, true]);
    const days = chart.children[0].children;
    expect(days.length).toBe(7);
    expect(days.map((d) => d.children[1].textContent)).toEqual(['Sa', 'Su', 'Mo', 'Tu', 'We', 'Th', 'Fr']);
    expect(days.map((d) => d.children[0].children[0].style.height)).toEqual(['25%', '100%', '100%', '50%', '0%', '38%', '58%']);
    expect(days.map((d) => d.className)).toEqual(Array(6).fill('day').concat('day today'));
    expect(days[1].children[0].children[0].className).toBe('unknown-area');
    expect(chart.getAttribute('aria-label')).toBe('Screen time of Alex: 1 h 5 min today. Open Statistics');
    // Beside the bars: the word, the value (the view, not the command) and the arrow.
    const [word, value] = chart.children[1].children;
    expect([word.textContent, value.textContent]).toEqual(['today', '1 h 5 min']);
    // Mia has no device: no chart.
    expect(chartOf(today, 'Mia').hidden).toBe(true);
  });

  it('keeps a scale of at least 60 minutes for little use, and takes the value from the command without one from the view', async () => {
    const today = openAt(parentView([alex({ tablet: { ...TABLET, screen_time_today: null } })]));
    answers[0].resolve({ ...WEEK, children: [{ child: 'alex', minutes: [6, 12, null, 30, 0, 3, 15] }] });
    await settle();
    const chart = chartOf(today, 'Alex');
    expect(chart.children[0].children.map((d) => d.children[0].children[0].style.height)).toEqual(['10%', '20%', '100%', '50%', '0%', '5%', '25%']);
    expect(chart.getAttribute('aria-label')).toBe('Screen time of Alex: 15 min today. Open Statistics');
  });

  it('says the label in German too', async () => {
    const de = TEXTS.de;
    const today = openAt(parentView([alex()]), { texts: de, lang: 'de' });
    answers[0].resolve(WEEK);
    await settle();
    const chart = chartOf(today, 'Alex');
    expect(chart.getAttribute('aria-label')).toBe('Bildschirmzeit von Alex: 1 h 5 min heute. Statistik öffnen');
    expect(chart.children[1].children[0].textContent).toBe('heute');
    expect(chart.children[0].children.map((d) => d.children[1].textContent)).toEqual(['Sa', 'So', 'Mo', 'Di', 'Mi', 'Do', 'Fr']);
    expect(chart.children[0].getAttribute('aria-hidden')).toBe('true');
  });

  it('asks only while Today is shown and not more often than every 5 minutes, and an error leaves the fact', async () => {
    let at = 0;
    const view = parentView([alex()]);
    const container = new FakeElement('section');
    const today = new TodayView(container, send, { memory: {}, navigate: () => {}, icon: '/icon.svg', now: () => at });
    // Another tab: nothing is asked.
    today.update(view, en, 'en', { active: false });
    expect(calls).toEqual([]);
    // It opens: asked, and the error leaves no chart and the old fact.
    today.update(view, en, 'en', { active: true });
    expect(calls.length).toBe(1);
    answers[0].reject(new Error('no'));
    await settle();
    expect(chartOf(today, 'Alex').hidden).toBe(true);
    const facts = cardOf(today, 'Alex').children.find((el) => el.className === 'facts');
    expect(facts.children.map((el) => el.hidden)).toEqual([false, false]);
    // A new view within 5 minutes: not asked again.
    at = 4 * 60 * 1000;
    today.update({ ...view }, en, 'en', { active: true });
    expect(calls.length).toBe(1);
    // The same view again: not asked either, even when late.
    at = 6 * 60 * 1000;
    today.update(today._view, en, 'en', { active: true });
    expect(calls.length).toBe(1);
    // A new view after 5 minutes: asked.
    today.update({ ...view }, en, 'en', { active: true });
    expect(calls.length).toBe(2);
    // Not while the answer is on its way.
    at = 20 * 60 * 1000;
    today.update({ ...view }, en, 'en', { active: true });
    expect(calls.length).toBe(2);
  });

  it('keeps the last chart when loading it again fails (#167)', async () => {
    let at = 0;
    const view = parentView([alex()]);
    const today = new TodayView(new FakeElement('section'), send, { memory: {}, navigate: () => {}, icon: '/icon.svg', now: () => at });
    today.update(view, en, 'en', { active: true });
    answers[0].resolve(WEEK);
    await settle();
    const heights = (chart) => chart.children[0].children.map((d) => d.children[0].children[0].style.height);
    const before = heights(chartOf(today, 'Alex'));
    // Five minutes later the next try fails: the chart stays, the fact stays hidden.
    at = 6 * 60 * 1000;
    today.update({ ...view }, en, 'en', { active: true });
    expect(calls.length).toBe(2);
    answers[1].reject(new Error('no'));
    await settle();
    expect(chartOf(today, 'Alex').hidden).toBe(false);
    expect(heights(chartOf(today, 'Alex'))).toEqual(before);
    const facts = cardOf(today, 'Alex').children.find((el) => el.className === 'facts');
    expect(facts.children.map((el) => el.hidden)).toEqual([false, true]);
    // The helper: the last answer, else none.
    expect(weekAfterError(WEEK)).toBe(WEEK);
    expect(weekAfterError(undefined)).toBeNull();
    expect(weekAfterError(null)).toBeNull();
  });

  it('opens the statistics of the child when the chart is pressed', async () => {
    const memory = {};
    const today = openAt(parentView([alex(), mia()]), { memory });
    answers[0].resolve(WEEK);
    await settle();
    chartOf(today, 'Alex').click();
    // The address decides the child; nothing waits in the memory.
    expect(led).toEqual([{ path: '/lares/statistics/alex' }]);
    expect(memory).not.toHaveProperty('activity');
    expect(memory).not.toHaveProperty('statistics');
    expect(chartTarget('a b', '/family')).toEqual({ path: '/family/statistics/a%20b' });
  });

  it('says every row of the card with a symbol, a short text and the words for those who listen, in both languages', () => {
    const evening = new Date(2027, 0, 1, 17, 30).toISOString();
    const values = { time_left: 20, length: 30, ends_at: evening, bedtime: new Date(2027, 0, 1, 20, 30).toISOString(), screen_time_today: 70 };
    const running = alex({ tablet: { ...TABLET, ...values, locked: true } });
    const open = alex({ tablet: { ...TABLET, ...values, locked: false } });
    for (const [tx, lang, no, word, at] of [
      [en, { language: 'en', time_format: '24' }, 'no time open', 'locked', '20 of 30 min, until 17:30'],
      [TEXTS.de, { language: 'de', time_format: '24' }, 'keine Zeit offen', 'gesperrt', '20 von 30 min, bis 17:30'],
    ]) {
      const today = mount({ ...parentView([running, mia()]), nux: NUX }, { texts: tx, lang });
      const card = cardOf(today, 'Alex');
      const line = rowsOf(today, 'Alex')[0].children[0];
      const [mark, text] = line.children;
      // The symbol tablet, then the name of the device (Tablet without one).
      expect(mark.children[0].children[0].getAttribute('d')).toBe(SYMBOLS.tablet);
      expect(text.children[0].textContent).toBe(tx.today.tablet);
      // Locked comes first: by symbol and word, in place of the time.
      expect(text.children[1].hidden).toBe(true);
      expect(text.children[2].hidden).toBe(false);
      expect(text.children[2].children[0].children[0].getAttribute('d')).toBe(SYMBOLS.lock);
      expect(text.children[2].children[1].textContent).toBe(word);
      // Not locked: the time in words, as timeLeftText says it.
      const unlocked = mount({ ...parentView([open]), nux: NUX }, { texts: tx, lang });
      expect(rowsOf(unlocked, 'Alex')[0].children[0].children[1].children[1].textContent).toBe(at);
      // Round buttons with the child in the name, and the same as a title.
      for (const el of buttons(line)) {
        expect(el.getAttribute('aria-label')).toContain('Alex');
        expect(el.title).toBe(el.getAttribute('aria-label'));
      }
      const [stopButton, lockButton] = buttons(line);
      expect([stopButton.children[0].children[0], lockButton.children[0].children[0].children[0]].map((el) => el.getAttribute('d'))).toEqual([
        SYMBOLS.stop,
        SYMBOLS['lock-open-variant'],
      ]);
      // Facts: bedtime, then screen time, with the value as it is.
      const facts = card.children.find((el) => el.className === 'facts');
      expect(facts.children.map((el) => el.children[1].textContent)).toEqual(['20:30', '1 h 10 min']);
      expect(facts.children.map((el) => el.children[0].getAttribute('aria-label'))).toEqual([tx.today.bedtime, tx.today.screenTime]);
      // Pocket money: the currency is in the label, not on the button.
      const money = useOf(card, tx, 'usePocketMoney');
      expect(words(money)).toMatch(/^0[.,]25$/);
      expect(money.getAttribute('aria-label')).toContain('€');
      expect(money.getAttribute('aria-label')).toContain('Alex');
      // Nothing is running: no time open, in words.
      const idle = mount(parentView([alex({ tablet: { ...TABLET, time_left: 0, ends_at: null } })]), { texts: tx, lang });
      expect(rowsOf(idle, 'Alex')[0].children[0].children[1].children[1].textContent).toBe(no);
    }
  });

  it('writes unknown out for time left, screen time and bedtime, in both languages', () => {
    const blank = { time_left: null, ends_at: null, screen_time_today: null, bedtime: null, locked: null };
    for (const [tx, lang] of [[en, 'en'], [TEXTS.de, 'de']]) {
      const today = mount(parentView([alex({ tablet: blank })]), { texts: tx, lang });
      const card = cardOf(today, 'Alex');
      const line = rowsOf(today, 'Alex')[0].children[0];
      expect(line.children[1].children[1].textContent).toBe(tx.today.unknown);
      // Not locked is not known either: no word, no round button.
      expect(line.children[1].children[2].hidden).toBe(true);
      expect(line.children[2].hidden).toBe(true);
      expect(card.children.at(-3).children.map((el) => el.children[1].textContent)).toEqual([tx.today.unknown, tx.today.unknown]);
    }
  });

  it('keeps the note of Lock in the card while time runs, and lets the answer take its place', () => {
    const today = mount(parentView([locked(false)]));
    expect(lockNote(today, 'Alex').hidden).toBe(false);
    expect(lockNote(today, 'Alex').textContent).toBe(en.today.lockEndsTime);
    buttonNamed(today, 'Lock').click();
    expect(lockNote(today, 'Alex').hidden).toBe(true);
    expect(rowAnswer(today, 'Alex').textContent).toBe(fill(en.today.locking, { device: 'Tablet of Alex' }));
  });

  it('lets another child be booked while a release waits, each answer in its own card', async () => {
    const today = mount(parentView([alex(), sam()]));
    buttonNamed(cardOf(today, 'Alex'), 'Tablet: 5 min').click();
    const [, samsTake] = buttons(today).filter((el) => isTake(el));
    const [, samsGive] = buttons(today).filter((el) => isGive(el));
    samsTake.click();
    answers[1].resolve({ balance: 9 });
    await settle();
    samsGive.click();
    expect(calls.slice(1)).toEqual([
      { type: 'lares/book', child: 'sam', use: 'take', nuces: 1 },
      { type: 'lares/book', child: 'sam', use: 'give', nuces: 1 },
    ]);
    answers[2].resolve({ balance: 10 });
    await settle();
    // The tablet button of Sam is free while Alex waits.
    buttonNamed(cardOf(today, 'Sam'), 'Tablet: 5 min').click();
    expect(calls[3]).toEqual({ type: 'lares/release', child: 'sam', nuces: 1, tablet: 'tab-sam' });
    // Alex stays busy until the answer.
    const [alexGive] = buttons(today).filter((el) => isGive(el));
    alexGive.click();
    expect(calls.length).toBe(4);
    answers[3].resolve({ minutes: 5, ends_at: null, time_left: 40, balance: 9 });
    await settle();
    expect(useAnswer(today, 'Sam').textContent).toBe('Released 5 min for Sam. 40 min left.');
    expect(useAnswer(today, 'Alex').textContent).toContain('Releasing 5 min');
    answers[0].reject({ code: 'no_more_time', message: 'x' });
    await settle();
    expect(useAnswer(today, 'Alex').textContent).toBe(`Not released: ${en.errors.no_more_time}`);
    expect(useAnswer(today, 'Sam').textContent).toBe('Released 5 min for Sam. 40 min left.');
  });

  it('gives each child a slider of its own, kept through a new view and a rebuilt page', () => {
    const memory = {};
    const view = () => parentView([alex(), sam()]);
    const today = mount(view(), { memory });
    slide(today, 'Alex', 5);
    expect(sliderOf(today, 'Alex').value).toBe('5');
    expect(sliderOf(today, 'Sam').value).toBe('1');
    slide(today, 'Sam', 3);
    expect(sliderOf(today, 'Alex').value).toBe('5');
    expect(sliderOf(today, 'Sam').value).toBe('3');
    // Each slider has an id, a label and a name of its own.
    expect(sliderOf(today, 'Alex').id).not.toBe(sliderOf(today, 'Sam').id);
    expect(sliderOf(today, 'Sam').getAttribute('aria-label')).toBe('Nuces to use for Sam');
    expect(texts(cardOf(today, 'Sam'))).toContain('3');
    expect(sliderOf(today, 'Sam').getAttribute('aria-valuetext')).toBe('3 Nuces');
    // The view every minute.
    today.update(view(), en, 'en');
    expect([sliderOf(today, 'Alex').value, sliderOf(today, 'Sam').value]).toEqual(['5', '3']);
    // Home Assistant builds the page again.
    const again = mount(view(), { memory });
    expect([sliderOf(again, 'Alex').value, sliderOf(again, 'Sam').value]).toEqual(['5', '3']);
    expect(buttonNamed(cardOf(again, 'Alex'), 'Tablet: 25 min')).toBeDefined();
    expect(buttonNamed(cardOf(again, 'Sam'), 'Tablet: 15 min')).toBeDefined();
  });

  it('sends every button for its own child with the number of its own slider', async () => {
    const today = mount(parentView([alex(), sam()]));
    slide(today, 'Alex', 4);
    slide(today, 'Sam', 2);
    buttonNamed(cardOf(today, 'Sam'), 'Tablet: 10 min').click();
    buttonNamed(cardOf(today, 'Alex'), 'Pocket money: €1.00').click();
    buttonNamed(cardOf(today, 'Alex'), 'Pay out').click();
    expect(calls).toEqual([
      { type: 'lares/release', child: 'sam', nuces: 2, tablet: 'tab-sam' },
      { type: 'lares/book', child: 'alex', use: 'pay_out', nuces: 4 },
    ]);
    answers[0].resolve({ minutes: 10, ends_at: ENDS, time_left: 35, balance: 8 });
    answers[1].resolve({ nuces: 4, balance: 6, money: 1, value: 0.25 });
    await settle();
    buttonNamed(cardOf(today, 'Sam'), 'Stop tablet').click();
    buttons(cardOf(today, 'Alex')).find(isTake).click();
    buttons(cardOf(today, 'Sam')).find(isGive).click();
    expect(calls.slice(2)).toEqual([
      { type: 'lares/stop_tablet', child: 'sam', tablet: 'tab-sam' },
      { type: 'lares/book', child: 'alex', use: 'take', nuces: 1 },
    ]);
    // Sam is busy with the stop: its + takes no click meanwhile.
    expect(calls).toHaveLength(4);
  });

  it('puts only the slider that was used back to 1 after a booking', async () => {
    const today = mount(parentView([alex(), sam()]));
    slide(today, 'Alex', 4);
    slide(today, 'Sam', 3);
    buttonNamed(cardOf(today, 'Alex'), 'Tablet: 20 min').click();
    answers[0].resolve({ minutes: 20, ends_at: null, time_left: 45, balance: 6 });
    await settle();
    expect(sliderOf(today, 'Alex').value).toBe('1');
    expect(sliderOf(today, 'Sam').value).toBe('3');
    slide(today, 'Alex', 2);
    buttonNamed(cardOf(today, 'Alex'), 'Pocket money: €0.50').click();
    buttonNamed(cardOf(today, 'Alex'), 'Pay out').click();
    answers[1].resolve({ nuces: 2, balance: 4, money: 0.5, value: 0.25 });
    await settle();
    expect(sliderOf(today, 'Alex').value).toBe('1');
    expect(sliderOf(today, 'Sam').value).toBe('3');
  });

  it('keeps the slider after a failed booking', async () => {
    const today = mount(parentView());
    slide(today, 'Alex', 4);
    buttonNamed(today, 'Tablet: 20 min').click();
    answers[0].reject({ code: 'no_more_time', message: 'x' });
    await settle();
    expect(sliderOf(today, 'Alex').value).toBe('4');
  });

  it('shows no old error under the question before paying out', async () => {
    const today = mount(parentView());
    const card = cardOf(today, 'Alex');
    buttonNamed(card, 'Tablet: 5 min').click();
    answers[0].reject({ code: 'no_more_time', message: 'x' });
    await settle();
    expect(status(today).dataset.tone).toBe('error');
    buttonNamed(card, 'Pocket money: €0.25').click();
    expect(buttonNamed(card, 'Pay out')).toBeDefined();
    expect(statuses(spendIn(today, 'Alex')).map((el) => el.textContent)).toEqual(['']);
  });

  it('brings no old answer back after Cancel, in both languages', async () => {
    // Seen in a browser: the old answer was hidden under the question and
    // stood there again after Cancel.
    for (const [tx, lang] of [[en, 'en'], [TEXTS.de, 'de']]) {
      answers = [];
      const today = mount(parentView(), { texts: tx, lang });
      const card = cardOf(today, 'Alex');
      const tablet = useOf(card, tx, 'useTablet');
      const money = useOf(card, tx, 'usePocketMoney');
      tablet.click();
      answers[0].reject({ code: 'no_more_time', message: 'x' });
      await settle();
      expect(status(today).dataset.tone).toBe('error');
      money.click();
      buttonNamed(card, tx.today.confirmNo).click();
      expect(statuses(spendIn(today, 'Alex')).map((el) => el.textContent)).toEqual(['']);
      // The answer beside the balance is not the one of the uses, and stays.
      const give = buttons(today).find(
        (el) => el.getAttribute('aria-label') === fill(tx.today.giveLabel, { name: 'Alex' }),
      );
      give.click();
      answers[1].resolve({ balance: 11 });
      await settle();
      money.click();
      buttonNamed(card, tx.today.confirmNo).click();
      // Beside the balance, below the uses, below the row, below all rows.
      expect(statuses(cardOf(today, 'Alex')).map((el) => el.textContent)).toEqual([tx.today.given, '', '', '']);
    }
  });

  it('offers no tablet time without a known time left, and says why, in both languages', () => {
    // Needs you says no tablet time can be released: the card must agree.
    const blank = { time_left: null, ends_at: null, screen_time_today: null, bedtime: null, locked: null };
    for (const [tx, lang] of [[en, 'en'], [TEXTS.de, 'de']]) {
      const today = mount(parentView([alex({ tablet: blank })]), { texts: tx, lang });
      const spend = spendIn(today, 'Alex');
      const why = fill(tx.today.tabletNoTimeLeft, { name: 'Alex' });
      const note = [...spend.visible()].find((el) => el.textContent === why);
      expect(note).toBeDefined();
      const tablet = useOf(spend, tx, 'useTablet');
      expect(off(tablet)).toBe(true);
      expect(tablet.getAttribute('aria-describedby')).toBe(note.id);
      tablet.click();
      expect(calls).toEqual([]);
      // Pocket money still works, and is the filled button.
      const money = useOf(spend, tx, 'usePocketMoney');
      expect(off(money)).toBe(false);
      expect(money.getAttribute('aria-describedby')).toBe('');
      expect(money.className).toBe('button main');
      expect(tablet.className).toBe('button');
      // Needs you names the tablet, and says the same as the note.
      expect(tx.today.noValuesWhy).not.toMatch(/nothing can be released|kann nichts freigegeben/i);
      expect(texts(today.root.children.find((el) => el.className === 'box needs'))).toContain(tx.today.noValuesWhy);
    }
  });

  it('offers tablet time again once the time left is known', () => {
    const today = mount(parentView([alex({ tablet: { ...TABLET, time_left: 0, ends_at: null } })]));
    const tablet = buttonNamed(today, 'Tablet: 5 min');
    expect(off(tablet)).toBe(false);
    expect(tablet.getAttribute('aria-describedby')).toBe('');
    expect(texts(spendIn(today, 'Alex'))).not.toContain(fill(en.today.tabletNoTimeLeft, { name: 'Alex' }));
  });

  it('scrolls the answer line into view after pressing, also right above the bar', async () => {
    const today = mount(parentView());
    buttonNamed(today, 'Tablet: 5 min').click();
    const line = useAnswer(today, 'Alex');
    expect(globalThis.document.scrolledTo).toEqual([{ el: line, options: { block: 'nearest' } }]);
    answers[0].resolve({ minutes: 5, ends_at: null, time_left: 30, balance: 9 });
    await settle();
    expect(globalThis.document.scrolledTo.at(-1).el).toBe(line);
    // + of a card: the answer beside its balance.
    buttons(today).filter((el) => isGive(el))[1].click();
    expect(globalThis.document.scrolledTo.at(-1).el).toBe(amountOf(today, 'Mia').children[1]);
  });

  it('scrolls nothing when Today is not shown', async () => {
    const today = mount(parentView());
    const give = buttons(today).find((el) => isGive(el));
    today.root.hidden = true;
    give.click();
    answers[0].resolve({ balance: 11 });
    await settle();
    expect(globalThis.document.scrolledTo).toBeUndefined();
  });

  it('keeps the buttons without Nuces, off, with the note as their description', () => {
    for (const balance of [0, -2]) {
      const today = mount(parentView([alex({ balance, tablet: { ...TABLET, time_left: null } }), mia()]));
      const spend = spendIn(today, 'Alex');
      const slider = sliderOf(today, 'Alex');
      expect(slider.disabled).toBe(true);
      expect(slider.getAttribute('aria-valuetext')).toBe('0 Nuces');
      expect(texts(spend)).toContain('0');
      const why = fill(en.today.nothingToUse, { name: 'Alex' });
      const note = [...spend.visible()].find((el) => el.textContent === why);
      expect(note).toBeDefined();
      // The note about the unknown time gives way to it.
      expect(texts(spend)).not.toContain(fill(en.today.tabletNoTimeLeft, { name: 'Alex' }));
      const uses = buttons(spend);
      expect(uses.map(words)).toEqual(['5 min', '0.25']);
      expect(uses.every(off)).toBe(true);
      expect(uses.map((el) => el.getAttribute('aria-describedby'))).toEqual([note.id, note.id]);
      // No filled button where nothing can be had.
      expect(uses.map((el) => el.className)).toEqual(['button', 'button']);
      uses.forEach((el) => el.click());
      expect(calls).toEqual([]);
      // Mia keeps her own slider and her filled button.
      expect(sliderOf(today, 'Mia').disabled).toBe(false);
      expect(buttonNamed(cardOf(today, 'Mia'), 'Pocket money: €0.25').className).toBe('button main');
    }
  });

  it('says that the booking is not known when the connection is lost during a release', async () => {
    const today = mount(parentView());
    buttonNamed(today, 'Tablet: 5 min').click();
    // A restart: home-assistant-js-websocket rejects every open command so.
    answers[0].reject({ type: 'result', success: false, error: { code: 3, message: 'Connection lost' } });
    await settle();
    expect(status(today).textContent).toBe(fill(en.today.unknownIfBooked, { name: 'Alex' }));
    expect(status(today).textContent).not.toContain(en.errors.other);
  });

  it('puts the status field first, then Needs you, then the children', () => {
    const quiet = sam({ tablet: { time_left: null, ends_at: null, screen_time_today: null, bedtime: null, locked: null } });
    const today = mount(parentView([alex(), quiet]));
    const shown = today.root.children.filter((el) => !el.hidden).map((el) => el.className);
    expect(shown).toEqual(['status notice', 'box needs', 'kids']);
    expect(texts(today.root.children.find((el) => el.className === 'box needs'))).toContain('Tablet of Sam gives no values');
    expect(today.needsCount).toBe(1);
  });

  it('shows a box per child: letter, name, the balance, the slider and the uses, the time, the buttons', () => {
    const today = mount(parentView());
    const card = cardOf(today, 'Alex');
    const shown = [...card.visible()];
    expect(shown.find((el) => el.className === 'person').textContent).toBe('A');
    expect(shown.find((el) => el.className === 'person').style['--person']).toBe(childColor(0));
    const amount = shown.find((el) => el.className === 'amount');
    expect(amount.children.map((el) => el.className)).toEqual(['balance', 'answer', 'plus-minus']);
    const [balance, , steps] = amount.children;
    // The nut and the number, no word: read as one picture, "10 Nuces".
    expect(balance.children.map((el) => el.textContent)).toEqual(['', '10']);
    expect(balance.getAttribute('role')).toBe('img');
    expect(balance.getAttribute('aria-label')).toBe('10 Nuces');
    expect(shown.filter((el) => el.className === 'number').map((el) => el.textContent)).toEqual(['10']);
    // − and + as symbols, not as characters of the text, named for screen readers.
    expect(steps.children.map((el) => el.getAttribute('aria-label'))).toEqual(['Take 1 Nux from Alex', 'Give Alex 1 Nux']);
    expect(steps.children.map((el) => el.textContent)).toEqual(['', '']);
    expect(steps.children.map((el) => el.children[0].children[0].getAttribute('d'))).toEqual([SYMBOLS.minus, SYMBOLS.plus]);
    expect(STYLE).toMatch(/\.plus-minus \.symbol\s*{\s*width:\s*24px;\s*height:\s*24px;/);
    expect(STYLE).toMatch(/\.amount\s*{[^}]*grid-template-columns:\s*auto minmax\(0, 1fr\) auto;/);
    expect(Object.values(TEXTS).every((tx) => !('take' in tx.today) && !('give' in tx.today))).toBe(true);
    // Below the balance: the slider with its number, then a button per use.
    const spend = spendIn(today, 'Alex');
    // With one device there is nothing to choose: the choice is hidden.
    expect(spend.children[0].className).toBe('on-which');
    expect(spend.children[0].hidden).toBe(true);
    const slider = spend.children[1];
    expect(slider.className).toBe('slider line1');
    expect(slider.children.map((el) => el.tagName)).toEqual(['LABEL', 'INPUT', 'OUTPUT']);
    // Seen: the hazelnut and the number; read: the words of aria-valuetext.
    const nut = slider.children[2];
    expect(nut.className).toBe('nut');
    // Only the number beside the slider: no second small nut (#153).
    expect(nut.children.map((el) => el.tagName)).toEqual(['SPAN']);
    expect(nut.children[0].textContent).toBe('1');
    expect(nut.getAttribute('aria-hidden')).toBe('true');
    expect(slider.children[1].getAttribute('aria-valuetext')).toBe('1 Nux');
    expect(slider.children[1].getAttribute('aria-label')).toBe('Nuces to use for Alex');
    // The two uses beside each other: a symbol and the value, no words.
    expect(spend.children[3].className).toBe('pair');
    expect(buttons(spend).map(words)).toEqual(['5 min', '0.25']);
    expect(buttons(spend).map((el) => el.children[0].children[0].children[0].getAttribute('d'))).toEqual([
      SYMBOLS.tablet,
      SYMBOLS.cash,
    ]);
    expect(buttons(spend).map((el) => el.getAttribute('aria-label'))).toEqual([
      'Tablet time for Alex: 5 min',
      'Pocket money for Alex: €0.25',
    ]);
    // Bedtime and screen time in one line at the bottom: symbol and value,
    // the words as label and title.
    const facts = card.children.at(-3);
    expect(facts.className).toBe('facts');
    expect(facts.children.map((el) => el.children[1].textContent)).toEqual(['unknown', '1 h 5 min']);
    expect(facts.children.map((el) => el.children[0].getAttribute('aria-label'))).toEqual(['Bedtime', 'Screen time today']);
    expect(facts.children.map((el) => el.title)).toEqual(['Bedtime: unknown', 'Screen time today: 1 h 5 min']);
    expect(facts.children.map((el) => el.children[0].children[0].children[0].getAttribute('d'))).toEqual([
      DRAWN['weather-night']?.d ?? SYMBOLS['weather-night'],
      DRAWN['chart-bar']?.d ?? SYMBOLS['chart-bar'],
    ]);
    // The first use that can be had is the one filled button of the box.
    const main = shown.filter((el) => el.tagName === 'BUTTON' && el.className.includes('main'));
    expect(main.map(nameOf)).toEqual(['Tablet time for Alex: 5 min']);
  });

  // -- photo, ring and nut (#127) ---------------------------------------------

  const everything = (el) => [el, ...el.children.flatMap(everything)];
  const partOf = (today, name, className) => everything(cardOf(today, name)).find((el) => el.className === className);
  const faceOf = (today, name) => {
    const card = cardOf(today, name);
    return {
      img: everything(card).find((el) => el.tagName === 'IMG'),
      letter: partOf(today, name, 'person'),
      shown: [...card.visible()],
    };
  };
  const device = (over = {}) => ({ time_left: 20, ends_at: ENDS, length: 30, screen_time_today: 5, bedtime: null, locked: false, ...over });
  const withDevices = (tablets, over = {}) => alex({ tablet: tablets[0], tablets, ...over });

  it('shows the photo of a child, by property and without a name for screen readers', () => {
    const today = mount(parentView([alex({ picture: '/api/image/serve/abc/512x512' }), mia()]));
    const { img, letter, shown } = faceOf(today, 'Alex');
    expect(img.src).toBe('/api/image/serve/abc/512x512');
    expect(img.alt).toBe('');
    expect(shown).toContain(img);
    expect(shown).not.toContain(letter);
    expect(partOf(today, 'Alex', 'face').getAttribute('aria-hidden')).toBe('true');
  });

  it('shows the letter on the colour of the child without a photo', () => {
    const today = mount(parentView());
    const { img, letter, shown } = faceOf(today, 'Mia');
    expect(shown).not.toContain(img);
    expect(shown).toContain(letter);
    expect(letter.textContent).toBe('M');
    expect(letter.style['--person']).toBe(childColor(2));
    expect(partOf(today, 'Mia', 'ring').style['--c']).toBe(childColor(2));
  });

  it('falls back to the letter when the photo fails to load, until the address changes', () => {
    const today = mount(parentView([alex({ picture: '/local/a.png' }), mia()]));
    const { img, letter } = faceOf(today, 'Alex');
    img.listeners.error[0]();
    expect(faceOf(today, 'Alex').shown).not.toContain(img);
    expect(faceOf(today, 'Alex').shown).toContain(letter);
    // The same address stays failed on the next view; another one is tried.
    today.update(parentView([alex({ picture: '/local/a.png' }), mia()]), en, 'en', {});
    expect(faceOf(today, 'Alex').shown).not.toContain(img);
    today.update(parentView([alex({ picture: '/local/b.png' }), mia()]), en, 'en', {});
    expect(faceOf(today, 'Alex').shown).toContain(img);
    expect(img.src).toBe('/local/b.png');
  });

  it('picks the device that ends last for the ring', () => {
    expect(ringModel(mia())).toBeNull();
    expect(ringModel({ tablets: [] })).toBeNull();
    // One running, 20 of 30 minutes.
    expect(ringModel(withDevices([device()]))).toMatchObject({ running: true, share: 20 / 30, state: 'open', locked: false });
    // Two running: the later end wins, whatever the order.
    const early = device({ ends_at: '2027-01-01T17:00:00+00:00', time_left: 5, length: 10 });
    const late = device({ ends_at: '2027-01-01T18:00:00+00:00', time_left: 15, length: 60 });
    expect(ringModel(withDevices([early, late])).share).toBe(0.25);
    expect(ringModel(withDevices([late, early])).share).toBe(0.25);
    // No running time: the track only.
    expect(ringModel(withDevices([device({ ends_at: null, time_left: 0 })]))).toMatchObject({ running: false, share: null, state: 'none' });
    expect(ringModel(withDevices([device({ ends_at: null, time_left: null })]))).toMatchObject({ running: false, state: 'unknown' });
    // Running, but the length is not known: no arc.
    expect(ringModel(withDevices([device({ length: null })]))).toMatchObject({ running: true, share: null, state: 'unknown' });
    expect(ringModel(withDevices([device({ time_left: null })])).share).toBeNull();
    // One device in ``tablets``; the old key ``tablet`` is not read any more.
    expect(ringModel(alex({ tablet: device({ time_left: 15 }) })).share).toBe(0.5);
    expect(ringModel({ id: 'alex', name: 'Alex', tablet: device() })).toBeNull();
  });

  it('locks the ring only when every device is locked', () => {
    const locked = (value) => device({ ends_at: null, locked: value });
    expect(ringModel(withDevices([locked(true), locked(true)]))).toMatchObject({ locked: true, state: 'locked' });
    expect(ringModel(withDevices([locked(true), locked(false)])).locked).toBe(false);
    // A lock that is not known is not a lock.
    expect(ringModel(withDevices([locked(true), locked(null)])).locked).toBe(false);
    expect(ringModel(withDevices([locked(undefined)])).locked).toBe(false);
    const badge = (today, name) => partOf(today, name, 'badge');
    const all = mount(parentView([withDevices([locked(true), locked(true)])]));
    expect([...cardOf(all, 'Alex').visible()]).toContain(badge(all, 'Alex'));
    const some = mount(parentView([withDevices([locked(true), locked(false)])]));
    expect([...cardOf(some, 'Alex').visible()]).not.toContain(badge(some, 'Alex'));
    const none = mount(parentView([mia()]));
    expect([...cardOf(none, 'Mia').visible()]).not.toContain(badge(none, 'Mia'));
  });

  it('draws the ring from the top, as the share that is left, and reads it aloud', () => {
    const today = mount(parentView([withDevices([device()]), mia()]));
    const ring = partOf(today, 'Alex', 'ring');
    expect(ring.getAttribute('role')).toBe('img');
    expect(ring.getAttribute('aria-label')).toBe('Alex: 20 of 30 min open');
    const svg = everything(ring).find((el) => el.tagName === 'SVG' && el.getAttribute('class') === 'arc');
    expect(svg.getAttribute('viewBox')).toBe('0 0 72 72');
    const [track, arc] = svg.children;
    expect([track, arc].map((c) => [c.getAttribute('r'), c.getAttribute('stroke-width')])).toEqual([['33', '6'], ['33', '6']]);
    expect(arc.getAttribute('pathLength')).toBe('100');
    expect(arc.getAttribute('stroke-dasharray')).toBe('66.7 100');
    expect(arc.getAttribute('transform')).toBe('rotate(-90 36 36)');
    expect(arc.getAttribute('display')).toBeNull();
    // No device: no ring, and nothing said about time.
    const bare = partOf(today, 'Mia', 'ring');
    expect(bare.getAttribute('role')).toBeNull();
    expect(bare.getAttribute('aria-label')).toBeNull();
    // Track only while nothing runs; no arc without a length.
    const idle = mount(parentView([withDevices([device({ ends_at: null, time_left: 0 })])]));
    expect(partOf(idle, 'Alex', 'ring').getAttribute('aria-label')).toBe('Alex: no time open');
    const idleArc = everything(partOf(idle, 'Alex', 'ring')).find((el) => el.getAttribute('class') === 'open');
    expect(idleArc.getAttribute('display')).toBe('none');
    const unknown = mount(parentView([withDevices([device({ length: null })])]));
    expect(partOf(unknown, 'Alex', 'ring').getAttribute('aria-label')).toBe('Alex: time unknown');
    const lockedNow = mount(parentView([withDevices([device({ ends_at: null, locked: true })])]));
    expect(partOf(lockedNow, 'Alex', 'ring').getAttribute('aria-label')).toBe('Alex: locked');
  });

  it('names ring and balance in both languages, and has no word Nuces beside the number', () => {
    const view = parentView([withDevices([device()]), mia({ balance: 1 })]);
    for (const [language, tx] of [['en', TEXTS.en], ['de', TEXTS.de]]) {
      const today = mount(view);
      today.update(view, tx, language, {});
      const t = tx.today;
      expect(partOf(today, 'Alex', 'ring').getAttribute('aria-label')).toBe(fill(t.ringOpen, { name: 'Alex', left: 20, length: 30 }));
      expect(partOf(today, 'Alex', 'balance').getAttribute('aria-label')).toBe(fill(t.nuxOther, { n: 10 }));
      expect(partOf(today, 'Mia', 'balance').getAttribute('aria-label')).toBe(fill(t.nuxOne, { n: 1 }));
      // Nut and number are all that is drawn of the balance.
      const balance = partOf(today, 'Alex', 'balance');
      expect(balance.getAttribute('role')).toBe('img');
      expect(balance.children.map((el) => el.textContent)).toEqual(['', '10']);
      for (const key of ['ringOpen', 'ringLocked', 'ringNone', 'ringUnknown']) expect(t[key], key).toContain('{name}');
    }
    expect(TEXTS.de.today.ringOpen).toBe('{name}: {left} von {length} min offen');
    expect(TEXTS.de.today.ringLocked).toBe('{name}: gesperrt');
  });

  it('gives a child photo, ring and balance, and no controls', () => {
    const view = { ...parentView([withDevices([device()], { picture: '/local/a.png' })]), parent: false };
    const today = mount(view);
    expect(faceOf(today, 'Alex').img.src).toBe('/local/a.png');
    expect(partOf(today, 'Alex', 'ring').getAttribute('aria-label')).toBe('Alex: 20 of 30 min open');
    expect(partOf(today, 'Alex', 'balance').getAttribute('aria-label')).toBe('10 Nuces');
    expect(buttons(today)).toEqual([]);
    expect(sliderOf(today, 'Alex')).toBeUndefined();
  });

  it('draws no small nut beside the number of the slider', () => {
    const today = mount(parentView([alex({ balance: 0 }), mia()]));
    const chosen = (name) => everything(spendIn(today, name)).find((el) => /chosen/.test(el.getAttribute?.('class') ?? ''));
    expect(chosen('Alex')).toBeUndefined();
    expect(chosen('Mia')).toBeUndefined();
    expect(sliderOf(today, 'Alex').disabled).toBe(true);
    // The note stays.
    expect(texts(spendIn(today, 'Alex'))).toContain(fill(en.today.nothingToUse, { name: 'Alex' }));
    // Fixed colours of the nut, two paths, round joins.
    const drawn = nut('x');
    expect(drawn.getAttribute('viewBox')).toBe('-70 -78 140 148');
    expect(drawn.children.map((p) => [p.getAttribute('fill'), p.getAttribute('stroke'), p.getAttribute('stroke-width'), p.getAttribute('stroke-linejoin')])).toEqual([
      ['#ff9800', '#8a5200', '7', 'round'],
      ['#f3dcb4', '#8a5200', '7', 'round'],
    ]);
    expect(drawn.getAttribute('class')).toBe('x');
    expect(decodeURIComponent(NUT_THUMB)).toContain('#ff9800');
  });

  it('gives the slider a nut for a handle in both engines, and the spend area a surface', () => {
    for (const engine of ['::-webkit-slider-thumb', '::-moz-range-thumb']) {
      const rule = STYLE.match(new RegExp(`\\.spend input\\[type="range"\\]${engine}\\s*{([^}]*)}`))[1];
      expect(rule).toMatch(/width:\s*36px;/);
      expect(rule).toMatch(/height:\s*38px;/);
      expect(rule).toMatch(/border-radius:\s*0;/);
      expect(rule).toContain(`background: ${NUT_THUMB} center / contain no-repeat;`);
    }
    expect(STYLE).toMatch(/-webkit-slider-thumb\s*{[^}]*margin-top:\s*-16px;/);
    expect(STYLE).toMatch(/\.spend\s*{[^}]*padding:\s*10px;[^}]*border-radius:\s*var\(--part\);[^}]*background:\s*var\(--soft\);/);
    expect(STYLE).toMatch(/\.spend\s*{[^}]*gap:\s*8px;/);
    expect(STYLE).toMatch(/\.pair \.button:nth-child\(2\):not\(\.main\)[^{]*{\s*background:\s*var\(--card-background-color\);/);
    expect(STYLE).toMatch(/\.balance > \.purse\s*{[^}]*width:\s*44px;/);
    expect(STYLE).toMatch(/\.balance > \.number\s*{[^}]*font-size:\s*40px;/);
    expect(STYLE).toMatch(/\.nut\s*{[^}]*font-size:\s*18px;/);
    expect(STYLE).toMatch(/\.ring\s*{[^}]*width:\s*76px;/);
  });

  it('lets names shrink and break, rows wrap, and fixes no new width above 288 px', () => {
    const rule = (selector) => STYLE.match(new RegExp(`\\n${selector}\\s*{([^}]*)}`))[1];
    expect(rule('\\.who > h3')).toMatch(/min-width:\s*0;/);
    expect(rule('\\.who > h3')).toMatch(/overflow-wrap:\s*anywhere;/);
    expect(rule('\\.who')).toMatch(/flex-wrap:\s*wrap;/);
    // A balance of three digits: − and + may wrap below it instead of leaving the box.
    expect(rule('\\.plus-minus')).toMatch(/flex-wrap:\s*wrap;/);
    expect(rule('\\.plus-minus')).toMatch(/min-width:\s*0;/);
    const widths = [...STYLE.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(?<![-\w])(?:min-|max-)?width:\s*(\d+)px/g)].map((m) => Number(m[1]));
    // Only the two of before: the container query of a child on Today and the form of Setup.
    expect(widths.filter((w) => w > 288)).toEqual([299, 640]);
    const three = mount(parentView([alex({ balance: 123 })]));
    expect(partOf(three, 'Alex', 'balance').getAttribute('aria-label')).toBe('123 Nuces');
  });

  it('writes in each row exactly what timeLeftText says, and draws no bar any more', () => {
    const at = (tablet) => alex({ tablet: { ...TABLET, ...tablet } });
    const lang = { language: 'en', time_format: '24' };
    const valueOf = (today) => rowsOf(today, 'Alex')[0].children[0].children[1].children[1].textContent;
    for (const tablet of [
      { time_left: 20, length: 30 },
      { time_left: 0, ends_at: null },
      { time_left: 25, ends_at: null },
      { time_left: null, ends_at: null },
    ]) {
      const device = { ...TABLET, ...tablet };
      const today = mount(parentView([at(tablet)]), { lang });
      expect(valueOf(today)).toBe(timeLeftText(device, en, lang));
      expect([...cardOf(today, 'Alex').visible()].some((el) => el.className === 'bar')).toBe(false);
    }
    expect(STYLE).not.toMatch(/\.dev \.bar/);
    // No tablet, no rows.
    expect(cardOf(mount(parentView([mia()])), 'Mia').children.find((el) => el.className === 'dev').hidden).toBe(true);
  });

  it('draws Lock with a closed lock and Unlock with an open one, as round buttons', () => {
    for (const [state, word, name] of [[false, 'Lock', 'lock'], [true, 'Unlock', 'lock-open-variant']]) {
      const today = mount(parentView([locked(state)]));
      const lock = buttonNamed(today, word);
      expect(lock.children).toHaveLength(1);
      expect(lock.children[0].children[0].children[0].getAttribute('d')).toBe(SYMBOLS[name]);
      expect(lock.title).toBe(`${word} Tablet of Alex`);
      expect(words(lock)).toBe('');
    }
    // The symbol follows a change of the lock, in the same button.
    const today = mount(parentView([locked(false)]));
    const before = buttonNamed(today, 'Lock');
    today.update(parentView([locked(true)]), en, 'en');
    expect(buttonNamed(today, 'Unlock')).toBe(before);
    expect(buttonNamed(today, 'Unlock').children[0].children[0].children[0].getAttribute('d')).toBe(
      SYMBOLS['lock-open-variant'],
    );
  });

  it('makes the boxes of a row equally high, with the buttons last and free space above them', () => {
    expect(STYLE).toMatch(/\.kids\s*{[^}]*align-items:\s*stretch;/);
    expect(STYLE).toMatch(/\.child\s*{[^}]*display:\s*flex;[^}]*flex-direction:\s*column;/);
    // What stands above the buttons takes the free part; the buttons are last.
    expect(STYLE).toMatch(/\.child > \.said\s*{\s*margin-top:\s*auto;/);
    const card = cardOf(mount(parentView([locked(false)])), 'Alex');
    expect(card.children.map((el) => el.className)).toEqual(['top', 'amount', 'spend', 'dev', 'said', 'facts', 'week-chart', 'week-chart pending']);
    expect(card.children.at(-3).className).toBe('facts');
  });

  it('puts the note of Lock below the row that has time running, and the error of − and + in the free part of the box', () => {
    expect(STYLE).toMatch(/\.said > \.answer:not\(:empty\)\s*{\s*margin:\s*0 0 var\(--s2\);/);
    expect(STYLE).toMatch(/\.dev-row > \.lock-note,\s*\.dev-row > \.answer:not\(:empty\)\s*{\s*margin:\s*0;/);
    const today = mount(parentView([locked(false)]));
    const card = cardOf(today, 'Alex');
    const said = card.children.findIndex((el) => el.className === 'said');
    expect(lockNote(today, 'Alex').hidden).toBe(false);
    expect(rowsOf(today, 'Alex')[0].children.includes(lockNote(today, 'Alex'))).toBe(true);
    // The line of facts is the last thing in the box.
    expect(card.children[said + 1].className).toBe('facts');
  });

  it('lets the buttons of a box wrap onto two lines, never a word inside a button (#62)', () => {
    // Seen in a browser: "Einset/zen" at 320, 900, 1100 and 1200 px.
    expect(STYLE).toMatch(/\.dev-line\s*{[^}]*flex-wrap:\s*wrap;/);
    expect(STYLE).not.toMatch(/flex-wrap:\s*nowrap/);
    const button = STYLE.match(/\n\.actions \.button\s*{([^}]*)}/)[1];
    expect(button).toMatch(/overflow-wrap:\s*normal;/);
    expect(button).toMatch(/word-break:\s*normal;/);
    // No narrower than its longest word: the row wraps instead.
    expect(button).not.toMatch(/min-width/);
    expect(DESIGN).toMatch(/\.actions \{ display: flex; flex-wrap: wrap;/);
    // The row of the uses is an .actions row too, so it wraps the same way.
    const today = mount(parentView());
    expect(spendIn(today, 'Alex').children[4].className).toBe('confirm');
    expect(spendIn(today, 'Alex').children[4].children[1].className).toBe('actions');
    // The two uses are a pair of equal columns that cannot be wider than the box.
    expect(STYLE).toMatch(/\.pair\s*{\s*display:\s*grid;\s*grid-template-columns:\s*1fr 1fr;/);
    expect(STYLE).toMatch(/\.pair \.button\s*{[^}]*min-width:\s*0;/);
    // Breaking anywhere is only for what people typed: names, and the names of apps.
    const anywhere = [...STYLE.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]*){[^}]*overflow-wrap:\s*anywhere/g)].map((m) => m[1].trim());
    // The names of devices are typed in Family Link (#128).
    // So are the names of children, devices and apps in the statistics (#134, #139).
    expect(anywhere).toEqual([
      '.dev-name',
      '.choice.devices > button',
      '.who > h3',
      '.booking > .text',
      '.setup .row .text',
      '.chip-name',
      '.device-name',
      '.app-name',
      '.kid-name',
    ]);
    expect(STYLE).not.toMatch(/\.child\s*{[^}]*overflow-wrap/);
  });

  it('gives the slider the room its number leaves, and every button of a card the width of its words', () => {
    expect(STYLE).toMatch(/\.line1\s*{\s*display:\s*flex;\s*align-items:\s*center;\s*gap:\s*8px;\s*min-height:\s*44px;/);
    expect(STYLE).toMatch(/\.slider input\s*{[^}]*flex:\s*1 1 auto;[^}]*min-width:\s*0;/);
    expect(STYLE).toMatch(/\.nut\s*{[^}]*min-width:\s*46px;[^}]*white-space:\s*nowrap;/);
    expect(STYLE).toMatch(/\.child \.actions \.button\s*{\s*flex:\s*0 1 auto;/);
    expect(STYLE).toMatch(/\.spend\s*{[^}]*min-width:\s*0;/);
  });

  it('keeps a number and its word whole, and the answer on a kept line when the box is narrow', () => {
    // Seen in a browser with three boxes of about 193 px: "Nuc/es", "1" over
    // "2", and the answer to − and + letter by letter, moving the buttons.
    expect(STYLE).toMatch(/\.balance\s*{[^}]*white-space:\s*nowrap;[^}]*overflow-wrap:\s*normal;/);
    // As many boxes in a row as fit at about 260 px, not always three.
    expect(STYLE).toMatch(/\.kids\s*{[^}]*grid-template-columns:\s*repeat\(auto-fit, minmax\(min\(100%, 260px\), 1fr\)\);/);
    expect(STYLE).not.toMatch(/\.kids\s*{[^}]*repeat\(3,/);
    // Too little room beside the number: a line of its own below, always kept.
    expect(STYLE).toMatch(/\.child\s*{[^}]*container:\s*child \/ inline-size;/);
    expect(STYLE).toMatch(
      /@container child \(max-width: \d+px\)\s*{\s*\.amount\s*{\s*grid-template-areas:\s*"balance \. plus-minus" "answer answer answer";/,
    );
    expect(STYLE).toMatch(/\.amount > \.answer\s*{[^}]*min-height:\s*1\.3em;/);
    // An empty answer is out of the flow: the line below the balance is a row of the grid.
    expect(STYLE).toMatch(/grid-template-areas:\s*"balance \. plus-minus" "answer answer answer";\s*grid-template-rows:\s*auto 1\.3em;/);
    // The answer is still the one element between balance and − and +.
    expect(amountOf(mount(parentView()), 'Alex').children.map((el) => el.className)).toEqual(['balance', 'answer', 'plus-minus']);
  });

  it('marks an error with a cross and a good answer with a check mark, never by colour alone', async () => {
    const today = mount(parentView());
    const answer = amountOf(today, 'Alex').children[1];
    buttons(today).find(isGive).click();
    expect(answer.className).toBe('answer');
    answers[0].resolve({ balance: 11 });
    await settle();
    expect(answer.className).toBe('answer done');
    buttons(today).find(isGive).click();
    answers[1].reject({ code: 'unauthorized', message: 'x' });
    await settle();
    // The error stands above the buttons (#62).
    expect(cardAnswer(today, 'Alex').className).toBe('answer problem');
    // The marks are the symbols of symbols.js, drawn only when there is text.
    expect(STYLE).toMatch(/\.answer\.problem:not\(:empty\)::before,\s*\.answer\.done:not\(:empty\)::before\s*{/);
    const [cross, check] = STYLE.match(
      /\.answer\.problem:not\(:empty\)::before,[^{]*({[^}]*})\s*\.answer\.done:not\(:empty\)::before\s*({[^}]*})/,
    ).slice(1);
    expect(cross).toContain(encodeURIComponent(SYMBOLS.close));
    expect(check).toContain(encodeURIComponent(SYMBOLS.check));
  });

  it('says on a busy use button what is going on, in every language, and turns a round one', async () => {
    expect(en.today.working).toEqual({ release: 'Releasing', pay_out: 'Paying' });
    for (const tx of Object.values(TEXTS)) {
      expect(Object.keys(tx.today.working).sort()).toEqual(['pay_out', 'release']);
      for (const text of Object.values(tx.today.working)) expect(text).toBeTruthy();
    }
    // Round buttons have no words at all: they turn, and the answer line speaks.
    const today = mount(parentView([locked(false)]));
    const lock = buttonNamed(today, 'Lock');
    expect(lock.children.map((el) => el.className)).toEqual(['what']);
    expect(lock.dataset.busy).toBe('false');
    lock.click();
    expect(lock.dataset.busy).toBe('true');
    expect(status(today).textContent).toBe(fill(en.today.locking, { device: 'Tablet of Alex' }));
    answers[0].resolve({ locked: false });
    await settle();
    expect(lock.dataset.busy).toBe('false');

    const stop = buttonNamed(today, 'Stop tablet');
    stop.click();
    expect(stop.dataset.busy).toBe('true');
    expect(status(today).textContent).toBe(fill(en.today.stopping, { device: 'Tablet of Alex' }));
    answers.at(-1).resolve({ stopped: true });
    await settle();
    expect(stop.dataset.busy).toBe('false');

    // Both words are in a use button from the start; only the one shown takes
    // room and is read out.
    const release = buttonNamed(today, 'Tablet: 5 min');
    const layers = release.children[1];
    expect(layers.children.map((el) => el.textContent)).toEqual(['5 min', 'Releasing']);
    expect(layers.children.map((el) => el.getAttribute('aria-hidden'))).toEqual(['false', 'true']);
    release.click();
    expect(words(release)).toBe('Releasing');
    expect(layers.className).toBe('words running');
    answers.at(-1).resolve({ minutes: 5, ends_at: ENDS, time_left: 30, balance: 9 });
    await settle();
    expect(words(release)).toBe('5 min');
    const money = buttonNamed(today, 'Pocket money: €0.25');
    money.click();
    buttonNamed(today, 'Pay out').click();
    expect(words(money)).toBe('Paying');
  });

  it('indents the devices of a child by 20 px at most, and keeps "Step 3 of 4" beside the title (#155)', () => {
    expect(STYLE).toMatch(/\.guide \.row\.device,[^{]*{[^}]*margin-inline-start:\s*min\(20px,/);
    expect(STYLE).toMatch(/\.way-back > \.small\s*{\s*flex:\s*none;\s*white-space:\s*nowrap;/);
  });

  it('reserves no room for the busy words (#62)', () => {
    // Seen in a browser: 29 to 38 px of air between the lock and its word,
    // and Lock 176 px wide. The hidden words take no room at all.
    expect(STYLE).toMatch(/\.words > \[aria-hidden="true"\]\s*{\s*display:\s*none;/);
    expect(STYLE).not.toMatch(/visibility:\s*hidden/);
    expect(STYLE).not.toMatch(/\.words > \.working|\.words\.running|inline-grid|padding-inline-start/);
    // Symbol and word on one line, at the same height.
    expect(STYLE).toMatch(/\.button \.what\s*{\s*flex:\s*none;\s*align-items:\s*center;/);
    expect(DESIGN).toMatch(/\.button \{ display: inline-flex; align-items: center;/);
  });

  it('draws no slider, no use button and no note when both uses are off', () => {
    const still = alex({ balance: 0, tablet: { ...TABLET, locked: false, ends_at: null } });
    const today = mount({ ...parentView([still, mia()]), rules: { tablet: false, pocket_money: false } });
    expect([...today.root.visible()].some((el) => el.tagName === 'INPUT')).toBe(false);
    expect(buttons(today).some((el) => /^(Tablet time|Pocket money) for/.test(nameOf(el)))).toBe(false);
    expect(texts(today.root)).not.toContain(fill(en.today.nothingToUse, { name: 'Alex' }));
    // Mia has no tablet: with pocket money off she has no use left either.
    expect(spendIn(mount({ ...parentView([mia()]), rules: { pocket_money: false } }), 'Mia').hidden).toBe(true);
    expect(spendIn(today, 'Alex').hidden).toBe(true);
    expect(buttons(today).filter(isGive)).toHaveLength(2);
    expect(buttonNamed(today, 'Lock')).toBeDefined();
  });

  it('keeps Stop within reach when both uses are off and time runs (#62)', () => {
    const today = mount({ ...parentView([locked(false), mia()]), rules: { tablet: false, pocket_money: false } });
    expect(buttons(cardOf(today, 'Alex')).map(nameOf)).toEqual([
      'Take 1 Nux from Alex',
      'Give Alex 1 Nux',
      'Stop Tablet of Alex',
      'Lock Tablet of Alex',
    ]);
    buttonNamed(today, 'Stop tablet').click();
    expect(calls.at(-1)).toEqual({ type: 'lares/stop_tablet', child: 'alex', tablet: 'tab-alex' });
  });

  it('shows the note of Lock only while time runs', () => {
    const locked = (value, ends) =>
      alex({ tablet: { ...TABLET, locked: value, ...(ends ? {} : { ends_at: null }) } });
    const today = mount(parentView([locked(false, true)]));
    const note = lockNote(today, 'Alex');
    expect(note.hidden).toBe(false);
    expect(note.textContent).toBe(en.today.lockEndsTime);
    expect(buttonNamed(today, 'Lock').getAttribute('aria-describedby')).toBe(note.id);
    today.update(parentView([locked(false, false)]), en, 'en');
    expect(note.hidden).toBe(true);
    expect(buttonNamed(today, 'Lock').getAttribute('aria-describedby')).toBeNull();
  });

  it('draws the slider of design.js, filled up to the thumb', () => {
    // Track, thumb and colours for light and dark are design.js; Lares draws none of its own.
    expect(DESIGN).toMatch(/input\[type="range"\]::-webkit-slider-runnable-track \{[^}]*var\(--filled, 0%\)/);
    expect(DESIGN).toMatch(/input\[type="range"\]::-moz-range-track \{[^}]*var\(--filled, 0%\)/);
    expect(DESIGN).toMatch(/:host\(\.dark\),\n\.design\.dark \{[^}]*color-scheme: dark;/);
    // Lares only swaps the round thumb for a nut (#127), in both engines.
    expect(STYLE.replace(THUMBS, '')).not.toMatch(/range|slider-thumb|slider-runnable-track|--fill\b/);
    // The part left of the thumb follows the value.
    expect(sliderFill(1, 1, 10)).toBe(0);
    expect(sliderFill(10, 1, 10)).toBe(100);
    expect(sliderFill(4, 1, 7)).toBe(50);
    expect(sliderFill(1, 1, 1)).toBe(100);
    const today = mount(parentView());
    slide(today, 'Alex', 4);
    expect(sliderOf(today, 'Alex').style['--filled']).toBe(`${sliderFill(4, 1, 10)}%`);
    expect(sliderOf(today, 'Alex').style['--fill']).toBeUndefined();
    // An empty slider is not drawn full.
    const empty = mount(parentView([alex({ balance: 0 })]));
    expect(sliderOf(empty, 'Alex').style['--filled']).toBe('0%');
  });

  it('knows the share of a release only when its length is known, for the ring', () => {
    expect(barShare({ time_left: 15, ends_at: ENDS, length: 30 })).toBe(0.5);
    expect(barShare({ time_left: 40, ends_at: ENDS, length: 30 })).toBe(1);
    expect(barShare({ time_left: 15, ends_at: ENDS, length: null })).toBeNull();
    expect(barShare({ time_left: 15, ends_at: null, length: 30 })).toBeNull();
    expect(barShare({ time_left: null, ends_at: ENDS, length: 30 })).toBeNull();
  });

  it('says locked with a lock, never by colour alone', () => {
    const today = mount(parentView([locked(true)]));
    const mark = [...cardOf(today, 'Alex').visible()].find((el) => el.className === 'small locked');
    expect(mark.children[0].tagName).toBe('SVG');
    expect(mark.children[1].textContent).toBe('locked');
    const open = mount(parentView([locked(false)]));
    expect([...cardOf(open, 'Alex').visible()].some((el) => el.className === 'small locked')).toBe(false);
  });

  it('turns the pressed button while it runs', async () => {
    const today = mount(parentView());
    const release = buttonNamed(today, 'Tablet: 5 min');
    release.click();
    expect(release.dataset.busy).toBe('true');
    expect(buttonNamed(cardOf(today, 'Alex'), 'Pocket money: €0.25').dataset.busy).toBe('false');
    answers[0].resolve({ minutes: 5, ends_at: null, time_left: 30, balance: 9 });
    await settle();
    expect(release.dataset.busy).toBe('false');
  });

  it('shows nothing for the first second while loading, then grey shapes', () => {
    vi.useFakeTimers();
    const today = mount(undefined);
    const placeholder = today.root.children[0];
    expect(placeholder.className).toBe('placeholder');
    expect(placeholder.hidden).toBe(true);
    vi.advanceTimersByTime(LOADING_DELAY - 1);
    expect(placeholder.hidden).toBe(true);
    vi.advanceTimersByTime(1);
    expect(placeholder.hidden).toBe(false);
    today.update(parentView(), en, 'en');
    expect(placeholder.hidden).toBe(true);
  });

  it('shows the colour icon, one sentence and one button that leads on when empty', () => {
    const today = mount(null);
    const empty = today.root.children.find((el) => el.className === 'empty box');
    expect(empty.hidden).toBe(false);
    expect(empty.children.map((el) => el.tagName)).toEqual(['IMG', 'P', 'BUTTON']);
    expect(empty.children[0].src).toBe('/icon.svg');
    expect(empty.children[1].textContent).toBe(en.today.notLoaded);
    empty.children[2].click();
    expect(led).toEqual([{ text: en.today.openSettings, path: SETTINGS_PATH }]);
  });

  it('keeps old data and says since when', () => {
    const since = new Date(2027, 0, 1, 17, 30);
    const today = mount(parentView(), { since });
    const status = today.root.children.find((el) => el.className.startsWith('status'));
    expect(status.className).toBe('status notice');
    expect(texts(status)).toContain(`Not updated since ${formatClock(since.toISOString(), 'en')}`);
    expect(cardOf(today, 'Alex')).toBeDefined();
  });

  it('writes names as text', () => {
    const today = mount(parentView([alex({ name: '<img src=x onerror=alert(1)>' })]));
    const texts = [...today.root.visible()].map((el) => el.textContent);
    expect(texts).toContain('<img src=x onerror=alert(1)>');
  });
});

describe('browser faults (#102)', () => {
  const sleeping = '2023-01-01T03:20:00';
  const evening2 = '2023-01-01T17:30:00';

  it('keeps Needs you readable: the row wraps, the text keeps 150 px, the button goes to the end', () => {
    expect(STYLE).toMatch(/\.needs \.row\s*{\s*flex-wrap:\s*wrap;/);
    expect(STYLE).toMatch(/\.needs \.row > \.text\s*{\s*flex:\s*1 1 150px;/);
    expect(STYLE).toMatch(/\.needs \.row > \.button\s*{\s*margin-left:\s*auto;/);
  });

  it('hides the symbol of a busy button that stands in span.what, and lets a use wrap', () => {
    expect(STYLE).toMatch(/\.button\[data-busy="true"\] > \.what\s*{\s*display:\s*none;/);
    expect(STYLE).toMatch(/\.pair \.button\s*{[^}]*white-space:\s*normal;/);
    expect(STYLE).not.toMatch(/\.pair \.button\s*{[^}]*white-space:\s*nowrap;/);
  });

  it('says the same size and colour in the second line of the status field, and lets names break in Setup', () => {
    expect(STYLE).toMatch(/\.status \.small\s*{\s*font-size:\s*inherit;\s*color:\s*inherit;/);
    expect(STYLE).toMatch(/\.setup \.row \.text\s*{[^}]*min-width:\s*0;[^}]*overflow-wrap:\s*anywhere;/);
    expect(STYLE).toMatch(/\.actions\.fit \.button\s*{\s*flex:\s*0 1 auto;/);
  });

  it('writes English times as 3:20 PM and keeps two digits on a 24 hour clock', () => {
    expect(formatClock(sleeping, { language: 'en', time_format: '12' })).toMatch(/^3:20\s?PM$|^3:20\s?AM$/);
    expect(formatClock(sleeping, { language: 'en', time_format: '12' })).not.toMatch(/^03/);
    expect(formatClock(evening2, { language: 'en', time_format: '12' })).toMatch(/^5:30\s?PM$/);
    expect(formatClock(sleeping, { language: 'en', time_format: '24' })).toBe('03:20');
  });

  it('writes German units as h and min, in both languages alike', () => {
    expect(formatMinutes(70, TEXTS.de)).toBe('1 h 10 min');
    expect(formatMinutes(120, TEXTS.de)).toBe('2 h');
    expect(formatMinutes(25, TEXTS.de)).toBe('25 min');
    expect(formatMinutes(70, TEXTS.en)).toBe('1 h 10 min');
    expect(JSON.stringify(TEXTS.de)).not.toMatch(/Std\.|Min\./);
  });

  it('shortens the note of Lock and the words of a busy use in both languages', () => {
    expect(TEXTS.en.today.lockEndsTime).toBe('Lock ends the time. The Nuces stay booked.');
    expect(TEXTS.de.today.lockEndsTime).toBe('Sperren beendet die Zeit. Die Nuces bleiben gebucht.');
    expect(TEXTS.en.today.working).toEqual({ release: 'Releasing', pay_out: 'Paying' });
    expect(TEXTS.de.today.working).toEqual({ release: 'Gebe frei', pay_out: 'Zahle aus' });
  });

  it('does not say that nothing was booked when the tablet refused, in both languages', () => {
    for (const tx of Object.values(TEXTS)) {
      const text = errorText('tablet_refused', tx);
      expect(text).not.toMatch(/Nothing was booked|Nichts wurde gebucht/);
      expect(text).toBeTruthy();
    }
    expect(errorText('tablet_refused', TEXTS.en)).toBe('The tablet did not accept it.');
    expect(errorText('tablet_refused', TEXTS.de)).toBe('Das Tablet hat es nicht angenommen.');
  });

  it('marks the Family Link row of Needs you with an exclamation mark in a neutral circle, not a child', () => {
    const [item] = needsModel([], TEXTS.en, true);
    expect(item.id).toBe('connection');
    expect(item.symbol).toBe('exclamation-thick');
    expect(item.letter).toBeUndefined();
    expect(item.color).toBeUndefined();
    const [child] = needsModel([alex({ tablet: { time_left: null, ends_at: null, screen_time_today: null, bedtime: null, locked: null } })], TEXTS.en, false);
    expect(child.symbol).toBeUndefined();
    expect(child.letter).toBe('A');
  });
});

// -- several devices per child (#128, ADR-0009) -------------------------------

describe('today: a row per device, and where the time goes', () => {
  const EARLY = '2027-01-01T17:00:00+00:00';
  const LATE = '2027-01-01T18:00:00+00:00';
  const SILENT = { time_left: null, ends_at: null, length: null, screen_time_today: null, bedtime: null, locked: null };
  const dev = (id, name, over = {}) => ({
    id, name, time_left: 20, ends_at: null, length: null, screen_time_today: 10, bedtime: null, locked: false, ...over,
  });
  const kid = (tablets, over = {}) => ({ id: 'alex', name: 'Alex', balance: 10, color: 0, tablets, ...over });
  const view = (children, over = {}) => ({ parent: true, children, nux: NUX, rules: { tablet: true, pocket_money: true }, ...over });
  const card = (model, id = 'alex') => model.cards.find((c) => c.id === id);
  const BLUE = dev('a', 'Blue', { ends_at: LATE, length: 30 });
  const GREEN = dev('b', 'Green', { ends_at: EARLY, length: 30, locked: true });

  let calls;
  let answers;
  beforeEach(() => {
    globalThis.document = fakeDocument();
    calls = [];
    answers = [];
  });
  afterEach(() => {
    delete globalThis.document;
  });
  const send = (msg) => {
    calls.push(msg);
    return new Promise((resolve, reject) => answers.push({ resolve, reject }));
  };
  const settle = () => new Promise((resolve) => setTimeout(resolve, 0));
  const mount = (v, { memory = {}, texts = en, lang = 'en' } = {}) => {
    const today = new TodayView(new FakeElement('section'), send, { memory, navigate: () => {}, icon: '/icon.svg' });
    today.update(v, texts, lang);
    return today;
  };
  const cardEl = (today, id = 'alex') => [...today.root.visible()].find((el) => el.tagName === 'ARTICLE' && el.dataset.child === id);
  const rowsEl = (today, id = 'alex') => {
    const dev = cardEl(today, id).children.find((el) => el.className === 'dev');
    return dev.hidden ? [] : dev.children;
  };
  const buttonsIn = (el) => [...el.visible()].filter((c) => c.tagName === 'BUTTON');
  const labelled = (el, label) => buttonsIn(el).find((b) => b.getAttribute('aria-label') === label);
  const radios = (today, id = 'alex') => [...cardEl(today, id).visible()].filter((el) => el.getAttribute('role') === 'radio');
  const checked = (today) => radios(today).filter((r) => r.getAttribute('aria-checked') === 'true').map((r) => r.textContent);
  // The first of the two uses, in any language.
  const release = (today) => cardEl(today).children.find((el) => el.className === 'spend').children.find((el) => el.className === 'pair').children[0];
  const rowAnswer = (today, n) => rowsEl(today)[n].children[2];
  const key = (name) => ({ key: name, preventDefault: vi.fn() });
  const fire = (el, type, event) => el.listeners[type].forEach((listener) => listener(event));
  const off = (el) => el.getAttribute('aria-disabled') === 'true';

  it('shows 0, 1, 2 and 3 devices as rows, and the choice only from 2 on', () => {
    const three = [BLUE, GREEN, dev('c', null)];
    for (const n of [0, 1, 2, 3]) {
      const model = todayModel(view([kid(three.slice(0, n))]), INITIAL_STATE, en, 'en');
      const c = card(model);
      expect(c.rows.map((row) => row.name)).toEqual(['Blue', 'Green', 'Tablet'].slice(0, n));
      expect(c.spend.device).toBe(n ? 'a' : null);
      expect(c.spend.uses.map((u) => u.use)).toEqual(n ? ['release', 'pay_out'] : ['pay_out']);
      if (n < 2) expect(c.spend.choice).toBeNull();
      else expect(c.spend.choice.options.map((o) => o.text)).toEqual(['Blue', 'Green', 'Tablet'].slice(0, n));
      const today = mount(view([kid(three.slice(0, n))]));
      expect(rowsEl(today)).toHaveLength(n);
      expect(radios(today).map((r) => r.textContent)).toEqual(n < 2 ? [] : ['Blue', 'Green', 'Tablet'].slice(0, n));
    }
    // The label of the choice, and the group it names, in both languages.
    const two = card(todayModel(view([kid([BLUE, GREEN])]), INITIAL_STATE, en, 'en')).spend.choice;
    expect(two).toMatchObject({ label: 'On which?', name: 'Device for the time of Alex' });
    expect(TEXTS.de.today.onWhich).toBe('Auf welches?');
    const today = mount(view([kid([BLUE, GREEN])]));
    const group = [...cardEl(today).visible()].find((el) => el.getAttribute('role') === 'radiogroup');
    expect(group.getAttribute('aria-label')).toBe('Device for the time of Alex');
    // Above the slider.
    const spend = cardEl(today).children.find((el) => el.className === 'spend');
    expect(spend.children.slice(0, 2).map((el) => el.className)).toEqual(['on-which', 'slider line1']);
    // No choice with the use off, and none for a child.
    expect(card(todayModel(view([kid([BLUE, GREEN])], { rules: { tablet: false } }), INITIAL_STATE, en, 'en')).spend.choice).toBeNull();
    const child = todayModel({ ...view([kid([BLUE, GREEN])]), parent: false }, INITIAL_STATE, en, 'en');
    expect(card(child).spend).toBeNull();
  });

  it('gives a child the rows without buttons', () => {
    // A child gets names and values only, no IDs (ADR-0009).
    const plain = ({ id, ...rest }) => rest;
    const today = mount({ ...view([kid([plain(BLUE), plain(GREEN)])]), parent: false });
    expect(rowsEl(today)).toHaveLength(2);
    expect(buttonsIn(cardEl(today))).toEqual([]);
    expect(radios(today)).toEqual([]);
    const model = todayModel({ ...view([kid([plain(BLUE), plain(GREEN)])]), parent: false }, INITIAL_STATE, en, 'en');
    expect(card(model).rows.map((row) => [row.key, row.name, row.locked, row.stop, row.lock])).toEqual([
      ['#0', 'Blue', null, null, null],
      ['#1', 'Green', 'locked', null, null],
    ]);
  });

  it('says in each row: locked first, else the time as timeLeftText gives it, with Stop only while time runs', () => {
    const lang = { language: 'en', time_format: '24' };
    const limit = dev('c', 'Red', { time_left: 25 });
    const rows = card(todayModel(view([kid([BLUE, GREEN, limit, dev('d', 'Grey', SILENT)])]), INITIAL_STATE, en, lang)).rows;
    expect(rows.map((row) => row.value)).toEqual([timeLeftText(BLUE, en, lang), null, '25 min left of the daily limit', 'unknown']);
    expect(rows.map((row) => row.locked)).toEqual([null, 'locked', null, null]);
    expect(rows.map((row) => row.stop?.label ?? null)).toEqual(['Stop Blue of Alex', 'Stop Green of Alex', null, null]);
    expect(rows.map((row) => row.lock?.label ?? null)).toEqual(['Lock Blue of Alex', 'Unlock Green of Alex', 'Lock Red of Alex', null]);
    // The note about locking belongs to the row with time running.
    expect(rows.map((row) => row.note)).toEqual([en.today.lockEndsTime, null, null, null]);
  });

  it('sends the ID of its row with every button, and the chosen device with a release', async () => {
    const today = mount(view([kid([BLUE, GREEN])]));
    const [blue, green] = rowsEl(today);
    const steps = [
      [() => labelled(green, 'Stop Green of Alex').click(), { type: 'lares/stop_tablet', child: 'alex', tablet: 'b' }],
      [() => labelled(green, 'Unlock Green of Alex').click(), { type: 'lares/unlock_tablet', child: 'alex', tablet: 'b' }],
      [() => labelled(blue, 'Lock Blue of Alex').click(), { type: 'lares/lock_tablet', child: 'alex', tablet: 'a' }],
      [() => labelled(blue, 'Stop Blue of Alex').click(), { type: 'lares/stop_tablet', child: 'alex', tablet: 'a' }],
      // The default: the device whose time ends last.
      [() => release(today).click(), { type: 'lares/release', child: 'alex', nuces: 1, tablet: 'a' }],
      [() => { radios(today)[1].click(); release(today).click(); }, { type: 'lares/release', child: 'alex', nuces: 1, tablet: 'b' }],
    ];
    for (const [press, message] of steps) {
      press();
      expect(calls.at(-1)).toEqual(message);
      answers.at(-1).resolve({});
      await settle();
    }
    expect(calls).toHaveLength(steps.length);
    expect(commandMessage('release', 'alex', 2, 'b')).toEqual({ type: 'lares/release', child: 'alex', nuces: 2, tablet: 'b' });
    expect(commandMessage('give', 'alex', 1, 'b')).toEqual({ type: 'lares/book', child: 'alex', use: 'give', nuces: 1 });
  });

  it('fixes the choice when first shown, keeps it through a new view and a rebuilt page, and falls back when the device is gone', () => {
    expect(defaultDevice([dev('a', null), dev('b', null)])).toBe('a');
    expect(defaultDevice([dev('a', null, { ends_at: EARLY }), dev('b', null, { ends_at: LATE })])).toBe('b');
    expect(defaultDevice([])).toBeNull();
    const memory = {};
    const today = mount(view([kid([BLUE, GREEN])]), { memory });
    expect(checked(today)).toEqual(['Blue']);
    expect(memory.today.chosen).toEqual({ alex: 'a' });
    // Green now ends later: the choice does not move under the finger.
    const later = [{ ...BLUE, ends_at: EARLY }, { ...GREEN, ends_at: LATE }];
    today.update(view([kid(later)]), en, 'en');
    expect(checked(today)).toEqual(['Blue']);
    radios(today)[1].click();
    expect(checked(today)).toEqual(['Green']);
    today.update(view([kid([BLUE, GREEN])]), en, 'en');
    expect(checked(today)).toEqual(['Green']);
    // Home Assistant builds the page again.
    const again = mount(view([kid([BLUE, GREEN])]), { memory });
    expect(checked(again)).toEqual(['Green']);
    // Green is gone: worked out again, among what is left.
    const third = dev('c', 'Red', { ends_at: '2027-01-01T19:00:00+00:00' });
    again.update(view([kid([BLUE, third])]), en, 'en');
    expect(checked(again)).toEqual(['Red']);
    expect(memory.today.chosen).toEqual({ alex: 'c' });
    expect(keptChoices([kid([BLUE])], { alex: 'gone', sam: 'x' })).toEqual({ alex: 'a', sam: 'x' });
    expect(keptChoices([kid([])], { alex: 'a' })).toEqual({});
    expect(chosenDevice(kid([BLUE, GREEN]), { alex: 'b' }).name).toBe('Green');
    expect(chosenDevice(kid([BLUE, GREEN]), { alex: 'gone' }).name).toBe('Blue');
  });

  it('turns release off only for a device that does not know its time, and says which', () => {
    const unknown = dev('a', 'Blue', { time_left: null });
    const known = dev('b', 'Green');
    for (const [tx, lang] of [[en, 'en'], [TEXTS.de, 'de']]) {
      const today = mount(view([kid([unknown, known])]), { texts: tx, lang });
      const spend = cardEl(today).children.find((el) => el.className === 'spend');
      const why = fill(tx.today.deviceNoTimeLeft, { device: fill(tx.today.deviceOf, { device: 'Blue', name: 'Alex' }) });
      expect(off(release(today))).toBe(true);
      expect([...spend.visible()].some((el) => el.textContent === why)).toBe(true);
      radios(today)[1].click();
      expect(off(release(today))).toBe(false);
      expect(release(today).className).toBe('button main');
      // Both rows say their own state all the while.
      expect(rowsEl(today).map((row) => row.children[0].children[1].children[1].textContent)).toEqual([
        tx.today.unknown,
        timeLeftText(known, tx, lang),
      ]);
      expect([...spend.visible()].some((el) => el.textContent === why)).toBe(false);
    }
    expect(en.today.deviceNoTimeLeft).toBe('{device} does not say how much time is left, so no tablet time can be released on it.');
  });

  it('moves the choice with the arrow keys, Home and End, and keeps the focus on a busy button', async () => {
    const today = mount(view([kid([BLUE, GREEN, dev('c', 'Red')])]));
    const [blue, green, red] = radios(today);
    expect([blue, green, red].map((r) => r.getAttribute('tabindex'))).toEqual(['0', '-1', '-1']);
    const right = key('ArrowRight');
    fire(blue, 'keydown', right);
    expect(right.preventDefault).toHaveBeenCalled();
    expect(checked(today)).toEqual(['Green']);
    expect(globalThis.document.activeElement).toBe(green);
    expect([blue, green, red].map((r) => r.getAttribute('tabindex'))).toEqual(['-1', '0', '-1']);
    fire(green, 'keydown', key('End'));
    expect(checked(today)).toEqual(['Red']);
    fire(red, 'keydown', key('ArrowDown'));
    expect(checked(today)).toEqual(['Blue']);
    fire(blue, 'keydown', key('ArrowLeft'));
    expect(checked(today)).toEqual(['Red']);
    fire(red, 'keydown', key('Home'));
    expect(checked(today)).toEqual(['Blue']);
    const other = key('a');
    fire(blue, 'keydown', other);
    expect(other.preventDefault).not.toHaveBeenCalled();

    // Lock on Blue: the focus stays on it, it turns, the answer stands below its row.
    const lock = labelled(rowsEl(today)[0], 'Lock Blue of Alex');
    lock.focus();
    lock.click();
    expect(globalThis.document.activeElement).toBe(lock);
    expect(lock.dataset.busy).toBe('true');
    expect(off(lock)).toBe(true);
    expect(rowAnswer(today, 0).textContent).toBe('Locking Blue of Alex. This usually takes 5 to 25 seconds.');
    expect(rowAnswer(today, 1).textContent).toBe('');
    // One command per child at a time: the other rows and the choice wait.
    expect(off(labelled(rowsEl(today)[1], 'Unlock Green of Alex'))).toBe(true);
    expect(radios(today).every(off)).toBe(true);
    fire(radios(today)[0], 'keydown', key('ArrowRight'));
    expect(checked(today)).toEqual(['Blue']);
    answers[0].resolve({ locked: true });
    await settle();
    expect(globalThis.document.activeElement).toBe(lock);
    expect(rowAnswer(today, 0).textContent).toBe('Blue of Alex is locked.');
    expect(rowAnswer(today, 0).getAttribute('role')).toBe('status');
    expect(rowAnswer(today, 1).textContent).toBe('');
    // A stop on Green answers below Green.
    labelled(rowsEl(today)[1], 'Stop Green of Alex').click();
    answers[1].reject({ code: 'tablet_refused', message: 'x' });
    await settle();
    expect(rowAnswer(today, 1).textContent).toBe(`Green of Alex not stopped: ${en.errors.tablet_refused}`);
    expect(rowAnswer(today, 0).textContent).toBe('');
  });

  it('names the device in the label, the busy text and the answer of a release, from two devices on', async () => {
    const one = card(todayModel(view([kid([BLUE])]), INITIAL_STATE, en, 'en')).spend.uses[0];
    expect(one.label).toBe('Tablet time for Alex: 5 min');
    const unnamed = dev('b', null);
    const today = mount(view([kid([BLUE, unnamed])]));
    expect(release(today).getAttribute('aria-label')).toBe('Tablet time on Blue of Alex: 5 min');
    radios(today)[1].click();
    expect(release(today).getAttribute('aria-label')).toBe('Tablet time on Tablet of Alex: 5 min');
    release(today).click();
    const spend = cardEl(today).children.find((el) => el.className === 'spend');
    expect(spend.children.at(-1).textContent).toBe('Releasing 5 min on Tablet of Alex. This usually takes 5 to 25 seconds.');
    answers[0].resolve({ minutes: 5, ends_at: null, time_left: 30 });
    await settle();
    expect(spend.children.at(-1).textContent).toBe('Released 5 min on Tablet of Alex. 30 min left.');
    radios(today)[0].click();
    release(today).click();
    answers[1].reject({ code: 'no_more_time', message: 'x' });
    await settle();
    expect(spend.children.at(-1).textContent).toBe(`Not released on Blue of Alex: ${en.errors.no_more_time}`);
    const de = todayModel(view([kid([BLUE, unnamed])]), INITIAL_STATE, TEXTS.de, 'de');
    expect(card(de).spend.uses[0].label).toBe('Tabletzeit auf Blue von Alex: 5 min');
  });

  it('keeps an error after − or + on a line of its own below all rows', async () => {
    const today = mount(view([kid([BLUE, GREEN])]));
    buttonsIn(cardEl(today)).find((b) => (b.getAttribute('aria-label') ?? '').startsWith('Give')).click();
    answers[0].reject({ code: 'unauthorized', message: 'x' });
    await settle();
    const children = cardEl(today).children;
    const said = children.find((el) => el.className === 'said');
    expect(children.indexOf(said)).toBe(children.findIndex((el) => el.className === 'dev') + 1);
    expect(said.children[0].textContent).toBe(`Not booked: ${en.errors.unauthorized}`);
    expect([rowAnswer(today, 0), rowAnswer(today, 1)].map((el) => el.textContent)).toEqual(['', '']);
    // The notes of Lock stay where they are.
    expect(rowsEl(today)[0].children[1].hidden).toBe(false);
  });

  it('counts running devices over all children in the status field', () => {
    const sam = kid([dev('s', 'Red', { ends_at: LATE })], { id: 'sam', name: 'Sam', color: 1 });
    const alexs = kid([BLUE, GREEN, dev('c', 'Grey')]);
    const locale = { language: 'en', time_format: '24' };
    expect(summaryText([alexs, sam], en, locale)).toBe(`3 tablets are on, the first ends at ${formatClock(EARLY, locale)}.`);
    expect(summaryText([kid([dev('c', 'Grey'), { ...GREEN }])], en, locale)).toBe('One tablet is on, 20 min left.');
    expect(summaryText([kid([dev('c', 'Grey')]), sam], en, locale)).toBe('One tablet is on, 20 min left.');
    expect(summaryText([kid([dev('c', 'Grey')])], en, locale)).toBe('No tablet time is running.');
    expect(devicesOf({ tablets: [BLUE, null, 'x'] })).toEqual([BLUE]);
    expect(devicesOf({ tablet: BLUE })).toEqual([]);
  });

  it('puts each device without values under Needs you, naming device and child', () => {
    const model = (children) => todayModel(view(children), INITIAL_STATE, en, 'en').needs?.items ?? [];
    expect(model([kid([BLUE, GREEN])])).toEqual([]);
    const one = model([kid([dev('a', 'Blue', SILENT), GREEN])]);
    expect(one.map((i) => [i.id, i.title, i.line])).toEqual([
      ['alex/a', 'Blue of Alex gives no values', en.today.noValuesWhyDevice],
    ]);
    expect(en.today.noValuesWhyDevice).toMatch(/on this device/);
    const two = model([kid([dev('a', 'Blue', SILENT), dev('b', null, SILENT)])]);
    expect(two.map((i) => [i.id, i.title])).toEqual([
      ['alex/a', 'Blue of Alex gives no values'],
      ['alex/b', 'Tablet of Alex gives no values'],
    ]);
    // With a single device, the reason of before.
    expect(model([kid([dev('a', null, SILENT)])]).map((i) => i.line)).toEqual([en.today.noValuesWhy]);
    const de = todayModel(view([kid([dev('a', 'Blue', SILENT), GREEN])]), INITIAL_STATE, TEXTS.de, 'de').needs.items;
    expect(de[0].title).toBe('Blue von Alex gibt keine Werte');
    expect(de[0].line).toMatch(/auf diesem Gerät/);
  });

  it('shows the earliest bedtime and the sum of the screen time, unknown as soon as one does not know it', () => {
    const at = (h) => new Date(2027, 0, 1, h, 0).toISOString();
    const devices = [dev('a', null, { bedtime: at(21), screen_time_today: 30 }), dev('b', null, { bedtime: at(20), screen_time_today: 45 }), dev('c', null)];
    expect(earliestBedtime(devices)).toBe(new Date(at(20)).toISOString());
    expect(earliestBedtime([dev('a', null), dev('b', null, { bedtime: 'soon' })])).toBeNull();
    expect(screenTimeSum(devices)).toBe(85);
    expect(screenTimeSum([...devices, dev('d', null, { screen_time_today: null })])).toBeNull();
    const lang = { language: 'en', time_format: '24' };
    const facts = cardFacts(kid(devices), en, lang);
    expect(facts.map((f) => [f.key, f.value])).toEqual([
      ['balance', '10 Nuces'],
      ['screenTime', '1 h 25 min'],
      ['bedtime', '20:00'],
    ]);
    const unknown = cardFacts(kid([...devices, dev('d', null, { screen_time_today: null })]), en, lang);
    expect(unknown[1].value).toBe('unknown');
    expect(unknown[2].value).toBe('20:00');
    expect(cardFacts(kid([dev('a', null)]), en, lang)[2].value).toBe('unknown');
  });

  it('draws the chart as one button of at least 44 px that wraps, with the colours of the rules', () => {
    const rule = (selector) => STYLE.match(new RegExp(`\\n${selector}\\s*{([^}]*)}`))[1];
    expect(rule('\\.week-chart')).toMatch(/min-height:\s*44px;/);
    expect(rule('\\.week-chart')).toMatch(/flex-wrap:\s*wrap;/);
    expect(rule('\\.week-graph')).toMatch(/min-width:\s*0;/);
    expect(rule('\\.week-graph \\.day')).toMatch(/grid-template-rows:\s*34px auto;/);
    // The letters in the full colour at 12 px; only the bars are pale (#153).
    expect(rule('\\.week-graph \\.day')).toMatch(/color:\s*var\(--secondary-text-color\);\s*font-size:\s*12px;/);
    expect(rule('\\.week-graph \\.day')).not.toMatch(/color-mix/);
    expect(rule('\\.week-graph \\.column > i')).toMatch(/opacity:\s*0\.6;/);
    expect(rule('\\.week-graph \\.column')).toMatch(/border-bottom:\s*1px solid var\(--divider-color\);/);
    expect(rule('\\.week-side')).toMatch(/white-space:\s*nowrap;/);
    expect(rule('\\.week-side > \\.small')).toMatch(/justify-self:\s*end;/);
    expect(rule('\\.week-graph \\.day\\.today')).toMatch(/color:\s*var\(--accent-text\);[^}]*font-weight:\s*700;/);
  });

  it('lets names shrink and break and rows wrap, at least 56 px high, with no new fixed width above 288 px', () => {
    const rule = (selector) => STYLE.match(new RegExp(`\\n${selector}\\s*{([^}]*)}`))[1];
    for (const selector of ['\\.dev-name', '\\.choice\\.devices > button']) {
      expect(rule(selector)).toMatch(/min-width:\s*0;/);
      expect(rule(selector)).toMatch(/overflow-wrap:\s*anywhere;/);
    }
    expect(rule('\\.dev-text')).toMatch(/min-width:\s*0;/);
    expect(rule('\\.dev-line')).toMatch(/flex-wrap:\s*wrap;/);
    expect(rule('\\.choice\\.devices')).toMatch(/flex-wrap:\s*wrap;/);
    expect(rule('\\.dev-row')).toMatch(/min-height:\s*56px;/);
    expect(rule('\\.dev-row \\+ \\.dev-row')).toMatch(/border-top:\s*1px solid var\(--divider-color\);/);
    const widths = [...STYLE.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/(?<![-\w])(?:min-|max-)?width:\s*(\d+)px/g)].map((m) => Number(m[1]));
    // The container query of Activity went with the tab (#135).
    expect(widths.filter((w) => w > 288)).toEqual([299, 640]);
  });
});

describe('today: faults found in a browser (#153)', () => {
  let calls;
  let answers;
  beforeEach(() => {
    globalThis.document = fakeDocument();
    calls = [];
    answers = [];
  });
  afterEach(() => {
    delete globalThis.document;
  });

  const send = (msg) => {
    calls.push(msg);
    return new Promise((resolve, reject) => answers.push({ resolve, reject }));
  };
  const mount = (view, { texts: tx = en, lang = 'en', active = false } = {}) => {
    const today = new TodayView(new FakeElement('section'), send, { memory: {}, navigate: () => {}, icon: '/icon.svg' });
    today.update(view, tx, lang, { active });
    return today;
  };
  const cardIn = (today, name) =>
    [...today.root.visible()].find(
      (el) => el.tagName === 'ARTICLE' && [...el.visible()].some((c) => c.tagName === 'H3' && c.textContent === name),
    );
  const part = (el, className) => [...el.visible()].find((c) => c.className === className);
  const dev = (id, over = {}) => ({ id, name: null, time_left: 20, ends_at: ENDS, length: 30, screen_time_today: 5, bedtime: null, locked: false, ...over });

  it('holds the place of the chart while it loads, without numbers, and drops it after an error', async () => {
    for (const [tx, lang] of [[en, 'en'], [TEXTS.de, 'de']]) {
      calls.length = 0;
      answers.length = 0;
      const today = mount(parentView([alex(), mia()]), { texts: tx, lang, active: true });
      const card = cardIn(today, 'Alex');
      const hold = card.children.find((el) => el.className === 'week-chart pending');
      expect(hold.hidden).toBe(false);
      expect(hold.getAttribute('aria-hidden')).toBe('true');
      expect(hold.tagName).not.toBe('BUTTON');
      expect(hold.children[0].children).toHaveLength(7);
      expect(hold.children[0].children.every((day) => day.className.includes('pending'))).toBe(true);
      // No number: the value is blank.
      expect(hold.children[1].children[1].textContent.trim()).toBe('');
      expect(card.children.find((el) => el.className === 'week-chart').hidden).toBe(true);
      // A child without a device keeps no place.
      expect(cardIn(today, 'Mia').children.find((el) => el.className === 'week-chart pending').hidden).toBe(true);
      answers[0].reject(new Error('no'));
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(hold.hidden).toBe(true);
      expect(card.children.find((el) => el.className === 'week-chart').hidden).toBe(true);
    }
    expect(chartModel(alex(), undefined, en).loading).toBe(true);
    expect(chartModel(alex(), null, en)).toBeNull();
  });

  it('hands the focus to Lock when Stop goes away while it has it', () => {
    const running = (time) => alex({ tablet: { ...TABLET, locked: false, ...(time ? {} : { ends_at: null, time_left: 0 }) } });
    const today = mount(parentView([running(true)]));
    const row = part(cardIn(today, 'Alex'), 'dev').children[0];
    const [stop, lock] = [...row.visible()].filter((el) => el.tagName === 'BUTTON');
    stop.focus();
    today.update(parentView([running(false)]), en, 'en');
    expect(stop.hidden).toBe(true);
    expect(globalThis.document.activeElement).toBe(lock);
    // Focus elsewhere stays where it is.
    today.update(parentView([running(true)]), en, 'en');
    lock.focus();
    today.update(parentView([running(false)]), en, 'en');
    expect(globalThis.document.activeElement).toBe(lock);
  });

  it('shows the note of Lock once per card, also with two running devices', () => {
    for (const [tx, lang] of [[en, 'en'], [TEXTS.de, 'de']]) {
      const two = alex({ tablets: [dev('a'), dev('b')] });
      const model = todayModel(parentView([two]), INITIAL_STATE, tx, lang);
      expect(model.cards[0].rows.map((row) => row.note)).toEqual([tx.today.lockEndsTime, null]);
    }
  });

  it('closes the question of pocket money with Escape and returns the focus to its button', () => {
    const today = mount(parentView([alex()]));
    const card = cardIn(today, 'Alex');
    const money = [...card.visible()].find((el) => (el.getAttribute?.('aria-label') ?? '').startsWith('Pocket money for'));
    money.click();
    const confirm = part(card, 'confirm');
    expect(confirm.hidden).toBe(false);
    confirm.listeners.keydown[0]({ key: 'Enter', preventDefault: () => {} });
    expect(confirm.hidden).toBe(false);
    confirm.listeners.keydown[0]({ key: 'Escape', preventDefault: () => {} });
    expect(confirm.hidden).toBe(true);
    expect(calls).toEqual([]);
    expect(globalThis.document.activeElement).toBe(money);
  });

  it('keeps the dot of the expression beside locked with its first word', () => {
    const view = parentView([alex({ tablet: { ...TABLET, ends_at: null, time_left: 0, locked: true } })]);
    const today = mount(view);
    const quip = [...today.root.visible()].find((el) => el.className === 'quip');
    expect(quip.textContent).toMatch(/^·\u00a0\S/);
  });

  it('gives a child without a device a letter circle of its own size', () => {
    const today = mount(parentView([alex(), mia()]));
    expect(part(cardIn(today, 'Mia'), 'ring').dataset.bare).toBe('true');
    expect(part(cardIn(today, 'Alex'), 'ring').dataset.bare).toBeUndefined();
    expect(STYLE).toMatch(/\.ring\[data-bare\]\s*{[^}]*width:\s*60px;[^}]*height:\s*60px;/);
  });

  it('names the page language for the hyphens of a name', () => {
    expect(mount(parentView(), { lang: 'de' }).root.getAttribute('lang')).toBe('de');
    const object = mount(parentView(), { lang: { language: 'en-GB' } });
    expect(object.root.getAttribute('lang')).toBe('en-GB');
  });

  it('shows the photo under Needs you, and a device without its child name repeated', () => {
    const silent = (name, over = {}) =>
      alex({ tablets: [{ id: 'x', name, time_left: null, ends_at: null, screen_time_today: null, bedtime: null, locked: null }], ...over });
    const model = needsModel([silent('Tablet Alex', { picture: '/local/a.png' })], en);
    expect(model[0].title).toBe('Tablet Alex gives no values');
    expect(model[0].picture).toBe('/local/a.png');
    expect(needsModel([silent('Tablet Alex')], TEXTS.de)[0].title).toBe('Tablet Alex gibt keine Werte');
    expect(needsModel([silent('Blue')], en)[0].title).toBe('Blue of Alex gives no values');
    const today = mount(parentView([silent('Blue', { picture: '/local/a.png' })]));
    const face = [...today.root.visible()].find((el) => el.className === 'face' && el.children[0]?.src === '/local/a.png');
    expect(face).toBeDefined();
  });

  it('says no expression of the status while a card shows an error', () => {
    const view = parentView([alex()]);
    const failed = { ...INITIAL_STATE, status: { alex: { tone: 'error', text: 'x', place: 'use' } } };
    expect(todayModel(view, failed, en, 'en').status.title).toBe(en.today.allWell);
  });

  it('draws the rules of the chart, the choice, the names and the answers as the issue asks', () => {
    const rule = (selector) => STYLE.match(new RegExp(`\\n${selector}\\s*{([^}]*)}`))[1];
    // Only the list of bookings spaces its days, never the bars of the chart.
    expect(STYLE).not.toMatch(/\n\.day \+ \.day/);
    expect(rule('\\.days > \\.day \\+ \\.day')).toMatch(/margin-top:/);
    expect(rule('\\.choice\\.devices')).toMatch(/background:\s*var\(--card-background-color\);/);
    expect(rule('\\.choice\\.devices > button')).toMatch(/border-radius:\s*var\(--part\);\s*padding:\s*6px 14px;/);
    expect(rule('\\.on-which')).toMatch(/flex-wrap:\s*wrap;/);
    expect(rule('\\.who > h3')).toMatch(/flex:\s*1 1 0;\s*min-width:\s*0;\s*hyphens:\s*auto;/);
    expect(rule('\\.amount > \\.answer')).toMatch(/white-space:\s*nowrap;/);
    expect(STYLE).toMatch(/@container child \(max-width: 299px\)/);
  });
});
