// Motor de Suscripción para Optimus360
// Calcula vigencia por fecha y tipo de suscripción, usando hora del servidor cuando está disponible
// para evitar evasión por manipulación del reloj local.

let serverClockOffsetMs = 0;

/**
 * Sincroniza el desfase del reloj local respecto a la hora real del servidor
 * (obtenida del header HTTP Date o del campo server_time de la API).
 */
export function syncServerClock(serverTimeInput) {
  if (!serverTimeInput) return;
  const serverMs =
    typeof serverTimeInput === 'number'
      ? serverTimeInput
      : Date.parse(String(serverTimeInput));
  if (!Number.isNaN(serverMs) && serverMs > 0) {
    serverClockOffsetMs = serverMs - Date.now();
  }
}

/**
 * Devuelve la marca de tiempo actual ajustada al reloj del servidor.
 */
export function getTrustedNowMs() {
  return Date.now() + serverClockOffsetMs;
}

export const SUBSCRIPTION_PLANS = [
  {
    id: 'mensual',
    name: 'Plan Mensual',
    durationDays: 30,
    badge: 'Flexible',
    description: 'Renovación por 30 días con acceso completo al POS, inventario y reportes.',
  },
  {
    id: 'trimestral',
    name: 'Plan Trimestral',
    durationDays: 90,
    badge: 'Popular',
    description: '90 días de acceso continuo con sincronización multi-dispositivo.',
  },
  {
    id: 'anual',
    name: 'Plan Anual',
    durationDays: 365,
    badge: 'Mejor valor',
    description: '12 meses completos sin interrupciones y prioridad en soporte.',
  },
];

export const PAYMENT_PROVIDERS = [
  {
    id: 'paypal',
    name: 'Tarjeta de Crédito o Débito (PayPal)',
    shortName: 'PayPal / Tarjeta',
    description: 'Paga con Visa, Mastercard, Amex o tu saldo PayPal en la pasarela oficial cifrada.',
    cardsLabel: 'Visa • Mastercard • Amex • PayPal',
    badge: 'Tarjeta / PCI-DSS',
    redirectDomain: 'paypal.com',
  },
  {
    id: 'binance',
    name: 'Binance Pay',
    shortName: 'Binance Pay',
    description: 'Paga al instante en USDT o criptomonedas desde la pasarela oficial de Binance.',
    cardsLabel: 'USDT • USDC • Binance Pay',
    badge: 'Confirmación rápida',
    redirectDomain: 'pay.binance.com',
  },
];

const PLAN_DURATION_DAYS = {
  prueba: 7,
  trial: 7,
  demo: 7,
  gratis: 7,
  free: 7,
  semanal: 7,
  weekly: 7,
  quincenal: 15,
  mensual: 30,
  monthly: 30,
  mes: 30,
  basico: 30,
  basic: 30,
  estandar: 30,
  standard: 30,
  pro: 30,
  premium: 30,
  trimestral: 90,
  quarterly: 90,
  semestral: 180,
  anual: 365,
  annual: 365,
  yearly: 365,
};

const LIFETIME_PLANS = new Set([
  'ilimitado',
  'ilimitada',
  'vitalicio',
  'vitalicia',
  'lifetime',
  'permanente',
  'forever',
]);

const EXPIRED_STATUS_VALUES = new Set([
  'vencida',
  'vencido',
  'expirada',
  'expirado',
  'expired',
  'suspendida',
  'suspendido',
  'suspended',
  'inactiva',
  'inactivo',
  'inactive',
  'past_due',
  'unpaid',
  'canceled',
  'cancelled',
  'cancelada',
]);

function parseFlexibleDate(value) {
  if (!value) return null;
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value;
  }
  if (typeof value === 'number') {
    const ms = value < 1e12 ? value * 1000 : value;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  const raw = String(value).trim();
  if (!raw) return null;

  // Formato solo fecha YYYY-MM-DD: considerar fin del día local para no cortar antes de tiempo
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) {
    const [y, m, day] = raw.split('-').map(Number);
    const d = new Date(y, m - 1, day, 23, 59, 59, 999);
    return Number.isNaN(d.getTime()) ? null : d;
  }

  // Formato MySQL "YYYY-MM-DD HH:mm:ss"
  const normalized = raw.includes(' ') && !raw.includes('T') ? raw.replace(' ', 'T') : raw;
  const parsed = new Date(normalized);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function getPlanDurationDays(planType, explicitDays) {
  const numDays = Number(explicitDays);
  if (Number.isFinite(numDays) && numDays > 0) return numDays;
  if (!planType) return null;
  const normalized = String(planType)
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
  if (LIFETIME_PLANS.has(normalized)) return Infinity;
  for (const [key, days] of Object.entries(PLAN_DURATION_DAYS)) {
    if (normalized === key || normalized.includes(key)) {
      return days;
    }
  }
  return null;
}

export function formatSubscriptionDate(date) {
  if (!date) return 'No registrada';
  const d = date instanceof Date ? date : parseFlexibleDate(date);
  if (!d) return 'No registrada';
  try {
    return d.toLocaleDateString('es-VE', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
    });
  } catch {
    return d.toISOString().split('T')[0];
  }
}

