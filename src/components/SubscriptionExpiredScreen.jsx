import React, { useEffect, useRef, useState } from 'react';
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Check,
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

  const displayName =
    user?.nombre || user?.Nombre || user?.name || user?.email?.split('@')[0] || 'Comercio';
  const displayEmail = user?.email || user?.Email || '';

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

  return (
    <div
      data-optimus-trusted="true"
      className="min-h-screen bg-white text-neutral-950 grid grid-cols-1 lg:grid-cols-12 selection:bg-neutral-900 selection:text-white"
    >
      {/* PANEL IZQUIERDO: Resumen editorial y detalles de la cuenta */}
      <aside className="lg:col-span-5 bg-[#F7F7F8] border-b lg:border-b-0 lg:border-r border-neutral-200/80 px-6 py-8 sm:px-10 lg:px-12 lg:py-12 flex flex-col justify-between gap-10">
        <div className="max-w-md w-full mx-auto lg:mx-0 lg:ml-auto space-y-10">
          {/* Cabecera limpia */}
          <div className="flex items-center justify-between gap-4">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-lg bg-neutral-950 text-white font-bold text-xs flex items-center justify-center tracking-tight">
                360
              </div>
              <span className="text-sm font-bold tracking-tight text-neutral-950">
                Optimus360
              </span>
            </div>

            {!isHardLocked && onReturnToDashboard && (
              <button
                type="button"
                onClick={onReturnToDashboard}
                className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-600 hover:text-neutral-950 transition-colors cursor-pointer"
              >
                <ArrowLeft className="w-3.5 h-3.5" aria-hidden="true" />
                <span>Volver</span>
              </button>
            )}
          </div>

          {/* Título principal */}
          <div className="space-y-3">
            <div className="inline-flex items-center gap-2 text-xs font-medium text-neutral-600">
              <span
                className={`w-2 h-2 rounded-full ${
                  isHardLocked ? 'bg-red-600' : 'bg-amber-500'
                }`}
              />
              <span>{isHardLocked ? 'Suscripción vencida' : 'Gestión de suscripción'}</span>
            </div>

            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-neutral-950 leading-[1.15]">
              {isHardLocked
                ? 'Renueva tu suscripción para continuar'
                : 'Renueva tu plan de Optimus360'}
            </h1>

            <p className="text-sm text-neutral-500 leading-relaxed">
              Tu inventario, ventas y clientes están intactos. Al completar el pago en la pasarela
              oficial, el acceso se restablece de inmediato.
            </p>
          </div>

          {/* Resumen tipo recibo */}
          <div className="border-t border-neutral-200 pt-6 space-y-4 text-sm">
            <div className="flex items-baseline justify-between gap-4">
              <span className="text-neutral-500">Cuenta</span>
              <div className="text-right">
                <div className="font-medium text-neutral-950">{displayName}</div>
                {displayEmail && (
                  <div className="text-xs text-neutral-500">{displayEmail}</div>
                )}
              </div>
            </div>

            <div className="flex items-baseline justify-between gap-4">
              <span className="text-neutral-500">Plan actual</span>
              <span className="font-medium text-neutral-950">
                {subscription?.planType || 'Estándar'}
              </span>
            </div>

            <div className="flex items-baseline justify-between gap-4">
              <span className="text-neutral-500">Fecha de vencimiento</span>
              <span className={`font-medium ${isHardLocked ? 'text-red-600' : 'text-neutral-950'}`}>
                {formatSubscriptionDate(subscription?.expiresAt)}
              </span>
            </div>

            <div className="border-t border-neutral-200 pt-4 flex items-baseline justify-between gap-4">
              <span className="text-neutral-500">Renovación seleccionada</span>
              <span className="font-semibold text-neutral-950">
                {activePlan?.name} · {activePlan?.durationDays} días
              </span>
            </div>

            <div className="flex items-baseline justify-between gap-4">
              <span className="text-neutral-500">Pasarela</span>
              <span className="font-medium text-neutral-950">{activeProvider?.shortName}</span>
            </div>
          </div>
        </div>

        {/* Pie de confianza sobrio */}
        <div className="max-w-md w-full mx-auto lg:mx-0 lg:ml-auto pt-6 border-t border-neutral-200/80 flex items-start justify-between gap-4 text-xs text-neutral-500">
          <div className="flex items-start gap-2.5">
            <ShieldCheck className="w-4 h-4 text-neutral-700 shrink-0 mt-0.5" aria-hidden="true" />
            <p className="leading-relaxed">
              Pago procesado exclusivamente en{' '}
              <span className="font-mono text-neutral-800">{activeProvider?.redirectDomain}</span>.
              Optimus360 nunca solicita datos de tarjeta en esta pantalla y bloquea capas externas.
              {blockedAttempts > 0 && ` (${blockedAttempts} bloqueo(s) registrado(s))`}
            </p>
          </div>
        </div>
      </aside>

      {/* PANEL DERECHO: Consola de pago limpia */}
      <main className="lg:col-span-7 px-6 py-8 sm:px-10 lg:px-14 lg:py-12 flex flex-col justify-between">
        <div className="max-w-md w-full mx-auto lg:mx-0 lg:mr-auto my-auto space-y-8">
          {/* Alerta crítica si el escudo detectó framing u obstrucción */}
          {securityThreat && (
            <div
              role="alert"
              className="p-4 rounded-xl bg-red-50 border border-red-200 text-red-900 flex items-start gap-3 text-xs"
            >
              <ShieldAlert className="w-4 h-4 text-red-600 shrink-0 mt-0.5" aria-hidden="true" />
              <div className="space-y-0.5">
                <div className="font-semibold">Pago bloqueado por seguridad</div>
                <p className="text-red-700 leading-relaxed">{securityThreat.message}</p>
              </div>
            </div>
          )}

          {/* Avisos de estado */}
          {feedback && (
            <div
              role="status"
              className={`p-4 rounded-xl border text-xs flex items-start gap-3 ${
                feedback.type === 'success'
                  ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                  : feedback.type === 'error'
                    ? 'bg-red-50 border-red-200 text-red-950'
                    : feedback.type === 'warning'
                      ? 'bg-amber-50 border-amber-200 text-amber-950'
                      : 'bg-neutral-50 border-neutral-200 text-neutral-800'
              }`}
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 opacity-75" aria-hidden="true" />
              <div className="space-y-0.5">
                {feedback.title && <div className="font-semibold">{feedback.title}</div>}
                <p className="leading-relaxed opacity-90">{feedback.text}</p>
              </div>
            </div>
          )}

          {/* Sección 1: Periodo */}
          <section className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
              1. Periodo de renovación
            </h2>

            <div className="space-y-2">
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
                    className={`w-full text-left px-4 py-3.5 rounded-xl border transition-all cursor-pointer flex items-center justify-between gap-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 ${
                      isSelected
                        ? 'border-neutral-950 ring-1 ring-neutral-950 bg-neutral-50/70'
                        : 'border-neutral-200 bg-white hover:border-neutral-400'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span
                        className={`w-4 h-4 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                          isSelected
                            ? 'border-neutral-950 bg-neutral-950 text-white'
                            : 'border-neutral-300 bg-white'
                        }`}
                      >
                        {isSelected && <Check className="w-2.5 h-2.5 stroke-[3]" aria-hidden="true" />}
                      </span>
                      <div className="min-w-0">
                        <div className="text-sm font-semibold text-neutral-950">{plan.name}</div>
                        <div className="text-xs text-neutral-500 truncate">{plan.description}</div>
                      </div>
                    </div>

                    <span className="text-xs font-mono font-medium text-neutral-600 shrink-0">
                      {plan.durationDays} días
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Sección 2: Método de pago */}
          <section className="space-y-3">
            <h2 className="text-xs font-semibold uppercase tracking-wider text-neutral-500">
              2. Método de pago
            </h2>

            <div className="space-y-2">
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
                    className={`w-full text-left px-4 py-4 rounded-xl border transition-all cursor-pointer flex items-start justify-between gap-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 ${
                      isSelected
                        ? 'border-neutral-950 ring-1 ring-neutral-950 bg-neutral-50/70'
                        : 'border-neutral-200 bg-white hover:border-neutral-400'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <span
                        className={`mt-0.5 w-4 h-4 rounded-full border flex items-center justify-center shrink-0 transition-colors ${
                          isSelected
                            ? 'border-neutral-950 bg-neutral-950 text-white'
                            : 'border-neutral-300 bg-white'
                        }`}
                      >
                        {isSelected && <Check className="w-2.5 h-2.5 stroke-[3]" aria-hidden="true" />}
                      </span>
                      <div className="space-y-1">
                        <div className="text-sm font-semibold text-neutral-950">
                          {provider.name}
                        </div>
                        <div className="text-xs text-neutral-500">{provider.cardsLabel}</div>
                        <div className="text-[11px] font-mono text-neutral-400 pt-0.5">
                          https://{provider.redirectDomain}
                        </div>
                      </div>
                    </div>

                    <div className="w-9 h-9 rounded-lg border border-neutral-200 bg-white flex items-center justify-center shrink-0">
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

          {/* Botón principal */}
          <div className="space-y-3 pt-1">
            <button
              ref={payButtonRef}
              type="button"
              disabled={processing || Boolean(securityThreat)}
              onClick={handleProceedToCheckout}
              className="w-full py-3.5 px-5 rounded-xl bg-neutral-950 hover:bg-neutral-800 active:bg-black disabled:opacity-45 disabled:cursor-not-allowed text-white text-sm font-semibold transition-colors flex items-center justify-center gap-2 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-neutral-900 focus-visible:ring-offset-2"
            >
              {processing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                  <span>Redirigiendo a {activeProvider?.shortName}...</span>
                </>
              ) : (
                <>
                  <Lock className="w-3.5 h-3.5 opacity-80" aria-hidden="true" />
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
                className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-600 hover:text-neutral-950 transition-colors cursor-pointer disabled:opacity-50"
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
                className="inline-flex items-center gap-1.5 text-xs font-medium text-neutral-500 hover:text-red-600 transition-colors cursor-pointer"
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
