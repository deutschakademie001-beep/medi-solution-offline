export type AppTheme = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'medi_solution_theme_v1';

export function normalizeTheme(raw: unknown): AppTheme {
  return raw === 'dark' ? 'dark' : 'light';
}

export function getNextTheme(current: AppTheme): AppTheme {
  return current === 'dark' ? 'light' : 'dark';
}

export function readSavedTheme(): AppTheme {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return 'light';
    return normalizeTheme(window.localStorage.getItem(THEME_STORAGE_KEY));
  } catch {
    return 'light';
  }
}

export function saveThemePreference(theme: AppTheme): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(THEME_STORAGE_KEY, normalizeTheme(theme));
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export function applyThemeToDocument(theme: AppTheme): void {
  if (typeof document === 'undefined') return;
  const resolved = normalizeTheme(theme);
  const root = document.documentElement;
  if (root) {
    root.classList.toggle('dark', resolved === 'dark');
    if (root.style) {
      root.style.colorScheme = resolved;
    }
  }
  const themeMeta = document.querySelector('meta[name="theme-color"]');
  if (themeMeta) {
    themeMeta.setAttribute('content', resolved === 'dark' ? '#0f1318' : '#047857');
  }
}
