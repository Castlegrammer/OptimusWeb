import React, { useState, useEffect } from 'react';
import {
  Settings,
  Sun,
  Moon,
  Percent,
  CheckCircle2,
  RotateCcw,
  Save,
  Receipt,
  Sparkles,
  Info,
  DollarSign,
  Users,
} from 'lucide-react';
import api from '../../services/api';
import UsuariosLocalPanel from './UsuariosLocalPanel';
import { getUserPermissions } from '../../utils/permissions';
import {
  DEFAULT_APP_SETTINGS,
  getUserSettingsKey,
  getAppSettings,
  saveAppSettings,
  calculateSaleTaxes,
  normalizeRate,
} from '../../utils/appSettings';

const IVA_PRESETS = [
  { label: '0% Exento', value: 0 },
  { label: '8% Reducido', value: 8 },
  { label: '16% General', value: 16 },
];

const IGTF_PRESETS = [
  { label: '0% Exento', value: 0 },
  { label: '2%', value: 2 },
  { label: '3% Estándar VE', value: 3 },
];

export default function ConfiguracionModule({ bcvRate = 884.75 }) {
  const currentUser = api.auth.getUser();
  const permissions = getUserPermissions(currentUser);
  const userKey = getUserSettingsKey(currentUser);

  const [activeTab, setActiveTab] = useState('general'); // 'general' | 'usuarios'
  const [settings, setSettings] = useState(() => getAppSettings(userKey));
  const [ivaInput, setIvaInput] = useState(() => String(getAppSettings(userKey).ivaRate));
  const [igtfInput, setIgtfInput] = useState(() => String(getAppSettings(userKey).igtfRate));
  const [sampleAmount, setSampleAmount] = useState('100');
  const [samplePayment, setSamplePayment] = useState('Efectivo Divisas');
  const [toast, setToast] = useState(null);

  useEffect(() => {
    const loaded = getAppSettings(userKey);
    setSettings(loaded);
    setIvaInput(String(loaded.ivaRate));
    setIgtfInput(String(loaded.igtfRate));
  }, [userKey]);

  const showNotification = (message) => {
    setToast(message);
    setTimeout(() => setToast(null), 3500);
  };

  // Cambio instantáneo de tema con guardado inmediato
  const handleSelectTheme = (nextTheme) => {
    const updated = saveAppSettings({ ...settings, theme: nextTheme }, userKey);
    setSettings(updated);
    showNotification(
      nextTheme === 'dark' ? 'Modo oscuro activado.' : 'Modo claro activado.'
    );
  };

  const handleSaveTaxes = (e) => {
    e.preventDefault();
    const nextIva = normalizeRate(ivaInput, 16);
    const nextIgtf = normalizeRate(igtfInput, 3);
    const updated = saveAppSettings(
      {
        ...settings,
        ivaRate: nextIva,
        igtfRate: nextIgtf,
      },
      userKey
    );
    setSettings(updated);
    setIvaInput(String(updated.ivaRate));
    setIgtfInput(String(updated.igtfRate));
    showNotification('Configuración de impuestos (IVA e IGTF) guardada correctamente.');
  };

  const handleResetDefaults = () => {
    const reset = saveAppSettings({ ...DEFAULT_APP_SETTINGS }, userKey);
    setSettings(reset);
    setIvaInput(String(reset.ivaRate));
    setIgtfInput(String(reset.igtfRate));
    showNotification('Configuración restablecida a valores predeterminados.');
  };

  const previewSettings = {
    ...settings,
    ivaRate: normalizeRate(ivaInput, settings.ivaRate),
    igtfRate: normalizeRate(igtfInput, settings.igtfRate),
  };

  const previewCalc = calculateSaleTaxes(
    parseFloat(sampleAmount) || 0,
    samplePayment,
    previewSettings
  );

  return (
    <div className="space-y-6 max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white/95 backdrop-blur-xs p-5 sm:p-6 rounded-3xl border border-slate-200/80 shadow-xs">
        <div className="flex items-center gap-3">
          <div className="w-11 h-11 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-blue-500/20 shrink-0">
            <Settings className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-base font-extrabold text-slate-900">Configuración del Sistema</h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Personaliza la apariencia (Modo Claro / Oscuro) y los porcentajes fiscales de IVA e IGTF para tu punto de venta.
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleResetDefaults}
          className="px-3.5 py-2 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold flex items-center gap-1.5 transition-colors self-start sm:self-auto cursor-pointer"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Restablecer</span>
        </button>
      </div>

      {/* Tabs de Configuración (solo Administrador ve Usuarios y Cajeros) */}
      {permissions.canManageUsers && (
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
          <button
            type="button"
            onClick={() => setActiveTab('general')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs font-bold transition-all cursor-pointer ${
              activeTab === 'general'
                ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-md shadow-blue-500/20'
                : 'bg-white hover:bg-slate-100 text-slate-600 border border-slate-200'
            }`}
          >
            <Sparkles className="w-4 h-4" />
            <span>Tema e Impuestos (IVA / IGTF)</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('usuarios')}
            className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs font-bold transition-all cursor-pointer ${
              activeTab === 'usuarios'
                ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-md shadow-blue-500/20'
                : 'bg-white hover:bg-slate-100 text-slate-600 border border-slate-200'
            }`}
          >
            <Users className="w-4 h-4" />
            <span>Usuarios y Cajeros por Local</span>
          </button>
        </div>
      )}

      {activeTab === 'usuarios' && permissions.canManageUsers && (
        <UsuariosLocalPanel onNotify={showNotification} />
      )}

      {activeTab === 'general' && (<>
      {/* SECCIÓN 1: APARIENCIA Y TEMAS */}
      <div className="bg-white/95 rounded-3xl border border-slate-200/80 p-5 sm:p-6 shadow-xs space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-blue-600" />
              <span>Apariencia y Tema</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Elige cómo prefieres visualizar Optimus360. El cambio se aplica al instante en toda la aplicación.
            </p>
          </div>
          <span className="px-2.5 py-1 rounded-full text-[11px] font-bold bg-blue-50 text-blue-700 border border-blue-200">
            {settings.theme === 'dark' ? 'Modo Oscuro activo' : 'Modo Claro activo'}
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {/* Opción Modo Claro */}
          <button
            type="button"
            onClick={() => handleSelectTheme('light')}
            className={`group p-4 rounded-3xl border-2 text-left transition-all cursor-pointer ${
              settings.theme === 'light'
                ? 'border-blue-600 bg-blue-50/40 ring-4 ring-blue-500/10'
                : 'border-slate-200 hover:border-slate-300 bg-white'
            }`}
          >
            {/* Miniatura Visual Claro */}
            <div className="rounded-2xl border border-slate-200 overflow-hidden mb-3.5 shadow-2xs" style={{ backgroundColor: '#f8fafc' }}>
              <div className="h-6 px-3 flex items-center justify-between border-b border-slate-200" style={{ backgroundColor: '#ffffff' }}>
                <div className="flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-blue-500" />
                  <span className="w-10 h-1.5 rounded-full bg-slate-200" />
                </div>
                <span className="w-8 h-2 rounded-full bg-emerald-200" />
              </div>
              <div className="p-3 grid grid-cols-3 gap-2">
                <div className="h-10 rounded-xl border border-slate-200" style={{ backgroundColor: '#ffffff' }} />
                <div className="h-10 rounded-xl border border-slate-200" style={{ backgroundColor: '#ffffff' }} />
                <div className="h-10 rounded-xl border border-slate-200" style={{ backgroundColor: '#ffffff' }} />
              </div>
            </div>

            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-amber-100 text-amber-600 flex items-center justify-center">
                  <Sun className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-xs font-extrabold text-slate-900">Modo Claro</div>
                  <div className="text-[11px] text-slate-500">Luminoso, limpio y clásico</div>
                </div>
              </div>
              {settings.theme === 'light' && (
                <CheckCircle2 className="w-5 h-5 text-blue-600 shrink-0" />
              )}
            </div>
          </button>

          {/* Opción Modo Oscuro */}
          <button
            type="button"
            onClick={() => handleSelectTheme('dark')}
            className={`group p-4 rounded-3xl border-2 text-left transition-all cursor-pointer ${
              settings.theme === 'dark'
                ? 'border-blue-500 bg-blue-50/40 ring-4 ring-blue-500/15'
                : 'border-slate-200 hover:border-slate-300 bg-white'
            }`}
          >
            {/* Miniatura Visual Oscuro */}
            <div className="rounded-2xl border overflow-hidden mb-3.5 shadow-2xs" style={{ backgroundColor: '#09090b', borderColor: '#27272a' }}>
              <div className="h-6 px-3 flex items-center justify-between border-b" style={{ backgroundColor: '#141417', borderColor: '#27272a' }}>
                <div className="flex items-center gap-1">
                  <span className="w-2 h-2 rounded-full bg-zinc-400" />
                  <span className="w-10 h-1.5 rounded-full" style={{ backgroundColor: '#3f3f46' }} />
                </div>
                <span className="w-8 h-2 rounded-full" style={{ backgroundColor: 'rgba(16,185,129,0.4)' }} />
              </div>
              <div className="p-3 grid grid-cols-3 gap-2">
                <div className="h-10 rounded-xl border" style={{ backgroundColor: '#141417', borderColor: '#27272a' }} />
                <div className="h-10 rounded-xl border" style={{ backgroundColor: '#141417', borderColor: '#27272a' }} />
                <div className="h-10 rounded-xl border" style={{ backgroundColor: '#141417', borderColor: '#27272a' }} />
              </div>
            </div>

            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-indigo-100 text-indigo-700 flex items-center justify-center">
                  <Moon className="w-5 h-5" />
                </div>
                <div>
                  <div className="text-xs font-extrabold text-slate-900">Modo Oscuro</div>
                  <div className="text-[11px] text-slate-500">Descansa la vista en turnos nocturnos</div>
                </div>
              </div>
              {settings.theme === 'dark' && (
                <CheckCircle2 className="w-5 h-5 text-blue-500 shrink-0" />
              )}
            </div>
          </button>
        </div>
      </div>

      {/* SECCIÓN 2: IMPUESTOS (IVA E IGTF) — Solo Administrador */}
      {permissions.canManageTaxes && (
      <form onSubmit={handleSaveTaxes} className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <div className="lg:col-span-2 bg-white/95 rounded-3xl border border-slate-200/80 p-5 sm:p-6 shadow-xs space-y-5">
          <div>
            <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
              <Percent className="w-4 h-4 text-emerald-600" />
              <span>Impuestos Fiscales (IVA e IGTF)</span>
            </h3>
            <p className="text-xs text-slate-500 mt-0.5">
              Define los porcentajes que se calcularán automáticamente en el módulo de Ventas & Caja (POS).
            </p>
          </div>

          {/* Bloque IVA */}
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-extrabold text-slate-900">IVA (Impuesto al Valor Agregado)</div>
                <p className="text-[11px] text-slate-500">Se suma sobre el subtotal de la venta.</p>
              </div>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.ivaEnabled}
                  onChange={(e) => setSettings((prev) => ({ ...prev, ivaEnabled: e.target.checked }))}
                  className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span className="text-xs font-bold text-slate-700">
                  {settings.ivaEnabled ? 'Activo' : 'Inactivo'}
                </span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {IVA_PRESETS.map((preset) => {
                const active = Number(ivaInput) === preset.value;
                return (
                  <button
                    key={preset.value}
                    type="button"
                    onClick={() => {
                      setIvaInput(String(preset.value));
                      setSettings((prev) => ({ ...prev, ivaEnabled: preset.value > 0, ivaRate: preset.value }));
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                      active
                        ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}

              <div className="flex items-center gap-1.5 ml-auto">
                <span className="text-[11px] font-bold text-slate-500">Personalizado:</span>
                <div className="relative w-24">
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    value={ivaInput}
                    onChange={(e) => setIvaInput(e.target.value)}
                    className="w-full px-3 py-1.5 pr-7 rounded-xl border border-slate-300 text-xs font-mono font-bold text-right focus:outline-none focus:border-blue-600"
                  />
                  <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">%</span>
                </div>
              </div>
            </div>
          </div>

          {/* Bloque IGTF */}
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="text-xs font-extrabold text-slate-900">IGTF (Impuesto a las Grandes Transacciones Financieras)</div>
                <p className="text-[11px] text-slate-500">Se aplica a pagos en moneda extranjera o criptoactivos.</p>
              </div>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={settings.igtfEnabled}
                  onChange={(e) => setSettings((prev) => ({ ...prev, igtfEnabled: e.target.checked }))}
                  className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span className="text-xs font-bold text-slate-700">
                  {settings.igtfEnabled ? 'Activo' : 'Inactivo'}
                </span>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {IGTF_PRESETS.map((preset) => {
                const active = Number(igtfInput) === preset.value;
                return (
                  <button
                    key={preset.value}
                    type="button"
                    onClick={() => {
                      setIgtfInput(String(preset.value));
                      setSettings((prev) => ({ ...prev, igtfEnabled: preset.value > 0, igtfRate: preset.value }));
                    }}
                    className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition-all cursor-pointer ${
                      active
                        ? 'bg-amber-600 text-white border-amber-600 shadow-xs'
                        : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}

              <div className="flex items-center gap-1.5 ml-auto">
                <span className="text-[11px] font-bold text-slate-500">Personalizado:</span>
                <div className="relative w-24">
                  <input
                    type="number"
                    min="0"
                    max="100"
                    step="0.01"
                    value={igtfInput}
                    onChange={(e) => setIgtfInput(e.target.value)}
                    className="w-full px-3 py-1.5 pr-7 rounded-xl border border-slate-300 text-xs font-mono font-bold text-right focus:outline-none focus:border-blue-600"
                  />
                  <span className="absolute right-2.5 top-1/2 -translate-y-1/2 text-xs font-bold text-slate-400">%</span>
                </div>
              </div>
            </div>

            <label className="flex items-center gap-2.5 pt-1 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.igtfApplyOnDivisasOnly}
                onChange={(e) =>
                  setSettings((prev) => ({ ...prev, igtfApplyOnDivisasOnly: e.target.checked }))
                }
                className="rounded border-slate-300 text-amber-600 focus:ring-amber-500"
              />
              <span className="text-[11px] font-semibold text-slate-600">
                Aplicar IGTF únicamente en pagos en divisas (<strong>Efectivo Divisas</strong> y <strong>Binance / Zelle</strong>)
              </span>
            </label>
          </div>

          <div className="flex items-center justify-end pt-1">
            <button
              type="submit"
              className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white text-xs font-bold flex items-center gap-2 shadow-md shadow-blue-500/20 cursor-pointer"
            >
              <Save className="w-4 h-4" />
              <span>Guardar Configuración de Impuestos</span>
            </button>
          </div>
        </div>

        {/* Simulador en Vivo */}
        <div className="bg-white/95 rounded-3xl border border-slate-200/80 p-5 shadow-xs flex flex-col justify-between gap-4">
          <div className="space-y-3.5">
            <div className="flex items-center gap-2">
              <div className="w-8 h-8 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center">
                <Receipt className="w-4 h-4" />
              </div>
              <div>
                <h4 className="text-xs font-extrabold text-slate-900">Simulador en Vivo</h4>
                <p className="text-[10px] text-slate-500">Vista previa de cálculo en POS</p>
              </div>
            </div>

            <div className="space-y-2">
              <div>
                <label className="block text-[10px] font-bold uppercase text-slate-500 mb-1">Monto base ($ USD)</label>
                <div className="relative">
                  <DollarSign className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={sampleAmount}
                    onChange={(e) => setSampleAmount(e.target.value)}
                    className="w-full pl-8 pr-3 py-2 rounded-xl border border-slate-300 text-xs font-mono font-bold"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-1.5">
                <button
                  type="button"
                  onClick={() => setSamplePayment('Efectivo Divisas')}
                  className={`py-1.5 px-2 rounded-xl text-[11px] font-bold border transition-colors cursor-pointer ${
                    samplePayment === 'Efectivo Divisas'
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-slate-50 text-slate-600 border-slate-200'
                  }`}
                >
                  Pago Divisas ($)
                </button>
                <button
                  type="button"
                  onClick={() => setSamplePayment('Pago Móvil')}
                  className={`py-1.5 px-2 rounded-xl text-[11px] font-bold border transition-colors cursor-pointer ${
                    samplePayment === 'Pago Móvil'
                      ? 'bg-blue-600 text-white border-blue-600'
                      : 'bg-slate-50 text-slate-600 border-slate-200'
                  }`}
                >
                  Pago en Bs
                </button>
              </div>
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2 text-xs">
              <div className="flex justify-between text-slate-600">
                <span>Subtotal</span>
                <span className="font-mono font-bold">${previewCalc.subtotal.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>IVA ({previewCalc.ivaRate}%)</span>
                <span className="font-mono font-bold text-blue-700">+${previewCalc.ivaAmount.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-slate-600">
                <span>IGTF ({previewCalc.igtfRate}%)</span>
                <span className="font-mono font-bold text-amber-700">+${previewCalc.igtfAmount.toFixed(2)}</span>
              </div>
              <div className="pt-2 border-t border-slate-200 flex justify-between items-baseline">
                <span className="font-extrabold text-slate-900">Total a Cobrar</span>
                <div className="text-right">
                  <div className="text-sm font-mono font-extrabold text-emerald-700">
                    ${previewCalc.total.toFixed(2)}
                  </div>
                  <div className="text-[10px] font-mono text-slate-500">
                    Bs. {(previewCalc.total * bcvRate).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div className="p-3 rounded-2xl bg-blue-50/70 border border-blue-200/70 text-[11px] text-slate-600 flex items-start gap-2">
            <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
            <span>
              Al guardar, las nuevas ventas en <strong>Ventas & Caja</strong> aplicarán automáticamente estos porcentajes.
            </span>
          </div>
        </div>
      </form>
      )}
      </>)}

      {/* Toast */}
      {toast && (
        <div className="fixed bottom-5 right-5 z-50 px-4 py-3 rounded-2xl shadow-xl border bg-emerald-50 text-emerald-900 border-emerald-200 text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          <span>{toast}</span>
        </div>
      )}
    </div>
  );
}
