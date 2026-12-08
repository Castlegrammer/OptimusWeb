import React, { useState, useEffect, useMemo } from 'react';
import {
  Wallet,
  Plus,
  Search,
  RefreshCw,
  Calendar,
  Repeat,
  AlertTriangle,
  CheckCircle2,
  Clock,
  Paperclip,
  Eye,
  Edit2,
  Trash2,
  Download,
  Loader2,
  X,
  AlertCircle,
  FileText,
  Upload,
  Building2,
} from 'lucide-react';
import api from '../../services/api';
import ConfirmModal from '../common/ConfirmModal';
import { PAYMENT_METHODS } from '../../utils/paymentMethods';

const EXPENSE_CATEGORIES = [
  { id: 'Nómina', label: 'Nómina / Sueldos', color: 'bg-blue-500', badge: 'bg-blue-50 text-blue-800 border-blue-200' },
  { id: 'Alquiler', label: 'Alquiler / Local', color: 'bg-indigo-500', badge: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  { id: 'Servicios', label: 'Servicios (Luz, Agua, Internet)', color: 'bg-amber-500', badge: 'bg-amber-50 text-amber-900 border-amber-200' },
  { id: 'Delivery / Flete', label: 'Delivery / Flete / Transporte', color: 'bg-emerald-500', badge: 'bg-emerald-50 text-emerald-800 border-emerald-200' },
  { id: 'Mantenimiento', label: 'Mantenimiento / Equipos', color: 'bg-cyan-500', badge: 'bg-slate-100 text-slate-800 border-slate-200' },
  { id: 'Impuestos / Tasas', label: 'Impuestos / Patente / Tasas', color: 'bg-rose-500', badge: 'bg-rose-50 text-rose-800 border-rose-200' },
  { id: 'Marketing', label: 'Publicidad / Marketing', color: 'bg-purple-500', badge: 'bg-indigo-50 text-indigo-800 border-indigo-200' },
  { id: 'Otros', label: 'Otros Gastos Operativos', color: 'bg-slate-500', badge: 'bg-slate-100 text-slate-700 border-slate-200' },
];

const FREQUENCIES = [
  { id: 'semanal', label: 'Semanal (cada 7 días)' },
  { id: 'quincenal', label: 'Quincenal (cada 15 días)' },
  { id: 'mensual', label: 'Mensual' },
  { id: 'trimestral', label: 'Trimestral' },
  { id: 'anual', label: 'Anual' },
];

function getTodayIso() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

function getDaysUntilDue(dueDateStr) {
  if (!dueDateStr || !/^\d{4}-\d{2}-\d{2}/.test(dueDateStr)) return null;
  const today = new Date(`${getTodayIso()}T00:00:00`);
  const due = new Date(`${dueDateStr.slice(0, 10)}T00:00:00`);
  if (Number.isNaN(due.getTime())) return null;
  return Math.round((due.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
}

function getCategoryMeta(catId) {
  return EXPENSE_CATEGORIES.find((c) => c.id === catId) || EXPENSE_CATEGORIES[EXPENSE_CATEGORIES.length - 1];
}

export default function GastosModule({ bcvRate = 884.75 }) {
  const [gastos, setGastos] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState(null);

  // Filtros
  const [statusFilter, setStatusFilter] = useState('todos'); // 'todos' | 'pagado' | 'pendiente' | 'recurrentes'
  const [categoryFilter, setCategoryFilter] = useState('todas');
  const [warehouseFilter, setWarehouseFilter] = useState('todos');
  const [search, setSearch] = useState('');

  // Modal Crear / Editar Gasto
  const [showModal, setShowModal] = useState(false);
  const [editingGasto, setEditingGasto] = useState(null);
  const [concepto, setConcepto] = useState('');
  const [categoria, setCategoria] = useState('Servicios');
  const [montoUsd, setMontoUsd] = useState('');
  const [metodoPago, setMetodoPago] = useState(PAYMENT_METHODS[0].id);
  const [almacenUuid, setAlmacenUuid] = useState('');
  const [fecha, setFecha] = useState(getTodayIso());
  const [estado, setEstado] = useState('pagado');
  const [esRecurrente, setEsRecurrente] = useState(false);
  const [frecuencia, setFrecuencia] = useState('mensual');
  const [fechaVencimiento, setFechaVencimiento] = useState('');
  const [notas, setNotas] = useState('');
  const [receiptFile, setReceiptFile] = useState(null); // { nombre, tipo, data }
  const [removeExistingReceipt, setRemoveExistingReceipt] = useState(false);
  const [formError, setFormError] = useState('');

  // Modal Ver Comprobante
  const [viewingReceipt, setViewingReceipt] = useState(null);
  const [loadingReceipt, setLoadingReceipt] = useState(false);

  // Confirm Modal
  const [confirmState, setConfirmState] = useState(null);

  const showNotification = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4500);
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const [gRes, wRes] = await Promise.all([
        api.gastos.getAll(),
        api.almacenes.getAll(),
      ]);
      setGastos(Array.isArray(gRes) ? gRes : []);
      setWarehouses(Array.isArray(wRes) ? wRes : []);
    } catch (err) {
      console.error('Error cargando gastos:', err);
      showNotification(err.message || 'No se pudieron cargar los gastos operativos.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  // Alertas de vencimiento (gastos pendientes vencidos o por vencer en <= 5 días)
  const dueAlerts = useMemo(() => {
    return gastos
      .filter((g) => g.estado === 'pendiente' && g.fecha_vencimiento)
      .map((g) => ({
        ...g,
        daysLeft: getDaysUntilDue(g.fecha_vencimiento),
      }))
      .filter((g) => g.daysLeft !== null && g.daysLeft <= 5)
      .sort((a, b) => a.daysLeft - b.daysLeft);
  }, [gastos]);

  // KPIs
  const metrics = useMemo(() => {
    const now = new Date();
    const curMonth = now.getMonth();
    const curYear = now.getFullYear();

    let pagadosMesUsd = 0;
    let pendientesUsd = 0;
    let recurrentesCount = 0;
    let recurrentesTotalUsd = 0;
    const byCategory = {};

    for (const g of gastos) {
      const amt = Number(g.monto_usd) || 0;
      if (g.estado === 'pagado') {
        const d = g.fecha ? new Date(`${String(g.fecha).slice(0, 10)}T12:00:00`) : null;
        if (d && !Number.isNaN(d.getTime()) && d.getMonth() === curMonth && d.getFullYear() === curYear) {
          pagadosMesUsd += amt;
        }
        byCategory[g.categoria || 'Otros'] = (byCategory[g.categoria || 'Otros'] || 0) + amt;
      } else if (g.estado === 'pendiente') {
        pendientesUsd += amt;
      }
      if (g.es_recurrente && g.estado === 'pendiente') {
        recurrentesCount += 1;
        recurrentesTotalUsd += amt;
      }
    }

    const totalPagadosHistorico = Object.values(byCategory).reduce((a, b) => a + b, 0);
    const categoryBreakdown = Object.entries(byCategory)
      .map(([cat, usd]) => ({
        categoria: cat,
        usd,
        pct: totalPagadosHistorico > 0 ? (usd / totalPagadosHistorico) * 100 : 0,
        meta: getCategoryMeta(cat),
      }))
      .sort((a, b) => b.usd - a.usd);

    return {
      pagadosMesUsd,
      pendientesUsd,
      recurrentesCount,
      recurrentesTotalUsd,
      categoryBreakdown,
    };
  }, [gastos]);

  const filteredGastos = useMemo(() => {
    const term = search.trim().toLowerCase();
    return gastos.filter((g) => {
      if (statusFilter === 'pagado' && g.estado !== 'pagado') return false;
      if (statusFilter === 'pendiente' && g.estado !== 'pendiente') return false;
      if (statusFilter === 'recurrentes' && !g.es_recurrente) return false;
      if (categoryFilter !== 'todas' && g.categoria !== categoryFilter) return false;
      if (warehouseFilter !== 'todos') {
        if (warehouseFilter === 'general' && g.almacen_uuid) return false;
        if (warehouseFilter !== 'general' && g.almacen_uuid !== warehouseFilter) return false;
      }
      if (term) {
        return (
          String(g.codigo || '').toLowerCase().includes(term) ||
          String(g.concepto || '').toLowerCase().includes(term) ||
          String(g.categoria || '').toLowerCase().includes(term) ||
          String(g.notas || '').toLowerCase().includes(term)
        );
      }
      return true;
    });
  }, [gastos, statusFilter, categoryFilter, warehouseFilter, search]);

  const openCreateModal = () => {
    setEditingGasto(null);
    setConcepto('');
    setCategoria('Servicios');
    setMontoUsd('');
    setMetodoPago(PAYMENT_METHODS[0].id);
    setAlmacenUuid('');
    setFecha(getTodayIso());
    setEstado('pagado');
    setEsRecurrente(false);
    setFrecuencia('mensual');
    setFechaVencimiento('');
    setNotas('');
    setReceiptFile(null);
    setRemoveExistingReceipt(false);
    setFormError('');
    setShowModal(true);
  };

  const openEditModal = (g) => {
    setEditingGasto(g);
    setConcepto(g.concepto || '');
    setCategoria(g.categoria || 'Otros');
    setMontoUsd(String(g.monto_usd || ''));
    setMetodoPago(g.metodo_pago || PAYMENT_METHODS[0].id);
    setAlmacenUuid(g.almacen_uuid || '');
    setFecha((g.fecha || getTodayIso()).slice(0, 10));
    setEstado(g.estado || 'pagado');
    setEsRecurrente(Boolean(g.es_recurrente));
    setFrecuencia(g.frecuencia || 'mensual');
    setFechaVencimiento(g.fecha_vencimiento ? String(g.fecha_vencimiento).slice(0, 10) : '');
    setNotas(g.notas || '');
    setReceiptFile(null);
    setRemoveExistingReceipt(false);
    setFormError('');
    setShowModal(true);
  };

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 4 * 1024 * 1024) {
      setFormError('El comprobante no puede superar los 4 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setReceiptFile({
        nombre: file.name,
        tipo: file.type || 'application/octet-stream',
        data: reader.result,
      });
      setRemoveExistingReceipt(false);
      setFormError('');
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    if (!concepto.trim()) {
      setFormError('Ingresa el concepto del gasto operativo.');
      return;
    }
    const amt = parseFloat(montoUsd);
    if (Number.isNaN(amt) || amt <= 0) {
      setFormError('Ingresa un monto en USD mayor a cero.');
      return;
    }
    if ((esRecurrente || estado === 'pendiente') && !fechaVencimiento) {
      setFormError('Indica la fecha de vencimiento para gastos pendientes o recurrentes.');
      return;
    }

    const whObj = warehouses.find((w) => w.uuid === almacenUuid);
    const payload = {
      concepto: concepto.trim(),
      categoria,
      monto_usd: amt,
      metodo_pago: metodoPago,
      almacen_uuid: almacenUuid || null,
      almacen_nombre: whObj?.nombre || 'General (Empresa)',
      fecha,
      estado,
      es_recurrente: esRecurrente,
      frecuencia: esRecurrente ? frecuencia : null,
      fecha_vencimiento: fechaVencimiento || null,
      notas: notas.trim(),
      ...(receiptFile
        ? {
            comprobante_nombre: receiptFile.nombre,
            comprobante_tipo: receiptFile.tipo,
            comprobante_data: receiptFile.data,
          }
        : {}),
      ...(removeExistingReceipt ? { eliminar_comprobante: true } : {}),
    };

    setSaving(true);
    try {
      if (editingGasto) {
        await api.gastos.update(editingGasto.uuid, payload);
        showNotification(`Gasto "${payload.concepto}" actualizado.`);
      } else {
        await api.gastos.create(payload);
        showNotification(`Gasto operativo "${payload.concepto}" registrado.`);
      }
      setShowModal(false);
      await loadData();
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('optimus:data_updated'));
      }
    } catch (err) {
      setFormError(err.message || 'No se pudo guardar el gasto.');
    } finally {
      setSaving(false);
    }
  };

  const handleMarkPaid = (g) => {
    setConfirmState({
      title: `Confirmar pago de "${g.concepto}"`,
      message: g.es_recurrente
        ? `Se registrará el pago por $${Number(g.monto_usd).toFixed(2)} hoy y se programará automáticamente el próximo vencimiento (${g.frecuencia}).`
        : `Se marcará este gasto por $${Number(g.monto_usd).toFixed(2)} como pagado con fecha de hoy.`,
      confirmText: 'Sí, marcar pagado',
      variant: 'info',
      onConfirm: async () => {
        try {
          const res = await api.gastos.markPaid(g.uuid, { metodo_pago: g.metodo_pago });
          showNotification(res?.message || 'Gasto marcado como pagado.');
          await loadData();
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new Event('optimus:data_updated'));
          }
        } catch (err) {
          showNotification(err.message || 'No se pudo marcar como pagado.', 'error');
        } finally {
          setConfirmState(null);
        }
      },
    });
  };

  const handleDelete = (g) => {
    setConfirmState({
      title: `¿Eliminar gasto "${g.concepto}"?`,
      message: 'Esta acción eliminará el registro de gastos operativos.',
      confirmText: 'Sí, eliminar',
      variant: 'danger',
      onConfirm: async () => {
        try {
          await api.gastos.delete(g.uuid);
          showNotification(`Gasto "${g.concepto}" eliminado.`);
          await loadData();
        } catch (err) {
          showNotification(err.message || 'Error al eliminar gasto.', 'error');
        } finally {
          setConfirmState(null);
        }
      },
    });
  };

  const handleOpenReceipt = async (g) => {
    setLoadingReceipt(true);
    setViewingReceipt({ gasto: g, data: null });
    try {
      const res = await api.gastos.getComprobante(g.uuid);
      setViewingReceipt({ gasto: g, data: res });
    } catch (err) {
      setViewingReceipt(null);
      showNotification(err.message || 'No se pudo cargar el comprobante.', 'error');
    } finally {
      setLoadingReceipt(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white/95 backdrop-blur-xs p-5 sm:p-6 rounded-3xl border border-slate-200/80 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-extrabold text-slate-900">Gastos Operativos & Fijos Recurrentes</h2>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
              Solo Admin
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Control separado de compras de mercancía: nómina, alquiler, servicios, delivery, programación de vencimientos y comprobantes.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadData}
            disabled={loading}
            className="p-2.5 text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-2xl transition-all cursor-pointer"
            title="Actualizar gastos"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={openCreateModal}
            className="px-4 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-2xl text-xs font-bold flex items-center gap-1.5 shadow-md shadow-blue-500/20 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Registrar Gasto</span>
          </button>
        </div>
      </div>

      {/* BANNER DE ALERTAS DE VENCIMIENTO */}
      {dueAlerts.length > 0 && (
        <div className="p-4 rounded-3xl bg-amber-50 border border-amber-300/80 space-y-2.5">
          <div className="flex items-center gap-2 text-xs font-extrabold text-amber-900">
            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0" />
            <span>Alertas de Vencimiento ({dueAlerts.length} pago{dueAlerts.length === 1 ? '' : 's'} por atender)</span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            {dueAlerts.map((al) => {
              const isOverdue = al.daysLeft < 0;
              return (
                <div
                  key={al.uuid}
                  className="p-3 rounded-2xl bg-white border border-amber-200 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-slate-900 truncate">{al.concepto}</div>
                    <div className="text-[11px] flex items-center gap-1.5 mt-0.5">
                      <span className={`font-extrabold ${isOverdue ? 'text-rose-700' : 'text-amber-700'}`}>
                        {isOverdue
                          ? `Vencido hace ${Math.abs(al.daysLeft)} día(s)`
                          : al.daysLeft === 0
                            ? 'Vence HOY'
                            : `Vence en ${al.daysLeft} día(s)`}
                      </span>
                      <span className="text-slate-400">•</span>
                      <span className="font-mono font-bold text-slate-700">${Number(al.monto_usd).toFixed(2)}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => handleMarkPaid(al)}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold shrink-0 cursor-pointer"
                  >
                    Pagar
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="p-4 bg-gradient-to-br from-rose-50 via-white to-white rounded-3xl border border-rose-200/80 shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-rose-800">Pagados este Mes</span>
            <div className="w-8 h-8 rounded-xl bg-rose-600 text-white flex items-center justify-center">
              <Wallet className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl font-mono font-extrabold text-slate-900">
            ${metrics.pagadosMesUsd.toFixed(2)}
          </div>
          <div className="text-[11px] font-mono font-bold text-rose-700 mt-1">
            Bs. {(metrics.pagadosMesUsd * bcvRate).toLocaleString('es-VE', { minimumFractionDigits: 2 })}
          </div>
        </div>

        <div className="p-4 bg-gradient-to-br from-amber-50 via-white to-white rounded-3xl border border-amber-200/80 shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800">Por Pagar (Pendientes)</span>
            <div className="w-8 h-8 rounded-xl bg-amber-500 text-white flex items-center justify-center">
              <Clock className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl font-mono font-extrabold text-slate-900">
            ${metrics.pendientesUsd.toFixed(2)}
          </div>
          <div className="text-[11px] font-mono font-bold text-amber-700 mt-1">
            Bs. {(metrics.pendientesUsd * bcvRate).toLocaleString('es-VE', { minimumFractionDigits: 2 })}
          </div>
        </div>

        <div className="p-4 bg-gradient-to-br from-blue-50 via-white to-white rounded-3xl border border-blue-200/80 shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-blue-800">Fijos Recurrentes</span>
            <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center">
              <Repeat className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl font-mono font-extrabold text-slate-900">
            {metrics.recurrentesCount} <span className="text-xs font-sans font-bold text-slate-500">activos</span>
          </div>
          <div className="text-[11px] text-blue-700 font-semibold mt-1">
            Compromiso: ${metrics.recurrentesTotalUsd.toFixed(2)} USD
          </div>
        </div>

        <div className="p-4 bg-gradient-to-br from-indigo-50 via-white to-white rounded-3xl border border-indigo-200/80 shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-800">Alertas Próximas</span>
            <div className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center">
              <AlertTriangle className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl font-mono font-extrabold text-slate-900">{dueAlerts.length}</div>
          <div className="text-[11px] text-slate-500 mt-1">
            {dueAlerts.length === 0 ? 'Todo al día sin vencimientos' : 'Vencidos o próximos a 5 días'}
          </div>
        </div>
      </div>

      {/* Desglose por Categoría (si hay gastos pagados) */}
      {metrics.categoryBreakdown.length > 0 && (
        <div className="bg-white/95 rounded-3xl border border-slate-200/80 p-5 shadow-xs space-y-3">
          <h3 className="text-xs font-extrabold text-slate-900">Distribución de Gastos Pagados por Categoría</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {metrics.categoryBreakdown.slice(0, 4).map((item) => (
              <div key={item.categoria} className="p-3 rounded-2xl bg-slate-50 border border-slate-200/70 space-y-1.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-800 truncate">{item.categoria}</span>
                  <span className="font-mono font-extrabold text-slate-900">${item.usd.toFixed(2)}</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-slate-200 overflow-hidden">
                  <div className={`h-full rounded-full ${item.meta.color}`} style={{ width: `${Math.min(100, item.pct)}%` }} />
                </div>
                <div className="text-[10px] text-slate-500 font-semibold">{item.pct.toFixed(1)}% del total operativo</div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Filtros */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'todos', label: 'Todos' },
            { id: 'pagado', label: 'Pagados' },
            { id: 'pendiente', label: 'Pendientes / Programados' },
            { id: 'recurrentes', label: 'Fijos Recurrentes' },
          ].map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => setStatusFilter(c.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-bold cursor-pointer transition-all ${
                statusFilter === c.id
                  ? 'bg-slate-900 text-white shadow-xs'
                  : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
              }`}
            >
              {c.label}
            </button>
          ))}

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700"
          >
            <option value="todas">Todas las categorías</option>
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c.id} value={c.id}>{c.id}</option>
            ))}
          </select>

          {warehouses.length > 0 && (
            <select
              value={warehouseFilter}
              onChange={(e) => setWarehouseFilter(e.target.value)}
              className="px-3 py-1.5 rounded-xl border border-slate-200 bg-white text-xs font-bold text-slate-700"
            >
              <option value="todos">Todas las sedes</option>
              <option value="general">General (Empresa)</option>
              {warehouses.map((w) => (
                <option key={w.uuid} value={w.uuid}>{w.nombre}</option>
              ))}
            </select>
          )}
        </div>

        <div className="relative w-full lg:w-72">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Buscar concepto, código o nota..."
            className="w-full bg-white border border-slate-300/80 rounded-2xl pl-10 pr-4 py-2 text-xs"
          />
        </div>
      </div>

      {/* Tabla */}
      <div className="bg-white/95 rounded-3xl border border-slate-200/80 overflow-hidden shadow-xs">
        {loading ? (
          <div className="p-12 text-center flex flex-col items-center gap-3 text-slate-400 text-xs">
            <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
            <span>Cargando gastos operativos...</span>
          </div>
        ) : filteredGastos.length === 0 ? (
          <div className="p-12 text-center text-slate-500 text-xs flex flex-col items-center gap-2.5">
            <Wallet className="w-9 h-9 text-slate-300" />
            <p className="font-bold text-slate-700 text-sm">No hay gastos operativos registrados en esta vista</p>
            <p className="text-slate-400 max-w-md">
              Registra pagos de nómina, alquiler, servicios o delivery separados de tus compras de inventario y programa recordatorios mensuales.
            </p>
            <button
              type="button"
              onClick={openCreateModal}
              className="mt-1 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
            >
              + Registrar primer gasto
            </button>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200/80 text-slate-500 text-[11px] font-bold uppercase tracking-wider">
                <tr>
                  <th className="py-3.5 px-5">Código / Fecha</th>
                  <th className="py-3.5 px-4">Concepto & Categoría</th>
                  <th className="py-3.5 px-4">Vencimiento / Recurrencia</th>
                  <th className="py-3.5 px-4">Monto</th>
                  <th className="py-3.5 px-4">Estado</th>
                  <th className="py-3.5 px-4 text-center">Factura</th>
                  <th className="py-3.5 px-5 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredGastos.map((g) => {
                  const catMeta = getCategoryMeta(g.categoria);
                  const daysLeft = g.estado === 'pendiente' ? getDaysUntilDue(g.fecha_vencimiento) : null;
                  const isOverdue = daysLeft !== null && daysLeft < 0;
                  const isDueSoon = daysLeft !== null && daysLeft >= 0 && daysLeft <= 5;

                  return (
                    <tr key={g.uuid} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 px-5">
                        <span className="font-mono font-extrabold text-slate-900 block">#{g.codigo}</span>
                        <span className="text-[10px] text-slate-400">{g.fecha || '—'}</span>
                      </td>
                      <td className="py-3.5 px-4">
                        <span className="font-bold text-slate-900 block">{g.concepto}</span>
                        <div className="flex items-center gap-1.5 mt-0.5 flex-wrap">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${catMeta.badge}`}>
                            {g.categoria}
                          </span>
                          <span className="text-[10px] text-slate-400">
                            {g.almacen_nombre || 'General'} • {g.metodo_pago}
                          </span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        {g.es_recurrente ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg text-[10px] font-bold bg-blue-50 text-blue-700 border border-blue-200 capitalize">
                            <Repeat className="w-3 h-3" />
                            <span>{g.frecuencia || 'Mensual'}</span>
                          </span>
                        ) : (
                          <span className="text-[10px] text-slate-400">Gasto puntual</span>
                        )}
                        {g.fecha_vencimiento && (
                          <span className="block text-[10px] text-slate-500 mt-0.5">
                            Vence: <strong>{g.fecha_vencimiento}</strong>
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 font-mono">
                        <span className="font-extrabold text-slate-900 block">${Number(g.monto_usd || 0).toFixed(2)}</span>
                        <span className="text-[10px] text-slate-400">
                          Bs. {(Number(g.monto_usd || 0) * bcvRate).toLocaleString('es-VE', { minimumFractionDigits: 2 })}
                        </span>
                      </td>
                      <td className="py-3.5 px-4">
                        {g.estado === 'pagado' ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>Pagado</span>
                          </span>
                        ) : isOverdue ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-800 border border-rose-300">
                            <AlertTriangle className="w-3 h-3" />
                            <span>Vencido</span>
                          </span>
                        ) : isDueSoon ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-100 text-amber-900 border border-amber-300">
                            <Clock className="w-3 h-3" />
                            <span>Por vencer</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700 border border-slate-200">
                            <Clock className="w-3 h-3" />
                            <span>Programado</span>
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-center">
                        {g.tiene_comprobante ? (
                          <button
                            type="button"
                            onClick={() => handleOpenReceipt(g)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-[10px] font-bold cursor-pointer"
                            title={g.comprobante_nombre || 'Ver comprobante'}
                          >
                            <Paperclip className="w-3 h-3" />
                            <span>Ver</span>
                          </button>
                        ) : (
                          <span className="text-[10px] text-slate-400">—</span>
                        )}
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          {g.estado === 'pendiente' && (
                            <button
                              type="button"
                              onClick={() => handleMarkPaid(g)}
                              className="px-2.5 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold cursor-pointer"
                            >
                              Pagar
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => openEditModal(g)}
                            className="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
                            title="Editar gasto"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => handleDelete(g)}
                            className="p-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer"
                            title="Eliminar gasto"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* MODAL CREAR / EDITAR GASTO */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-xl overflow-hidden my-auto max-h-[92vh] flex flex-col">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  {editingGasto ? 'Editar Gasto Operativo' : 'Registrar Gasto Operativo'}
                </h3>
                <p className="text-[11px] text-slate-500">Nómina, alquiler, servicios, delivery o pagos recurrentes.</p>
              </div>
              <button type="button" onClick={() => setShowModal(false)} className="p-1.5 rounded-xl text-slate-400 hover:bg-slate-100 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4 overflow-y-auto">
              {formError && (
                <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Concepto / Descripción *</label>
                <input
                  type="text"
                  required
                  value={concepto}
                  onChange={(e) => setConcepto(e.target.value)}
                  placeholder="Ej. Alquiler Local Centro, Pago Internet Fibra, Quincena Cajero..."
                  className="w-full px-3.5 py-2.5 rounded-2xl border border-slate-300 text-xs"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Categoría *</label>
                  <select
                    value={categoria}
                    onChange={(e) => setCategoria(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-2xl border border-slate-300 text-xs bg-white"
                  >
                    {EXPENSE_CATEGORIES.map((c) => (
                      <option key={c.id} value={c.id}>{c.label}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Monto ($ USD) *</label>
                  <input
                    type="number"
                    min="0.01"
                    step="0.01"
                    required
                    value={montoUsd}
                    onChange={(e) => setMontoUsd(e.target.value)}
                    placeholder="0.00"
                    className="w-full px-3.5 py-2.5 rounded-2xl border border-slate-300 text-xs font-mono font-bold"
                  />
                  {Number(montoUsd) > 0 && (
                    <span className="text-[10px] text-slate-400 font-mono mt-0.5 block">
                      ≈ Bs. {(Number(montoUsd) * bcvRate).toLocaleString('es-VE', { minimumFractionDigits: 2 })}
                    </span>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Método de Pago</label>
                  <select
                    value={metodoPago}
                    onChange={(e) => setMetodoPago(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-2xl border border-slate-300 text-xs bg-white"
                  >
                    {PAYMENT_METHODS.map((m) => (
                      <option key={m.id} value={m.id}>{m.shortLabel}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Sede / Almacén</label>
                  <select
                    value={almacenUuid}
                    onChange={(e) => setAlmacenUuid(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-2xl border border-slate-300 text-xs bg-white"
                  >
                    <option value="">General (Empresa)</option>
                    {warehouses.map((w) => (
                      <option key={w.uuid} value={w.uuid}>{w.nombre}</option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Estado</label>
                  <select
                    value={estado}
                    onChange={(e) => setEstado(e.target.value)}
                    className="w-full px-3 py-2.5 rounded-2xl border border-slate-300 text-xs bg-white font-semibold"
                  >
                    <option value="pagado">Pagado</option>
                    <option value="pendiente">Pendiente / Programado</option>
                  </select>
                </div>
              </div>

              {/* Recurrencia y fechas */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={esRecurrente}
                    onChange={(e) => {
                      setEsRecurrente(e.target.checked);
                      if (e.target.checked && !fechaVencimiento) {
                        setFechaVencimiento(getTodayIso());
                      }
                    }}
                    className="w-4 h-4 rounded border-slate-300 text-blue-600"
                  />
                  <span className="text-xs font-bold text-slate-800">
                    Programar como Gasto Fijo Recurrente (con alertas de vencimiento)
                  </span>
                </label>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Fecha de registro / pago</label>
                    <input
                      type="date"
                      value={fecha}
                      onChange={(e) => setFecha(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                    />
                  </div>

                  {(esRecurrente || estado === 'pendiente') && (
                    <div>
                      <label className="block text-[11px] font-bold text-slate-700 mb-1">Fecha de vencimiento *</label>
                      <input
                        type="date"
                        required
                        value={fechaVencimiento}
                        onChange={(e) => setFechaVencimiento(e.target.value)}
                        className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                      />
                    </div>
                  )}
                </div>

                {esRecurrente && (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">Frecuencia de repetición</label>
                    <select
                      value={frecuencia}
                      onChange={(e) => setFrecuencia(e.target.value)}
                      className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                    >
                      {FREQUENCIES.map((f) => (
                        <option key={f.id} value={f.id}>{f.label}</option>
                      ))}
                    </select>
                  </div>
                )}
              </div>

              {/* Adjuntar Factura / Comprobante */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-dashed border-slate-300 space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                    <Paperclip className="w-3.5 h-3.5 text-blue-600" />
                    <span>Factura o Comprobante (Imagen o PDF, máx. 4 MB)</span>
                  </span>
                  {(receiptFile || (editingGasto?.tiene_comprobante && !removeExistingReceipt)) && (
                    <button
                      type="button"
                      onClick={() => {
                        setReceiptFile(null);
                        setRemoveExistingReceipt(true);
                      }}
                      className="text-[11px] font-bold text-rose-600 hover:underline cursor-pointer"
                    >
                      Quitar adjunto
                    </button>
                  )}
                </div>

                <label className="flex items-center justify-center gap-2 py-2.5 px-4 rounded-xl bg-white border border-slate-300 hover:bg-slate-100 text-xs font-bold text-slate-700 cursor-pointer transition-colors">
                  <Upload className="w-4 h-4 text-blue-600" />
                  <span>
                    {receiptFile
                      ? receiptFile.nombre
                      : editingGasto?.tiene_comprobante && !removeExistingReceipt
                        ? `Actual: ${editingGasto.comprobante_nombre || 'comprobante adjunto'} (clic para reemplazar)`
                        : 'Seleccionar foto de factura o PDF...'}
                  </span>
                  <input
                    type="file"
                    accept="image/*,application/pdf"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </label>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Notas adicionales</label>
                <textarea
                  rows={2}
                  value={notas}
                  onChange={(e) => setNotas(e.target.value)}
                  placeholder="Referencia bancaria, número de factura, proveedor de servicio..."
                  className="w-full px-3.5 py-2 rounded-2xl border border-slate-300 text-xs"
                />
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 rounded-2xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer">
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{editingGasto ? 'Guardar Cambios' : 'Registrar Gasto'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL VER COMPROBANTE */}
      {viewingReceipt && (
        <div className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-2xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  Comprobante — {viewingReceipt.gasto.concepto}
                </h3>
                <p className="text-[11px] text-slate-500">
                  #{viewingReceipt.gasto.codigo} • ${Number(viewingReceipt.gasto.monto_usd).toFixed(2)}
                </p>
              </div>
              <button type="button" onClick={() => setViewingReceipt(null)} className="p-1.5 rounded-xl text-slate-400 hover:bg-slate-100 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 flex-1 overflow-auto flex items-center justify-center bg-slate-50">
              {loadingReceipt ? (
                <div className="py-12 flex flex-col items-center gap-2 text-xs text-slate-500">
                  <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
                  <span>Cargando comprobante...</span>
                </div>
              ) : viewingReceipt.data?.comprobante_data ? (
                String(viewingReceipt.data.comprobante_tipo || '').includes('pdf') ||
                String(viewingReceipt.data.comprobante_data).startsWith('data:application/pdf') ? (
                  <iframe
                    src={viewingReceipt.data.comprobante_data}
                    title="Comprobante PDF"
                    className="w-full h-[60vh] rounded-2xl border border-slate-200"
                  />
                ) : (
                  <img
                    src={viewingReceipt.data.comprobante_data}
                    alt={viewingReceipt.data.comprobante_nombre || 'Comprobante'}
                    className="max-h-[65vh] rounded-2xl object-contain shadow-md"
                  />
                )
              ) : (
                <p className="text-xs text-slate-500">No se encontró vista previa del archivo.</p>
              )}
            </div>

            {viewingReceipt.data?.comprobante_data && (
              <div className="px-6 py-3.5 border-t border-slate-100 flex justify-end">
                <a
                  href={viewingReceipt.data.comprobante_data}
                  download={viewingReceipt.data.comprobante_nombre || `comprobante-${viewingReceipt.gasto.codigo}`}
                  className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold flex items-center gap-1.5"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Descargar Comprobante</span>
                </a>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Confirm Modal */}
      {confirmState && (
        <ConfirmModal
          isOpen={Boolean(confirmState)}
          title={confirmState.title}
          message={confirmState.message}
          confirmText={confirmState.confirmText}
          variant={confirmState.variant}
          onConfirm={confirmState.onConfirm}
          onCancel={() => setConfirmState(null)}
        />
      )}

      {/* Toast */}
      {toast && (
        <div
          className={`fixed bottom-5 right-5 z-50 px-4 py-3 rounded-2xl shadow-xl border text-xs font-bold flex items-center gap-2 max-w-md ${
            toast.type === 'error'
              ? 'bg-rose-50 text-rose-900 border-rose-200'
              : 'bg-emerald-50 text-emerald-900 border-emerald-200'
          }`}
        >
          {toast.type === 'error' ? (
            <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
          )}
          <span>{toast.message}</span>
        </div>
      )}
    </div>
  );
}
