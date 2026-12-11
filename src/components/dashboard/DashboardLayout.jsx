import React, { useState, useEffect } from 'react';
import Sidebar from './Sidebar';
import OverviewModule from './OverviewModule';
import VentasModule from './VentasModule';
import ComprasModule from './ComprasModule';
import GastosModule from './GastosModule';
import InventarioModule from './InventarioModule';
import AlmacenesModule from './AlmacenesModule';
import ConfiguracionModule from './ConfiguracionModule';
import ReportesModule from './ReportesModule';
import ClientesModule from './ClientesModule';
import ProveedoresModule from './ProveedoresModule';
import ChangeCalculatorModal from './ChangeCalculatorModal';
import UserProfileDropdown from './UserProfileDropdown';
import { Menu, Calculator, Clock, CreditCard } from 'lucide-react';
import { formatSubscriptionDate } from '../../utils/subscription';
import { getUserPermissions } from '../../utils/permissions';

const VALID_MODULES = new Set([
  'inicio',
  'ventas',
  'compras',
  'gastos',
  'inventario',
  'almacenes',
  'configuracion',
  'reportes',
  'clientes',
  'proveedores',
]);

function normalizeModuleSlug(slug) {
  if (slug === 'productos' || slug === 'categorias') return 'almacenes';
  return slug;
}

