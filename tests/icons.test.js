// The icon set of the sidebar entry, in Node with stand-ins for the frontend.
import { readFileSync } from 'node:fs';
import { describe, expect, it, vi } from 'vitest';
import { ICONS, ICON_SET, getIcon, install, redrawEntry } from '../custom_components/lares/frontend/lares-icons.js';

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
    const source = read('custom_components/lares/frontend/lares-icons.js');
    expect(source).not.toMatch(/setTimeout|setInterval|requestAnimationFrame|Observer/);
    const spy = vi.spyOn(globalThis, 'setTimeout');
    redrawEntry(sidebarIcon(haIcon().icon));
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});
