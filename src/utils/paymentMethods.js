// Métodos de pago estandarizados y respaldo local mientras el backend sincroniza metodo_pago

export const PAYMENT_METHODS = [
  {
    id: 'Pago Móvil',
    label: 'Pago Móvil (Bs - Tasa BCV)',
    shortLabel: 'Pago Móvil',
    color: 'bg-emerald-500',
    badge: 'bg-emerald-50 text-emerald-800 border-emerald-200',
  },
  {
    id: 'Efectivo Divisas',
    label: 'Efectivo Divisas ($ USD)',
    shortLabel: 'Efectivo USD',
    color: 'bg-blue-500',
    badge: 'bg-blue-50 text-blue-800 border-blue-200',
  },
  {
    id: 'Punto de Venta',
    label: 'Punto de Venta Débito (Bs)',
    shortLabel: 'Punto de Venta',
    color: 'bg-indigo-500',
    badge: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  },
  {
    id: 'Efectivo Bolívares',
    label: 'Efectivo Bolívares (Bs)',
    shortLabel: 'Efectivo Bs',
    color: 'bg-teal-500',
    badge: 'bg-teal-50 text-teal-800 border-teal-200',
  },
  {
    id: 'Binance / Zelle',
    label: 'Binance USDT / Cripto / Zelle',
    shortLabel: 'Binance / Zelle',
    color: 'bg-amber-500',
    badge: 'bg-amber-50 text-amber-800 border-amber-200',
  },
];

export const DEFAULT_PAYMENT_METHOD = PAYMENT_METHODS[0].id;

function getStorageKey(userKey = 'default') {
  return `optimus360_venta_metodos_${userKey}`;
}

export function getPaymentMethodMap(userKey = 'default') {
  try {
    const raw = localStorage.getItem(getStorageKey(userKey));
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
}

export function saveVentaPaymentMethod(ventaRef, method, userKey = 'default') {
  if (!method || !ventaRef) return;
  try {
    const map = getPaymentMethodMap(userKey);
    if (ventaRef.uuid) map[`u:${ventaRef.uuid}`] = method;
    if (ventaRef.id !== undefined && ventaRef.id !== null) map[`i:${ventaRef.id}`] = method;
    localStorage.setItem(getStorageKey(userKey), JSON.stringify(map));
  } catch {}
}

export function resolveVentaPaymentMethod(venta, map = {}) {
  const fromBackend = venta?.metodo_pago || venta?.MetodoPago || venta?.metodo || null;
  if (fromBackend && String(fromBackend).trim()) {
    return normalizePaymentMethodId(fromBackend);
  }
  if (venta?.uuid && map[`u:${venta.uuid}`]) {
    return normalizePaymentMethodId(map[`u:${venta.uuid}`]);
  }
  if (venta?.id !== undefined && venta?.id !== null && map[`i:${venta.id}`]) {
    return normalizePaymentMethodId(map[`i:${venta.id}`]);
  }
  return null;
}

export function normalizePaymentMethodId(raw) {
  if (!raw) return null;
  const val = String(raw).trim();
  const lower = val.toLowerCase();
  const exact = PAYMENT_METHODS.find(
    (m) => m.id.toLowerCase() === lower || m.label.toLowerCase() === lower || m.shortLabel.toLowerCase() === lower
  );
  if (exact) return exact.id;
  if (lower.includes('móvil') || lower.includes('movil')) return 'Pago Móvil';
  if (lower.includes('divisa') || lower.includes('usd') || lower.includes('dólar') || lower.includes('dolar')) return 'Efectivo Divisas';
  if (lower.includes('punto') || lower.includes('débito') || lower.includes('debito') || lower.includes('tarjeta')) return 'Punto de Venta';
  if (lower.includes('efectivo') && (lower.includes('bs') || lower.includes('bolívar') || lower.includes('bolivar'))) return 'Efectivo Bolívares';
  if (lower.includes('binance') || lower.includes('usdt') || lower.includes('cripto') || lower.includes('zelle')) return 'Binance / Zelle';
  return val;
}

export function getPaymentMethodMeta(methodId) {
  const normalized = normalizePaymentMethodId(methodId);
  return PAYMENT_METHODS.find((m) => m.id === normalized) || null;
}
