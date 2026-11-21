"use client";

import { useSyncExternalStore } from "react";
import { parseTheme, THEME_KEY, THEMES, type Theme } from "@/lib/theme";

let preference: Theme = "dark";
let listening = false;
const subscribers = new Set<() => void>();
function apply() {
  document.documentElement.dataset.theme = preference === "system"
    ? (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") : preference;
}
function notify() { apply(); subscribers.forEach(callback => callback()); }
function subscribe(callback: () => void) {
  subscribers.add(callback);
  if (!listening) {
    listening = true;
    try { preference = parseTheme(localStorage.getItem(THEME_KEY)); } catch { /* Keep in-memory preference when storage is blocked. */ }
    const media = matchMedia("(prefers-color-scheme: dark)");
    const systemChanged = () => { if (preference === "system") notify(); };
    const stored = (event: StorageEvent) => {
      if (event.key === THEME_KEY || event.key === null) { preference = parseTheme(event.newValue); notify(); }
    };
    media.addEventListener("change", systemChanged);
    window.addEventListener("storage", stored);
    apply();
    // A single subscription is shared across controls and client navigation.
    cleanup = () => { media.removeEventListener("change", systemChanged); window.removeEventListener("storage", stored); listening = false; };
  }
  return () => { subscribers.delete(callback); if (!subscribers.size) cleanup(); };
}
let cleanup = () => {};
function selectTheme(theme: Theme) {
  preference = theme;
  try { localStorage.setItem(THEME_KEY, theme); } catch { /* Switching still works for this visit. */ }
  notify();
}
const labels = { dark: "Dark", light: "Light", system: "System" };
const descriptions = { dark: "Quiet contrast, familiar focus.", light: "A clear, brighter workspace.", system: "Follow your device’s appearance." };
export function AppearanceSetting() {
  const theme = useSyncExternalStore(subscribe, () => preference, () => "dark" as Theme);
  return <section id="appearance" className="dashboard-card appearance-card">
    <span className="section-overline">MAKE IT YOURS</span><h2>Appearance</h2>
    <p className="muted-copy" id="appearance-help">Choose how ProjectFlow looks on this browser. System follows your device automatically.</p>
    <fieldset className="appearance-options" aria-describedby="appearance-help">
      <legend className="sr-only">Color theme</legend>
      {THEMES.map(value => <label className="appearance-option" key={value}>
        <input type="radio" name="appearance" value={value} checked={theme === value} onChange={() => selectTheme(value)} />
        <span className={`appearance-preview preview-${value}`} aria-hidden="true"><i /><span><b /><b /><b /></span></span>
        <strong>{labels[value]}</strong><span className="appearance-description">{descriptions[value]}</span>
      </label>)}
    </fieldset>
    <p className="input-hint" role="status">{labels[theme]} appearance selected.</p>
  </section>;
}

export function ThemeSync() {
  useSyncExternalStore(subscribe, () => preference, () => "dark" as Theme);
  return null;
}
