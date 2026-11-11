export const THEME_KEY = "projectflow.appearance";
export const THEMES = ["dark", "light", "system"] as const;
export type Theme = typeof THEMES[number];
export function parseTheme(value: unknown): Theme {
  return THEMES.includes(value as Theme) ? value as Theme : "dark";
}
// Runs synchronously in <head>, before body content can paint. Only the root
// attribute changes before hydration; React renders identical control markup.
export const themeScript = `(() => {
  let preference = 'dark';
  try { const saved = localStorage.getItem('${THEME_KEY}'); if (['dark', 'light', 'system'].includes(saved)) preference = saved; } catch {}
  const dark = preference === 'dark' || (preference === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
})();`;
