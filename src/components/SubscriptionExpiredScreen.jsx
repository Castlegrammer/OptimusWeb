import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpRight,
  CalendarX2,
  Check,
  CheckCircle2,
  Fingerprint,
  Info,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Wifi,
} from 'lucide-react';
import api from '../services/api';
import {
  PAYMENT_PROVIDERS,
  SUBSCRIPTION_PLANS,
  formatSubscriptionDate,
} from '../utils/subscription';
import {
  isElementObstructed,
  isRunningInFrame,
  safeRedirectToCheckout,
  startOverlayGuard,
} from '../utils/securityGuard';

function PayPalMark({ className = 'w-5 h-5' }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M7.5 19.5H5.2a.7.7 0 0 1-.69-.82l2.14-13.5A1.2 1.2 0 0 1 7.83 4.2h5.72c2.85 0 4.65 1.38 4.25 4.18-.42 2.95-2.55 4.42-5.48 4.42H9.9l-.95 5.88a.7.7 0 0 1-.69.82H7.5Z"
        fill="#38BDF8"
      />
      <path
        d="M10.35 20.5H8.4a.6.6 0 0 1-.59-.7l1.62-10.2a1 1 0 0 1 .99-.84h4.45c2.25 0 3.72 1.06 3.4 3.3-.34 2.38-2.02 3.55-4.36 3.55h-1.85l-.76 4.2a.6.6 0 0 1-.6.69h-.35Z"
        fill="#60A5FA"
        fillOpacity="0.85"
      />
    </svg>
  );
}

function BinanceMark({ className = 'w-5 h-5' }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M12 3.2 15.65 6.85 13.7 8.8 12 7.1 10.3 8.8 8.35 6.85 12 3.2Z"
        fill="#FBBF24"
      />
      <path
        d="M12 20.8 8.35 17.15 10.3 15.2 12 16.9 13.7 15.2 15.65 17.15 12 20.8Z"
        fill="#FBBF24"
      />
      <path
        d="M5.15 10.05 7.1 12 5.15 13.95 3.2 12 5.15 10.05Z"
        fill="#F59E0B"
      />
      <path
        d="M18.85 10.05 20.8 12 18.85 13.95 16.9 12 18.85 10.05Z"
        fill="#F59E0B"
      />
      <path d="M12 9.75 14.25 12 12 14.25 9.75 12 12 9.75Z" fill="#FDE68A" />
    </svg>
  );
}

