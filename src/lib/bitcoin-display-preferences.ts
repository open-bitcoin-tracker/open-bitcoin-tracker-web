import type { ChartScale } from './bitcoin-chart';
import { isCurrency, type Currency } from './bitcoin-currency';

const key = 'bitcoin-tracker-display';
const currencyChange = 'bitcoin-currency-change';
let unsavedCurrency: Currency | undefined;
// showHighLow labels the visible range's extremes on the price chart; it is on unless turned off.
// It replaced an opt-in `highLow`, which every currency or scale change saved as false, so a saved
// `highLow` is ignored and everyone starts with the labels on.
// chartScale likewise replaced `scale` when the default moved from logarithmic to linear: every save
// wrote `scale`, so a chosen scale cannot be told from a default one, and a saved `scale` is ignored.
export interface DisplayPreferences { chartScale: ChartScale; currency: Currency; showHighLow?: boolean }

export function readDisplayPreferences(): Required<DisplayPreferences> {
  const preferences: Required<DisplayPreferences> = { chartScale: 'linear', currency: 'USD', showHighLow: true };
  try {
    const saved = JSON.parse(window.localStorage.getItem(key) ?? 'null');
    if (saved?.chartScale === 'linear' || saved?.chartScale === 'logarithmic') preferences.chartScale = saved.chartScale;
    if (isCurrency(saved?.currency)) preferences.currency = saved.currency;
    if (typeof saved?.showHighLow === 'boolean') preferences.showHighLow = saved.showHighLow;
  } catch { /* Keep the default display usable without storage. */ }
  if (unsavedCurrency) preferences.currency = unsavedCurrency;
  return preferences;
}

export function saveDisplayPreferences(preferences: DisplayPreferences) {
  unsavedCurrency = preferences.currency;
  try {
    window.localStorage.setItem(key, JSON.stringify(preferences));
    unsavedCurrency = undefined;
  }
  catch { /* Keep settings usable when storage is blocked or full. */ }
  window.dispatchEvent(new Event(currencyChange));
}

/**
 * Tie a page's currency select to the shared setting: a choice in the select is saved, and a change made
 * elsewhere moves the select. onChange runs for both, and never for the currency already shown.
 */
export function bindCurrencySelect(select: HTMLSelectElement, onChange: (currency: Currency) => void, initial: Currency = readDisplayPreferences().currency) {
  let current = initial;
  select.value = current;
  select.disabled = false;
  const apply = (next: Currency) => {
    current = next;
    select.value = next;
    onChange(next);
  };
  const onSelect = () => {
    if (!isCurrency(select.value) || select.value === current) return;
    apply(select.value);
    saveDisplayPreferences({ ...readDisplayPreferences(), currency: current });
  };
  select.addEventListener('change', onSelect);
  const stop = subscribeCurrencyPreference((next) => {
    if (next === current) return;
    apply(next);
    // The picker and any other listeners follow the select.
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  return () => {
    stop();
    select.removeEventListener('change', onSelect);
  };
}

/** Keep all price displays in sync, including other tabs and restored pages. */
export function subscribeCurrencyPreference(onChange: (currency: Currency) => void) {
  let currency = readDisplayPreferences().currency;
  const sync = () => {
    const next = readDisplayPreferences().currency;
    if (next === currency) return;
    currency = next;
    onChange(next);
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key !== key && event.key !== null) return;
    if (event.storageArea && event.storageArea !== window.localStorage) return;
    unsavedCurrency = undefined;
    sync();
  };
  const onVisibility = () => { if (!document.hidden) sync(); };
  window.addEventListener(currencyChange, sync);
  window.addEventListener('storage', onStorage);
  window.addEventListener('pageshow', sync);
  document.addEventListener('visibilitychange', onVisibility);
  return () => {
    window.removeEventListener(currencyChange, sync);
    window.removeEventListener('storage', onStorage);
    window.removeEventListener('pageshow', sync);
    document.removeEventListener('visibilitychange', onVisibility);
  };
}
