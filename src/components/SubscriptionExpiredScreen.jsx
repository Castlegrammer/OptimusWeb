import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarX2,
  CheckCircle2,
  CreditCard,
  ExternalLink,
  Info,
  Loader2,
  Lock,
  LogOut,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  Wallet,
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

export default function SubscriptionExpiredScreen({
  user,
  subscription,
  onLogout,
  onRefreshSubscription,
  onReturnToDashboard = null, // Solo disponible si el usuario entró voluntariamente antes de vencer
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

  // Activar escudo anti-overlay y anti-clickjacking durante toda la vida de esta pantalla
  useEffect(() => {
    if (isRunningInFrame()) {
      setSecurityThreat({
        type: 'FRAME_EMBEDDING',
        message:
          'Se detectó que Optimus360 está embebido en un marco externo. Por tu seguridad, los pagos han sido bloqueados.',
      });
    }

    const stopGuard = startOverlayGuard({
      rootSelector: '#root',
      onThreatDetected: (threat) => {
        setBlockedAttempts((prev) => prev + 1);
        if (threat.type === 'FRAME_EMBEDDING') {
          setSecurityThreat(threat);
        } else {
          // Neutralizamos el nodo externo y notificamos al usuario sin permitir que el overlay persista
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

    // 1. Verificar bloqueo por framing
    if (securityThreat || isRunningInFrame()) {
      setSecurityThreat({
        type: 'FRAME_EMBEDDING',
        message:
          'Entorno no confiable detectado. Abre Optimus360 directamente en una pestaña nueva del navegador.',
      });
      return;
    }

    // 2. Hit-testing anti-overlay en el momento exacto del clic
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
            'El flujo seguro de pago está configurado. En cuanto se conecte el enlace oficial de cobro en el servidor, serás redirigido automáticamente a la pasarela cifrada.',
        });
        return;
      }

      // 3. Redirección estricta de nivel superior validada contra lista blanca de dominios oficiales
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
          text: 'Tu suscripción está activa. Redirigiendo a tu panel...',
        });
      } else {
        setFeedback({
          type: 'info',
          title: 'Suscripción aún vencida',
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
      className="min-h-screen bg-[#f8fafc] text-slate-900 flex flex-col justify-between p-4 sm:p-6 md:p-8 selection:bg-blue-600 selection:text-white"
    >
      {/* Barra superior minimalista */}
      <header className="max-w-4xl w-full mx-auto flex items-center justify-between gap-3 pb-4">
        <div className="flex items-center gap-2.5">
          <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-blue-600 via-indigo-600 to-blue-500 text-white font-extrabold flex items-center justify-center text-sm shadow-md shadow-blue-500/25">
            360
          </div>
          <div>
            <div className="text-sm font-extrabold tracking-tight text-slate-900">Optimus360</div>
            <div className="text-[11px] font-semibold text-slate-500">
              Centro de Renovación Segura
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {!isHardLocked && onReturnToDashboard && (
            <button
              type="button"
              onClick={onReturnToDashboard}
              className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-slate-700 bg-white hover:bg-slate-100 border border-slate-200 rounded-xl transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Volver al panel</span>
            </button>
          )}
          <button
            type="button"
            onClick={onLogout}
            className="flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-rose-600 bg-white hover:bg-rose-50 border border-rose-200/80 rounded-xl transition-colors"
          >
            <LogOut className="w-3.5 h-3.5" />
            <span>Cerrar sesión</span>
          </button>
        </div>
      </header>

      {/* Contenedor principal bloqueante */}
      <main className="max-w-4xl w-full mx-auto my-auto py-4">
        {/* Alerta crítica si el escudo detectó framing o botón obstruido */}
        {securityThreat && (
          <div className="mb-5 p-4 rounded-2xl bg-rose-50 border-2 border-rose-300 text-rose-900 flex items-start gap-3 shadow-sm">
            <ShieldAlert className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
            <div className="text-xs space-y-1">
              <div className="font-extrabold text-rose-800">
                Protección Anti-Overlay Activada — Pago Bloqueado
              </div>
              <p className="text-rose-700 leading-relaxed">{securityThreat.message}</p>
            </div>
          </div>
        )}

        <div className="bg-white border border-slate-200/90 rounded-3xl shadow-xl shadow-slate-200/60 overflow-hidden">
          {/* Encabezado de estado de suscripción */}
          <div className="bg-gradient-to-r from-slate-900 via-slate-800 to-indigo-950 text-white p-6 sm:p-8">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1.5">
                <div className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-rose-500/20 border border-rose-400/30 text-rose-200 text-[11px] font-bold">
                  <CalendarX2 className="w-3.5 h-3.5" />
                  <span>
                    {isHardLocked ? 'Suscripción Vencida' : 'Renovación de Suscripción'}
                  </span>
                </div>
                <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight">
                  {isHardLocked
                    ? 'Tu suscripción ha vencido'
                    : 'Renueva tu plan de Optimus360'}
                </h1>
                <p className="text-xs sm:text-sm text-slate-300 max-w-xl leading-relaxed">
                  {isHardLocked
                    ? 'Tus datos, inventario y ventas siguen intactos y respaldados. Renueva tu suscripción con tarjeta o Binance Pay para reactivar el acceso inmediato.'
                    : 'Elige tu plan y método de pago oficial para extender tu acceso sin interrupciones.'}
                </p>
              </div>

              {/* Resumen de la cuenta */}
              <div className="bg-white/10 backdrop-blur-xs border border-white/15 rounded-2xl p-3.5 text-xs min-w-[210px] space-y-1.5">
                <div className="font-extrabold text-white truncate">{displayName}</div>
                {displayEmail && (
                  <div className="text-[11px] text-slate-300 truncate">{displayEmail}</div>
                )}
                <div className="pt-1.5 mt-1.5 border-t border-white/15 flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-slate-300">Plan actual:</span>
                  <span className="font-bold text-white">{subscription?.planType || 'Estándar'}</span>
                </div>
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="text-slate-300">Vencimiento:</span>
                  <span className="font-bold text-rose-300">
                    {formatSubscriptionDate(subscription?.expiresAt)}
                  </span>
                </div>
              </div>
            </div>
          </div>

          <div className="p-6 sm:p-8 space-y-6">
            {/* Mensajes de estado */}
            {feedback && (
              <div
                className={`p-4 rounded-2xl border text-xs flex items-start gap-3 ${
                  feedback.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                    : feedback.type === 'error'
                      ? 'bg-rose-50 border-rose-200 text-rose-900'
                      : feedback.type === 'warning'
                        ? 'bg-amber-50 border-amber-200 text-amber-900'
                        : 'bg-blue-50 border-blue-200 text-blue-900'
                }`}
              >
                {feedback.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                ) : feedback.type === 'error' || feedback.type === 'warning' ? (
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                ) : (
                  <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                )}
                <div className="space-y-0.5">
                  {feedback.title && <div className="font-extrabold">{feedback.title}</div>}
                  <p className="leading-relaxed">{feedback.text}</p>
                </div>
              </div>
            )}

            {/* Paso 1: Selección de periodo */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                  1. Selecciona tu periodo de renovación
                </h2>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {SUBSCRIPTION_PLANS.map((plan) => {
                  const isSelected = selectedPlan === plan.id;
                  return (
                    <button
                      key={plan.id}
                      type="button"
                      onClick={() => {
                        setSelectedPlan(plan.id);
                        setFeedback(null);
                      }}
                      className={`text-left p-4 rounded-2xl border-2 transition-all cursor-pointer ${
                        isSelected
                          ? 'border-blue-600 bg-blue-50/50 shadow-sm'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 mb-1.5">
                        <span className="text-sm font-extrabold text-slate-900">{plan.name}</span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                            isSelected
                              ? 'bg-blue-600 text-white'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {plan.badge}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 leading-relaxed">
                        {plan.description}
                      </p>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Paso 2: Selección de método de pago oficial (Hosted Checkout) */}
            <section className="space-y-3">
              <h2 className="text-xs font-extrabold uppercase tracking-wider text-slate-500">
                2. Elige tu pasarela de pago segura
              </h2>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                {PAYMENT_PROVIDERS.map((provider) => {
                  const isSelected = selectedProvider === provider.id;
                  const isPayPal = provider.id === 'paypal';
                  return (
                    <button
                      key={provider.id}
                      type="button"
                      onClick={() => {
                        setSelectedProvider(provider.id);
                        setFeedback(null);
                      }}
                      className={`text-left p-4 rounded-2xl border-2 transition-all cursor-pointer flex flex-col justify-between gap-3 ${
                        isSelected
                          ? isPayPal
                            ? 'border-blue-600 bg-blue-50/40 shadow-sm'
                            : 'border-amber-500 bg-amber-50/40 shadow-sm'
                          : 'border-slate-200 bg-white hover:border-slate-300'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-2.5">
                          <div
                            className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                              isPayPal
                                ? 'bg-blue-100 text-blue-700'
                                : 'bg-amber-100 text-amber-700'
                            }`}
                          >
                            {isPayPal ? (
                              <CreditCard className="w-5 h-5" />
                            ) : (
                              <Wallet className="w-5 h-5" />
                            )}
                          </div>
                          <div>
                            <div className="text-xs sm:text-sm font-extrabold text-slate-900">
                              {provider.name}
                            </div>
                            <div className="text-[11px] font-semibold text-slate-500">
                              {provider.cardsLabel}
                            </div>
                          </div>
                        </div>

                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                            isSelected
                              ? isPayPal
                                ? 'bg-blue-600 text-white'
                                : 'bg-amber-500 text-white'
                              : 'bg-slate-100 text-slate-600'
                          }`}
                        >
                          {provider.badge}
                        </span>
                      </div>

                      <p className="text-[11px] text-slate-600 leading-relaxed">
                        {provider.description}
                      </p>

                      <div className="flex items-center gap-1.5 text-[10px] font-mono text-slate-500 pt-2 border-t border-slate-100">
                        <Lock className="w-3 h-3 text-emerald-600" />
                        <span>Redirección oficial verificada: https://{provider.redirectDomain}</span>
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>

            {/* Acción principal y verificación */}
            <div className="pt-2 flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
              <button
                ref={payButtonRef}
                type="button"
                disabled={processing || Boolean(securityThreat)}
                onClick={handleProceedToCheckout}
                className="flex-1 py-3.5 px-5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 disabled:opacity-50 disabled:cursor-not-allowed text-white font-extrabold text-xs sm:text-sm rounded-2xl transition-all shadow-lg shadow-blue-500/25 hover:shadow-xl hover:shadow-blue-500/30 flex items-center justify-center gap-2 cursor-pointer"
              >
                {processing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Validando pasarela segura...</span>
                  </>
                ) : (
                  <>
                    <Lock className="w-4 h-4" />
                    <span>
                      Pagar {activePlan?.name} con {activeProvider?.shortName}
                    </span>
                    <ExternalLink className="w-3.5 h-3.5 opacity-80" />
                  </>
                )}
              </button>

              <button
                type="button"
                disabled={verifying}
                onClick={handleVerifyStatus}
                className="py-3.5 px-4 bg-slate-100 hover:bg-slate-200/80 text-slate-800 font-bold text-xs rounded-2xl transition-colors flex items-center justify-center gap-2 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${verifying ? 'animate-spin' : ''}`} />
                <span>{verifying ? 'Verificando...' : 'Ya pagué, verificar'}</span>
              </button>
            </div>

            {/* Panel de garantías de seguridad anti-overlay */}
            <div className="p-4 rounded-2xl bg-emerald-50/70 border border-emerald-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="w-5 h-5 text-emerald-600 shrink-0 mt-0.5" />
                <div className="text-[11px] text-emerald-950 space-y-0.5">
                  <div className="font-extrabold">
                    Escudo Anti-Overlay y Pago Blindado Activo
                  </div>
                  <p className="text-emerald-800 leading-relaxed">
                    Optimus360 nunca solicita ni almacena datos de tu tarjeta en esta página. El
                    cobro ocurre en el dominio oficial cifrado de{' '}
                    <strong>{activeProvider?.redirectDomain}</strong>, con bloqueo estricto de
                    iframes externos y protección activa contra modales superpuestos.
                  </p>
                </div>
              </div>
              {blockedAttempts > 0 && (
                <span className="text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-200 px-2.5 py-1 rounded-full shrink-0">
                  {blockedAttempts} bloqueo(s) externo(s)
                </span>
              )}
            </div>
          </div>
        </div>
      </main>

      <footer className="max-w-4xl w-full mx-auto pt-4 text-center text-[11px] text-slate-400">
        Protegido con CSP estricto, Anti-Clickjacking y Hosted Checkout • Optimus360
      </footer>
    </div>
  );
}
