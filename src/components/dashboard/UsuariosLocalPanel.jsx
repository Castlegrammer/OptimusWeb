import React, { useState, useEffect } from 'react';
import {
  Users,
  Plus,
  Edit2,
  Trash2,
  Warehouse,
  ShieldCheck,
  Mail,
  Lock,
  Loader2,
  X,
  AlertCircle,
  CheckCircle2,
  UserCheck,
  UserX,
  Percent,
} from 'lucide-react';
import api from '../../services/api';
import ConfirmModal from '../common/ConfirmModal';

const ROLES = [
  { id: 'Cajero', label: 'Cajero / Vendedor (POS de su local)' },
  { id: 'Encargado de Local', label: 'Encargado de Local (POS + Stock de su local)' },
  { id: 'Supervisor', label: 'Supervisor de Sucursal' },
];

export default function UsuariosLocalPanel({ onNotify }) {
  const currentUser = api.auth.getUser();
  const isSubUser = Boolean(currentUser?.es_subusuario);

  const [users, setUsers] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  // Modal crear / editar
  const [showModal, setShowModal] = useState(false);
  const [editingUser, setEditingUser] = useState(null);
  const [nombre, setNombre] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [rol, setRol] = useState('Cajero');
  const [almacenUuid, setAlmacenUuid] = useState('');
  const [ganaComision, setGanaComision] = useState(false);
  const [porcentajeComision, setPorcentajeComision] = useState('5');
  const [activo, setActivo] = useState(true);
  const [formError, setFormError] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(null);

  const loadData = async () => {
    setLoading(true);
    try {
      const [uRes, wRes] = await Promise.all([
        api.usuarios.getAll(),
        api.almacenes.getAll(),
      ]);
      setUsers(Array.isArray(uRes) ? uRes : []);
      setWarehouses(Array.isArray(wRes) ? wRes : []);
    } catch (err) {
      console.error('Error cargando usuarios:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const openCreateModal = () => {
    setEditingUser(null);
    setNombre('');
    setEmail('');
    setPassword('');
    setRol('Cajero');
    setAlmacenUuid(warehouses[0]?.uuid || '');
    setGanaComision(false);
    setPorcentajeComision('5');
    setActivo(true);
    setFormError('');
    setShowModal(true);
  };

  const openEditModal = (u) => {
    setEditingUser(u);
    setNombre(u.nombre || '');
    setEmail(u.email || '');
    setPassword('');
    setRol(u.rol || 'Cajero');
    setAlmacenUuid(u.almacen_uuid || warehouses[0]?.uuid || '');
    setGanaComision(Boolean(u.gana_comision));
    setPorcentajeComision(u.porcentaje_comision ? String(u.porcentaje_comision) : '5');
    setActivo(Boolean(u.activo));
    setFormError('');
    setShowModal(true);
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setFormError('');
    if (!nombre.trim()) {
      setFormError('Ingresa el nombre del cajero o vendedor.');
      return;
    }
    if (!editingUser && !email.trim()) {
      setFormError('Ingresa el correo de acceso.');
      return;
    }
    if (!editingUser && password.length < 4) {
      setFormError('La contraseña debe tener al menos 4 caracteres.');
      return;
    }
    if (!almacenUuid) {
      setFormError('Selecciona el almacén o local asignado.');
      return;
    }
    const pctNum = ganaComision ? parseFloat(porcentajeComision) : 0;
    if (ganaComision && (Number.isNaN(pctNum) || pctNum <= 0 || pctNum > 100)) {
      setFormError('Ingresa un porcentaje de comisión válido entre 0.01% y 100%.');
      return;
    }

    setSaving(true);
    try {
      if (editingUser) {
        await api.usuarios.update(editingUser.uuid, {
          nombre: nombre.trim(),
          rol,
          almacen_uuid: almacenUuid,
          gana_comision: ganaComision,
          porcentaje_comision: ganaComision ? pctNum : 0,
          activo,
          ...(password.trim() ? { password: password.trim() } : {}),
        });
        if (onNotify) onNotify(`Usuario "${nombre.trim()}" actualizado correctamente.`);
      } else {
        await api.usuarios.create({
          nombre: nombre.trim(),
          email: email.trim().toLowerCase(),
          password: password.trim(),
          rol,
          almacen_uuid: almacenUuid,
          gana_comision: ganaComision,
          porcentaje_comision: ganaComision ? pctNum : 0,
        });
        if (onNotify) onNotify(`Cajero "${nombre.trim()}" creado y asignado a su local.`);
      }
      setShowModal(false);
      await loadData();
    } catch (err) {
      setFormError(err.message || 'No se pudo guardar el usuario.');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (u) => {
    try {
      await api.usuarios.update(u.uuid, { activo: !u.activo });
      if (onNotify) onNotify(`Usuario "${u.nombre}" ${u.activo ? 'desactivado' : 'activado'}.`);
      await loadData();
    } catch (err) {
      if (onNotify) onNotify(err.message || 'No se pudo cambiar el estado.');
    }
  };

  const handleDelete = async () => {
    if (!confirmDelete) return;
    try {
      await api.usuarios.delete(confirmDelete.uuid);
      if (onNotify) onNotify(`Usuario "${confirmDelete.nombre}" eliminado.`);
      setConfirmDelete(null);
      await loadData();
    } catch (err) {
      if (onNotify) onNotify(err.message || 'Error al eliminar usuario.');
    }
  };

  return (
    <div className="space-y-4">
      <div className="bg-white/95 rounded-3xl border border-slate-200/80 p-5 sm:p-6 shadow-xs flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h3 className="text-sm font-extrabold text-slate-900 flex items-center gap-2">
            <Users className="w-4 h-4 text-blue-600" />
            <span>Usuarios y Cajeros Asignados por Local</span>
          </h3>
          <p className="text-xs text-slate-500 mt-0.5">
            Crea cuentas para tus vendedores o cajeros y asígnales un almacén específico. Al iniciar sesión, solo facturarán y verán el stock y cierre de caja de su sucursal.
          </p>
        </div>

        {!isSubUser && (
          <button
            type="button"
            onClick={openCreateModal}
            className="px-4 py-2.5 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-md shadow-blue-500/20 shrink-0 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Nuevo Cajero / Usuario</span>
          </button>
        )}
      </div>

      {isSubUser && (
        <div className="p-4 rounded-2xl bg-blue-50/70 border border-blue-200 text-xs text-slate-700 flex items-center gap-2.5">
          <ShieldCheck className="w-5 h-5 text-blue-600 shrink-0" />
          <span>
            Estás conectado como <strong>{currentUser?.tipo || 'Cajero'}</strong> asignado a{' '}
            <strong>{currentUser?.almacen_nombre || 'tu local'}</strong>. Solo el Administrador principal puede crear o reasignar usuarios.
          </span>
        </div>
      )}

      <div className="bg-white/95 rounded-3xl border border-slate-200/80 overflow-hidden shadow-xs">
        {loading ? (
          <div className="p-12 text-center flex flex-col items-center gap-3 text-slate-400 text-xs">
            <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
            <span>Cargando usuarios y cajeros...</span>
          </div>
        ) : users.length === 0 ? (
          <div className="p-12 text-center text-slate-500 text-xs flex flex-col items-center gap-2.5">
            <Users className="w-9 h-9 text-slate-300" />
            <p className="font-bold text-slate-700 text-sm">Aún no has creado cajeros o vendedores</p>
            <p className="text-slate-400 max-w-md">
              Agrega a tu equipo y asígnale su sucursal para llevar control separado de ventas, stock y cierre de caja por local.
            </p>
            {!isSubUser && (
              <button
                type="button"
                onClick={openCreateModal}
                className="mt-1 px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer"
              >
                + Crear primer cajero
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200/80 text-slate-500 text-[11px] font-bold uppercase tracking-wider">
                <tr>
                  <th className="py-3.5 px-5">Usuario / Correo</th>
                  <th className="py-3.5 px-4">Rol</th>
                  <th className="py-3.5 px-4">Almacén / Local Asignado</th>
                  <th className="py-3.5 px-4">Esquema de Pago</th>
                  <th className="py-3.5 px-4">Estado</th>
                  {!isSubUser && <th className="py-3.5 px-5 text-right">Acciones</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.uuid} className="hover:bg-slate-50/80 transition-colors">
                    <td className="py-3.5 px-5">
                      <span className="font-bold text-slate-900 block">{u.nombre}</span>
                      <span className="text-[11px] text-slate-400">{u.email}</span>
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-800 border border-indigo-200">
                        {u.rol}
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-xl text-[11px] font-bold bg-blue-50 text-blue-800 border border-blue-200">
                        <Warehouse className="w-3.5 h-3.5" />
                        <span>{u.almacen_nombre || 'Sin asignar'}</span>
                      </span>
                    </td>
                    <td className="py-3.5 px-4">
                      {u.gana_comision ? (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-900 border border-amber-200 font-mono">
                          <Percent className="w-3 h-3 text-amber-600" />
                          <span>Comisión {Number(u.porcentaje_comision || 0)}%</span>
                        </span>
                      ) : (
                        <span className="text-[11px] font-semibold text-slate-400">Sueldo fijo</span>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                        u.activo
                          ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                          : 'bg-rose-50 text-rose-800 border-rose-200'
                      }`}>
                        {u.activo ? <CheckCircle2 className="w-3 h-3" /> : <UserX className="w-3 h-3" />}
                        <span>{u.activo ? 'Activo' : 'Inactivo'}</span>
                      </span>
                    </td>
                    {!isSubUser && (
                      <td className="py-3.5 px-5 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => handleToggleActive(u)}
                            className="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-600 cursor-pointer"
                            title={u.activo ? 'Desactivar acceso' : 'Activar acceso'}
                          >
                            {u.activo ? <UserX className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => openEditModal(u)}
                            className="p-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 cursor-pointer"
                            title="Editar o reasignar almacén"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDelete(u)}
                            className="p-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 cursor-pointer"
                            title="Eliminar usuario"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* MODAL CREAR / EDITAR USUARIO */}
      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/55 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-md overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900">
                  {editingUser ? 'Editar Usuario / Reasignar Local' : 'Nuevo Cajero / Usuario de Local'}
                </h3>
                <p className="text-[11px] text-slate-500">Asigna sus credenciales y sucursal de trabajo.</p>
              </div>
              <button type="button" onClick={() => setShowModal(false)} className="p-1.5 rounded-xl text-slate-400 hover:bg-slate-100 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-6 space-y-4">
              {formError && (
                <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{formError}</span>
                </div>
              )}

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Nombre completo *</label>
                <input
                  type="text"
                  required
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                  placeholder="Ej. María Pérez"
                  className="w-full px-3.5 py-2.5 rounded-2xl border border-slate-300 text-xs"
                />
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Correo de acceso *</label>
                <div className="relative">
                  <Mail className="w-3.5 h-3.5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="email"
                    required
                    disabled={Boolean(editingUser)}
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="cajero@tunegocio.com"
                    className="w-full pl-9 pr-3.5 py-2.5 rounded-2xl border border-slate-300 text-xs disabled:opacity-60"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">
                  {editingUser ? 'Nueva Contraseña (dejar vacío para no cambiar)' : 'Contraseña de acceso *'}
                </label>
                <div className="relative">
                  <Lock className="w-3.5 h-3.5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="password"
                    required={!editingUser}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Mínimo 4 caracteres"
                    className="w-full pl-9 pr-3.5 py-2.5 rounded-2xl border border-slate-300 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Almacén / Local Asignado *</label>
                <select
                  value={almacenUuid}
                  onChange={(e) => setAlmacenUuid(e.target.value)}
                  required
                  className="w-full px-3.5 py-2.5 rounded-2xl border border-slate-300 text-xs bg-white font-semibold"
                >
                  <option value="">— Selecciona un local —</option>
                  {warehouses.map((w) => (
                    <option key={w.uuid} value={w.uuid}>
                      {w.nombre} ({w.codigo || 'ALM'})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Rol</label>
                <select
                  value={rol}
                  onChange={(e) => setRol(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-2xl border border-slate-300 text-xs bg-white"
                >
                  {ROLES.map((r) => (
                    <option key={r.id} value={r.id}>{r.label}</option>
                  ))}
                </select>
              </div>

              {/* Configuración de Comisión por Ventas */}
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
                <label className="flex items-center gap-2.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={ganaComision}
                    onChange={(e) => setGanaComision(e.target.checked)}
                    className="w-4 h-4 rounded border-slate-300 text-amber-600"
                  />
                  <span className="text-xs font-bold text-slate-800">
                    Este empleado gana por comisión de ventas
                  </span>
                </label>

                {ganaComision && (
                  <div className="space-y-2 pt-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {[1, 2, 3, 5, 10].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => setPorcentajeComision(String(preset))}
                          className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border cursor-pointer ${
                            Number(porcentajeComision) === preset
                              ? 'bg-amber-600 text-white border-amber-600'
                              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {preset}%
                        </button>
                      ))}
                      <div className="relative w-24 ml-auto">
                        <input
                          type="number"
                          min="0.01"
                          max="100"
                          step="0.01"
                          required={ganaComision}
                          value={porcentajeComision}
                          onChange={(e) => setPorcentajeComision(e.target.value)}
                          className="w-full px-2.5 py-1 pr-6 rounded-xl border border-slate-300 text-xs font-mono font-bold text-right"
                        />
                        <span className="absolute right-2 top-1/2 -translate-y-1/2 text-[11px] font-bold text-slate-400">%</span>
                      </div>
                    </div>
                    <p className="text-[10px] text-slate-500">
                      El monto generado por sus ventas se calculará automáticamente en <strong>Reportes & Cierre de Caja</strong>.
                    </p>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 rounded-2xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer">
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{editingUser ? 'Guardar Cambios' : 'Crear Usuario'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {confirmDelete && (
        <ConfirmModal
          isOpen={Boolean(confirmDelete)}
          title={`¿Eliminar a "${confirmDelete.nombre}"?`}
          message="Este usuario ya no podrá iniciar sesión en el sistema. Las ventas previas que registró se conservarán."
          confirmText="Sí, eliminar"
          variant="danger"
          onConfirm={handleDelete}
          onCancel={() => setConfirmDelete(null)}
        />
      )}
    </div>
  );
}
