import React, { useState, useEffect, useMemo } from 'react';
import {
  FolderTree,
  Plus,
  X,
  Trash2,
  Edit2,
  RefreshCw,
  Loader2,
  Package,
  AlertCircle,
  CheckCircle2,
  ArrowLeft,
  ChevronRight,
  Warehouse,
  Star,
} from 'lucide-react';
import api from '../../services/api';
import ConfirmModal from '../common/ConfirmModal';
import { getProductStockInWarehouse, getWarehouseTypeMeta } from '../../utils/warehouses';

export default function CategoriasModule({
  warehouse = null,
  products = null,
  stockMap = null,
  onSelectCategory = null,
  onBack = null,
  onDataChanged = null,
}) {
  const currentUser = api.auth.getUser();
  const userKey = currentUser?.id || currentUser?.email || 'default';
  const CATS_CACHE_KEY = `optimus360_categories_cache_${userKey}`;

  const [categories, setCategories] = useState(() => {
    try {
      const cached = localStorage.getItem(CATS_CACHE_KEY);
      if (cached) return JSON.parse(cached);
    } catch (e) {}
    return [];
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [name, setName] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editingCategory, setEditingCategory] = useState(null);
  const [editName, setEditName] = useState('');
  const [modalError, setModalError] = useState('');
  const [toast, setToast] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const showNotification = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  };

  const colors = [
    { color: 'from-blue-500/10 to-indigo-500/10', border: 'border-blue-200/80', badge: 'bg-blue-100 text-blue-800' },
    { color: 'from-amber-500/10 to-orange-500/10', border: 'border-amber-200/80', badge: 'bg-amber-100 text-amber-800' },
    { color: 'from-purple-500/10 to-pink-500/10', border: 'border-purple-200/80', badge: 'bg-purple-100 text-purple-800' },
    { color: 'from-emerald-500/10 to-teal-500/10', border: 'border-emerald-200/80', badge: 'bg-emerald-100 text-emerald-800' },
    { color: 'from-rose-500/10 to-red-500/10', border: 'border-rose-200/80', badge: 'bg-rose-100 text-rose-800' },
  ];

  const fetchCategories = async () => {
    setLoading(true);
    try {
      const data = await api.categorias.getAll();
      if (Array.isArray(data)) {
        if (data.length > 0) {
          setCategories(data);
          try {
            localStorage.setItem(CATS_CACHE_KEY, JSON.stringify(data));
          } catch (e) {}
        } else {
          setCategories([]);
          try {
            localStorage.removeItem(CATS_CACHE_KEY);
          } catch (e) {}
        }
      }
    } catch (err) {
      console.error('Error al cargar categorías:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchCategories();
    const handleFocus = () => fetchCategories();
    window.addEventListener('focus', handleFocus);
    return () => window.removeEventListener('focus', handleFocus);
  }, []);

  const handleOpenModal = () => {
    setModalError('');
    setShowModal(true);
  };

  const handleStartEdit = (cat) => {
    setEditingCategory(cat);
    setEditName(cat.nombre);
    setModalError('');
  };

  const handleAdd = async (e) => {
    e.preventDefault();
    if (!name || !name.trim()) {
      setModalError('Por favor ingresa un nombre para la categoría.');
      return;
    }
    setSaving(true);
    setModalError('');

    try {
      const cleanName = name.trim();
      const res = await api.categorias.create(cleanName);

      const newCategoryObj = {
        id: res?.id || Date.now(),
        uuid: res?.uuid || `cat-${Date.now()}`,
        nombre: cleanName,
        total_productos: 0
      };

      setCategories(prev => {
        const updated = [newCategoryObj, ...prev.filter(c => c.nombre.toLowerCase() !== cleanName.toLowerCase())];
        try {
          localStorage.setItem(CATS_CACHE_KEY, JSON.stringify(updated));
        } catch (e) {}
        return updated;
      });

      setName('');
      setShowModal(false);
      showNotification(`Categoría "${cleanName}" creada exitosamente.`);
      await fetchCategories();
      if (onDataChanged) onDataChanged();
    } catch (err) {
      setModalError(err.message || 'No se pudo crear la categoría.');
    } finally {
      setSaving(false);
    }
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editName || !editName.trim()) {
      setModalError('El nombre no puede estar vacío.');
      return;
    }
    setSaving(true);
    setModalError('');

    try {
      const cleanName = editName.trim();
      const targetUuid = editingCategory.uuid || editingCategory.id;
      await api.categorias.update(targetUuid, cleanName);

      setCategories(prev => {
        const updated = prev.map(c => ((c.uuid || c.id) === targetUuid ? { ...c, nombre: cleanName } : c));
        try {
          localStorage.setItem(CATS_CACHE_KEY, JSON.stringify(updated));
        } catch (e) {}
        return updated;
      });

      setEditingCategory(null);
      showNotification(`Categoría actualizada a "${cleanName}".`);
      await fetchCategories();
      if (onDataChanged) onDataChanged();
    } catch (err) {
      setModalError(err.message || 'No se pudo actualizar la categoría.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = (uuid, catName) => {
    setDeleteTarget({ uuid, name: catName });
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    const { uuid, name: catName } = deleteTarget;
    try {
      await api.categorias.delete(uuid);
      setCategories(prev => {
        const updated = prev.filter(c => (c.uuid || c.id) !== uuid && c.nombre !== catName);
        try {
          localStorage.setItem(CATS_CACHE_KEY, JSON.stringify(updated));
        } catch (e) {}
        return updated;
      });
      setDeleteTarget(null);
      showNotification(`Categoría "${catName}" eliminada correctamente.`);
      if (onDataChanged) onDataChanged();
    } catch (err) {
      setDeleteTarget(null);
      showNotification(err.message || 'No se pudo eliminar la categoría. Intenta nuevamente.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  // Estadísticas por categoría (productos totales y unidades en este almacén si aplica)
  const categoryStats = useMemo(() => {
    const map = {};
    if (!Array.isArray(products)) return map;
    for (const p of products) {
      const catKey = String(p.categoria || '').trim().toLowerCase();
      if (!catKey) continue;
      if (!map[catKey]) {
        map[catKey] = { totalProducts: 0, warehouseUnits: 0 };
      }
      map[catKey].totalProducts += 1;
      if (warehouse && stockMap) {
        map[catKey].warehouseUnits += getProductStockInWarehouse(stockMap, p, warehouse.uuid);
      }
    }
    return map;
  }, [products, warehouse, stockMap]);

  const warehouseTypeMeta = warehouse ? getWarehouseTypeMeta(warehouse.tipo) : null;

  return (
    <div className="space-y-6">
      {/* Breadcrumb cuando está embebido dentro de un almacén */}
      {warehouse && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-xs">
            <button
              type="button"
              onClick={onBack}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 font-bold transition-colors cursor-pointer shadow-2xs"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Almacenes</span>
            </button>
            <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
            <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-50 text-blue-800 border border-blue-200 font-extrabold">
              <Warehouse className="w-3.5 h-3.5" />
              <span>{warehouse.nombre}</span>
            </span>
          </div>

          {onSelectCategory && (
            <button
              type="button"
              onClick={() => onSelectCategory({ nombre: 'Todas', uuid: 'all', isAll: true })}
              className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-white hover:bg-slate-50 text-slate-700 border border-slate-200 text-xs font-bold transition-colors cursor-pointer shadow-2xs"
            >
              <Package className="w-3.5 h-3.5 text-indigo-600" />
              <span>Ver todos los productos</span>
            </button>
          )}
        </div>
      )}
      
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white/95 backdrop-blur-xs p-5 sm:p-6 rounded-3xl border border-slate-200/80 shadow-xs">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-base font-extrabold text-slate-900">
              {warehouse ? `Categorías — ${warehouse.nombre}` : 'Categorías'}
            </h2>
            {warehouse ? (
              <>
                {warehouse.es_principal && (
                  <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800">
                    <Star className="w-2.5 h-2.5 fill-blue-600 text-blue-600" />
                    Principal
                  </span>
                )}
                {warehouseTypeMeta && (
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${warehouseTypeMeta.badge}`}>
                    {warehouseTypeMeta.label}
                  </span>
                )}
              </>
            ) : (
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
            )}
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            {warehouse
              ? 'Selecciona una categoría para ver y cargar sus productos, o crea una nueva categoría.'
              : 'Organiza tus productos por categorías'}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={fetchCategories}
            disabled={loading}
            className="p-2.5 text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-2xl transition-all cursor-pointer"
            title="Recargar categorías"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <button
            onClick={handleOpenModal}
            className="px-4 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-2xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all shadow-md shadow-blue-500/20 hover:shadow-lg hover:shadow-blue-500/30 shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Nueva Categoría</span>
          </button>
        </div>
      </div>

      {/* Grid de Categorías */}
      {loading ? (
        <div className="p-12 text-center flex flex-col items-center justify-center gap-3 text-slate-400 text-xs bg-white rounded-3xl border border-slate-200/80">
          <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
          <span>Cargando categorías...</span>
        </div>
      ) : categories.length === 0 ? (
        <div className="p-12 text-center text-slate-500 text-xs flex flex-col items-center justify-center gap-2 bg-white rounded-3xl border border-slate-200/80">
          <FolderTree className="w-8 h-8 text-slate-300" />
          <p className="font-bold text-slate-700 text-sm">No hay categorías registradas</p>
          <p className="text-slate-400">Crea tu primera categoría para organizar tus productos.</p>
          <button
            type="button"
            onClick={handleOpenModal}
            className="mt-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer inline-flex items-center gap-1.5"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Crear primera categoría</span>
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {categories.map((cat, idx) => {
            const style = colors[idx % colors.length];
            const stat = categoryStats[String(cat.nombre || '').trim().toLowerCase()];
            const productCount = stat ? stat.totalProducts : (cat.total_productos || 0);
            const warehouseUnits = stat ? stat.warehouseUnits : null;
            const isClickable = Boolean(onSelectCategory);

            return (
              <div 
                key={cat.uuid || cat.id}
                onClick={() => isClickable && onSelectCategory(cat)}
                className={`group bg-gradient-to-br ${style.color} bg-white/95 p-5 sm:p-6 rounded-3xl border ${style.border} shadow-xs hover:shadow-md hover:-translate-y-0.5 transition-all duration-200 flex flex-col justify-between ${
                  isClickable ? 'cursor-pointer' : ''
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2 mb-2.5">
                    <span className="font-extrabold text-slate-900 text-sm">{cat.nombre}</span>
                    <span className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full font-mono shadow-2xs shrink-0 ${style.badge}`}>
                      {productCount} {productCount === 1 ? 'producto' : 'productos'}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 line-clamp-2">
                    {warehouse && warehouseUnits !== null
                      ? `${warehouseUnits} uds en ${warehouse.nombre}`
                      : 'Categoría de productos'}
                  </p>
                </div>

                <div className="mt-4 pt-3 border-t border-slate-200/40 flex items-center justify-between text-[11px] font-semibold text-slate-400">
                  {isClickable ? (
                    <span className="inline-flex items-center gap-1 text-blue-700 font-bold group-hover:translate-x-0.5 transition-transform">
                      <span>Ver productos</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </span>
                  ) : (
                    <span>Categoría activa</span>
                  )}
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleStartEdit(cat);
                      }}
                      className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50/80 rounded-lg transition-colors cursor-pointer"
                      title="Editar nombre de la categoría"
                    >
                      <Edit2 className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDelete(cat.uuid, cat.nombre);
                      }}
                      className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50/80 rounded-lg transition-colors cursor-pointer"
                      title="Eliminar categoría"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modal Nueva Categoría */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white border border-slate-200 rounded-3xl p-6 max-w-sm w-full relative shadow-2xl text-xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-blue-500/20">
                  <FolderTree className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">Nueva Categoría</h3>
                  <p className="text-[11px] text-slate-500">Agrupa y ordena tus productos</p>
                </div>
              </div>

              <button 
                onClick={() => setShowModal(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-900 hover:bg-slate-100 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Error banner en el modal */}
            {modalError && (
              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl flex items-start gap-2.5 animate-in fade-in duration-200">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="font-bold text-[11px] text-rose-900">No se pudo crear la categoría</p>
                  <p className="text-[11px] leading-tight text-rose-700">{modalError}</p>
                </div>
              </div>
            )}

            <form onSubmit={handleAdd} className="space-y-3.5">
              <div>
                <label className="block text-slate-700 font-bold mb-1">Nombre de la Categoría:</label>
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder="Ej. Abarrotes, Bebidas, Lácteos..."
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                />
              </div>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 border border-slate-300 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 disabled:opacity-50 text-white rounded-xl font-bold transition-all shadow-md shadow-blue-500/20 flex items-center gap-1.5"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{saving ? 'Guardando...' : 'Crear Categoría'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Editar Categoría */}
      {editingCategory && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white border border-slate-200 rounded-3xl p-6 max-w-sm w-full relative shadow-2xl text-xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-blue-500/20">
                  <Edit2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">Editar Categoría</h3>
                  <p className="text-[11px] text-slate-500">Se actualizará en todos sus productos</p>
                </div>
              </div>

              <button 
                onClick={() => setEditingCategory(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-900 hover:bg-slate-100 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {modalError && (
              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl flex items-start gap-2.5 animate-in fade-in duration-200">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="font-bold text-[11px] text-rose-900">Error al actualizar</p>
                  <p className="text-[11px] leading-tight text-rose-700">{modalError}</p>
                </div>
              </div>
            )}

            <form onSubmit={handleSaveEdit} className="space-y-3.5">
              <div>
                <label className="block text-slate-700 font-bold mb-1">Nombre de la Categoría:</label>
                <input
                  type="text"
                  required
                  autoFocus
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                />
              </div>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingCategory(null)}
                  className="px-4 py-2 border border-slate-300 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 disabled:opacity-50 text-white rounded-xl font-bold transition-all shadow-md shadow-blue-500/20 flex items-center gap-1.5"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{saving ? 'Guardando...' : 'Guardar Cambios'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Confirmación Personalizado */}
      <ConfirmModal
        isOpen={!!deleteTarget}
        title="Eliminar categoría"
        message={deleteTarget ? `¿Estás seguro de eliminar la categoría "${deleteTarget.name}"? Esta acción se sincronizará con todos tus dispositivos.` : ''}
        confirmText={deleting ? 'Eliminando...' : 'Sí, eliminar'}
        cancelText="Cancelar"
        variant="danger"
        loading={deleting}
        onConfirm={confirmDelete}
        onCancel={() => !deleting && setDeleteTarget(null)}
      />

      {/* Toast Notification */}
      {toast && (
        <div className="fixed bottom-6 right-6 z-50 animate-in slide-in-from-bottom-4 fade-in duration-200">
          <div className={`flex items-center gap-2.5 px-4 py-3 rounded-2xl shadow-xl border text-xs font-semibold ${
            toast.type === 'error'
              ? 'bg-rose-900/95 text-white border-rose-800 shadow-rose-950/20 backdrop-blur-md'
              : 'bg-slate-900/95 text-white border-slate-800 shadow-slate-950/20 backdrop-blur-md'
          }`}>
            {toast.type === 'error' ? (
              <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            )}
            <span>{toast.message}</span>
            <button 
              onClick={() => setToast(null)}
              className="ml-2 text-slate-400 hover:text-white p-0.5 rounded-lg"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

    </div>
  );
}
