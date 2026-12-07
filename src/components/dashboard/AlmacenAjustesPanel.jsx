import React, { useState, useEffect, useMemo } from 'react';
import {
  ClipboardCheck,
  AlertTriangle,
  Plus,
  Search,
  Loader2,
  X,
  AlertCircle,
  CheckCircle2,
  Trash2,
  EyeOff,
  SlidersHorizontal,
} from 'lucide-react';
import api from '../../services/api';
import { getProductKey, getProductStockInWarehouse } from '../../utils/warehouses';

const ADJUSTMENT_TYPES = [
  { id: 'merma', label: 'Merma', badge: 'bg-amber-100 text-amber-900 border-amber-300', isNegative: true },
  { id: 'vencimiento', label: 'Vencimiento', badge: 'bg-rose-100 text-rose-800 border-rose-300', isNegative: true },
  { id: 'rotura', label: 'Rotura / Daño', badge: 'bg-rose-100 text-rose-800 border-rose-300', isNegative: true },
  { id: 'ajuste_negativo', label: 'Ajuste Negativo', badge: 'bg-amber-100 text-amber-900 border-amber-300', isNegative: true },
  { id: 'ajuste_positivo', label: 'Ajuste Positivo', badge: 'bg-emerald-100 text-emerald-800 border-emerald-300', isNegative: false },
  { id: 'conteo_fisico', label: 'Conteo Físico', badge: 'bg-blue-100 text-blue-800 border-blue-300', isNegative: false },
];

export function getAdjustmentTypeMeta(typeId) {
  return ADJUSTMENT_TYPES.find((t) => t.id === typeId) || ADJUSTMENT_TYPES[0];
}

