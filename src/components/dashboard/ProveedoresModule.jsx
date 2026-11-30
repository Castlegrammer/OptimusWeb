import React, { useState, useEffect } from 'react';
import { Truck, Plus, Search, Phone, FileText, X, Building2, Loader2, RefreshCw, Trash2, Edit2, AlertCircle, CheckCircle2, DollarSign, ArrowUpRight, Wallet, History } from 'lucide-react';
import api from '../../services/api';
import ConfirmModal from '../common/ConfirmModal';

export default function ProveedoresModule({ bcvRate = 884.75 }) {
  const currentUser = api.auth.getUser();
  const userKey = currentUser?.id || currentUser?.email || 'default';
  const PROV_STORAGE_KEY = `optimus360_suppliers_cache_${userKey}`;

  const [suppliers, setSuppliers] = useState(() => {
    try {
      const cached = localStorage.getItem(PROV_STORAGE_KEY);
      if (cached) return JSON.parse(cached);
    } catch (e) {}
    return [];
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editingSupplier, setEditingSupplier] = useState(null);
  const [supplierForPayment, setSupplierForPayment] = useState(null);
  const [paymentAmount, setPaymentAmount] = useState('');
  const [modalError, setModalError] = useState('');
  const [toast, setToast] = useState(null); // { type: 'success' | 'error', message: '' }
  
  // Form states (Nuevo)
  const [name, setName] = useState('');
  const [contact, setContact] = useState('');
  const [rif, setRif] = useState('');
  const [phone, setPhone] = useState('');

  // Form states (Editar)
  const [editName, setEditName] = useState('');
  const [editContact, setEditContact] = useState('');
  const [editRif, setEditRif] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editZona, setEditZona] = useState('Principal');

  const showNotification = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  };

  const fetchSuppliers = async () => {
    setLoading(true);
    try {
      const [provRes, comprasRes, pagosRes] = await Promise.allSettled([
        api.proveedores.getAll(search),
        api.compras.getAll(),
        api.pagosProveedores.getAll()
      ]);

      const data = (provRes.status === 'fulfilled' && Array.isArray(provRes.value)) ? provRes.value : [];
      const compras = (comprasRes.status === 'fulfilled' && Array.isArray(comprasRes.value)) ? comprasRes.value : [];
      const pagos = (pagosRes.status === 'fulfilled' && Array.isArray(pagosRes.value)) ? pagosRes.value : [];

      if (data.length > 0) {
        // Deduplicar por UUID o ID
        const seen = new Set();
        const unique = [];
        for (const p of data) {
          const k = p.uuid || `PROV-${p.id}`;
          if (!seen.has(k)) {
            seen.add(k);
            unique.push(p);
          }
        }

        const enriched = unique.map(p => {
          const pNameLower = String(p.nombre || p.name || '').trim().toLowerCase();
          const pCompras = compras.filter(c => {
            const cUuid = c.proveedor_uuid || null;
            const cName = String(c.proveedor || '').trim().toLowerCase();
            return (p.uuid && cUuid === p.uuid) || (pNameLower && cName === pNameLower);
          });
          const pPagos = pagos.filter(pg => {
            const pgUuid = pg.proveedor_uuid || null;
            const pgName = String(pg.proveedor || '').trim().toLowerCase();
            return (p.uuid && pgUuid === p.uuid) || (pNameLower && pgName === pNameLower);
          });

          const totalComprado = pCompras.reduce((acc, c) => acc + (Number(c.total) || 0), 0);
          const totalInicial = pCompras.reduce((acc, c) => acc + (Number(c.inicial !== undefined ? c.inicial : c.total) || 0), 0);
          const totalAbonado = pPagos.reduce((acc, pg) => acc + (Number(pg.monto) || 0), 0);
          const deudaPendiente = Math.max(0, (totalComprado - totalInicial) - totalAbonado);

          return {
            ...p,
            total_comprado: totalComprado,
            total_pagos: totalAbonado,
            pagos_count: pPagos.length,
            deuda: deudaPendiente,
            pagos_list: pPagos
          };
        });

        setSuppliers(enriched);
        try {
          localStorage.setItem(PROV_STORAGE_KEY, JSON.stringify(enriched));
        } catch (e) {}
      } else {
        setSuppliers([]);
        try {
          localStorage.removeItem(PROV_STORAGE_KEY);
        } catch (e) {}
      }
    } catch (err) {
      console.error('Error al cargar proveedores de MySQL:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleRegisterSupplierPayment = async (e) => {
    e.preventDefault();
    if (!supplierForPayment || !paymentAmount) return;
    const montoNum = parseFloat(paymentAmount) || 0;
    if (montoNum <= 0) return;

    setSaving(true);
    setModalError('');
    try {
      const provName = supplierForPayment.nombre || supplierForPayment.name;
      await api.pagosProveedores.create({
        proveedor: provName,
        proveedor_uuid: supplierForPayment.uuid || null,
        monto: Number(montoNum.toFixed(2))
      });
      setSupplierForPayment(null);
      setPaymentAmount('');
      showNotification(`Pago de $${montoNum.toFixed(2)} USD a "${provName}" sincronizado con MySQL y App Móvil.`);
      await fetchSuppliers();
    } catch (err) {
      setModalError(err.message || 'No se pudo registrar el pago al proveedor.');
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    fetchSuppliers();
  }, []);

  const handleSearchSubmit = (e) => {
    if (e.key === 'Enter') {
      fetchSuppliers();
    }
  };

  const handleOpenModal = () => {
    setModalError('');
    setShowModal(true);
  };

  const handleAdd = async (e) => {
    e.preventDefault();
    if (!name.trim()) {
      setModalError('Por favor ingresa la razón social o nombre comercial del proveedor.');
      return;
    }
    setSaving(true);
    setModalError('');

    try {
      const newProvData = {
        nombre: name.trim(),
        responsable: contact.trim() || 'Contacto Comercial',
        direccion: rif.trim() || '',
        telefono: phone.trim() || '',
        zona: 'Principal'
      };

      const res = await api.proveedores.create(newProvData);

      const addedItem = {
        id: res?.id || Date.now(),
        uuid: res?.uuid || `prov-${Date.now()}`,
        ...newProvData,
        fecha_creacion: new Date().toISOString().replace('T', ' ').substring(0, 19)
      };

      // Actualizar inmediatamente en pantalla y guardar en cache local
      setSuppliers(prev => {
        const updated = [addedItem, ...prev.filter(p => (p.uuid || p.id) !== addedItem.uuid)];
        try {
          localStorage.setItem(PROV_STORAGE_KEY, JSON.stringify(updated));
        } catch (e) {}
        return updated;
      });

      const addedName = name.trim();
      setName('');
      setContact('');
      setRif('');
      setPhone('');
      setShowModal(false);
      showNotification(`Proveedor "${addedName}" guardado exitosamente en la base de datos.`);
      await fetchSuppliers();
    } catch (err) {
      setModalError(err.message || 'No se pudo guardar el proveedor en la base de datos.');
    } finally {
      setSaving(false);
    }
  };

  const handleStartEdit = (supplier) => {
    setEditingSupplier(supplier);
    setEditName(supplier.nombre || supplier.name || '');
    setEditContact(supplier.responsable || supplier.contact || '');
    setEditRif(supplier.direccion || supplier.rif || '');
    setEditPhone(supplier.telefono || supplier.phone || '');
    setEditZona(supplier.zona || 'Principal');
    setModalError('');
  };

  const handleSaveEdit = async (e) => {
    e.preventDefault();
    if (!editName.trim()) {
      setModalError('La razón social no puede estar vacía.');
      return;
    }
    setSaving(true);
    setModalError('');

    try {
      const targetUuid = editingSupplier.id || editingSupplier.uuid;
      const updatePayload = {
        nombre: editName.trim(),
        responsable: editContact.trim() || 'Contacto Comercial',
        direccion: editRif.trim() || '',
        telefono: editPhone.trim() || '',
        zona: editZona || 'Principal'
      };

      await api.proveedores.update(targetUuid, updatePayload);

      setSuppliers(prev => {
        const updated = prev.map(p => ((p.uuid || p.id) === targetUuid ? { ...p, ...updatePayload } : p));
        try {
          localStorage.setItem(PROV_STORAGE_KEY, JSON.stringify(updated));
        } catch (e) {}
        return updated;
      });

      setEditingSupplier(null);
      showNotification(`Proveedor "${editName.trim()}" actualizado correctamente.`);
      await fetchSuppliers();
    } catch (err) {
      setModalError(err.message || 'Error al actualizar el proveedor.');
    } finally {
      setSaving(false);
    }
  };

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const handleDelete = (uuid, provName) => {
    setDeleteTarget({ uuid, provName });
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    const { uuid, provName } = deleteTarget;
    setDeleting(true);
    try {
      await api.proveedores.delete(uuid);
      setSuppliers(prev => {
        const updated = prev.filter(p => (p.uuid || p.id) !== uuid);
        try {
          localStorage.setItem(PROV_STORAGE_KEY, JSON.stringify(updated));
        } catch (e) {}
        return updated;
      });
      setDeleteTarget(null);
      showNotification(`Proveedor "${provName}" eliminado correctamente.`);
    } catch (err) {
      setDeleteTarget(null);
      showNotification(err.message || 'Error al eliminar proveedor.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const filtered = suppliers.filter(s => {
    const sName = s.nombre || s.name || '';
    const sRif = s.direccion || s.rif || '';
    const sResp = s.responsable || s.contact || '';
    const term = search.toLowerCase();
    return sName.toLowerCase().includes(term) || sRif.toLowerCase().includes(term) || sResp.toLowerCase().includes(term);
  });

  const totalDebt = suppliers.reduce((sum, s) => sum + (Number(s.deuda) || Number(s.debtUsd) || 0), 0);

  return (
    <div className="space-y-6">
      
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white/95 backdrop-blur-xs p-5 sm:p-6 rounded-3xl border border-slate-200/80 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-extrabold text-slate-900">Directorio de Proveedores & Distribuidores</h2>
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" title="Conectado a MySQL" />
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Gestión de distribuidores de mercancía desde la base de datos central (BCV: <strong>Bs. {bcvRate.toFixed(2)}</strong>)
          </p>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          <button
            onClick={fetchSuppliers}
            disabled={loading}
            className="p-2.5 text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-2xl transition-all"
            title="Recargar desde la base de datos"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <button
            onClick={handleOpenModal}
            className="px-4 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-2xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all shadow-md shadow-blue-500/20 hover:shadow-lg hover:shadow-blue-500/30 shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Nuevo Proveedor</span>
          </button>
        </div>
      </div>

      {/* Search */}
      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          onKeyDown={handleSearchSubmit}
          placeholder="Buscar proveedor por razón social, contacto o RIF... (Enter para buscar)"
          className="w-full bg-white border border-slate-300/80 rounded-2xl pl-10 pr-4 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 shadow-2xs"
        />
      </div>

      {/* Table */}
      <div className="bg-white/95 backdrop-blur-xs rounded-3xl border border-slate-200/80 overflow-hidden shadow-xs">
        {loading ? (
          <div className="p-12 text-center flex flex-col items-center justify-center gap-3 text-slate-400 text-xs">
            <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
            <span>Consultando proveedores en la base de datos...</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center text-slate-500 text-xs flex flex-col items-center justify-center gap-2">
            <Truck className="w-8 h-8 text-slate-300" />
            <p className="font-bold text-slate-700 text-sm">No hay proveedores registrados en la base de datos</p>
            <p className="text-slate-400">Haz clic en "Nuevo Proveedor" para registrar distribuidores de mercancía.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200/80 text-slate-500 text-[11px] font-bold uppercase tracking-wider">
                <tr>
                  <th className="py-3.5 px-5">Razón Social / RIF</th>
                  <th className="py-3.5 px-4">Contacto</th>
                  <th className="py-3.5 px-4">Teléfono</th>
                  <th className="py-3.5 px-4">Pagos Sincronizados</th>
                  <th className="py-3.5 px-5 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((s) => {
                  const sName = s.nombre || s.name;
                  const sRif = s.direccion || s.rif || 'Sin RIF';
                  const sResp = s.responsable || s.contact || 'Contacto Directo';
                  const sPhone = s.telefono || s.phone || 'Sin teléfono';
                  const sUuid = s.id || s.uuid;
                  const totalPagos = Number(s.total_pagos || 0);
                  const pagosCount = Number(s.pagos_count || 0);

                  return (
                    <tr key={s.uuid || sUuid} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 px-5">
                        <span className="font-bold text-slate-900 block">{sName}</span>
                        <span className="text-[10px] text-slate-400 font-mono">{sRif} • {s.zona || 'Principal'}</span>
                      </td>
                      <td className="py-3.5 px-4 text-slate-600 font-medium">{sResp}</td>
                      <td className="py-3.5 px-4 font-mono text-slate-600">{sPhone}</td>
                      <td className="py-3.5 px-4">
                        <div className="font-mono font-bold text-emerald-800">
                          ${totalPagos.toFixed(2)} USD
                        </div>
                        <span className="text-[10px] text-slate-400">
                          {pagosCount} {pagosCount === 1 ? 'pago registrado' : 'pagos registrados'}
                        </span>
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            onClick={() => {
                              setSupplierForPayment(s);
                              setPaymentAmount('');
                              setModalError('');
                            }}
                            className="px-2.5 py-1 bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border border-emerald-200 rounded-xl text-[11px] font-bold transition-colors flex items-center gap-1"
                            title="Registrar pago o abono a proveedor (sincroniza con PagosAProveedores)"
                          >
                            <DollarSign className="w-3 h-3 text-emerald-600" />
                            <span>Registrar Pago</span>
                          </button>
                          <button
                            onClick={() => handleStartEdit(s)}
                            className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                            title="Editar proveedor"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleDelete(sUuid, sName)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                            title="Eliminar proveedor"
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

      {/* Modal Nuevo Proveedor */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white border border-slate-200 rounded-3xl p-6 max-w-md w-full relative shadow-2xl text-xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-blue-500/20">
                  <Building2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">Nuevo Proveedor</h3>
                  <p className="text-[11px] text-slate-500">Se registrará en la base de datos central MySQL</p>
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
                  <p className="font-bold text-[11px] text-rose-900">No se pudo guardar</p>
                  <p className="text-[11px] leading-tight text-rose-700">{modalError}</p>
                </div>
              </div>
            )}

            <form onSubmit={handleAdd} className="space-y-3.5">
              <div>
                <label className="block text-slate-700 font-bold mb-1">Razón Social / Nombre Comercial:</label>
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder="Ej. Distribuidora Santa Elena C.A."
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                />
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">Contacto o Asesor Comercial:</label>
                <input
                  type="text"
                  placeholder="Ej. Juan Pérez (Ventas)"
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">RIF de la Empresa:</label>
                  <input
                    type="text"
                    placeholder="J-12345678-9"
                    value={rif}
                    onChange={(e) => setRif(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">Teléfono:</label>
                  <input
                    type="text"
                    placeholder="+58 412 0000000"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>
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
                  <span>{saving ? 'Guardando...' : 'Guardar Proveedor'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Editar Proveedor */}
      {editingSupplier && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white border border-slate-200 rounded-3xl p-6 max-w-md w-full relative shadow-2xl text-xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-blue-500/20">
                  <Edit2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">Editar Proveedor</h3>
                  <p className="text-[11px] text-slate-500">Se actualizará en la base de datos central</p>
                </div>
              </div>

              <button 
                onClick={() => setEditingSupplier(null)}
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
                <label className="block text-slate-700 font-bold mb-1">Nombre Comercial / Empresa:</label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                />
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">Contacto o Asesor Comercial:</label>
                <input
                  type="text"
                  value={editContact}
                  onChange={(e) => setEditContact(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">RIF / Dirección:</label>
                  <input
                    type="text"
                    value={editRif}
                    onChange={(e) => setEditRif(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="block text-slate-700 font-bold mb-1">Teléfono:</label>
                  <input
                    type="text"
                    value={editPhone}
                    onChange={(e) => setEditPhone(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>
              </div>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingSupplier(null)}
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

      {/* Modal Registrar Pago a Proveedor (Sincroniza con PagosAProveedores en MySQL y App Móvil) */}
      {supplierForPayment && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white border border-slate-200 rounded-3xl p-6 max-w-sm w-full relative shadow-2xl text-xs space-y-4">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-gradient-to-tr from-emerald-600 to-teal-600 text-white flex items-center justify-center shadow-md shadow-emerald-500/20">
                  <DollarSign className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">Registrar Pago a Proveedor</h3>
                  <p className="text-[11px] text-slate-500">{supplierForPayment.nombre || supplierForPayment.name}</p>
                </div>
              </div>
              <button
                onClick={() => setSupplierForPayment(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-900 hover:bg-slate-100 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {modalError && (
              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <span className="text-[11px]">{modalError}</span>
              </div>
            )}

            <form onSubmit={handleRegisterSupplierPayment} className="space-y-3.5">
              <div>
                <label className="block text-slate-700 font-bold mb-1">Monto Pagado / Abonado ($ USD):</label>
                <input
                  type="number"
                  step="0.01"
                  required
                  autoFocus
                  placeholder="100.00"
                  value={paymentAmount}
                  onChange={(e) => setPaymentAmount(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-slate-900 font-mono font-bold text-sm focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                />
              </div>

              {paymentAmount && !isNaN(parseFloat(paymentAmount)) && (
                <div className="p-3 bg-emerald-50 rounded-2xl border border-emerald-200 text-[11px] text-emerald-950 font-mono">
                  Equivalente BCV: <strong className="font-extrabold">Bs. {(parseFloat(paymentAmount) * bcvRate).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong>
                </div>
              )}

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setSupplierForPayment(null)}
                  className="px-4 py-2 border border-slate-300 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 disabled:opacity-50 text-white rounded-xl font-bold shadow-md shadow-emerald-500/20 flex items-center gap-1.5"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{saving ? 'Sincronizando...' : 'Guardar Pago'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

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

      <ConfirmModal
        isOpen={!!deleteTarget}
        title="Eliminar proveedor"
        message={deleteTarget ? `¿Estás seguro de eliminar al proveedor "${deleteTarget.provName}"? Esta acción se sincronizará con todos tus dispositivos.` : ''}
        confirmText={deleting ? 'Eliminando...' : 'Sí, eliminar'}
        cancelText="Cancelar"
        variant="danger"
        loading={deleting}
        onConfirm={confirmDelete}
        onCancel={() => !deleting && setDeleteTarget(null)}
      />

    </div>
  );
}