function getModuleFromHash() {
  if (typeof window === 'undefined') return 'inicio';
  const rawSlug = window.location.hash.replace(/^#\/?|\/+$/g, '').toLowerCase();
  const slug = normalizeModuleSlug(rawSlug);
  if (VALID_MODULES.has(slug)) return slug;
  return 'inicio';
}

export default function DashboardLayout({
  user,
  subscription,
  onOpenSubscription,
  onUpdateUser,
  onLogout,
}) {
  const permissions = getUserPermissions(user);
  const [currentModule, setCurrentModuleState] = useState(() => {
    const initial = getModuleFromHash();
    return permissions.allowedModules.has(initial) ? initial : permissions.defaultModule;
  });
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [showCalculator, setShowCalculator] = useState(false);
  const [almacenesResetKey, setAlmacenesResetKey] = useState(0);

  const setCurrentModule = (nextModule) => {
    const normalized = normalizeModuleSlug(nextModule);
    const requested = VALID_MODULES.has(normalized) ? normalized : permissions.defaultModule;
    const target = permissions.allowedModules.has(requested) ? requested : permissions.defaultModule;
    if (target === 'almacenes' && currentModule === 'almacenes') {
      setAlmacenesResetKey((k) => k + 1);
    }
    setCurrentModuleState(target);
    const nextHash = `#/${target}`;
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash;
    }
  };

  useEffect(() => {
    if (!permissions.allowedModules.has(currentModule)) {
      setCurrentModule(permissions.defaultModule);
    }
  }, [user?.es_subusuario, user?.tipo]);

  useEffect(() => {
    const handleHashChange = () => {
      const rawSlug = window.location.hash.replace(/^#\/?|\/+$/g, '').toLowerCase();
      const slug = normalizeModuleSlug(rawSlug);
      if (VALID_MODULES.has(slug) && permissions.allowedModules.has(slug)) {
        setCurrentModuleState(slug);
      } else {
        setCurrentModuleState(permissions.defaultModule);
      }
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, [permissions.defaultModule]);

  // Tasas en vivo compartidas en todo el sistema
  const [rates, setRates] = useState({
    dolarBcv: 884.75,
    euroBcv: 993.21,
    usdt: 1000.60,
  });

  // Consultar tasas en vivo al iniciar
  useEffect(() => {
    const fetchLiveRates = async () => {
      try {
        const [dolaresRes, eurosRes] = await Promise.all([
          fetch('https://ve.dolarapi.com/v1/dolares'),
          fetch('https://ve.dolarapi.com/v1/euros'),
        ]);

        if (dolaresRes.ok && eurosRes.ok) {
          const dolares = await dolaresRes.json();
          const euros = await eurosRes.json();

          const bcv = dolares.find((d) => d.fuente === 'oficial')?.promedio || rates.dolarBcv;
          const paralelo = dolares.find((d) => d.fuente === 'paralelo')?.promedio || rates.usdt;
          const euro = euros.find((e) => e.fuente === 'oficial')?.promedio || rates.euroBcv;

          setRates({
            dolarBcv: bcv,
            euroBcv: euro,
            usdt: paralelo,
          });
        }
      } catch (err) {
        console.warn('Usando tasas locales por defecto:', err);
      }
    };

    fetchLiveRates();
  }, []);

  const bcvRate = rates.dolarBcv;

  const moduleTitles = {
    inicio: 'Panel General & KPIs',
    ventas: 'Ventas & Facturación',
    compras: 'Compras de Mercancía',
    gastos: 'Gastos Operativos & Recurrentes',
    productos: 'Catálogo de Productos',
    categorias: 'Categorías',
    inventario: 'Control de Inventario & Stock',
    almacenes: 'Almacenes, Locales & Traslados',
    configuracion: 'Configuración (Tema e Impuestos)',
    reportes: 'Reportes & Cierre de Caja',
    clientes: 'Clientes & Libreta de Fiado',
    proveedores: 'Proveedores & Cuentas por Pagar',
  };

  return (
    <div className="min-h-screen bg-[#f8fafc] text-slate-900 flex font-sans antialiased selection:bg-blue-600 selection:text-white">
      
      {/* Sidebar Navigation filtrada por permisos del rol */}
      <Sidebar
        currentModule={currentModule}
        onChangeModule={setCurrentModule}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        onOpenCalculator={() => setShowCalculator(true)}
        allowedModules={permissions.allowedModules}
      />

      {/* Main Panel Content Area */}
      <div className="flex-1 md:pl-64 flex flex-col min-w-0">
        
        {/* Top Navbar */}
        <header className="h-16 bg-white/90 backdrop-blur-md border-b border-slate-200/80 px-4 sm:px-8 flex items-center justify-between sticky top-0 z-30 shadow-2xs">
          <div className="flex items-center gap-3">
            <button
              onClick={() => setMobileSidebarOpen(true)}
              className="p-2 rounded-xl text-slate-600 hover:text-slate-950 hover:bg-slate-100 md:hidden"
            >
              <Menu className="w-5 h-5" />
            </button>

            <div>
              <div className="text-[10px] text-blue-600 font-bold uppercase tracking-wider flex items-center gap-1.5">
                <span>Optimus360</span>
                <span className="text-slate-300">•</span>
                <span className="text-slate-400 capitalize">{currentModule}</span>
              </div>
              <h1 className="text-sm font-extrabold text-slate-900 tracking-tight">
                {moduleTitles[currentModule]}
              </h1>
            </div>
          </div>

          {/* Quick Rates Pill & User Actions */}
          <div className="flex items-center gap-2.5">
            
            {/* Botón Destacado: Calculadora de Vuelto Multitasa */}
            <button
              onClick={() => setShowCalculator(true)}
              className="flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 rounded-xl transition-all shadow-md shadow-emerald-500/20 hover:shadow-lg hover:shadow-emerald-500/30"
              title="Abrir calculadora de vuelto con múltiples tasas"
            >
              <Calculator className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Calculadora Vuelto</span>
              <span className="sm:hidden">Vuelto</span>
            </button>

            {/* Pastilla de Tasa BCV */}
            <div className="hidden lg:flex items-center gap-2 px-3 py-1.5 rounded-full bg-emerald-50 border border-emerald-200/80 text-xs font-mono">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shadow-[0_0_6px_rgba(16,185,129,0.8)]" />
              <span className="text-emerald-800 font-sans text-[11px] font-bold">BCV:</span>
              <strong className="text-emerald-950 font-bold">Bs. {bcvRate.toFixed(2)}</strong>
            </div>

            {/* Pastilla USDT */}
            <div className="hidden xl:flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-amber-50 border border-amber-200/80 text-xs font-mono text-amber-950">
              <span className="text-amber-800 font-sans text-[11px] font-bold">USDT:</span>
              <strong className="font-bold">Bs. {rates.usdt.toFixed(2)}</strong>
            </div>

            {/* Único punto de acceso al Usuario, Ajustes de Perfil y Cerrar Sesión */}
            <UserProfileDropdown
              user={user}
              subscription={permissions.isAdmin ? subscription : null}
              onOpenSubscription={permissions.isAdmin ? onOpenSubscription : null}
              onOpenSettings={() => setCurrentModule('configuracion')}
              onUpdateUser={onUpdateUser}
              onLogout={onLogout}
            />
          </div>
        </header>

        {/* Aviso preventivo cuando la suscripción está por vencer (<= 5 días) */}
        {subscription?.isExpiringSoon && (
          <div className="bg-amber-50 border-b border-amber-200/90 px-4 sm:px-8 py-2.5">
            <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
              <div className="flex items-center gap-2 text-amber-900 font-semibold">
                <Clock className="w-4 h-4 text-amber-600 shrink-0" />
                <span>
                  Tu suscripción ({subscription.planType}) vence{' '}
                  {subscription.daysRemaining <= 1
                    ? 'hoy'
                    : `en ${subscription.daysRemaining} días`}{' '}
                  ({formatSubscriptionDate(subscription.expiresAt)}).
                </span>
              </div>
              {onOpenSubscription && (
                <button
                  type="button"
                  onClick={onOpenSubscription}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white font-bold text-[11px] transition-colors shrink-0 cursor-pointer"
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  <span>Renovar con tarjeta / Binance</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Dynamic Module Rendering */}
        <main className="p-4 sm:p-8 flex-1 max-w-7xl w-full mx-auto">
          {currentModule === 'inicio' && <OverviewModule onNavigate={setCurrentModule} bcvRate={bcvRate} />}
          {currentModule === 'ventas' && <VentasModule bcvRate={bcvRate} onOpenCalculator={() => setShowCalculator(true)} />}
          {currentModule === 'compras' && <ComprasModule bcvRate={bcvRate} />}
          {currentModule === 'gastos' && permissions.isAdmin && <GastosModule bcvRate={bcvRate} />}
          {currentModule === 'inventario' && <InventarioModule bcvRate={bcvRate} />}
          {currentModule === 'almacenes' && <AlmacenesModule bcvRate={bcvRate} resetSignal={almacenesResetKey} />}
          {currentModule === 'configuracion' && <ConfiguracionModule bcvRate={bcvRate} />}
          {currentModule === 'reportes' && <ReportesModule bcvRate={bcvRate} />}
          {currentModule === 'clientes' && <ClientesModule bcvRate={bcvRate} usdtRate={rates.usdt} />}
          {currentModule === 'proveedores' && <ProveedoresModule bcvRate={bcvRate} />}
        </main>

      </div>

      {/* Modal Omnipresente de Calculadora de Vuelto */}
      <ChangeCalculatorModal
        isOpen={showCalculator}
        onClose={() => setShowCalculator(false)}
        rates={rates}
      />

    </div>
  );
}
