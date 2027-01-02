// The icon set of the sidebar entry, in Node with stand-ins for the frontend.
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import {
  ICONS,
  ICON_SET,
  SIDEBAR_TRIES,
  SIDEBAR_WAIT,
  getIcon,
  install,
  knownHidden,
  redrawEntry,
  sendSidebar,
} from '../custom_components/lares/frontend/lares-icons.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// An element that finds exactly one selector, in its light or its shadow DOM.
const finds = (selector, found) => ({ querySelector: (s) => (s === selector ? found : null) });
const host = (selector, found) => ({ shadowRoot: finds(selector, found) });

const sidebarIcon = (icon) =>
  finds(
    'home-assistant',
    host('home-assistant-main', host('ha-sidebar', host('#sidebar-panel-lares ha-icon', icon))),
  );

const haIcon = () => {
  const seen = [];
  const icon = {
    _icon: 'lares:lares',
    get icon() {
      return this._icon;
    },
    set icon(value) {
      seen.push(value);
      this._icon = value;
    },
    get updateComplete() {
      seen.push('updateComplete');
      return Promise.resolve(true);
    },
  };
  return { icon, seen };
};

describe('the icon set', () => {
  it('draws the symbol of the family, path for path', () => {
    const svg = read('tests/fixtures/lares-sidebar.svg');
    const paths = [...svg.matchAll(/<path d="([^"]+)"/g)].map((m) => m[1]);
    expect(paths).toHaveLength(1);
    expect(ICONS.lares.path).toBe(paths[0]);
    // One colour: no second path, and the viewBox of the drawing is the default.
    expect(svg).toContain('viewBox="0 0 24 24"');
    expect(Object.keys(ICONS)).toEqual(['lares']);
    expect(ICONS.lares.secondaryPath).toBeUndefined();
  });

  it('gives the symbol, and nothing for an unknown name', async () => {
    expect(ICON_SET).toBe('lares');
    expect(await getIcon('lares')).toBe(ICONS.lares);
    // ha-icon reads the fields; an object without a path draws nothing, quietly.
    const unknown = await getIcon('nut');
    expect(unknown).toEqual({});
    expect(unknown.path).toBeUndefined();
  });

  it('keeps the sets of others', async () => {
    const other = { getIcon: async () => ({ path: 'M0 0' }) };
    const win = { customIcons: { other } };
    await install(win);
    expect(win.customIcons.other).toBe(other);
    expect(win.customIcons.lares.getIcon).toBe(getIcon);

    const bare = {};
    await install(bare);
    expect(Object.keys(bare.customIcons)).toEqual(['lares']);
  });

  it('imports nothing', () => {
    const source = read('custom_components/lares/frontend/lares-icons.js');
    expect(source).not.toMatch(/^\s*import\b/m);
    expect(source).not.toMatch(/\bimport\s*\(/);
  });
});

describe('an entry that is drawn already', () => {
  it('gets its symbol: another one, a finished update, and back', async () => {
    const { icon, seen } = haIcon();
    await redrawEntry(sidebarIcon(icon));
    expect(seen).toEqual(['mdi:account-child-circle', 'updateComplete', 'lares:lares']);
    expect(icon.icon).toBe('lares:lares');
  });

  it('is redrawn when the set is installed', async () => {
    const { icon, seen } = haIcon();
    await install({ document: sidebarIcon(icon) });
    expect(seen).toHaveLength(3);
  });

  it('with any part of the way missing, nothing happens and nothing throws', async () => {
    const { icon, seen } = haIcon();
    const ways = [
      undefined,
      null,
      {},
      finds('home-assistant', null),
      finds('home-assistant', {}),
      finds('home-assistant', host('home-assistant-main', null)),
      finds('home-assistant', host('home-assistant-main', {})),
      finds('home-assistant', host('home-assistant-main', host('ha-sidebar', null))),
      finds('home-assistant', host('home-assistant-main', host('ha-sidebar', {}))),
      sidebarIcon(null),
    ];
    for (const doc of ways) {
      await expect(redrawEntry(doc)).resolves.toBeUndefined();
      await expect(install({ document: doc })).resolves.toBeUndefined();
    }
    expect(seen).toEqual([]);
  });

  it('without updateComplete still sets the symbol back', async () => {
    const icon = { icon: 'lares:lares' };
    await redrawEntry(sidebarIcon(icon));
    expect(icon.icon).toBe('lares:lares');
  });

  it('uses no timer and no observer', () => {
    // Only the message about the sidebar tries again (#94); the redraw never.
    expect(redrawEntry.toString()).not.toMatch(
      /setTimeout|setInterval|requestAnimationFrame|Observer/,
    );
    expect(read('custom_components/lares/frontend/lares-icons.js')).not.toMatch(
      /setInterval|requestAnimationFrame|Observer/,
    );
    const spy = vi.spyOn(globalThis, 'setTimeout');
    redrawEntry(sidebarIcon(haIcon().icon));
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

// -- the hidden pages of this browser (#94) -----------------------------------

const storage = (value) => ({
  getItem: (key) => (key === 'sidebarHiddenPanels' ? value : null),
});

const frontend = (hass, local) => ({
  document: { querySelector: (s) => (s === 'home-assistant' && hass ? { hass } : null) },
  localStorage: local,
});

const caller = (answer = Promise.resolve({})) => {
  const sent = [];
  return {
    sent,
    hass: {
      callWS: (msg) => {
        sent.push(msg);
        return answer;
      },
    },
  };
};

describe('the hidden pages this browser knows', () => {
  it('reads the list, or gives none', () => {
    expect(knownHidden(storage('["energy","map"]'))).toEqual(['energy', 'map']);
    expect(knownHidden(storage(null))).toEqual([]);
    expect(knownHidden(storage('{broken'))).toEqual([]);
    expect(knownHidden(storage('"energy"'))).toEqual([]);
    expect(knownHidden(storage('["energy",3]'))).toEqual([]);
    expect(knownHidden(undefined)).toEqual([]);
    const denied = {
      getItem: () => {
        throw new Error('denied');
      },
    };
    expect(knownHidden(denied)).toEqual([]);
  });

  it('sends them once, with a list', () => {
    const { sent, hass } = caller();
    sendSidebar(frontend(hass, storage('["energy"]')));
    expect(sent).toEqual([{ type: 'lares/sidebar', known: ['energy'] }]);
  });

  it('sends an empty list without one, and with broken JSON', () => {
    for (const local of [storage(null), storage('[oops'), undefined]) {
      const { sent, hass } = caller();
      sendSidebar(frontend(hass, local));
      expect(sent).toEqual([{ type: 'lares/sidebar', known: [] }]);
    }
  });

  it('is sent when the set is installed, and install does not wait for it', async () => {
    const { sent, hass } = caller(new Promise(() => {}));
    await expect(install(frontend(hass, storage('["map"]')))).resolves.toBeUndefined();
    expect(sent).toEqual([{ type: 'lares/sidebar', known: ['map'] }]);
  });

  it('ignores errors of the server and of the call', async () => {
    const rejected = caller(Promise.reject(new Error('unknown command')));
    expect(() => sendSidebar(frontend(rejected.hass, storage(null)))).not.toThrow();
    const throwing = {
      callWS: () => {
        throw new Error('closed');
      },
    };
    expect(() => sendSidebar(frontend(throwing, storage(null)))).not.toThrow();
    await Promise.resolve();
  });

  it('waits for the frontend, a second at a time, and gives up quietly', () => {
    vi.useFakeTimers();
    try {
      const { sent, hass } = caller();
      const win = frontend(null, storage('["energy"]'));
      sendSidebar(win);
      vi.advanceTimersByTime(SIDEBAR_WAIT * 2);
      expect(sent).toEqual([]);
      win.document = frontend(hass).document;
      vi.advanceTimersByTime(SIDEBAR_WAIT);
      expect(sent).toEqual([{ type: 'lares/sidebar', known: ['energy'] }]);
      vi.advanceTimersByTime(SIDEBAR_WAIT * 20);
      expect(sent).toHaveLength(1);

      // Never there: SIDEBAR_TRIES looks, then no timer is left.
      let looks = 0;
      const never = {
        document: {
          querySelector: () => {
            looks += 1;
            return null;
          },
        },
      };
      sendSidebar(never);
      vi.advanceTimersByTime(SIDEBAR_WAIT * 60);
      expect(looks).toBe(SIDEBAR_TRIES);
      expect(SIDEBAR_TRIES).toBe(10);
      expect(SIDEBAR_WAIT).toBe(1000);
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('does nothing without a document', () => {
    vi.useFakeTimers();
    try {
      install({});
      expect(vi.getTimerCount()).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
