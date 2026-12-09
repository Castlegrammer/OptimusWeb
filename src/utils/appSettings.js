// Configuración de la aplicación: Tema (Claro / Oscuro) e Impuestos (IVA e IGTF)

export const SETTINGS_UPDATED_EVENT = 'optimus:settings_updated';

export const DEFAULT_APP_SETTINGS = {
  theme: 'light', // 'light' | 'dark'
  ivaEnabled: true,
  ivaRate: 16,
  igtfEnabled: true,
  igtfRate: 3,
  igtfApplyOnDivisasOnly: true,
};

const GLOBAL_THEME_KEY = 'optimus360_theme';
const SETTINGS_VERSION = 2;

function getSettingsKey(userKey = 'default') {
  return `optimus360_app_settings_${userKey}`;
}

export function getUserSettingsKey(user) {
  return user?.id || user?.uuid || user?.email || 'default';
}

export function getAppSettings(userKey = 'default') {
  try {
    const raw = localStorage.getItem(getSettingsKey(userKey));
    const parsed = raw ? JSON.parse(raw) : null;
    const fallbackTheme = localStorage.getItem(GLOBAL_THEME_KEY) || DEFAULT_APP_SETTINGS.theme;
    if (!parsed || Number(parsed.version || 1) < SETTINGS_VERSION) {
      return {
        ...DEFAULT_APP_SETTINGS,
        theme: parsed?.theme === 'dark' || parsed?.theme === 'light' ? parsed.theme : fallbackTheme,
      };
    }
    return {
      ...DEFAULT_APP_SETTINGS,
      theme: parsed.theme === 'dark' || parsed.theme === 'light' ? parsed.theme : fallbackTheme,
      ivaEnabled: parsed.ivaEnabled !== undefined ? Boolean(parsed.ivaEnabled) : DEFAULT_APP_SETTINGS.ivaEnabled,
      ivaRate: normalizeRate(parsed.ivaRate, DEFAULT_APP_SETTINGS.ivaRate),
      igtfEnabled: parsed.igtfEnabled !== undefined ? Boolean(parsed.igtfEnabled) : DEFAULT_APP_SETTINGS.igtfEnabled,
      igtfRate: normalizeRate(parsed.igtfRate, DEFAULT_APP_SETTINGS.igtfRate),
      igtfApplyOnDivisasOnly:
        parsed.igtfApplyOnDivisasOnly !== undefined ? Boolean(parsed.igtfApplyOnDivisasOnly) : true,
    };
  } catch {
    return { ...DEFAULT_APP_SETTINGS };
  }
}

export function saveAppSettings(nextSettings, userKey = 'default') {
  const merged = {
    ...getAppSettings(userKey),
    ...nextSettings,
    version: SETTINGS_VERSION,
  };
  merged.theme = merged.theme === 'dark' ? 'dark' : 'light';
  merged.ivaRate = normalizeRate(merged.ivaRate, DEFAULT_APP_SETTINGS.ivaRate);
  merged.igtfRate = normalizeRate(merged.igtfRate, DEFAULT_APP_SETTINGS.igtfRate);
  merged.ivaEnabled = Boolean(merged.ivaEnabled);
  merged.igtfEnabled = Boolean(merged.igtfEnabled);
  merged.igtfApplyOnDivisasOnly = Boolean(merged.igtfApplyOnDivisasOnly);

  try {
    localStorage.setItem(getSettingsKey(userKey), JSON.stringify(merged));
    localStorage.setItem(GLOBAL_THEME_KEY, merged.theme);
  } catch {}

  applyTheme(merged.theme);

  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(SETTINGS_UPDATED_EVENT, { detail: merged }));
  }

  return merged;
}

export function applyTheme(theme = 'light') {
  if (typeof document === 'undefined') return;
  const isDark = theme === 'dark';
  const root = document.documentElement;
  root.classList.toggle('dark', isDark);
  root.setAttribute('data-theme', isDark ? 'dark' : 'light');
  root.style.colorScheme = isDark ? 'dark' : 'light';
}

export function initSavedTheme(user = null) {
  const userKey = getUserSettingsKey(user);
  const settings = getAppSettings(userKey);
  applyTheme(settings.theme);
  return settings;
}

export function normalizeRate(val, fallback = 0) {
  if (val === undefined || val === null || val === '') return fallback;
  const num = Number(val);
  if (Number.isNaN(num)) return fallback;
  return Math.min(100, Math.max(0, Number(num.toFixed(2))));
}

export function isForeignCurrencyPayment(paymentMethod = '') {
  const lower = String(paymentMethod || '').toLowerCase();
  return (
    lower.includes('divisa') ||
    lower.includes('usd') ||
    lower.includes('dólar') ||
    lower.includes('dolar') ||
    lower.includes('binance') ||
    lower.includes('zelle') ||
    lower.includes('usdt') ||
    lower.includes('cripto')
  );
}

export function isProductIvaExempt(prod) {
  if (!prod) return false;
  return prod.exento_iva === true || Number(prod.exento_iva) === 1 || prod.exentoIva === true;
}

/**
 * Calcula subtotal, IVA, IGTF y total final según la configuración activa del negocio.
 * - IVA se calcula únicamente sobre el subtotal gravado (excluye productos marcados exento_iva).
 * - IGTF se calcula sobre (subtotal + IVA) cuando aplica al método de pago seleccionado.
 */
export function calculateSaleTaxes(subtotalRaw, paymentMethod = '', settings = DEFAULT_APP_SETTINGS, options = {}) {
  const subtotal = Math.max(0, Number(subtotalRaw) || 0);
  const exemptSubtotal = Math.min(subtotal, Math.max(0, Number(options?.exemptSubtotal) || 0));
  const taxableSubtotal =
    options?.taxableSubtotal !== undefined
      ? Math.min(subtotal, Math.max(0, Number(options.taxableSubtotal) || 0))
      : Number(Math.max(0, subtotal - exemptSubtotal).toFixed(2));

  const ivaRate = settings?.ivaEnabled ? normalizeRate(settings.ivaRate, 0) : 0;
  const ivaAmount = Number(((taxableSubtotal * ivaRate) / 100).toFixed(2));

  const baseConIva = subtotal + ivaAmount;
  const igtfApplies =
    Boolean(settings?.igtfEnabled) &&
    normalizeRate(settings?.igtfRate, 0) > 0 &&
    (!settings?.igtfApplyOnDivisasOnly || isForeignCurrencyPayment(paymentMethod));

  const igtfRate = igtfApplies ? normalizeRate(settings.igtfRate, 0) : 0;
  const igtfAmount = igtfApplies ? Number(((baseConIva * igtfRate) / 100).toFixed(2)) : 0;

  const total = Number((subtotal + ivaAmount + igtfAmount).toFixed(2));

  return {
    subtotal,
    taxableSubtotal,
    exemptSubtotal,
    ivaRate,
    ivaAmount,
    igtfRate,
    igtfAmount,
    igtfApplies,
    total,
  };
}
