// The page in Node: pure helpers, texts, styles and version sync. No browser.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TAB,
  PAGE_PREFIX,
  PAGE_TAG,
  PAGE_VERSION,
  TABS,
  languageOf,
  nextTab,
  pathForTab,
  tabFromPath,
} from '../custom_components/lares/frontend/lares-page.js';
import { STYLE } from '../custom_components/lares/frontend/style.js';
import { TEXTS, textsFor } from '../custom_components/lares/frontend/texts.js';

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
  it('has the four tabs, Today first', () => {
    expect(TABS).toEqual(['today', 'activity', 'rules', 'setup']);
    expect(DEFAULT_TAB).toBe('today');
  });

  it('reads the tab from the address', () => {
    expect(tabFromPath('/today')).toBe('today');
    expect(tabFromPath('/activity')).toBe('activity');
    expect(tabFromPath('/rules/')).toBe('rules');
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
    expect(pathForTab(undefined, 'rules')).toBe('/lares/rules');
  });
});

describe('keyboard', () => {
  it('moves with the arrow keys and wraps around', () => {
    expect(nextTab('today', 'ArrowRight')).toBe('activity');
    expect(nextTab('setup', 'ArrowRight')).toBe('today');
    expect(nextTab('today', 'ArrowLeft')).toBe('setup');
    expect(nextTab('rules', 'ArrowLeft')).toBe('activity');
  });

  it('jumps with Home and End', () => {
    expect(nextTab('rules', 'Home')).toBe('today');
    expect(nextTab('activity', 'End')).toBe('setup');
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
});

describe('style', () => {
  it('takes every colour from the theme, for light and dark', () => {
    expect(STYLE).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(STYLE).not.toMatch(/\b(rgb|rgba|hsl|hsla)\(/i);
  });

  it('is never wider than a phone of 360 px', () => {
    const widths = [...STYLE.matchAll(/(?:^|[\s;{])(min-width|width)\s*:\s*(\d+)px/g)];
    for (const [, property, px] of widths) {
      expect(Number(px), property).toBeLessThanOrEqual(360);
    }
    // The tabs share the width instead of pushing it.
    expect(STYLE).toMatch(/\[role='tab'\]\s*{[^}]*min-width:\s*0/);
    expect(STYLE).toMatch(/overflow-x:\s*hidden/);
  });
});
