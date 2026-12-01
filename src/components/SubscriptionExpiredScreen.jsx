import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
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

function PayPalIcon({ className = 'w-5 h-5' }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path
        d="M7.4 19.5H5.3a.65.65 0 0 1-.64-.76l2.06-13A1.15 1.15 0 0 1 7.85 4.8h5.35c2.65 0 4.35 1.28 3.98 3.9-.39 2.75-2.38 4.12-5.12 4.12H9.8l-.9 5.92a.65.65 0 0 1-.64.76H7.4Z"
        fill="#003087"
      />
      <path
        d="M10.1 20.4H8.3a.55.55 0 0 1-.54-.64l1.52-9.6a.95.95 0 0 1 .94-.8h4.15c2.1 0 3.48.98 3.18 3.08-.32 2.22-1.88 3.32-4.08 3.32h-1.72l-.72 4.02a.55.55 0 0 1-.54.62h-.39Z"
        fill="#0070BA"
      />
    </svg>
  );
}

function BinanceIcon({ className = 'w-5 h-5' }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" className={className} aria-hidden="true">
      <path d="M12 3.5 15.4 6.9 13.6 8.7 12 7.1 10.4 8.7 8.6 6.9 12 3.5Z" fill="#D97706" />
      <path d="M12 20.5 8.6 17.1 10.4 15.3 12 16.9 13.6 15.3 15.4 17.1 12 20.5Z" fill="#D97706" />
      <path d="M5.4 10.2 7.2 12 5.4 13.8 3.6 12 5.4 10.2Z" fill="#F59E0B" />
      <path d="M18.6 10.2 20.4 12 18.6 13.8 16.8 12 18.6 10.2Z" fill="#F59E0B" />
      <path d="M12 9.9 14.1 12 12 14.1 9.9 12 12 9.9Z" fill="#F59E0B" />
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
  const isBinanceSelected = selectedProvider === 'binance';

  const displayName =
    user?.nombre || user?.Nombre || user?.name || user?.email?.split('@')[0] || 'Comercio';
  const displayEmail = user?.email || user?.Email || '';
  const initials =
    displayName
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p[0])
      .join('')
      .toUpperCase() || 'OP';

  // Protección activa contra iframes externos y modales inyectados sobre el DOM
  useEffect(() => {
    if (isRunningInFrame()) {
      setSecurityThreat({
        type: 'FRAME_EMBEDDING',
        message:
          'Optimus360 está siendo cargado dentro de un marco externo. Por seguridad, el pago ha sido bloqueado.',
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
            title: 'Elemento externo bloqueado',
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
          'Abre Optimus360 directamente en una pestaña nueva del navegador para realizar el pago.',
      });
      return;
    }

    const obstruction = isElementObstructed(payButtonRef.current);
    if (obstruction.obstructed) {
      setSecurityThreat({
        type: 'BUTTON_OBSTRUCTED',
        message: `${obstruction.reason} Desactiva extensiones sospechosas y recarga la página.`,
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
          title: `${providerMeta?.shortName || selectedProvider} pendiente de enlace`,
          text:
            session?.reason ||
            'La pasarela está lista en el cliente. Falta activar el endpoint de cobro en el backend para redirigir al checkout oficial.',
        });
        return;
      }

      safeRedirectToCheckout(session.checkoutUrl, selectedProvider);
    } catch (err) {
      setFeedback({
        type: 'error',
        title: 'No se pudo iniciar el pago',
        text: err.message || 'Ocurrió un inconveniente al conectar con la pasarela.',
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
          title: 'Suscripción activa',
          text: 'Renovación confirmada. Redirigiendo a tu panel...',
        });
      } else {
        setFeedback({
          type: 'info',
          title: 'Sin cambios todavía',
          text: 'La renovación aún no figura en tu cuenta. Si acabas de pagar, espera unos segundos y vuelve a comprobar.',
        });
      }
    } catch {
      setFeedback({
        type: 'error',
        title: 'Error de conexión',
        text: 'Verifica tu internet e intenta nuevamente.',
      });
    } finally {
      setVerifying(false);
    }
  };

  const activeProvider = PAYMENT_PROVIDERS.find((p) => p.id === selectedProvider);
  const activePlan = SUBSCRIPTION_PLANS.find((p) => p.id === selectedPlan);

  const planBadgeStyles = {
    mensual: 'bg-slate-100 text-slate-700',
    trimestral: 'bg-blue-100 text-blue-700',
    anual: 'bg-emerald-100 text-emerald-700',
  };

  return (
    <div
      data-optimus-trusted="true"
      className="min-h-screen bg-white text-slate-900 grid grid-cols-1 lg:grid-cols-12 selection:bg-blue-600 selection:text-white"
    >
      {/* PANEL IZQUIERDO: Identidad Optimus360, resumen de cuenta y escudo */}
      <aside className="lg:col-span-5 bg-gradient-to-b from-[#f8fafc] via-blue-50/40 to-[#f8fafc] border-b lg:border-b-0 lg:border-r border-slate-200/80 px-6 py-8 sm:px-10 lg:px-12 lg:py-11 flex flex-col justify-between gap-8">
        <div className="max-w-md w-full mx-auto lg:mx-0 lg:ml-auto space-y-8">
          {/* Cabecera con marca real de Optimus360 */}
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-gradient-to-tr from-blue-600 via-indigo-600 to-blue-500 text-white font-extrabold text-xs flex items-center justify-center tracking-tight shadow-md shadow-blue-500/25">
                360
              </div>
              <div className="flex flex-col">
                <div className="flex items-center gap-1.5">
                  <span className="text-sm font-extrabold tracking-tight text-slate-900 leading-none">
                    Optimus360
                  </span>
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                </div>
                <span className="text-[11px] font-medium text-slate-500 mt-0.5">
                  Bodega & Punto de Venta
                </span>
              </div>
            </div>

            {!isHardLocked && onReturnToDashboard && (
              <button
                type="button"
                onClick={onReturnToDashboard}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-slate-200 text-xs font-semibold text-slate-600 hover:text-blue-600 hover:border-blue-200 transition-colors cursor-pointer shadow-2xs"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Volver</span>
              </button>
            )}
          </div>

          {/* Título y estado */}
          <div className="space-y-3">
            <div
              className={`inline-flex items-center gap-2 px-3 py-1 rounded-full text-xs font-bold border ${
                isHardLocked
                  ? 'bg-rose-50 text-rose-700 border-rose-200/80'
                  : 'bg-blue-50 text-blue-700 border-blue-200/80'
              }`}
            >
              <span
                className={`w-2 h-2 rounded-full ${
                  isHardLocked ? 'bg-rose-500 animate-pulse' : 'bg-blue-500'
                }`}
              />
              <span>{isHardLocked ? 'Suscripción vencida' : 'Gestión de suscripción'}</span>
            </div>

            <h1 className="text-2xl sm:text-[28px] font-extrabold tracking-tight text-slate-900 leading-[1.18]">
              {isHardLocked
                ? 'Renueva tu suscripción para continuar'
                : 'Renueva tu plan de Optimus360'}
            </h1>

            <p className="text-sm text-slate-600 leading-relaxed">
              Tu inventario, ventas y clientes están respaldados. Al completar el pago en la
              pasarela oficial, tu panel se reactiva de inmediato.
            </p>
          </div>

          {/* Tarjeta de resumen tipo recibo vivo */}
          <div className="bg-white rounded-2xl border border-slate-200/80 shadow-sm shadow-slate-200/50 p-5 space-y-4 text-sm">
            <div className="flex items-center gap-3 pb-4 border-b border-slate-100">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-tr from-blue-600 via-indigo-600 to-blue-500 text-white font-extrabold text-xs flex items-center justify-center shadow-sm shadow-blue-500/20 shrink-0">
                {initials}
              </div>
              <div className="min-w-0">
                <div className="font-bold text-slate-900 truncate">{displayName}</div>
                {displayEmail && (
                  <div className="text-xs text-slate-500 truncate">{displayEmail}</div>
                )}
              </div>
            </div>

            <div className="space-y-3 text-xs sm:text-sm">
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-500">Plan actual</span>
                <span className="font-semibold text-slate-900 bg-slate-100 px-2.5 py-0.5 rounded-lg text-xs">
                  {subscription?.planType || 'Estándar'}
                </span>
              </div>

              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-500">Vencimiento</span>
                <span
                  className={`font-bold text-xs px-2.5 py-0.5 rounded-lg ${
                    isHardLocked
                      ? 'bg-rose-50 text-rose-700 border border-rose-200/70'
                      : 'bg-emerald-50 text-emerald-700 border border-emerald-200/70'
                  }`}
                >
                  {formatSubscriptionDate(subscription?.expiresAt)}
                </span>
              </div>
            </div>

            <div className="border-t border-slate-100 pt-4 space-y-2.5 text-xs sm:text-sm">
              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-500">Renovación</span>
                <span className="font-bold text-blue-700">
                  {activePlan?.name} · {activePlan?.durationDays} días
                </span>
              </div>

              <div className="flex items-center justify-between gap-4">
                <span className="text-slate-500">Pasarela</span>
                <span
                  className={`font-bold text-xs px-2.5 py-0.5 rounded-lg border ${
                    isBinanceSelected
                      ? 'bg-amber-50 text-amber-800 border-amber-200/80'
                      : 'bg-blue-50 text-blue-800 border-blue-200/80'
                  }`}
                >
                  {activeProvider?.shortName}
                </span>
              </div>
            </div>
          </div>
        </div>

        {/* Tarjeta limpia de seguridad */}
        <div className="max-w-md w-full mx-auto lg:mx-0 lg:ml-auto rounded-2xl bg-emerald-50/80 border border-emerald-200/80 p-4 flex items-start gap-3 text-xs text-emerald-900">
          <div className="w-8 h-8 rounded-xl bg-emerald-100 text-emerald-700 flex items-center justify-center shrink-0">
            <ShieldCheck className="w-4 h-4" aria-hidden="true" />
          </div>
          <div className="space-y-0.5">
            <div className="font-bold text-emerald-950 flex items-center gap-2">
              <span>Pago protegido anti-overlay</span>
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
            </div>
            <p className="text-emerald-800/90 leading-relaxed">
              Redirección directa a{' '}
              <span className="font-mono font-semibold text-emerald-950">
                {activeProvider?.redirectDomain}
              </span>
              . Sin captura local de tarjetas y con bloqueo activo de capas externas.
              {blockedAttempts > 0 && ` (${blockedAttempts} bloqueo(s))`}
            </p>
          </div>
        </div>
      </aside>

      {/* PANEL DERECHO: Consola de pago viva y ordenada */}
      <main className="lg:col-span-7 px-6 py-8 sm:px-10 lg:px-14 lg:py-11 flex flex-col justify-between bg-white">
        <div className="max-w-md w-full mx-auto lg:mx-0 lg:mr-auto my-auto space-y-7">
          {/* Alerta crítica si el escudo detectó framing u obstrucción */}
          {securityThreat && (
            <div
              role="alert"
              className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 flex items-start gap-3 text-xs shadow-2xs"
            >
              <ShieldAlert className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-0.5">
                <div className="font-bold">Pago bloqueado por seguridad</div>
                <p className="text-rose-700 leading-relaxed">{securityThreat.message}</p>
              </div>
            </div>
          )}

          {/* Avisos de estado */}
          {feedback && (
            <div
              role="status"
              className={`p-4 rounded-2xl border text-xs flex items-start gap-3 ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                  : feedback.type === 'error'
                    ? 'bg-rose-50 border-rose-200 text-rose-950'
                    : feedback.type === 'warning'
                      ? 'bg-amber-50 border-amber-200 text-amber-950'
                      : 'bg-blue-50 border-blue-200 text-blue-950'
              }`}
            >
              {feedback.type === 'success' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" aria-hidden="true" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 opacity-80" aria-hidden="true" />
              )}
              <div className="space-y-0.5">
                {feedback.title && <div className="font-bold">{feedback.title}</div>}
                <p className="leading-relaxed opacity-90">{feedback.text}</p>
              </div>
            </div>
          )}

          {/* Sección 1: Periodo */}
          <section className="space-y-3">
            <div className="flex items-center justify-between">
              <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                1. Periodo de renovación
              </h2>
              <span className="text-[11px] font-medium text-blue-600">Activación inmediata</span>
            </div>

            <div className="space-y-2.5">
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
                    className={`w-full text-left px-4 py-3.5 rounded-2xl border-2 transition-all cursor-pointer flex items-center justify-between gap-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 ${
                      isSelected
                        ? 'border-blue-600 bg-blue-50/45 shadow-sm shadow-blue-500/10'
                        : 'border-slate-200/90 bg-white hover:border-slate-300 hover:bg-slate-50/50'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                          isSelected
                            ? 'border-blue-600 bg-blue-600 text-white'
                            : 'border-slate-300 bg-white'
                        }`}
                      >
                        {isSelected && <Check className="w-2.5 h-2.5 stroke-[3]" aria-hidden="true" />}
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-bold text-slate-900">{plan.name}</span>
                          <span
                            className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                              planBadgeStyles[plan.id] || 'bg-slate-100 text-slate-700'
                            }`}
                          >
                            {plan.badge}
                          </span>
                        </div>
                        <div className="text-xs text-slate-500 truncate mt-0.5">
                          {plan.description}
                        </div>
                      </div>
                    </div>

                    <span
                      className={`text-xs font-mono font-bold shrink-0 ${
                        isSelected ? 'text-blue-700' : 'text-slate-500'
                      }`}
                    >
                      {plan.durationDays}d
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Sección 2: Método de pago */}
          <section className="space-y-3">
            <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500">
              2. Método de pago
            </h2>

            <div className="space-y-2.5">
              {PAYMENT_PROVIDERS.map((provider) => {
                const isSelected = selectedProvider === provider.id;
                const isBinance = provider.id === 'binance';
                return (
                  <button
                    key={provider.id}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => {
                      setSelectedProvider(provider.id);
                      setFeedback(null);
                    }}
                    className={`w-full text-left px-4 py-4 rounded-2xl border-2 transition-all cursor-pointer flex items-start justify-between gap-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500/40 ${
                      isSelected
                        ? isBinance
                          ? 'border-amber-500 bg-amber-50/55 shadow-sm shadow-amber-500/10'
                          : 'border-blue-600 bg-blue-50/45 shadow-sm shadow-blue-500/10'
                        : 'border-slate-200/90 bg-white hover:border-slate-300 hover:bg-slate-50/50'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <span
                        className={`mt-0.5 w-4 h-4 rounded-full border-2 flex items-center justify-center shrink-0 transition-colors ${
                          isSelected
                            ? isBinance
                              ? 'border-amber-500 bg-amber-500 text-white'
                              : 'border-blue-600 bg-blue-600 text-white'
                            : 'border-slate-300 bg-white'
                        }`}
                      >
                        {isSelected && <Check className="w-2.5 h-2.5 stroke-[3]" aria-hidden="true" />}
                      </span>
                      <div className="space-y-1">
                        <div className="text-sm font-bold text-slate-900">{provider.name}</div>
                        <div className="text-xs text-slate-500">{provider.cardsLabel}</div>
                        <div className="inline-flex items-center gap-1 text-[11px] font-mono text-emerald-700 pt-0.5">
                          <Lock className="w-3 h-3" aria-hidden="true" />
                          <span>https://{provider.redirectDomain}</span>
                        </div>
                      </div>
                    </div>

                    <div
                      className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${
                        isBinance
                          ? 'bg-amber-50 border-amber-200/90'
                          : 'bg-blue-50 border-blue-200/90'
                      }`}
                    >
                      {isBinance ? (
                        <BinanceIcon className="w-5 h-5" />
                      ) : (
                        <PayPalIcon className="w-5 h-5" />
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Botón principal con color vivo de marca */}
          <div className="space-y-3 pt-1">
            <button
              ref={payButtonRef}
              type="button"
              disabled={processing || Boolean(securityThreat)}
              onClick={handleProceedToCheckout}
              className={`w-full py-3.5 px-5 rounded-2xl text-white text-sm font-bold transition-all flex items-center justify-center gap-2 cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-offset-2 ${
                isBinanceSelected
                  ? 'bg-gradient-to-r from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 shadow-lg shadow-amber-500/25 focus-visible:ring-amber-500'
                  : 'bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 shadow-lg shadow-blue-500/25 focus-visible:ring-blue-600'
              }`}
            >
              {processing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Redirigiendo a {activeProvider?.shortName}...</span>
                </>
              ) : (
                <>
                  <Lock className="w-4 h-4 opacity-90" aria-hidden="true" />
                  <span>Pagar con {activeProvider?.shortName}</span>
                  <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </>
              )}
            </button>

            <div className="flex items-center justify-between gap-4 pt-1">
              <button
                type="button"
                disabled={verifying}
                onClick={handleVerifyStatus}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-600 hover:text-blue-600 transition-colors cursor-pointer disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${verifying ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>{verifying ? 'Verificando...' : 'Ya pagué, verificar estado'}</span>
              </button>

              <button
                type="button"
                onClick={onLogout}
                className="inline-flex items-center gap-1.5 text-xs font-semibold text-slate-500 hover:text-rose-600 transition-colors cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Cerrar sesión</span>
              </button>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