function EmvChipSvg() {
  return (
    <svg viewBox="0 0 42 32" fill="none" className="w-10 h-7" aria-hidden="true">
      <rect
        x="1"
        y="1"
        width="40"
        height="30"
        rx="6"
        fill="url(#chipGold)"
        stroke="#FDE68A"
        strokeOpacity="0.65"
        strokeWidth="1.2"
      />
      <path
        d="M14 1v30M28 1v30M1 11h13M28 11h13M1 21h13M28 21h13M14 16h14"
        stroke="#78350F"
        strokeOpacity="0.45"
        strokeWidth="1.1"
      />
      <defs>
        <linearGradient id="chipGold" x1="0" y1="0" x2="42" y2="32" gradientUnits="userSpaceOnUse">
          <stop stopColor="#FDE68A" />
          <stop offset="0.5" stopColor="#F59E0B" />
          <stop offset="1" stopColor="#B45309" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export default function SubscriptionExpiredScreen({
  user,
  subscription,
  onLogout,
  onRefreshSubscription,
  onReturnToDashboard = null,
  paymentReturnNotice = null,
}) {
  const [selectedPlan, setSelectedPlan] = useState('mensual');
  const [selectedProvider, setSelectedProvider] = useState('paypal');
  const [processing, setProcessing] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [feedback, setFeedback] = useState(paymentReturnNotice);
  const [securityThreat, setSecurityThreat] = useState(null);
  const [blockedAttempts, setBlockedAttempts] = useState(0);

  const payButtonRef = useRef(null);
  const isHardLocked = subscription?.isExpired !== false;
  const isBinance = selectedProvider === 'binance';

  const displayName =
    user?.nombre || user?.Nombre || user?.name || user?.email?.split('@')[0] || 'Comercio';
  const displayEmail = user?.email || user?.Email || '';
  const initials = displayName
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((p) => p[0])
    .join('')
    .toUpperCase() || 'OP';

  // Escudo Anti-Overlay y Anti-Clickjacking activo en tiempo real
  useEffect(() => {
    if (isRunningInFrame()) {
      setSecurityThreat({
        type: 'FRAME_EMBEDDING',
        message:
          'Se detectó que Optimus360 está embebido en un marco externo. Por seguridad, los pagos fueron bloqueados.',
      });
    }

    const stopGuard = startOverlayGuard({
      rootSelector: '#root',
      onThreatDetected: (threat) => {
        setBlockedAttempts((prev) => prev + 1);
        if (threat.type === 'FRAME_EMBEDDING') {
          setSecurityThreat(threat);
        } else {
          setFeedback({
            type: 'warning',
            title: 'Interferencia externa neutralizada',
            text: threat.message,
          });
        }
      },
    });

    return () => stopGuard();
  }, []);

  const handleProceedToCheckout = async () => {
    setFeedback(null);

    if (securityThreat || isRunningInFrame()) {
      setSecurityThreat({
        type: 'FRAME_EMBEDDING',
        message:
          'Entorno no confiable detectado. Abre Optimus360 directamente en una pestaña nueva del navegador.',
      });
      return;
    }

    const obstruction = isElementObstructed(payButtonRef.current);
    if (obstruction.obstructed) {
      setSecurityThreat({
        type: 'BUTTON_OBSTRUCTED',
        message: `${obstruction.reason} Desactiva extensiones sospechosas y recarga la página antes de pagar.`,
      });
      return;
    }

    setProcessing(true);
    try {
      const session = await api.subscription.createCheckoutSession({
        provider: selectedProvider,
        planId: selectedPlan,
      });

      if (!session?.configured) {
        const providerMeta = PAYMENT_PROVIDERS.find((p) => p.id === selectedProvider);
        setFeedback({
          type: 'info',
          title: `Pasarela ${providerMeta?.shortName || selectedProvider} lista para activar`,
          text:
            session?.reason ||
            'El flujo blindado de pago está listo. En cuanto conectes el enlace oficial en el backend, redirigirá automáticamente a la pasarela cifrada.',
        });
        return;
      }

      safeRedirectToCheckout(session.checkoutUrl, selectedProvider);
    } catch (err) {
      setFeedback({
        type: 'error',
        title: 'No se pudo iniciar el pago',
        text: err.message || 'Ocurrió un inconveniente al conectar con la pasarela segura.',
      });
    } finally {
      setProcessing(false);
    }
  };

  const handleVerifyStatus = async () => {
    setVerifying(true);
    setFeedback(null);
    try {
      const refreshed = await onRefreshSubscription?.();
      if (refreshed && !refreshed.isExpired) {
        setFeedback({
          type: 'success',
          title: 'Suscripción verificada',
          text: 'Tu cuenta ha sido reactivada. Entrando al panel...',
        });
      } else {
        setFeedback({
          type: 'info',
          title: 'Suscripción aún pendiente',
          text: 'Todavía no se refleja la renovación en tu cuenta. Si acabas de pagar, espera unos segundos y vuelve a verificar.',
        });
      }
    } catch {
      setFeedback({
        type: 'error',
        title: 'No se pudo verificar',
        text: 'Verifica tu conexión a internet e intenta nuevamente.',
      });
    } finally {
      setVerifying(false);
    }
  };

  const activeProvider = PAYMENT_PROVIDERS.find((p) => p.id === selectedProvider);
  const activePlan = SUBSCRIPTION_PLANS.find((p) => p.id === selectedPlan);

  return (
    <div
      data-optimus-trusted="true"
      className="relative min-h-screen bg-[#050811] text-slate-100 flex flex-col justify-between overflow-hidden selection:bg-blue-500 selection:text-white"
    >
      {/* Fondo atmosférico dinámico que cambia según el riel de pago (Cobalt PayPal vs Gold Binance) */}
      <div className="pointer-events-none fixed inset-0 overflow-hidden" aria-hidden="true">
        <div
          className={`absolute -top-40 -left-32 w-[520px] h-[520px] rounded-full blur-[140px] transition-colors duration-700 ${
            isBinance ? 'bg-amber-500/20' : 'bg-blue-600/25'
          }`}
        />
        <div
          className={`absolute -bottom-48 -right-32 w-[560px] h-[560px] rounded-full blur-[150px] transition-colors duration-700 ${
            isBinance ? 'bg-yellow-500/15' : 'bg-cyan-500/20'
          }`}
        />
        <div
          className="absolute inset-0 opacity-[0.04]"
          style={{
            backgroundImage:
              'linear-gradient(to right, #ffffff 1px, transparent 1px), linear-gradient(to bottom, #ffffff 1px, transparent 1px)',
            backgroundSize: '44px 44px',
          }}
        />
      </div>

      {/* Barra superior minimalista tipo Vault */}
      <header className="relative z-10 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 pt-5 pb-3 flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-blue-600 via-indigo-500 to-cyan-400 text-white font-extrabold flex items-center justify-center text-sm shadow-lg shadow-blue-500/30 ring-1 ring-white/20">
            360
          </div>
          <div>
            <div className="flex items-center gap-2">
              <span className="text-sm font-extrabold tracking-tight text-white">Optimus360</span>
              <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/15 text-emerald-300 border border-emerald-400/25">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
                Vault Seguro
              </span>
            </div>
            <p className="text-[11px] text-slate-400 font-medium">
              Renovación blindada • Hosted Checkout
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {!isHardLocked && onReturnToDashboard && (
            <button
              type="button"
              onClick={onReturnToDashboard}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-slate-200 bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 rounded-xl transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400"
            >
              <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
              <span>Volver al panel</span>
            </button>
          )}
          <button
            type="button"
            onClick={onLogout}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-rose-300 bg-rose-500/10 hover:bg-rose-500/20 border border-rose-400/20 rounded-xl transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400"
          >
            <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
            <span>Cerrar sesión</span>
          </button>
        </div>
      </header>

      {/* Contenido Principal — Asymmetric Bento Split (5 / 7) */}
      <main className="relative z-10 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 py-4 sm:py-6 my-auto">
        {/* Alerta Crítica si se detecta framing o capa externa obstruyendo */}
        {securityThreat && (
          <div
            role="alert"
            className="mb-6 p-4 rounded-2xl bg-rose-500/15 border border-rose-400/40 backdrop-blur-xl text-rose-100 flex items-start gap-3 shadow-lg shadow-rose-950/40"
          >
            <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" aria-hidden="true" />
            <div className="text-xs space-y-1">
              <div className="font-extrabold text-rose-200 tracking-tight">
                Protección Anti-Overlay Activada — Pago Bloqueado
              </div>
              <p className="text-rose-200/90 leading-relaxed">{securityThreat.message}</p>
            </div>
          </div>
        )}

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-6 items-stretch">
          {/* COLUMNA IZQUIERDA (5 cols): Tarjeta Holográfica Interactiva + Estado Cuenta + Telemetría Escudo */}
          <div className="lg:col-span-5 flex flex-col gap-4">
            {/* Tarjeta Virtual Interactiva que muta entre PayPal/Tarjeta y Binance Pay */}
            <div
              className={`relative rounded-3xl p-6 overflow-hidden border transition-all duration-500 shadow-2xl ${
                isBinance
                  ? 'bg-gradient-to-br from-[#1B1608] via-[#13100A] to-[#090B12] border-amber-400/30 shadow-amber-950/30'
                  : 'bg-gradient-to-br from-[#0D1E3F] via-[#0B142C] to-[#070B16] border-blue-400/30 shadow-blue-950/40'
              }`}
            >
              {/* Reflejo metálico superior */}
              <div
                className="pointer-events-none absolute -top-24 -right-24 w-64 h-64 rounded-full blur-3xl opacity-40 transition-colors duration-500"
                style={{
                  background: isBinance
                    ? 'radial-gradient(circle, rgba(251,191,36,0.55), transparent 70%)'
                    : 'radial-gradient(circle, rgba(56,189,248,0.55), transparent 70%)',
                }}
                aria-hidden="true"
              />

              <div className="relative flex items-center justify-between gap-2 mb-6">
                <div className="flex items-center gap-2">
                  {isBinance ? (
                    <BinanceMark className="w-6 h-6" />
                  ) : (
                    <PayPalMark className="w-6 h-6" />
                  )}
                  <span className="text-xs font-extrabold tracking-wider uppercase text-white/90">
                    {isBinance ? 'Binance Pay Rail' : 'PayPal Card Vault'}
                  </span>
                </div>
                <span
                  className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                    isBinance
                      ? 'bg-amber-400/15 text-amber-200 border-amber-300/30'
                      : 'bg-sky-400/15 text-sky-200 border-sky-300/30'
                  }`}
                >
                  <Lock className="w-3 h-3" aria-hidden="true" />
                  <span>{isBinance ? 'USDT / Cripto' : '3D Secure • PCI'}</span>
                </span>
              </div>

              <div className="relative flex items-center justify-between mb-6">
                <EmvChipSvg />
                <Wifi className="w-5 h-5 text-white/40 rotate-90" aria-hidden="true" />
              </div>

              <div className="relative space-y-1 mb-6">
                <div className="text-[10px] font-mono uppercase tracking-[0.22em] text-slate-400">
                  {isBinance ? 'Liquidación Instantánea' : 'Protección Zero-DOM'}
                </div>
                <div className="font-mono text-base sm:text-lg font-semibold tracking-[0.18em] text-white/95">
                  {isBinance ? 'PAY • BINANCE • USDT' : '••••  ••••  ••••  3600'}
                </div>
              </div>

              <div className="relative pt-4 border-t border-white/10 flex items-end justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">
                    Titular de cuenta
                  </div>
                  <div className="text-xs font-bold text-white truncate">{displayName}</div>
                </div>
                <div className="text-right shrink-0">
                  <div className="text-[10px] uppercase tracking-wider text-slate-400">
                    Periodo elegido
                  </div>
                  <div className="text-xs font-extrabold text-white">
                    {activePlan?.name} ({activePlan?.durationDays}d)
                  </div>
                </div>
              </div>
            </div>

            {/* Bento Card: Estado de Cuenta */}
            <div className="rounded-3xl bg-white/[0.03] border border-white/10 backdrop-blur-xl p-5 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <div className="w-10 h-10 rounded-2xl bg-white/[0.08] border border-white/10 text-white font-extrabold text-xs flex items-center justify-center shrink-0">
                    {initials}
                  </div>
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold text-white truncate">{displayName}</div>
                    {displayEmail && (
                      <div className="text-[11px] text-slate-400 truncate">{displayEmail}</div>
                    )}
                  </div>
                </div>
                <span
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-bold shrink-0 border ${
                    isHardLocked
                      ? 'bg-rose-500/15 text-rose-300 border-rose-400/30'
                      : 'bg-amber-500/15 text-amber-200 border-amber-400/30'
                  }`}
                >
                  <CalendarX2 className="w-3 h-3" aria-hidden="true" />
                  <span>{isHardLocked ? 'Vencida' : 'Renovación'}</span>
                </span>
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <div className="rounded-2xl bg-white/[0.03] border border-white/[0.07] p-3">
                  <div className="text-[10px] text-slate-400 font-medium">Plan registrado</div>
                  <div className="text-xs font-extrabold text-white mt-0.5">
                    {subscription?.planType || 'Estándar'}
                  </div>
                </div>
                <div className="rounded-2xl bg-white/[0.03] border border-white/[0.07] p-3">
                  <div className="text-[10px] text-slate-400 font-medium">Vencimiento</div>
                  <div className="text-xs font-extrabold text-rose-300 mt-0.5">
                    {formatSubscriptionDate(subscription?.expiresAt)}
                  </div>
                </div>
              </div>
            </div>

            {/* Bento Card: Telemetría del Escudo Anti-Overlay */}
            <div className="rounded-3xl bg-emerald-500/[0.06] border border-emerald-400/20 backdrop-blur-xl p-5 flex-1 flex flex-col justify-between gap-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-emerald-500/20 border border-emerald-400/30 flex items-center justify-center text-emerald-300">
                    <ShieldCheck className="w-4 h-4" aria-hidden="true" />
                  </div>
                  <div>
                    <div className="text-xs font-extrabold text-emerald-200">
                      Escudo Anti-Overlay Activo
                    </div>
                    <div className="text-[10px] text-emerald-300/75">
                      Integridad del DOM verificada en vivo
                    </div>
                  </div>
                </div>
                <span className="text-[10px] font-mono font-bold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-200 border border-emerald-400/25">
                  {blockedAttempts === 0 ? '0 amenazas' : `${blockedAttempts} bloqueos`}
                </span>
              </div>

              <ul className="space-y-2 text-[11px] text-slate-300">
                <li className="flex items-center gap-2">
                  <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                  <span>Bloqueo total de iframes externos (`frame-ancestors &apos;none&apos;`)</span>
                </li>
                <li className="flex items-center gap-2">
                  <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                  <span>Monitor DOM activo que neutraliza modales inyectados</span>
                </li>
                <li className="flex items-center gap-2">
                  <Check className="w-3.5 h-3.5 text-emerald-400 shrink-0" aria-hidden="true" />
                  <span>
                    Redirección verificada a{' '}
                    <span className="font-mono text-emerald-300">
                      https://{activeProvider?.redirectDomain}
                    </span>
                  </span>
                </li>
              </ul>
            </div>
          </div>

          {/* COLUMNA DERECHA (7 cols): Consola de Renovación y Pasarelas */}
          <div className="lg:col-span-7 rounded-3xl bg-white/[0.04] border border-white/10 backdrop-blur-2xl p-6 sm:p-8 flex flex-col justify-between gap-6 shadow-2xl shadow-black/40">
            <div className="space-y-6">
              {/* Header de la consola */}
              <div className="space-y-2">
                <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-sky-300">
                  <Sparkles className="w-3.5 h-3.5" aria-hidden="true" />
                  <span>
                    {isHardLocked ? 'Reactivación inmediata' : 'Extender suscripción'}
                  </span>
                </div>
                <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-white leading-tight">
                  {isHardLocked
                    ? 'Tu suscripción venció. Reactívala en segundos.'
                    : 'Renueva tu acceso a Optimus360'}
                </h1>
                <p className="text-xs sm:text-sm text-slate-400 leading-relaxed max-w-xl">
                  Tus ventas, inventario y clientes siguen respaldados. Selecciona tu periodo y
                  completa el pago directamente en la pasarela oficial sin ingresar datos de
                  tarjeta en esta página.
                </p>
              </div>

              {/* Feedback inline */}
              {feedback && (
                <div
                  role="status"
                  className={`p-4 rounded-2xl border text-xs flex items-start gap-3 ${
                    feedback.type === 'success'
                      ? 'bg-emerald-500/15 border-emerald-400/30 text-emerald-100'
                      : feedback.type === 'error'
                        ? 'bg-rose-500/15 border-rose-400/30 text-rose-100'
                        : feedback.type === 'warning'
                          ? 'bg-amber-500/15 border-amber-400/30 text-amber-100'
                          : 'bg-sky-500/15 border-sky-400/30 text-sky-100'
                  }`}
                >
                  {feedback.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" aria-hidden="true" />
                  ) : feedback.type === 'error' || feedback.type === 'warning' ? (
                    <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                  ) : (
                    <Info className="w-4 h-4 text-sky-400 shrink-0 mt-0.5" aria-hidden="true" />
                  )}
                  <div className="space-y-0.5">
                    {feedback.title && <div className="font-extrabold">{feedback.title}</div>}
                    <p className="opacity-90 leading-relaxed">{feedback.text}</p>
                  </div>
                </div>
              )}

              {/* Paso 1: Selector Bento de Periodo */}
              <section className="space-y-3">
                <div className="flex items-center justify-between">
                  <h2 className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-slate-400">
                    01 • Elige el periodo
                  </h2>
                  <span className="text-[11px] font-mono text-slate-400">
                    Acceso inmediato tras confirmar
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {SUBSCRIPTION_PLANS.map((plan) => {
                    const isSelected = selectedPlan === plan.id;
                    return (
                      <button
                        key={plan.id}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => {
                          setSelectedPlan(plan.id);
                          setFeedback(null);
                        }}
                        className={`group relative text-left p-4 rounded-2xl border transition-all duration-200 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                          isSelected
                            ? isBinance
                              ? 'bg-amber-400/10 border-amber-400/70 shadow-lg shadow-amber-950/30'
                              : 'bg-blue-500/15 border-blue-400/80 shadow-lg shadow-blue-950/40'
                            : 'bg-white/[0.025] border-white/10 hover:bg-white/[0.06] hover:border-white/20'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <span className="text-xs font-extrabold text-white">{plan.name}</span>
                          <span
                            className={`w-5 h-5 rounded-full flex items-center justify-center border transition-colors ${
                              isSelected
                                ? isBinance
                                  ? 'bg-amber-400 border-amber-300 text-slate-950'
                                  : 'bg-blue-500 border-blue-400 text-white'
                                : 'border-white/20 text-transparent'
                            }`}
                          >
                            <Check className="w-3 h-3" aria-hidden="true" />
                          </span>
                        </div>

                        <div className="flex items-baseline gap-1.5 mb-2">
                          <span className="text-lg font-extrabold font-mono text-white">
                            {plan.durationDays}
                          </span>
                          <span className="text-[11px] text-slate-400 font-semibold">días</span>
                          <span
                            className={`ml-auto text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              isSelected
                                ? isBinance
                                  ? 'bg-amber-400/20 text-amber-200'
                                  : 'bg-blue-400/20 text-sky-200'
                                : 'bg-white/[0.06] text-slate-400'
                            }`}
                          >
                            {plan.badge}
                          </span>
                        </div>

                        <p className="text-[11px] text-slate-400 leading-relaxed">
                          {plan.description}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </section>

              {/* Paso 2: Pasarelas Oficiales */}
              <section className="space-y-3">
                <h2 className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-slate-400">
                  02 • Método de pago oficial
                </h2>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                  {PAYMENT_PROVIDERS.map((provider) => {
                    const isSelected = selectedProvider === provider.id;
                    const providerIsBinance = provider.id === 'binance';
                    return (
                      <button
                        key={provider.id}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => {
                          setSelectedProvider(provider.id);
                          setFeedback(null);
                        }}
                        className={`text-left p-4 rounded-2xl border transition-all duration-200 cursor-pointer flex flex-col justify-between gap-3.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400 ${
                          isSelected
                            ? providerIsBinance
                              ? 'bg-gradient-to-br from-amber-500/15 to-amber-500/[0.04] border-amber-400/75 shadow-lg shadow-amber-950/30'
                              : 'bg-gradient-to-br from-blue-500/20 to-cyan-500/[0.05] border-blue-400/80 shadow-lg shadow-blue-950/40'
                            : 'bg-white/[0.025] border-white/10 hover:bg-white/[0.06] hover:border-white/20'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-3">
                            <div
                              className={`w-11 h-11 rounded-2xl flex items-center justify-center border shrink-0 ${
                                providerIsBinance
                                  ? 'bg-amber-500/15 border-amber-400/30'
                                  : 'bg-blue-500/15 border-blue-400/30'
                              }`}
                            >
                              {providerIsBinance ? (
                                <BinanceMark className="w-6 h-6" />
                              ) : (
                                <PayPalMark className="w-6 h-6" />
                              )}
                            </div>
                            <div>
                              <div className="text-xs sm:text-sm font-extrabold text-white leading-snug">
                                {provider.shortName}
                              </div>
                              <div className="text-[11px] font-medium text-slate-400 mt-0.5">
                                {provider.cardsLabel}
                              </div>
                            </div>
                          </div>

                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 border ${
                              isSelected
                                ? providerIsBinance
                                  ? 'bg-amber-400 text-slate-950 border-amber-300'
                                  : 'bg-blue-500 text-white border-blue-400'
                                : 'bg-white/[0.06] text-slate-300 border-white/10'
                            }`}
                          >
                            {provider.badge}
                          </span>
                        </div>

                        <p className="text-[11px] text-slate-300/90 leading-relaxed">
                          {provider.description}
                        </p>

                        <div className="pt-2.5 border-t border-white/10 flex items-center justify-between text-[10px] font-mono text-slate-400">
                          <span className="flex items-center gap-1.5 text-emerald-300">
                            <Lock className="w-3 h-3" aria-hidden="true" />
                            <span>{provider.redirectDomain}</span>
                          </span>
                          <span>Hosted Checkout</span>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </section>
            </div>

            {/* Footer de acciones de la consola */}
            <div className="pt-4 border-t border-white/10 space-y-3">
              <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                <button
                  ref={payButtonRef}
                  type="button"
                  disabled={processing || Boolean(securityThreat)}
                  onClick={handleProceedToCheckout}
                  className={`flex-1 py-4 px-5 rounded-2xl font-extrabold text-xs sm:text-sm transition-all duration-200 flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 focus-visible:ring-offset-[#050811] ${
                    isBinance
                      ? 'bg-gradient-to-r from-amber-400 via-yellow-400 to-amber-500 hover:brightness-105 text-slate-950 shadow-xl shadow-amber-500/25 focus-visible:ring-amber-400'
                      : 'bg-gradient-to-r from-blue-500 via-indigo-500 to-cyan-500 hover:brightness-110 text-white shadow-xl shadow-blue-600/30 focus-visible:ring-blue-400'
                  }`}
                >
                  {processing ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                      <span>Verificando pasarela segura...</span>
                    </>
                  ) : (
                    <>
                      <Fingerprint className="w-4 h-4" aria-hidden="true" />
                      <span>
                        Continuar con {activeProvider?.shortName} — {activePlan?.name}
                      </span>
                      <ArrowUpRight className="w-4 h-4" aria-hidden="true" />
                    </>
                  )}
                </button>

                <button
                  type="button"
                  disabled={verifying}
                  onClick={handleVerifyStatus}
                  className="py-4 px-4 rounded-2xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-slate-200 font-bold text-xs transition-colors flex items-center justify-center gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${verifying ? 'animate-spin' : ''}`}
                    aria-hidden="true"
                  />
                  <span>{verifying ? 'Verificando...' : 'Ya pagué, verificar'}</span>
                </button>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-400">
                <span className="inline-flex items-center gap-1.5">
                  <Lock className="w-3 h-3 text-emerald-400" aria-hidden="true" />
                  <span>Cifrado TLS • Sin almacenamiento local de tarjetas</span>
                </span>
                <span className="font-mono text-[10px] text-slate-500">
                  CSP Strict • Anti-Clickjacking
                </span>
              </div>
            </div>
          </div>
        </div>
      </main>

      <footer className="relative z-10 max-w-6xl w-full mx-auto px-4 sm:px-6 lg:px-8 pb-5 pt-2 text-center text-[11px] text-slate-500">
        Optimus360 • Centro de Pagos Protegido
      </footer>
    </div>
  );
}
