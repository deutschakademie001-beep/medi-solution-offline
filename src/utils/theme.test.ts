import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyThemeToDocument,
  getNextTheme,
  normalizeTheme,
  readSavedTheme,
  saveThemePreference,
  THEME_STORAGE_KEY,
} from './theme';

test('normalizeTheme and getNextTheme toggle strictly between light and dark', () => {
  assert.equal(normalizeTheme('dark'), 'dark');
  assert.equal(normalizeTheme('light'), 'light');
  assert.equal(normalizeTheme('invalid'), 'light');
  assert.equal(normalizeTheme(undefined), 'light');
  assert.equal(getNextTheme('light'), 'dark');
  assert.equal(getNextTheme('dark'), 'light');
});

test('readSavedTheme and saveThemePreference persist theme via localStorage', () => {
  const store = new Map<string, string>();
  const prevWindow = (globalThis as { window?: unknown }).window;
  (globalThis as { window?: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => {
        store.set(k, v);
      },
    },
  };

  try {
    assert.equal(readSavedTheme(), 'light');
    saveThemePreference('dark');
    assert.equal(store.get(THEME_STORAGE_KEY), 'dark');
    assert.equal(readSavedTheme(), 'dark');
    saveThemePreference('light');
    assert.equal(readSavedTheme(), 'light');
  } finally {
    if (prevWindow === undefined) {
      delete (globalThis as { window?: unknown }).window;
    } else {
      (globalThis as { window?: unknown }).window = prevWindow;
    }
  }
});

test('applyThemeToDocument toggles dark class, colorScheme, and theme-color meta', () => {
  const classes = new Set<string>();
  const styleObj: { colorScheme?: string } = {};
  let metaContent = '#047857';
  const prevDoc = (globalThis as { document?: unknown }).document;
  (globalThis as { document?: unknown }).document = {
    documentElement: {
      classList: {
        toggle: (cls: string, force?: boolean) => {
          if (force) classes.add(cls);
          else classes.delete(cls);
          return classes.has(cls);
        },
      },
      style: styleObj,
    },
    querySelector: () => ({
      setAttribute: (_attr: string, val: string) => {
        metaContent = val;
      },
    }),
  };

  try {
    applyThemeToDocument('dark');
    assert.equal(classes.has('dark'), true);
    assert.equal(styleObj.colorScheme, 'dark');
    assert.equal(metaContent, '#0f1318');

    applyThemeToDocument('light');
    assert.equal(classes.has('dark'), false);
    assert.equal(styleObj.colorScheme, 'light');
    assert.equal(metaContent, '#047857');
  } finally {
    if (prevDoc === undefined) {
      delete (globalThis as { document?: unknown }).document;
    } else {
      (globalThis as { document?: unknown }).document = prevDoc;
    }
  }
});