/**
 * Evalúa el estado de suscripción del usuario de forma segura y resiliente.
 * Soporta fecha explícita de vencimiento, cálculo por fecha + tipo de suscripción,
 * y banderas explícitas del backend.
 */
export function evaluateSubscription(user, forcedExpired = false) {
  const subObj = user?.suscripcion || user?.subscription || {};

  const planTypeRaw =
    subObj.tipo ||
    subObj.plan ||
    user?.tipo_suscripcion ||
    user?.suscripcion_tipo ||
    user?.plan_suscripcion ||
    user?.plan ||
    user?.subscription_plan ||
    user?.licencia_tipo ||
    null;

  const planLabel = planTypeRaw
    ? String(planTypeRaw).charAt(0).toUpperCase() + String(planTypeRaw).slice(1)
    : 'Estándar';

  const statusRaw = String(
    subObj.estado ||
      subObj.status ||
      user?.suscripcion_estado ||
      user?.estado_suscripcion ||
      user?.subscription_status ||
      user?.licencia_estado ||
      ''
  )
    .toLowerCase()
    .trim();

  const explicitActiveFlag =
    subObj.activa ??
    subObj.active ??
    user?.suscripcion_activa ??
    user?.subscription_active ??
    null;

  // Si el backend bloqueó explícitamente (ej. HTTP 402/403)
  if (forcedExpired) {
    const expiresDate = parseFlexibleDate(
      subObj.fecha_vencimiento ||
        subObj.expires_at ||
        user?.fecha_vencimiento ||
        user?.suscripcion_vencimiento ||
        user?.subscription_expires_at ||
        user?.vencimiento
    );
    return {
      status: 'expired',
      isExpired: true,
      isExpiringSoon: false,
      isLifetime: false,
      planType: planLabel,
      expiresAt: expiresDate,
      daysRemaining: 0,
      source: 'server_enforcement',
    };
  }

  // Verificar si es plan vitalicio/ilimitado
  const durationFromPlan = getPlanDurationDays(
    planTypeRaw,
    subObj.dias || user?.dias_suscripcion || user?.subscription_days
  );
  if (durationFromPlan === Infinity) {
    return {
      status: 'active',
      isExpired: false,
      isExpiringSoon: false,
      isLifetime: true,
      planType: planLabel,
      expiresAt: null,
      daysRemaining: Infinity,
      source: 'lifetime_plan',
    };
  }

  // Buscar fecha de vencimiento directa
  let expiresAt = parseFlexibleDate(
    subObj.fecha_vencimiento ||
      subObj.vencimiento ||
      subObj.fecha_fin ||
      subObj.expires_at ||
      user?.fecha_vencimiento ||
      user?.suscripcion_vencimiento ||
      user?.vencimiento_suscripcion ||
      user?.fecha_fin_suscripcion ||
      user?.subscription_expires_at ||
      user?.expires_at ||
      user?.plan_vencimiento ||
      user?.licencia_vencimiento ||
      user?.vencimiento
  );

  let source = expiresAt ? 'explicit_expiration_date' : 'none';

  // Si no viene fecha de vencimiento directa, calcular con fecha de inicio/pago + tipo de suscripción
  if (!expiresAt && durationFromPlan) {
    const startDate = parseFlexibleDate(
      subObj.fecha_inicio ||
        subObj.fecha_pago ||
        subObj.started_at ||
        user?.fecha_inicio_suscripcion ||
        user?.fecha_suscripcion ||
        user?.fecha_ultimo_pago ||
        user?.suscripcion_inicio ||
        user?.subscription_started_at ||
        user?.fecha_creacion ||
        user?.created_at
    );

    if (startDate) {
      expiresAt = new Date(startDate.getTime() + durationFromPlan * 24 * 60 * 60 * 1000);
      source = 'calculated_from_plan';
    }
  }

  // Estado explícito vencido/inactivo desde el backend
  if (explicitActiveFlag === false || EXPIRED_STATUS_VALUES.has(statusRaw)) {
    return {
      status: 'expired',
      isExpired: true,
      isExpiringSoon: false,
      isLifetime: false,
      planType: planLabel,
      expiresAt,
      daysRemaining: 0,
      source: 'backend_status_flag',
    };
  }

  if (!expiresAt) {
    // El backend aún no retorna campos de suscripción para este usuario:
    // no bloquear cuentas existentes por falta de datos.
    return {
      status: 'unknown',
      isExpired: false,
      isExpiringSoon: false,
      isLifetime: false,
      planType: planLabel,
      expiresAt: null,
      daysRemaining: null,
      source: 'unconfigured',
    };
  }

  const nowMs = getTrustedNowMs();
  const diffMs = expiresAt.getTime() - nowMs;
  const daysRemaining = Math.ceil(diffMs / (24 * 60 * 60 * 1000));

  if (diffMs <= 0) {
    return {
      status: 'expired',
      isExpired: true,
      isExpiringSoon: false,
      isLifetime: false,
      planType: planLabel,
      expiresAt,
      daysRemaining: 0,
      source,
    };
  }

  const isExpiringSoon = daysRemaining <= 5;
  return {
    status: isExpiringSoon ? 'expiring_soon' : 'active',
    isExpired: false,
    isExpiringSoon,
    isLifetime: false,
    planType: planLabel,
    expiresAt,
    daysRemaining,
    source,
  };
}