export default function AlmacenAjustesPanel({
  warehouses = [],
  products = [],
  stockMap = {},
  bcvRate = 884.75,
  onDataChanged,
  onNotify,
}) {
  const [ajustes, setAjustes] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [filterWarehouse, setFilterWarehouse] = useState('todos');
  const [filterType, setFilterType] = useState('todos');
  const [search, setSearch] = useState('');

  // Modal Merma / Ajuste Individual
  const [showAdjustModal, setShowAdjustModal] = useState(false);
  const [adjWhUuid, setAdjWhUuid] = useState('');
  const [adjProdUuid, setAdjProdUuid] = useState('');
  const [adjType, setAdjType] = useState('merma');
  const [adjQty, setAdjQty] = useState('1');
  const [adjReason, setAdjReason] = useState('');
  const [adjError, setAdjError] = useState('');

  // Modal Conteo Físico Ciego
  const [showBlindModal, setShowBlindModal] = useState(false);
  const [blindWhUuid, setBlindWhUuid] = useState('');
  const [blindReason, setBlindReason] = useState('');
  const [blindSearch, setBlindSearch] = useState('');
  const [blindSelectedProd, setBlindSelectedProd] = useState('');
  const [blindCountedQty, setBlindCountedQty] = useState('');
  const [blindItems, setBlindItems] = useState([]);
  const [blindError, setBlindError] = useState('');
  const [blindResults, setBlindResults] = useState(null);

  const fetchAjustes = async () => {
    setLoading(true);
    try {
      const data = await api.almacenes.getAjustes();
      setAjustes(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Error cargando ajustes:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchAjustes();
  }, []);

  const filteredAjustes = useMemo(() => {
    const term = search.trim().toLowerCase();
    return ajustes.filter((a) => {
      if (filterWarehouse !== 'todos' && a.almacen_uuid !== filterWarehouse) return false;
      if (filterType !== 'todos' && a.tipo !== filterType) return false;
      if (term) {
        return (
          String(a.codigo || '').toLowerCase().includes(term) ||
          String(a.producto_nombre || '').toLowerCase().includes(term) ||
          String(a.almacen_nombre || '').toLowerCase().includes(term) ||
          String(a.motivo || '').toLowerCase().includes(term) ||
          String(a.responsable || '').toLowerCase().includes(term)
        );
      }
      return true;
    });
  }, [ajustes, filterWarehouse, filterType, search]);

  const openAdjustModal = () => {
    const defaultWh = warehouses.find((w) => w.es_principal)?.uuid || warehouses[0]?.uuid || '';
    setAdjWhUuid(defaultWh);
    setAdjProdUuid('');
    setAdjType('merma');
    setAdjQty('1');
    setAdjReason('');
    setAdjError('');
    setShowAdjustModal(true);
  };

  const openBlindModal = () => {
    const defaultWh = warehouses.find((w) => w.es_principal)?.uuid || warehouses[0]?.uuid || '';
    setBlindWhUuid(defaultWh);
    setBlindReason('Conteo físico periódico');
    setBlindSearch('');
    setBlindSelectedProd('');
    setBlindCountedQty('');
    setBlindItems([]);
    setBlindError('');
    setBlindResults(null);
    setShowBlindModal(true);
  };

  const selectedAdjProduct = useMemo(
    () => products.find((p) => getProductKey(p) === adjProdUuid) || null,
    [products, adjProdUuid]
  );

  const currentStockForAdj = selectedAdjProduct && adjWhUuid
    ? getProductStockInWarehouse(stockMap, selectedAdjProduct, adjWhUuid)
    : 0;

  const handleSubmitAdjust = async (e) => {
    e.preventDefault();
    setAdjError('');
    if (!adjWhUuid || !selectedAdjProduct) {
      setAdjError('Selecciona el almacén y el producto.');
      return;
    }
    if (!adjReason.trim()) {
      setAdjError('El motivo es obligatorio para registrar un ajuste o merma.');
      return;
    }
    const qty = parseFloat(adjQty);
    if (Number.isNaN(qty) || qty <= 0) {
      setAdjError('Ingresa una cantidad válida mayor a cero.');
      return;
    }

    setSaving(true);
    try {
      const res = await api.almacenes.createAjuste({
        almacen_uuid: adjWhUuid,
        producto_uuid: selectedAdjProduct.uuid || `PROD-${selectedAdjProduct.id}`,
        producto_nombre: selectedAdjProduct.nombre,
        tipo: adjType,
        cantidad: qty,
        motivo: adjReason.trim(),
        costo_unitario: Number(selectedAdjProduct.costo) || 0,
      });

      setShowAdjustModal(false);
      await fetchAjustes();
      if (onDataChanged) await onDataChanged();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('optimus:inventory_updated'));
        window.dispatchEvent(new Event('optimus:data_updated'));
      }
      if (onNotify) onNotify(res?.message || 'Ajuste de inventario registrado correctamente.');
    } catch (err) {
      setAdjError(err.message || 'No se pudo registrar el ajuste.');
    } finally {
      setSaving(false);
    }
  };

  const blindFilteredProducts = useMemo(() => {
    const term = blindSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (!term) return true;
      return (
        String(p.nombre || '').toLowerCase().includes(term) ||
        String(p.categoria || '').toLowerCase().includes(term)
      );
    });
  }, [products, blindSearch]);

  const handleAddBlindItem = () => {
    setBlindError('');
    if (!blindSelectedProd) {
      setBlindError('Selecciona un producto para contar.');
      return;
    }
    const qty = parseFloat(blindCountedQty);
    if (blindCountedQty === '' || Number.isNaN(qty) || qty < 0) {
      setBlindError('Ingresa la cantidad física contada (0 o mayor).');
      return;
    }
    const prod = products.find((p) => getProductKey(p) === blindSelectedProd);
    if (!prod) return;

    const pUuid = prod.uuid || `PROD-${prod.id}`;
    setBlindItems((prev) => {
      const exists = prev.findIndex((i) => i.producto_uuid === pUuid);
      if (exists >= 0) {
        return prev.map((i, idx) => (idx === exists ? { ...i, cantidad_contada: qty } : i));
      }
      return [
        ...prev,
        {
          producto_uuid: pUuid,
          producto_nombre: prod.nombre,
          cantidad_contada: qty,
          costo_unitario: Number(prod.costo) || 0,
        },
      ];
    });
    setBlindSelectedProd('');
    setBlindCountedQty('');
  };

  const handleSubmitBlindCount = async (e) => {
    e.preventDefault();
    setBlindError('');
    if (!blindWhUuid) {
      setBlindError('Selecciona el almacén a auditar.');
      return;
    }
    if (!blindReason.trim()) {
      setBlindError('El motivo u observación del conteo físico es obligatorio.');
      return;
    }
    if (blindItems.length === 0) {
      setBlindError('Agrega al menos un producto contado.');
      return;
    }

    setSaving(true);
    try {
      const res = await api.almacenes.createConteoFisico({
        almacen_uuid: blindWhUuid,
        motivo: blindReason.trim(),
        items: blindItems,
      });
      setBlindResults(res?.data || []);
      await fetchAjustes();
      if (onDataChanged) await onDataChanged();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('optimus:inventory_updated'));
        window.dispatchEvent(new Event('optimus:data_updated'));
      }
      if (onNotify) onNotify(res?.message || 'Conteo físico aplicado correctamente.');
    } catch (err) {
      setBlindError(err.message || 'No se pudo procesar el conteo físico.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-4">
      {/* Barra de acciones */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-3 bg-white/95 p-4 rounded-3xl border border-slate-200/80 shadow-xs">
        <div>
          <h3 className="text-xs font-extrabold text-slate-900">Ajustes, Mermas y Conteo Físico Ciego</h3>
          <p className="text-[11px] text-slate-500 mt-0.5">
            Registra pérdidas, vencimientos, roturas o auditorías físicas por local con motivo obligatorio y traza en Kardex.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={openBlindModal}
            className="px-3.5 py-2 rounded-2xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <EyeOff className="w-3.5 h-3.5 text-blue-600" />
            <span>Conteo Físico Ciego</span>
          </button>

          <button
            type="button"
            onClick={openAdjustModal}
            className="px-4 py-2 rounded-2xl bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-700 hover:to-orange-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-md shadow-amber-500/20 cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>Registrar Merma / Ajuste</span>
          </button>
        </div>
      </div>

      {/* Filtros */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <select
            value={filterWarehouse}
            onChange={(e) => setFilterWarehouse(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700"
          >
            <option value="todos">Todos los Almacenes</option>
            {warehouses.map((w) => (
              <option key={w.uuid} value={w.uuid}>{w.nombre}</option>
            ))}
          </select>

          <select
            value={filterType}
            onChange={(e) => setFilterType(e.target.value)}
            className="px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700"
          >
            <option value="todos">Todos los Tipos</option>
            {ADJUSTMENT_TYPES.map((t) => (
              <option key={t.id} value={t.id}>{t.label}</option>
            ))}
          </select>
        </div>

        <div className="relative w-full md:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar por #AJ, producto o motivo..."
            className="w-full bg-white border border-slate-300/80 rounded-2xl pl-10 pr-4 py-2 text-xs"
          />
        </div>
      </div>

      {/* Tabla de historial */}
      <div className="bg-white/95 rounded-3xl border border-slate-200/80 overflow-hidden shadow-xs">
        {loading ? (
          <div className="p-12 text-center flex flex-col items-center gap-3 text-slate-400 text-xs">
            <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
            <span>Cargando historial de ajustes...</span>
          </div>
        ) : filteredAjustes.length === 0 ? (
          <div className="p-12 text-center text-slate-500 text-xs flex flex-col items-center gap-2">
            <ClipboardCheck className="w-8 h-8 text-slate-300" />
            <p className="font-bold text-slate-700 text-sm">No hay ajustes ni mermas registrados</p>
            <p className="text-slate-400">Usa los botones superiores para registrar mermas o ejecutar un conteo físico ciego.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200/80 text-slate-500 text-[11px] font-bold uppercase tracking-wider">
                <tr>
                  <th className="py-3.5 px-5">Código / Fecha</th>
                  <th className="py-3.5 px-4">Almacén & Producto</th>
                  <th className="py-3.5 px-4">Tipo</th>
                  <th className="py-3.5 px-4 text-center">Antes → Nuevo</th>
                  <th className="py-3.5 px-4 text-center">Diferencia</th>
                  <th className="py-3.5 px-4">Motivo / Responsable</th>
                  <th className="py-3.5 px-5 text-right">Impacto Costo</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredAjustes.map((aj) => {
                  const meta = getAdjustmentTypeMeta(aj.tipo);
                  const diff = Number(aj.diferencia) || 0;
                  return (
                    <tr key={aj.uuid} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 px-5">
                        <span className="font-mono font-extrabold text-slate-900 block">#{aj.codigo}</span>
                        <span className="text-[10px] text-slate-400">{aj.fecha}</span>
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="font-bold text-slate-900 block">{aj.producto_nombre}</span>
                        <span className="text-[10px] text-blue-700 font-semibold">{aj.almacen_nombre}</span>
                      </td>
                      <td className="py-3.5 px-4">
                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${meta.badge}`}>
                          {meta.label}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 text-center font-mono text-slate-600">
                        {aj.cantidad_anterior} → <strong className="text-slate-900">{aj.cantidad_nueva}</strong>
                      </td>
                      <td className="py-3.5 px-4 text-center font-mono font-extrabold">
                        <span className={diff >= 0 ? 'text-emerald-700' : 'text-rose-700'}>
                          {diff > 0 ? `+${diff}` : diff} uds
                        </span>
                      </td>
                      <td className="py-3.5 px-4 max-w-xs">
                        <span className="text-slate-700 block truncate" title={aj.motivo}>{aj.motivo}</span>
                        <span className="text-[10px] text-slate-400">Por: {aj.responsable || 'Administrador'}</span>
                      </td>
                      <td className="py-3.5 px-5 text-right font-mono">
                        <span className={`font-bold block ${aj.impacto_costo_usd < 0 ? 'text-rose-700' : 'text-emerald-700'}`}>
                          {aj.impacto_costo_usd > 0 ? '+' : ''}${Number(aj.impacto_costo_usd || 0).toFixed(2)}
                        </span>
                        <span className="text-[10px] text-slate-400">
                          Bs. {(Math.abs(Number(aj.impacto_costo_usd || 0)) * bcvRate).toLocaleString('es-VE', { minimumFractionDigits: 2 })}
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* MODAL MERMA / AJUSTE INDIVIDUAL */}
      {showAdjustModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">Registrar Merma o Ajuste</h3>
                  <p className="text-[11px] text-slate-500">Actualiza el stock del local y deja traza auditada en Kardex.</p>
                </div>
              </div>
              <button type="button" onClick={() => setShowAdjustModal(false)} className="p-1.5 rounded-xl text-slate-400 hover:bg-slate-100 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitAdjust} className="p-6 space-y-4">
              {adjError && (
                <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{adjError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Almacén / Local *</label>
                  <select
                    value={adjWhUuid}
                    onChange={(e) => setAdjWhUuid(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-2xl border border-slate-300 text-xs bg-white"
                  >
                    {warehouses.map((w) => (
                      <option key={w.uuid} value={w.uuid}>{w.nombre}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Tipo de Movimiento *</label>
                  <select
                    value={adjType}
                    onChange={(e) => setAdjType(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-2xl border border-slate-300 text-xs bg-white"
                  >
                    {ADJUSTMENT_TYPES.filter((t) => t.id !== 'conteo_fisico').map((t) => (
                      <option key={t.id} value={t.id}>{t.label}</option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Producto *</label>
                <select
                  value={adjProdUuid}
                  onChange={(e) => setAdjProdUuid(e.target.value)}
                  className="w-full px-3 py-2.5 rounded-2xl border border-slate-300 text-xs bg-white"
                >
                  <option value="">— Selecciona un producto —</option>
                  {products.map((p) => {
                    const pKey = getProductKey(p);
                    const st = adjWhUuid ? getProductStockInWarehouse(stockMap, p, adjWhUuid) : 0;
                    return (
                      <option key={pKey} value={pKey}>
                        {p.nombre} (Stock en local: {st} uds)
                      </option>
                    );
                  })}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    Cantidad a {adjType === 'ajuste_positivo' ? 'sumar' : 'descontar'} *
                  </label>
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    required
                    value={adjQty}
                    onChange={(e) => setAdjQty(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-2xl border border-slate-300 text-xs font-mono font-bold"
                  />
                </div>
                {selectedAdjProduct && (
                  <div className="p-2.5 rounded-2xl bg-slate-50 border border-slate-200 text-[11px]">
                    <span className="text-slate-500 block">Stock actual en local:</span>
                    <strong className="font-mono text-slate-900">{currentStockForAdj} uds</strong>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Motivo obligatorio *</label>
                <textarea
                  rows={2}
                  required
                  value={adjReason}
                  onChange={(e) => setAdjReason(e.target.value)}
                  placeholder="Ej. Producto vencido en estantería, botella rota en recepción, corrección de inventario..."
                  className="w-full px-3.5 py-2 rounded-2xl border border-slate-300 text-xs"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowAdjustModal(false)} className="px-4 py-2 rounded-2xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer">
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-amber-600 to-orange-600 hover:from-amber-700 hover:to-orange-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>Guardar Ajuste</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL CONTEO FÍSICO CIEGO */}
      {showBlindModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-2xl overflow-hidden my-auto max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-blue-100 text-blue-700 flex items-center justify-center">
                  <EyeOff className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">Conteo Físico Ciego</h3>
                  <p className="text-[11px] text-slate-500">
                    Ingresa lo contado físicamente sin ver el teórico; al finalizar se revelan y ajustan las diferencias.
                  </p>
                </div>
              </div>
              <button type="button" onClick={() => setShowBlindModal(false)} className="p-1.5 rounded-xl text-slate-400 hover:bg-slate-100 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            {blindResults ? (
              <div className="p-6 space-y-4 overflow-y-auto">
                <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs font-bold flex items-center gap-2">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>Conteo físico aplicado. Resumen de diferencias detectadas:</span>
                </div>

                <div className="border border-slate-200 rounded-2xl overflow-hidden">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-[10px] uppercase font-bold text-slate-500">
                      <tr>
                        <th className="py-2.5 px-4">Producto</th>
                        <th className="py-2.5 px-3 text-center">Teórico</th>
                        <th className="py-2.5 px-3 text-center">Contado</th>
                        <th className="py-2.5 px-3 text-center">Diferencia</th>
                        <th className="py-2.5 px-4 text-right">Impacto Costo</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {blindResults.map((r, i) => (
                        <tr key={r.producto_uuid || i}>
                          <td className="py-2.5 px-4 font-bold text-slate-900">{r.producto_nombre}</td>
                          <td className="py-2.5 px-3 text-center font-mono text-slate-600">{r.teorico}</td>
                          <td className="py-2.5 px-3 text-center font-mono font-bold text-slate-900">{r.contado}</td>
                          <td className={`py-2.5 px-3 text-center font-mono font-extrabold ${
                            r.diferencia === 0 ? 'text-slate-400' : r.diferencia > 0 ? 'text-emerald-700' : 'text-rose-700'
                          }`}>
                            {r.diferencia > 0 ? `+${r.diferencia}` : r.diferencia}
                          </td>
                          <td className="py-2.5 px-4 text-right font-mono font-bold">
                            ${Number(r.impacto_costo_usd || 0).toFixed(2)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => setShowBlindModal(false)}
                    className="px-5 py-2.5 rounded-2xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
                  >
                    Finalizar
                  </button>
                </div>
              </div>
            ) : (
              <form onSubmit={handleSubmitBlindCount} className="p-6 space-y-4 overflow-y-auto">
                {blindError && (
                  <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{blindError}</span>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Almacén a Auditar *</label>
                    <select
                      value={blindWhUuid}
                      onChange={(e) => setBlindWhUuid(e.target.value)}
                      className="w-full px-3 py-2.5 rounded-2xl border border-slate-300 text-xs bg-white"
                    >
                      {warehouses.map((w) => (
                        <option key={w.uuid} value={w.uuid}>{w.nombre}</option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Motivo / Auditoría *</label>
                    <input
                      type="text"
                      required
                      value={blindReason}
                      onChange={(e) => setBlindReason(e.target.value)}
                      placeholder="Conteo semanal, cierre de mes..."
                      className="w-full px-3.5 py-2.5 rounded-2xl border border-slate-300 text-xs"
                    />
                  </div>
                </div>

                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                  <input
                    type="text"
                    value={blindSearch}
                    onChange={(e) => setBlindSearch(e.target.value)}
                    placeholder="Filtrar producto..."
                    className="w-full bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs"
                  />

                  <div className="flex flex-col sm:flex-row gap-2">
                    <select
                      value={blindSelectedProd}
                      onChange={(e) => setBlindSelectedProd(e.target.value)}
                      className="flex-1 bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs"
                    >
                      <option value="">— Selecciona producto (stock oculto) —</option>
                      {blindFilteredProducts.map((p) => (
                        <option key={getProductKey(p)} value={getProductKey(p)}>
                          {p.nombre} ({p.categoria || 'General'})
                        </option>
                      ))}
                    </select>

                    <input
                      type="number"
                      min="0"
                      step="any"
                      value={blindCountedQty}
                      onChange={(e) => setBlindCountedQty(e.target.value)}
                      placeholder="Contado"
                      className="w-full sm:w-28 bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs font-mono font-bold text-center"
                    />

                    <button
                      type="button"
                      onClick={handleAddBlindItem}
                      className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Anotar</span>
                    </button>
                  </div>

                  {blindItems.length > 0 && (
                    <div className="bg-white rounded-2xl border border-slate-200 divide-y divide-slate-100">
                      {blindItems.map((it) => (
                        <div key={it.producto_uuid} className="px-3.5 py-2 flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-800">{it.producto_nombre}</span>
                          <div className="flex items-center gap-3">
                            <span className="font-mono font-extrabold text-blue-700">{it.cantidad_contada} uds contadas</span>
                            <button
                              type="button"
                              onClick={() => setBlindItems((prev) => prev.filter((x) => x.producto_uuid !== it.producto_uuid))}
                              className="text-slate-400 hover:text-rose-600 cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                <div className="flex items-center justify-end gap-2 pt-2">
                  <button type="button" onClick={() => setShowBlindModal(false)} className="px-4 py-2 rounded-2xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer">
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={saving || blindItems.length === 0}
                    className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                  >
                    {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                    <span>Procesar Conteo y Ajustar ({blindItems.length})</span>
                  </button>
                </div>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
