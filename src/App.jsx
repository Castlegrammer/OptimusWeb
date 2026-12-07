import React, { useState, useEffect, useMemo, useCallback } from 'react';
import DashboardLayout from './components/dashboard/DashboardLayout';
import LoginScreen from './components/LoginScreen';
import SubscriptionExpiredScreen from './components/SubscriptionExpiredScreen';
import api, { SUBSCRIPTION_EXPIRED_EVENT } from './services/api';
import { evaluateSubscription } from './utils/subscription';
import { initSavedTheme } from './utils/appSettings';
import { Loader2 } from 'lucide-react';

function isRenewalHash() {
  if (typeof window === 'undefined') return false;
  const hashSlug = window.location.hash.replace(/^#\/?|\/+$/g, '').toLowerCase();
  return hashSlug === 'suscripcion';
}

export default function App() {
  const [isChecking, setIsChecking] = useState(true);
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [currentUser, setCurrentUser] = useState(() => api.auth.getUser());
  const [forcedExpired, setForcedExpired] = useState(false);
  const [showRenewalView, setShowRenewalView] = useState(() => isRenewalHash());
  const [paymentReturnNotice, setPaymentReturnNotice] = useState(null);
  const [clockTick, setClockTick] = useState(0);

  // Aplicar tema guardado (Claro / Oscuro) al iniciar y al cambiar de usuario
  useEffect(() => {
    initSavedTheme(currentUser);
  }, [currentUser]);

  const mergeSubscriptionData = useCallback((user, subStatus) => {
    if (!user) return null;
    if (!subStatus || typeof subStatus !== 'object') return user;
    return {
      ...user,
      suscripcion: {
        ...(user.suscripcion || {}),
        ...subStatus,
      },
    };
  }, []);

  const refreshSubscriptionStatus = useCallback(async () => {
    const [freshUser, subStatus] = await Promise.all([
      api.auth.verifySession(),
      api.subscription.getStatus(),
    ]);
    const baseUser = freshUser || api.auth.getUser();
    const mergedUser = mergeSubscriptionData(baseUser, subStatus);
    if (mergedUser) {
      api.auth.setUser(mergedUser);
      setCurrentUser(mergedUser);
    }
    const evaluated = evaluateSubscription(mergedUser, false);
    if (!evaluated.isExpired) {
      setForcedExpired(false);
      setShowRenewalView(false);
    }
    return evaluated;
  }, [mergeSubscriptionData]);

  useEffect(() => {
    async function checkAuth() {
      try {
        const params = new URLSearchParams(window.location.search);
        const urlToken = params.get('token');
        const paymentStatus = params.get('payment_status');
        const sessionId = params.get('session_id');

        if (urlToken) {
          localStorage.setItem('optimus360_auth_token', urlToken);
        }

        if (paymentStatus) {
          if (paymentStatus === 'success') {
            setPaymentReturnNotice({
              type: 'success',
              title: 'Pago recibido',
              text: 'Estamos verificando la acreditación de tu suscripción con la pasarela.',
            });
          } else if (paymentStatus === 'cancelled') {
            setPaymentReturnNotice({
              type: 'warning',
              title: 'Pago cancelado',
              text: 'No se realizó ningún cargo. Puedes intentarlo nuevamente cuando desees.',
            });
          }
        }

        if (urlToken || paymentStatus || sessionId) {
          window.history.replaceState({}, document.title, window.location.pathname);
        }

        const token = api.auth.getToken();
        if (!token) {
          setIsAuthenticated(false);
          setCurrentUser(null);
          setIsChecking(false);
          return;
        }

        // Si ya hay usuario en cache / token decodificado, cargarlo de inmediato
        const cachedUser = api.auth.getUser();
        if (cachedUser) {
          setCurrentUser(cachedUser);
        }

        // Si regresamos de un Hosted Checkout con session_id, verificar pago primero
        if (sessionId) {
          await api.subscription.verifyPayment(sessionId);
        }

        // Validar token, usuario y estado de suscripción con la API
        const [user, subStatus] = await Promise.all([
          api.auth.verifySession(),
          api.subscription.getStatus(),
        ]);

        const activeUser = mergeSubscriptionData(user || cachedUser, subStatus);
        if (activeUser) {
          api.auth.setUser(activeUser);
          setCurrentUser(activeUser);
          setIsAuthenticated(true);
        } else {
          setIsAuthenticated(false);
          setCurrentUser(null);
        }
      } catch (err) {
        if (!api.auth.getToken()) {
          setIsAuthenticated(false);
          setCurrentUser(null);
        }
      } finally {
        setIsChecking(false);
      }
    }

    checkAuth();
  }, [mergeSubscriptionData]);

  // Escuchar bloqueo instantáneo por HTTP 402 / 403 desde cualquier módulo
  useEffect(() => {
    const handleSubExpired = () => {
      setForcedExpired(true);
    };
    window.addEventListener(SUBSCRIPTION_EXPIRED_EVENT, handleSubExpired);
    return () => window.removeEventListener(SUBSCRIPTION_EXPIRED_EVENT, handleSubExpired);
  }, []);

  // Re-evaluar vigencia cada 60 segundos mientras la sesión esté abierta
  useEffect(() => {
    if (!isAuthenticated) return undefined;
    const timer = window.setInterval(() => {
      setClockTick((t) => t + 1);
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [isAuthenticated]);

  // Sincronizar vista #/suscripcion con botón Atrás/Adelante del navegador (sin 404 en recargas)
  useEffect(() => {
    const handleHashChange = () => {
      setShowRenewalView(isRenewalHash());
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  const openRenewalView = useCallback(() => {
    if (!isRenewalHash()) {
      window.location.hash = '#/suscripcion';
    }
    setShowRenewalView(true);
  }, []);

  const closeRenewalView = useCallback(() => {
    if (isRenewalHash()) {
      window.location.hash = '#/inicio';
    }
    setShowRenewalView(false);
  }, []);

  const subscription = useMemo(
    () => evaluateSubscription(currentUser, forcedExpired),
    [currentUser, forcedExpired, clockTick]
  );

  const handleLogout = () => {
    api.auth.logout();
    setCurrentUser(null);
    setIsAuthenticated(false);
    setForcedExpired(false);
    setShowRenewalView(false);
    setPaymentReturnNotice(null);
    if (window.location.hash) {
      window.history.replaceState({}, '', window.location.pathname);
    }
  };

  const handleLoginSuccess = async (user) => {
    const baseUser = user || api.auth.getUser();
    setForcedExpired(false);
    setShowRenewalView(false);
    setCurrentUser(baseUser);
    setIsAuthenticated(true);

    // Consultar estado de suscripción en segundo plano sin bloquear el login
    try {
      const subStatus = await api.subscription.getStatus();
      if (subStatus) {
        const merged = mergeSubscriptionData(baseUser, subStatus);
        api.auth.setUser(merged);
        setCurrentUser(merged);
      }
    } catch {
      // Silencioso: se usa la evaluación por fecha/tipo del usuario
    }
  };

  if (isChecking) {
    return (
      <div className="min-h-screen bg-[#f8fafc] flex flex-col justify-center items-center p-4">
        <div className="flex flex-col items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-blue-600 via-indigo-600 to-blue-500 text-white font-extrabold flex items-center justify-center text-base shadow-md shadow-blue-500/25">
            360
          </div>
          <div className="flex items-center gap-2 text-slate-600 text-xs font-semibold">
            <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
            <span>Validando sesión...</span>
          </div>
        </div>
      </div>
    );
  }

  if (!isAuthenticated) {
    return <LoginScreen onLoginSuccess={handleLoginSuccess} />;
  }

  // Pantalla completa bloqueante cuando la suscripción venció (desmonta el Dashboard del DOM)
  if (subscription.isExpired || showRenewalView) {
    return (
      <SubscriptionExpiredScreen
        user={currentUser}
        subscription={subscription}
        onLogout={handleLogout}
        onRefreshSubscription={refreshSubscriptionStatus}
        onReturnToDashboard={subscription.isExpired ? null : closeRenewalView}
        paymentReturnNotice={paymentReturnNotice}
      />
    );
  }

  return (
    <DashboardLayout
      user={currentUser}
      subscription={subscription}
      onOpenSubscription={openRenewalView}
      onUpdateUser={(updated) => setCurrentUser(updated)}
      onLogout={handleLogout}
    />
  );
}
