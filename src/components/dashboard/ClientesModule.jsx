import React, { useState, useEffect } from 'react';
import api from '../../services/api';
import ConfirmModal from '../common/ConfirmModal';
import { 
  Users, 
  Plus, 
  Search, 
  Send, 
  Check, 
  DollarSign, 
  BookOpen, 
  ArrowDownLeft, 
  ArrowUpRight, 
  Wallet, 
  Receipt, 
  Calendar, 
  X, 
  MessageCircle, 
  History, 
  UserPlus, 
  Clock, 
  Phone,
  AlertTriangle,
  AlertCircle,
  RotateCcw,
  Loader2,
  RefreshCw,
  Edit2,
  Trash2
} from 'lucide-react';

const HISTORIES_STORAGE_KEY = 'optimus360_client_histories_v1';

export default function ClientesModule({ bcvRate = 884.75, usdtRate = 1000.60 }) {
  const currentUser = api.auth.getUser();
  const userKey = currentUser?.id || currentUser?.email || 'default';
  const CLIENTS_CACHE_KEY = `optimus360_db_clients_cache_${userKey}`;

  const [clients, setClients] = useState(() => {
    try {
      const cached = localStorage.getItem(CLIENTS_CACHE_KEY);
      if (cached) return JSON.parse(cached);
    } catch (e) {}
    return [];
  });
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [activeTab, setActiveTab] = useState('directorio'); // 'directorio' | 'cuentas_por_cobrar'
  const [directorySearch, setDirectorySearch] = useState('');
  const [receivablesSearch, setReceivablesSearch] = useState('');

  // Limpiar cualquier cache viejo con clientes demo precargados
  useEffect(() => {
    try {
      localStorage.removeItem('optimus360_fiado_clients_v2');
      localStorage.removeItem('optimus360_fiado_clients');
    } catch (e) {}
  }, []);

  // Cargar clientes, ventas a crédito y abonos reales directamente desde la base de datos MySQL en Coolify
  const fetchDbClients = async () => {
    setLoading(true);
    try {
      const [dbClientsRes, ventasRes, abonosRes] = await Promise.allSettled([
        api.clientes.getAll(),
        api.ventas.getAll(1, 500),
        api.abonosClientes.getAll()
      ]);

      const dbClients = (dbClientsRes.status === 'fulfilled' && Array.isArray(dbClientsRes.value)) ? dbClientsRes.value : [];
      const dbVentas = (ventasRes.status === 'fulfilled' && Array.isArray(ventasRes.value)) ? ventasRes.value : [];
      const dbAbonos = (abonosRes.status === 'fulfilled' && Array.isArray(abonosRes.value)) ? abonosRes.value : [];

      let localHistories = {};
      try {
        const saved = localStorage.getItem(HISTORIES_STORAGE_KEY);
        if (saved) localHistories = JSON.parse(saved);
      } catch (e) {}

      if (dbClients.length > 0) {
        // Deduplicar por UUID o ID único
        const seenKeys = new Set();
        const uniqueDbClients = [];
        for (const db of dbClients) {
          const k = db.uuid || `CLI-${db.id}`;
          if (!seenKeys.has(k)) {
            seenKeys.add(k);
            uniqueDbClients.push(db);
          }
        }

        const mapped = uniqueDbClients.map(db => {
          const cliKey = db.uuid || `CLI-${db.id}`;
          const cliNameLower = String(db.nombre || '').trim().toLowerCase();
          const savedData = localHistories[cliKey] || localHistories[db.nombre] || {};
          const localHistoryList = Array.isArray(savedData.history) ? [...savedData.history] : [];
          const seenTxIds = new Set(localHistoryList.map(t => String(t.id)));

          // 1. Integrar Ventas a Crédito (donde total > inicial) sincronizadas desde Móvil o Web en MySQL
          const clientCreditSales = dbVentas.filter(v => {
            const vCliUuid = v.cliente_uuid || null;
            const vCliName = String(v.cliente || '').trim().toLowerCase();
            const matchesClient = (db.uuid && vCliUuid === db.uuid) || (cliNameLower && vCliName === cliNameLower);
            const totalV = Number(v.total ?? v.total_usd ?? 0);
            const inicialV = Number(v.inicial ?? totalV);
            return matchesClient && (totalV - inicialV > 0.009);
          });

          for (const v of clientCreditSales) {
            const txId = `sync-venta-${v.uuid || v.id}`;
            if (!seenTxIds.has(txId)) {
              const totalV = Number(v.total ?? v.total_usd ?? 0);
              const inicialV = Number(v.inicial ?? 0);
              const pendingV = Math.max(0, totalV - inicialV);
              seenTxIds.add(txId);
              localHistoryList.push({
                id: txId,
                date: v.fecha || 'Reciente',
                time: 'Crédito',
                type: 'fiado',
                desc: v.productos_resumen ? `Fiado: ${v.productos_resumen}` : 'Venta a crédito',
                amountUsd: pendingV,
                paymentMethod: '-',
                balanceAfter: 0,
                isSyncedFromDb: true
              });
            }
          }

          // 2. Integrar Abonos de Clientes sincronizados desde Móvil o Web en la tabla AbonosClientes de MySQL
          const clientAbonos = dbAbonos.filter(a => {
            const aCliUuid = a.cliente_uuid || null;
            const aCliName = String(a.cliente || '').trim().toLowerCase();
            return (db.uuid && aCliUuid === db.uuid) || (cliNameLower && aCliName === cliNameLower);
          });

          for (const a of clientAbonos) {
            const txId = `sync-abono-${a.uuid || a.id}`;
            const montoA = Number(a.monto || 0);
            // Evitar duplicar si ya existe un movimiento local con el mismo uuid o monto exacto recién creado
            const alreadyInLocal = seenTxIds.has(txId) || localHistoryList.some(t => t.abonoUuid === a.uuid);
            if (!alreadyInLocal && montoA > 0) {
              seenTxIds.add(txId);
              localHistoryList.push({
                id: txId,
                abonoUuid: a.uuid,
                date: a.fecha || 'Reciente',
                time: 'Abono',
                type: 'abono',
                desc: 'Abono a la cuenta',
                amountUsd: montoA,
                paymentMethod: 'Registrado',
                balanceAfter: 0,
                isSyncedFromDb: true
              });
            }
          }

          // 3. Calcular saldo real si hay movimientos sincronizados desde BD o usar el guardado
          let calculatedDebt = savedData.debtUsd !== undefined ? Number(savedData.debtUsd) : 0;
          if (localHistoryList.some(t => t.isSyncedFromDb)) {
            const totalFiados = localHistoryList
              .filter(t => t.type === 'fiado')
              .reduce((acc, t) => acc + (Number(t.amountUsd) || 0), 0);
            const totalAbonos = localHistoryList
              .filter(t => t.type === 'abono')
              .reduce((acc, t) => acc + (Number(t.amountUsd) || 0), 0);
            const rawCalc = Math.max(0, totalFiados - totalAbonos);
            calculatedDebt = rawCalc < 0.01 ? 0 : Number(rawCalc.toFixed(2));
          }

          return {
            id: cliKey,
            dbId: db.id,
            uuid: db.uuid,
            name: db.nombre,
            nickname: db.responsable || db.zona || 'Cliente Registrado',
            phone: db.telefono || '',
            debtUsd: calculatedDebt,
            creditLimit: savedData.creditLimit || 50,
            status: calculatedDebt > 0 ? 'Al día' : 'Solvente',
            history: localHistoryList
          };
        });
        setClients(mapped);
        try {
          localStorage.setItem(CLIENTS_CACHE_KEY, JSON.stringify(mapped));
        } catch (e) {}
      } else {
        setClients([]);
        try {
          localStorage.removeItem(CLIENTS_CACHE_KEY);
        } catch (e) {}
      }
    } catch (err) {
      console.warn('Aviso: no se pudieron cargar clientes de MySQL:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchDbClients();
  }, []);

  // Modales
  const [selectedClientForPassbook, setSelectedClientForPassbook] = useState(null);
  const [clientForAbono, setClientForAbono] = useState(null);
  const [clientForFiado, setClientForFiado] = useState(null);
  const [showNewClientModal, setShowNewClientModal] = useState(false);

  // Estados del formulario de Abono
  const [abonoCurrency, setAbonoCurrency] = useState('USD');
  const [abonoAmount, setAbonoAmount] = useState('');
  const [abonoMethod, setAbonoMethod] = useState('Pago Móvil (BCV)');
  const [abonoNote, setAbonoNote] = useState('');
  const [lastAbonoReceipt, setLastAbonoReceipt] = useState(null);

  // Estados del formulario de Anotar Fiado Rápido
  const [fiadoDesc, setFiadoDesc] = useState('');
  const [fiadoAmount, setFiadoAmount] = useState('');

  // Estados del formulario de Nuevo Cliente
  const [newName, setNewName] = useState('');
  const [newNickname, setNewNickname] = useState('');
  const [newPhone, setNewPhone] = useState('');
  const [newCreditLimit, setNewCreditLimit] = useState('50');
  const [newInitialDebt, setNewInitialDebt] = useState('0');
  const [newClientError, setNewClientError] = useState('');

  // Estados del formulario de Editar Cliente
  const [editingClient, setEditingClient] = useState(null);
  const [editClientName, setEditClientName] = useState('');
  const [editClientNickname, setEditClientNickname] = useState('');
  const [editClientPhone, setEditClientPhone] = useState('');
  const [editClientLimit, setEditClientLimit] = useState('50');
  const [editClientError, setEditClientError] = useState('');

  // Notificación rápida
  const [toastMessage, setToastMessage] = useState(null);
  const showToast = (msg) => {
    setToastMessage(msg);
    setTimeout(() => setToastMessage(null), 3500);
  };

  // 1. REGISTRAR ABONO (Sincronizado en tiempo real con AbonosClientes en MySQL y App Móvil)
  const handleConfirmAbono = async (e) => {
    e.preventDefault();
    if (!clientForAbono || !abonoAmount) return;

    const rawVal = parseFloat(abonoAmount) || 0;
    if (rawVal <= 0) return;

    const amountInUsd = abonoCurrency === 'USD' 
      ? rawVal 
      : (rawVal / (bcvRate || 1));

    const client = clients.find(c => c.id === clientForAbono.id);
    if (!client) return;

    setSaving(true);
    let syncedAbonoUuid = `abo-${Date.now()}`;
    try {
      const abonoRes = await api.abonosClientes.create({
        cliente: client.name,
        cliente_uuid: client.uuid || null,
        monto: Number(amountInUsd.toFixed(2)),
      });
      if (abonoRes?.uuid) syncedAbonoUuid = abonoRes.uuid;
    } catch (errSync) {
      console.warn('Error sincronizando abono en servidor:', errSync);
    } finally {
      setSaving(false);
    }

    const rawNewDebt = Math.max(0, client.debtUsd - amountInUsd);
    const newDebt = rawNewDebt < 0.01 ? 0 : Number(rawNewDebt.toFixed(2));
    const newStatus = newDebt === 0 ? 'Solvente' : 'Al día';

    const now = new Date();
    const dateStr = now.toLocaleDateString('es-VE', { day: '2-digit', month: 'short', year: 'numeric' });
    const timeStr = now.toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit', hour12: true });

    const newTx = {
      id: `sync-abono-${syncedAbonoUuid}`,
      abonoUuid: syncedAbonoUuid,
      date: dateStr,
      time: timeStr,
      type: 'abono',
      desc: abonoNote.trim() || 'Abono a la cuenta',
      amountUsd: amountInUsd,
      paymentMethod: abonoMethod,
      balanceAfter: newDebt,
      isSyncedFromDb: true
    };

    const updatedClients = clients.map(c => {
      if (c.id === client.id) {
        return {
          ...c,
          debtUsd: newDebt,
          status: newStatus,
          history: [newTx, ...(c.history || [])]
        };
      }
      return c;
    });

    setClients(updatedClients);

    // Persistir estado de deudas y movimientos del cliente
    try {
      const savedHistories = JSON.parse(localStorage.getItem(HISTORIES_STORAGE_KEY) || '{}');
      savedHistories[client.id] = {
        debtUsd: newDebt,
        creditLimit: client.creditLimit,
        history: [newTx, ...(client.history || [])]
      };
      if (client.name) savedHistories[client.name] = savedHistories[client.id];
      localStorage.setItem(HISTORIES_STORAGE_KEY, JSON.stringify(savedHistories));
    } catch (e) {}

    const receiptData = {
      clientName: client.name,
      clientPhone: client.phone,
      amountAbonoUsd: amountInUsd,
      amountAbonoBs: amountInUsd * bcvRate,
      method: abonoMethod,
      remainingDebtUsd: newDebt,
      remainingDebtBs: newDebt * bcvRate,
      date: `${dateStr} ${timeStr}`
    };

    setLastAbonoReceipt(receiptData);
    setClientForAbono(null);
    setAbonoAmount('');
    setAbonoNote('');

    if (selectedClientForPassbook && selectedClientForPassbook.id === client.id) {
      setSelectedClientForPassbook({
        ...client,
        debtUsd: newDebt,
        status: newStatus,
        history: [newTx, ...(client.history || [])]
      });
    }

    showToast(`¡Abono de $${amountInUsd.toFixed(2)} registrado para ${client.name}!`);
  };

  // 2. ANOTAR FIADO RÁPIDO (Sincronizado en tiempo real como Venta a Crédito con inicial=0 en MySQL y App Móvil)
  const handleConfirmFiado = async (e) => {
    e.preventDefault();
    if (!clientForFiado || !fiadoAmount) return;

    const amountInUsd = parseFloat(fiadoAmount) || 0;
    if (amountInUsd <= 0) return;

    const client = clients.find(c => c.id === clientForFiado.id);
    if (!client) return;

    const cleanDesc = fiadoDesc.trim() || 'Compra fiada en mostrador';
    let syncedVentaUuid = `fiado-${Date.now()}`;

    setSaving(true);
    try {
      const pad = (n) => String(n).padStart(2, '0');
      const d = new Date();
      const fechaSql = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
      const vUuid = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : `vnt-fiado-${Date.now()}`;
      const vdUuid = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : `vdet-fiado-${Date.now()}`;

      await api.sync.push({
        ventas: [
          {
            uuid: vUuid,
            cliente: client.name,
            cliente_uuid: client.uuid || null,
            fecha: fechaSql,
            total: Number(amountInUsd.toFixed(2)),
            inicial: 0,
            eliminado: 0,
          },
        ],
        venta_detalles: [
          {
            uuid: vdUuid,
            venta_uuid: vUuid,
            producto: cleanDesc,
            cantidad: 1,
            precio: Number(amountInUsd.toFixed(2)),
            total: Number(amountInUsd.toFixed(2)),
            fecha: fechaSql,
            eliminado: 0,
          },
        ],
      });
      syncedVentaUuid = vUuid;
    } catch (errFiado) {
      console.warn('Error sincronizando fiado en servidor:', errFiado);
    } finally {
      setSaving(false);
    }

    const newDebt = client.debtUsd + amountInUsd;
    const newStatus = client.status === 'Solvente' ? 'Al día' : client.status;

    const now = new Date();
    const dateStr = now.toLocaleDateString('es-VE', { day: '2-digit', month: 'short', year: 'numeric' });
    const timeStr = now.toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit', hour12: true });

    const newTx = {
      id: `sync-venta-${syncedVentaUuid}`,
      date: dateStr,
      time: timeStr,
      type: 'fiado',
      desc: cleanDesc,
      amountUsd: amountInUsd,
      paymentMethod: '-',
      balanceAfter: newDebt,
      isSyncedFromDb: true
    };

    const updatedClients = clients.map(c => {
      if (c.id === client.id) {
        return {
          ...c,
          debtUsd: newDebt,
          status: newStatus,
          history: [newTx, ...(c.history || [])]
        };
      }
      return c;
    });

    setClients(updatedClients);

    try {
      const savedHistories = JSON.parse(localStorage.getItem(HISTORIES_STORAGE_KEY) || '{}');
      savedHistories[client.id] = {
        debtUsd: newDebt,
        creditLimit: client.creditLimit,
        history: [newTx, ...(client.history || [])]
      };
      if (client.name) savedHistories[client.name] = savedHistories[client.id];
      localStorage.setItem(HISTORIES_STORAGE_KEY, JSON.stringify(savedHistories));
    } catch (e) {}

    setClientForFiado(null);
    setFiadoDesc('');
    setFiadoAmount('');

    if (selectedClientForPassbook && selectedClientForPassbook.id === client.id) {
      setSelectedClientForPassbook({
        ...client,
        debtUsd: newDebt,
        status: newStatus,
        history: [newTx, ...(client.history || [])]
      });
    }

    showToast(`Se anotaron $${amountInUsd.toFixed(2)} a la libreta de ${client.name}`);
  };

  // 3. NUEVO CLIENTE (Guardar en Base de Datos MySQL)
  const handleCreateClient = async (e) => {
    e.preventDefault();
    if (!newName.trim()) return;
    setSaving(true);
    setNewClientError('');

    try {
      const initialDebt = parseFloat(newInitialDebt) || 0;
      const limit = parseFloat(newCreditLimit) || 50;

      const res = await api.clientes.create({
        nombre: newName.trim(),
        responsable: newNickname.trim(),
        telefono: newPhone.trim()
      });

      const newCliId = res?.uuid || `CLI-${res?.id || Date.now()}`;
      const newClientObj = {
        id: newCliId,
        uuid: res?.uuid || newCliId,
        name: newName.trim(),
        nickname: newNickname.trim() || 'Cliente Registrado',
        phone: newPhone.trim(),
        debtUsd: initialDebt,
        creditLimit: limit,
        status: initialDebt > 0 ? 'Al día' : 'Solvente',
        history: initialDebt > 0 ? [{
          id: `tx-${Date.now()}`,
          date: new Date().toLocaleDateString('es-VE', { day: '2-digit', month: 'short', year: 'numeric' }),
          time: new Date().toLocaleTimeString('es-VE', { hour: '2-digit', minute: '2-digit', hour12: true }),
          type: 'fiado',
          desc: 'Saldo anotado anterior (migración)',
          amountUsd: initialDebt,
          paymentMethod: '-',
          balanceAfter: initialDebt
        }] : []
      };

      // Añadir inmediatamente al estado y cache para que nunca desaparezca
      setClients(prev => {
        const updated = [newClientObj, ...prev.filter(c => c.id !== newCliId && c.name !== newName.trim())];
        try {
          localStorage.setItem(CLIENTS_CACHE_KEY, JSON.stringify(updated));
        } catch (e) {}
        return updated;
      });

      if (initialDebt > 0) {
        try {
          const savedHistories = JSON.parse(localStorage.getItem(HISTORIES_STORAGE_KEY) || '{}');
          savedHistories[newCliId] = {
            debtUsd: initialDebt,
            creditLimit: limit,
            history: newClientObj.history
          };
          savedHistories[newName.trim()] = savedHistories[newCliId];
          localStorage.setItem(HISTORIES_STORAGE_KEY, JSON.stringify(savedHistories));
        } catch (e) {}
      }

      const clientAddedName = newName.trim();
      setShowNewClientModal(false);
      setNewName('');
      setNewNickname('');
      setNewPhone('');
      setNewCreditLimit('50');
      setNewInitialDebt('0');

      showToast(`Cliente "${clientAddedName}" registrado correctamente.`);
      await fetchDbClients();
    } catch (err) {
      setNewClientError(err.message || 'No se pudo guardar el cliente. Intenta nuevamente.');
    } finally {
      setSaving(false);
    }
  };

  // 3.1 EDITAR CLIENTE
  const handleStartEditClient = (client) => {
    setEditingClient(client);
    setEditClientName(client.name || '');
    setEditClientNickname(client.nickname || '');
    setEditClientPhone(client.phone || '');
    setEditClientLimit(String(client.creditLimit || 50));
    setEditClientError('');
  };

  const handleSaveEditClient = async (e) => {
    e.preventDefault();
    if (!editClientName.trim()) {
      setEditClientError('El nombre del cliente es obligatorio.');
      return;
    }
    setSaving(true);
    setEditClientError('');

    try {
      const targetUuid = editingClient.dbId || editingClient.uuid || editingClient.id;
      const limit = parseFloat(editClientLimit) || 50;
      const updatePayload = {
        nombre: editClientName.trim(),
        responsable: editClientNickname.trim() || 'Cliente Registrado',
        telefono: editClientPhone.trim()
      };

      await api.clientes.update(targetUuid, updatePayload);

      const updated = clients.map(c => {
        if (c.id === editingClient.id || c.uuid === targetUuid) {
          return {
            ...c,
            name: editClientName.trim(),
            nickname: editClientNickname.trim() || 'Cliente Registrado',
            phone: editClientPhone.trim(),
            creditLimit: limit
          };
        }
        return c;
      });

      setClients(updated);
      try {
        localStorage.setItem(CLIENTS_CACHE_KEY, JSON.stringify(updated));
        const savedHistories = JSON.parse(localStorage.getItem(HISTORIES_STORAGE_KEY) || '{}');
        if (savedHistories[editingClient.id]) {
          savedHistories[editingClient.id].creditLimit = limit;
        }
        savedHistories[editClientName.trim()] = savedHistories[editingClient.id];
        localStorage.setItem(HISTORIES_STORAGE_KEY, JSON.stringify(savedHistories));
      } catch (e) {}

      if (selectedClientForPassbook && (selectedClientForPassbook.id === editingClient.id || selectedClientForPassbook.uuid === targetUuid)) {
        setSelectedClientForPassbook(prev => ({
          ...prev,
          name: editClientName.trim(),
          nickname: editClientNickname.trim() || 'Cliente Registrado',
          phone: editClientPhone.trim(),
          creditLimit: limit
        }));
      }

      setEditingClient(null);
      showToast(`Cliente "${editClientName.trim()}" actualizado.`);
      await fetchDbClients();
    } catch (err) {
      setEditClientError(err.message || 'Error al actualizar cliente.');
    } finally {
      setSaving(false);
    }
  };

  const [deleteClientTarget, setDeleteClientTarget] = useState(null);
  const [deletingClient, setDeletingClient] = useState(false);

  const handleDeleteClient = (client) => {
    setDeleteClientTarget(client);
  };

  const confirmDeleteClient = async () => {
    if (!deleteClientTarget) return;
    const client = deleteClientTarget;
    setDeletingClient(true);
    try {
      const targetUuid = client.dbId || client.uuid || client.id;
      await api.clientes.delete(targetUuid);
      const updated = clients.filter(c => c.id !== client.id && c.uuid !== targetUuid);
      setClients(updated);
      try {
        localStorage.setItem(CLIENTS_CACHE_KEY, JSON.stringify(updated));
      } catch (e) {}
      if (selectedClientForPassbook && selectedClientForPassbook.id === client.id) {
        setSelectedClientForPassbook(null);
      }
      setDeleteClientTarget(null);
      showToast(`Cliente "${client.name}" eliminado.`);
    } catch (err) {
      setDeleteClientTarget(null);
      showToast(err.message || 'Error al eliminar cliente.');
    } finally {
      setDeletingClient(false);
    }
  };

  // 4. WHATSAPP
  const sendWhatsappReminder = (client) => {
    const debtBs = (client.debtUsd * bcvRate).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    const msg = `Hola estimado/a ${client.name}, le saludamos cordialmente de la bodega. Le recordamos su saldo pendiente en la cuenta de $${client.debtUsd.toFixed(2)} USD (equivalente a Bs. ${debtBs} a la tasa oficial BCV de hoy). ¡Muchas gracias por su preferencia!`;
    window.open(`https://wa.me/${client.phone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(msg)}`, '_blank');
  };

  const sendWhatsappReceipt = (receipt) => {
    const msg = `*COMPROBANTE DE ABONO - BODEGA*\n` +
      `Estimado/a ${receipt.clientName},\n\n` +
      `Confirmamos el registro de su abono con éxito:\n` +
      `• Monto abonado: $${receipt.amountAbonoUsd.toFixed(2)} USD (Bs. ${receipt.amountAbonoBs.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })})\n` +
      `• Forma de pago: ${receipt.method}\n` +
      `• Fecha: ${receipt.date}\n\n` +
      (receipt.remainingDebtUsd <= 0
        ? `*¡Felicidades, su cuenta queda completamente SOLVENTE ($0.00)! Muchas gracias.*`
        : `*Saldo pendiente restante:* $${receipt.remainingDebtUsd.toFixed(2)} USD (Bs. ${receipt.remainingDebtBs.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} a tasa BCV).\n\n¡Gracias por su puntualidad!`);

    window.open(`https://wa.me/${receipt.clientPhone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(msg)}`, '_blank');
  };

  const sendWhatsappPassbookSummary = (client) => {
    const debtBs = (client.debtUsd * bcvRate).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
    let text = `*ESTADO DE CUENTA - LA LIBRETA DIGITAL*\nCliente: ${client.name} (${client.nickname})\n\n`;
    text += `*Saldo actual por pagar:* $${client.debtUsd.toFixed(2)} USD (Bs. ${debtBs} a tasa BCV Bs. ${bcvRate.toFixed(2)})\n\n`;
    text += `*Últimos movimientos anotados:*\n`;

    const recent = (client.history || []).slice(0, 5);
    recent.forEach((tx) => {
      const sign = tx.type === 'abono' ? 'ABONÓ (-)' : 'FIÓ (+)';
      text += `• ${tx.date}: ${sign} $${tx.amountUsd.toFixed(2)} [${tx.desc}]\n`;
    });

    text += `\n¡Gracias por su confianza!`;
    window.open(`https://wa.me/${client.phone.replace(/[^0-9]/g, '')}?text=${encodeURIComponent(text)}`, '_blank');
  };

  const totalDebtUsd = clients.reduce((sum, c) => sum + (c.debtUsd > 0.009 ? c.debtUsd : 0), 0);
  const activeReceivables = clients.filter((c) => c.debtUsd > 0.009);
  const totalClientsWithDebt = activeReceivables.length;

  const matchesQuery = (c, query) => {
    const q = query.trim().toLowerCase();
    if (!q) return true;
    return (
      String(c.name || '').toLowerCase().includes(q) ||
      String(c.nickname || '').toLowerCase().includes(q) ||
      String(c.phone || '').toLowerCase().includes(q)
    );
  };

  const filteredDirectoryClients = clients.filter((c) => matchesQuery(c, directorySearch));
  const filteredReceivableClients = activeReceivables.filter((c) => matchesQuery(c, receivablesSearch));

  return (
    <div className="space-y-6">
      
      {/* Toast Notificación */}
      {toastMessage && (
        <div className="fixed bottom-5 right-5 z-50 bg-slate-900 text-white px-4 py-3 rounded-2xl shadow-xl flex items-center gap-2.5 text-xs border border-slate-800 animate-in fade-in slide-in-from-bottom-2">
          <Check className="w-4 h-4 text-emerald-400" />
          <span>{toastMessage}</span>
        </div>
      )}

      {/* Cabecera Principal */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white/95 backdrop-blur-xs p-5 sm:p-6 rounded-3xl border border-slate-200/80 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-extrabold text-slate-900">Directorio de Clientes</h2>
            <span className="px-2.5 py-0.5 rounded-full bg-emerald-50 text-emerald-800 border border-emerald-200 text-[10px] font-bold">
              Libreta de Fiado
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Gestión de clientes, cuentas por cobrar, libreta de fiado con abonos parciales y comprobantes de WhatsApp
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={fetchDbClients}
            disabled={loading}
            className="p-2.5 text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-2xl transition-all"
            title="Actualizar lista de clientes"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <button
            onClick={() => {
              setNewClientError('');
              setShowNewClientModal(true);
            }}
            className="px-4 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-2xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all shadow-md shadow-blue-500/20 hover:shadow-lg hover:shadow-blue-500/30 shrink-0"
          >
            <UserPlus className="w-4 h-4" />
            <span>Nuevo Cliente</span>
          </button>
        </div>
      </div>

      {/* Tarjetas de Resumen Rápido de la Bodega */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        
        {/* Total Fiado en la Calle */}
        <div className="bg-gradient-to-br from-amber-500/10 via-white to-white p-5 rounded-3xl border border-amber-200/90 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Total Fiado en Calle (Por cobrar)</span>
            <div className="w-8 h-8 rounded-xl bg-amber-100 text-amber-800 flex items-center justify-center">
              <Wallet className="w-4 h-4" />
            </div>
          </div>
          <div className="text-3xl font-mono font-extrabold text-slate-900 mt-1.5">
            ${totalDebtUsd.toFixed(2)} <span className="text-xs font-bold text-slate-400">USD</span>
          </div>
          <div className="text-xs font-mono text-emerald-800 font-bold mt-1">
            Bs. {(totalDebtUsd * bcvRate).toLocaleString('es-VE', { maximumFractionDigits: 2 })} VES (Tasa BCV)
          </div>
        </div>

        {/* Clientes con cuenta abierta */}
        <div className="bg-white/95 backdrop-blur-xs p-5 rounded-3xl border border-slate-200/80 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Cuentas con Deuda Activa</span>
            <div className="w-8 h-8 rounded-xl bg-blue-100 text-blue-800 flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <div className="text-3xl font-mono font-extrabold text-slate-900 mt-1.5">
            {totalClientsWithDebt} <span className="text-xs font-normal text-slate-400">clientes con deuda</span>
          </div>
          <div className="text-xs text-slate-500 font-medium mt-1">
            De un total de {clients.length} clientes registrados en libreta
          </div>
        </div>

        {/* Tasa Oficial de Cobro */}
        <div className="bg-gradient-to-br from-blue-500/10 via-white to-white p-5 rounded-3xl border border-blue-200/90 shadow-2xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-slate-500">Tasa Oficial de Cobro</span>
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shadow-[0_0_6px_rgba(16,185,129,0.8)]" />
          </div>
          <div className="text-3xl font-mono font-extrabold text-blue-950 mt-1.5">
            Bs. {bcvRate.toFixed(2)}
          </div>
          <div className="text-[11px] text-slate-500 font-medium mt-1">
            Los abonos en Bolívares se descuentan a esta tasa oficial
          </div>
        </div>

      </div>

      {/* Alerta de último recibo generado listo para WhatsApp */}
      {lastAbonoReceipt && (
        <div className="p-4 bg-emerald-50 border border-emerald-200 rounded-3xl flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs text-emerald-950 shadow-2xs">
          <div className="flex items-center gap-2.5">
            <Receipt className="w-5 h-5 text-emerald-600 shrink-0" />
            <div>
              <div className="font-bold">
                ¡Abono registrado con éxito para {lastAbonoReceipt.clientName}!
              </div>
              <div className="text-emerald-800">
                Abonó <strong>${lastAbonoReceipt.amountAbonoUsd.toFixed(2)}</strong> vía {lastAbonoReceipt.method}. Saldo restante: <strong>${lastAbonoReceipt.remainingDebtUsd.toFixed(2)} USD</strong>.
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              onClick={() => sendWhatsappReceipt(lastAbonoReceipt)}
              className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold flex items-center gap-1.5 transition-colors shadow-2xs"
            >
              <MessageCircle className="w-3.5 h-3.5" />
              <span>Enviar Recibo al WhatsApp</span>
            </button>
            <button
              onClick={() => setLastAbonoReceipt(null)}
              className="p-1.5 rounded-lg text-emerald-700 hover:bg-emerald-100"
              title="Ocultar"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Pestañas: Directorio de Clientes | Cuentas por Cobrar */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('directorio')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs font-bold transition-all cursor-pointer ${
            activeTab === 'directorio'
              ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-md shadow-blue-500/20'
              : 'bg-white hover:bg-slate-100 text-slate-600 border border-slate-200'
          }`}
        >
          <Users className="w-4 h-4" />
          <span>Directorio de Clientes</span>
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono ${
            activeTab === 'directorio' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'
          }`}>
            {clients.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('cuentas_por_cobrar')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs font-bold transition-all cursor-pointer ${
            activeTab === 'cuentas_por_cobrar'
              ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-md shadow-blue-500/20'
              : 'bg-white hover:bg-slate-100 text-slate-600 border border-slate-200'
          }`}
        >
          <Wallet className="w-4 h-4" />
          <span>Cuentas por Cobrar</span>
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono font-bold ${
            activeTab === 'cuentas_por_cobrar'
              ? 'bg-white/20 text-white'
              : totalClientsWithDebt > 0
                ? 'bg-amber-100 text-amber-900'
                : 'bg-emerald-100 text-emerald-800'
          }`}>
            {totalClientsWithDebt}
          </span>
        </button>
      </div>

      {/* PESTAÑA 1: DIRECTORIO DE CLIENTES */}
      {activeTab === 'directorio' && (
        <div className="space-y-4">
          {/* Buscador del Directorio */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={directorySearch}
              onChange={(e) => setDirectorySearch(e.target.value)}
              placeholder="Buscar cliente por nombre, apodo (ej. Doña Carmen, Taller) o teléfono..."
              className="w-full bg-white border border-slate-300/80 rounded-2xl pl-10 pr-4 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 shadow-2xs"
            />
          </div>

          <div className="bg-white/95 backdrop-blur-xs rounded-3xl border border-slate-200/80 overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200/80 text-slate-500 text-[11px] font-bold uppercase tracking-wider">
                  <tr>
                    <th className="py-3.5 px-5">Cliente</th>
                    <th className="py-3.5 px-4">Teléfono WhatsApp</th>
                    <th className="py-3.5 px-4">Límite de Crédito</th>
                    <th className="py-3.5 px-4">Estado</th>
                    <th className="py-3.5 px-5 text-right">Acciones</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan="5" className="py-12 text-center text-slate-400">
                        <div className="flex flex-col items-center justify-center gap-2">
                          <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
                          <span>Cargando clientes...</span>
                        </div>
                      </td>
                    </tr>
                  ) : filteredDirectoryClients.length === 0 ? (
                    <tr>
                      <td colSpan="5" className="py-12 text-center text-slate-500">
                        <div className="flex flex-col items-center justify-center gap-2">
                          <Users className="w-8 h-8 text-slate-300" />
                          <p className="font-bold text-slate-700 text-sm">
                            {directorySearch.trim() ? 'No se encontraron clientes' : 'No hay clientes registrados'}
                          </p>
                          <p className="text-slate-400 text-xs">
                            {directorySearch.trim()
                              ? 'Prueba con otro nombre, apodo o número de teléfono.'
                              : 'Haz clic en "Nuevo Cliente" para agregar a tu directorio.'}
                          </p>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredDirectoryClients.map((client) => {
                      const hasDebt = client.debtUsd > 0.009;
                      const recentCount = (client.history || []).length;

                      return (
                        <tr key={client.id} className="hover:bg-slate-50/80 transition-colors">
                          {/* Cliente y Apodo */}
                          <td className="py-3.5 px-5">
                            <div className="flex items-center gap-2.5">
                              <div className={`w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs shrink-0 ${
                                hasDebt ? 'bg-amber-100 text-amber-900' : 'bg-blue-100 text-blue-900'
                              }`}>
                                {client.name.substring(0, 2).toUpperCase()}
                              </div>
                              <div>
                                <div className="font-bold text-slate-900 flex items-center gap-1.5 flex-wrap">
                                  <span>{client.name}</span>
                                  {client.nickname && (
                                    <span className="text-[10px] text-slate-500 font-normal">
                                      ({client.nickname})
                                    </span>
                                  )}
                                </div>
                                <button
                                  onClick={() => setSelectedClientForPassbook(client)}
                                  className="text-[10px] text-blue-600 hover:underline font-bold flex items-center gap-1 mt-0.5 cursor-pointer"
                                >
                                  <BookOpen className="w-3 h-3" />
                                  <span>Ver libreta ({recentCount} movs)</span>
                                </button>
                              </div>
                            </div>
                          </td>

                          {/* Teléfono */}
                          <td className="py-3.5 px-4 font-mono text-slate-600">
                            {client.phone || <span className="text-slate-300 font-sans">Sin teléfono</span>}
                          </td>

                          {/* Límite de Crédito */}
                          <td className="py-3.5 px-4 font-mono font-bold text-slate-700">
                            ${Number(client.creditLimit || 50).toFixed(2)}
                          </td>

                          {/* Estado */}
                          <td className="py-3.5 px-4">
                            {hasDebt ? (
                              <button
                                type="button"
                                onClick={() => setActiveTab('cuentas_por_cobrar')}
                                className="px-2.5 py-1 rounded-full text-[10px] font-bold border bg-amber-50 text-amber-900 border-amber-200 hover:bg-amber-100 transition-colors cursor-pointer"
                                title="Ver en Cuentas por Cobrar"
                              >
                                Pendiente (${client.debtUsd.toFixed(2)})
                              </button>
                            ) : (
                              <span className="px-2.5 py-1 rounded-full text-[10px] font-bold border bg-emerald-50 text-emerald-800 border-emerald-200">
                                Solvente
                              </span>
                            )}
                          </td>

                          {/* Acciones del Directorio */}
                          <td className="py-3.5 px-5 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                onClick={() => setSelectedClientForPassbook(client)}
                                className="p-1.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-700 transition-colors cursor-pointer"
                                title="Abrir libreta del cliente"
                              >
                                <BookOpen className="w-3.5 h-3.5" />
                              </button>

                              <button
                                onClick={() => setClientForFiado(client)}
                                className="px-2.5 py-1 bg-white hover:bg-amber-50 text-amber-950 border border-amber-300 rounded-xl text-[11px] font-bold transition-all flex items-center gap-1 shadow-2xs cursor-pointer"
                                title="Anotar cuenta por cobrar / fiado"
                              >
                                <Plus className="w-3 h-3 text-amber-600" />
                                <span>Fiar</span>
                              </button>

                              <button
                                onClick={() => handleStartEditClient(client)}
                                className="p-1.5 rounded-xl border border-slate-200 hover:bg-blue-50 hover:text-blue-600 text-slate-500 transition-colors cursor-pointer"
                                title="Editar datos del cliente"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>

                              <button
                                onClick={() => handleDeleteClient(client)}
                                className="p-1.5 rounded-xl border border-slate-200 hover:bg-rose-50 hover:text-rose-600 text-slate-400 transition-colors cursor-pointer"
                                title="Eliminar cliente"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* PESTAÑA 2: CUENTAS POR COBRAR (Solo cuentas con saldo pendiente; al saldar desaparece) */}
      {activeTab === 'cuentas_por_cobrar' && (
        <div className="space-y-4">
          {/* Buscador de Cuentas por Cobrar */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={receivablesSearch}
              onChange={(e) => setReceivablesSearch(e.target.value)}
              placeholder="Buscar cuenta por cobrar por cliente, apodo o teléfono..."
              className="w-full bg-white border border-slate-300/80 rounded-2xl pl-10 pr-4 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 shadow-2xs"
            />
          </div>

          <div className="bg-white/95 backdrop-blur-xs rounded-3xl border border-slate-200/80 overflow-hidden shadow-xs">
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead className="bg-slate-50 border-b border-slate-200/80 text-slate-500 text-[11px] font-bold uppercase tracking-wider">
                  <tr>
                    <th className="py-3.5 px-5">Cliente</th>
                    <th className="py-3.5 px-4">Teléfono WhatsApp</th>
                    <th className="py-3.5 px-4">Saldo Deuda ($ USD)</th>
                    <th className="py-3.5 px-4">Equivalente en Bs (BCV)</th>
                    <th className="py-3.5 px-4">Estado</th>
                    <th className="py-3.5 px-5 text-right">Operaciones de Cobro</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loading ? (
                    <tr>
                      <td colSpan="6" className="py-12 text-center text-slate-400">
                        <div className="flex flex-col items-center justify-center gap-2">
                          <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
                          <span>Cargando cuentas por cobrar...</span>
                        </div>
                      </td>
                    </tr>
                  ) : filteredReceivableClients.length === 0 ? (
                    <tr>
                      <td colSpan="6" className="py-12 text-center text-slate-500">
                        <div className="flex flex-col items-center justify-center gap-2">
                          <div className="w-10 h-10 rounded-2xl bg-emerald-50 text-emerald-600 flex items-center justify-center">
                            <Check className="w-5 h-5" />
                          </div>
                          <p className="font-bold text-slate-700 text-sm">
                            {receivablesSearch.trim()
                              ? 'No se encontraron cuentas por cobrar'
                              : '¡No hay cuentas por cobrar pendientes!'}
                          </p>
                          <p className="text-slate-400 text-xs">
                            {receivablesSearch.trim()
                              ? 'Intenta con otro término de búsqueda.'
                              : 'Cuando se salda una cuenta, el registro desaparece automáticamente de esta lista.'}
                          </p>
                        </div>
                      </td>
                    </tr>
                  ) : (
                    filteredReceivableClients.map((client) => {
                      const recentCount = (client.history || []).length;

                      return (
                        <tr key={client.id} className="hover:bg-slate-50/80 transition-colors">
                          {/* Cliente y Apodo */}
                          <td className="py-3.5 px-5">
                            <div className="flex items-center gap-2.5">
                              <div className="w-8 h-8 rounded-full flex items-center justify-center font-bold text-xs bg-amber-100 text-amber-900 shrink-0">
                                {client.name.substring(0, 2).toUpperCase()}
                              </div>
                              <div>
                                <div className="font-bold text-slate-900 flex items-center gap-1.5 flex-wrap">
                                  <span>{client.name}</span>
                                  {client.nickname && (
                                    <span className="text-[10px] text-slate-500 font-normal">
                                      ({client.nickname})
                                    </span>
                                  )}
                                </div>
                                <button
                                  onClick={() => setSelectedClientForPassbook(client)}
                                  className="text-[10px] text-blue-600 hover:underline font-bold flex items-center gap-1 mt-0.5 cursor-pointer"
                                >
                                  <BookOpen className="w-3 h-3" />
                                  <span>Ver libreta ({recentCount} movs)</span>
                                </button>
                              </div>
                            </div>
                          </td>

                          {/* Teléfono */}
                          <td className="py-3.5 px-4 font-mono text-slate-600">
                            {client.phone || <span className="text-slate-300 font-sans">Sin teléfono</span>}
                          </td>

                          {/* Deuda USD */}
                          <td className="py-3.5 px-4 font-mono">
                            <span className="font-extrabold text-sm text-amber-950">
                              ${client.debtUsd.toFixed(2)}
                            </span>
                            <div className="text-[10px] text-slate-400">
                              Límite: ${Number(client.creditLimit || 50).toFixed(2)}
                            </div>
                          </td>

                          {/* Deuda en Bolívares */}
                          <td className="py-3.5 px-4 font-mono text-emerald-800 font-semibold">
                            Bs. {(client.debtUsd * bcvRate).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>

                          {/* Estado */}
                          <td className="py-3.5 px-4">
                            <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                              client.status === 'Vencido'
                                ? 'bg-rose-50 text-rose-800 border-rose-200'
                                : 'bg-amber-50 text-amber-900 border-amber-200'
                            }`}>
                              {client.status === 'Solvente' ? 'Pendiente' : client.status}
                            </span>
                          </td>

                          {/* Acciones Rápidas de Cobro */}
                          <td className="py-3.5 px-5 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                onClick={() => setSelectedClientForPassbook(client)}
                                className="p-1.5 rounded-xl border border-slate-200 hover:bg-slate-100 text-slate-700 transition-colors cursor-pointer"
                                title="Abrir libreta del cliente"
                              >
                                <BookOpen className="w-3.5 h-3.5" />
                              </button>

                              <button
                                onClick={() => setClientForFiado(client)}
                                className="px-2.5 py-1 bg-white hover:bg-amber-50 text-amber-950 border border-amber-300 rounded-xl text-[11px] font-bold transition-all flex items-center gap-1 shadow-2xs cursor-pointer"
                                title="Anotar algo más a su cuenta"
                              >
                                <Plus className="w-3 h-3 text-amber-600" />
                                <span>Fiar</span>
                              </button>

                              <button
                                onClick={() => setClientForAbono(client)}
                                className="px-2.5 py-1 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white rounded-xl text-[11px] font-bold transition-all flex items-center gap-1 shadow-2xs cursor-pointer"
                                title="Registrar abono o saldar cuenta"
                              >
                                <ArrowDownLeft className="w-3 h-3" />
                                <span>Abonar</span>
                              </button>

                              {client.phone && (
                                <button
                                  onClick={() => sendWhatsappReminder(client)}
                                  className="p-1.5 rounded-xl bg-emerald-50 hover:bg-emerald-100 text-emerald-700 border border-emerald-200 transition-colors cursor-pointer"
                                  title="Enviar recordatorio formal por WhatsApp"
                                >
                                  <MessageCircle className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL 1: LA LIBRETA DIGITAL DEL CLIENTE (LIMPIA, SIN NEGRO) */}
      {/* ========================================================= */}
      {selectedClientForPassbook && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div 
            className="bg-white w-full max-w-2xl rounded-3xl border border-slate-200 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Cabecera de la Libreta */}
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/80">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center font-bold text-sm shadow-md shadow-blue-500/20">
                  <BookOpen className="w-5 h-5 text-white" />
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h3 className="text-sm font-extrabold text-slate-900">
                      Libreta de Cuentas: {selectedClientForPassbook.name}
                    </h3>
                    <span className="text-xs text-slate-500 font-medium">
                      ({selectedClientForPassbook.nickname})
                    </span>
                  </div>
                  <div className="text-[11px] text-slate-500 font-mono">
                    Teléfono: {selectedClientForPassbook.phone}
                  </div>
                </div>
              </div>

              <button
                onClick={() => setSelectedClientForPassbook(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-900 hover:bg-slate-200 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Resumen del Saldo Actual del Cliente (LIMPIO Y CLARO, SIN FONDO NEGRO) */}
            <div className="p-5 sm:p-6 bg-gradient-to-br from-emerald-50 via-teal-50/40 to-white border-y border-emerald-200/90 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <span className="text-[11px] font-bold text-emerald-900/80 uppercase tracking-wider">
                  Saldo Adeudado a la Fecha:
                </span>
                <div className="text-3xl font-mono font-extrabold text-emerald-950 mt-0.5">
                  ${selectedClientForPassbook.debtUsd.toFixed(2)} <span className="text-sm font-bold text-emerald-800">USD</span>
                </div>
                <div className="text-xs text-slate-600 font-mono mt-0.5 font-medium">
                  Equivale a: <strong className="text-slate-900">Bs. {(selectedClientForPassbook.debtUsd * bcvRate).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</strong> (BCV: Bs. {bcvRate.toFixed(2)})
                </div>
              </div>

              {/* Botones de acción rápida dentro de la libreta */}
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    setClientForFiado(selectedClientForPassbook);
                  }}
                  className="px-3.5 py-2 bg-white hover:bg-amber-50 text-amber-950 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all border border-amber-300 shadow-2xs"
                >
                  <Plus className="w-3.5 h-3.5 text-amber-600" />
                  <span>+ Anotar Fiado</span>
                </button>

                <button
                  onClick={() => {
                    setClientForAbono(selectedClientForPassbook);
                  }}
                  className="px-4 py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all shadow-md shadow-emerald-500/20"
                >
                  <ArrowDownLeft className="w-3.5 h-3.5" />
                  <span>- Registrar Abono</span>
                </button>
              </div>
            </div>

            {/* Historial detallado de movimientos (La Libreta Fiel) */}
            <div className="p-5 sm:p-6 overflow-y-auto flex-1 space-y-3">
              <div className="flex items-center justify-between pb-1.5 border-b border-slate-100">
                <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 flex items-center gap-1.5">
                  <History className="w-3.5 h-3.5 text-slate-400" />
                  <span>Historial de Fiados y Pagos (Cronológico):</span>
                </h4>

                <button
                  onClick={() => sendWhatsappPassbookSummary(selectedClientForPassbook)}
                  className="text-[11px] text-emerald-700 hover:text-emerald-800 font-bold flex items-center gap-1"
                >
                  <MessageCircle className="w-3.5 h-3.5" />
                  <span>Enviar Estado al WhatsApp</span>
                </button>
              </div>

              {(!selectedClientForPassbook.history || selectedClientForPassbook.history.length === 0) ? (
                <div className="py-8 text-center text-xs text-slate-400">
                  Este cliente no tiene movimientos registrados aún.
                </div>
              ) : (
                <div className="space-y-2">
                  {selectedClientForPassbook.history.map((tx) => {
                    const isAbono = tx.type === 'abono';

                    return (
                      <div 
                        key={tx.id}
                        className={`p-3 rounded-2xl border transition-all ${
                          isAbono 
                            ? 'bg-emerald-50/50 border-emerald-200/80' 
                            : 'bg-white border-slate-200'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          
                          <div className="flex items-start gap-2.5">
                            <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 mt-0.5 ${
                              isAbono ? 'bg-emerald-600 text-white' : 'bg-amber-100 text-amber-800'
                            }`}>
                              {isAbono ? <ArrowDownLeft className="w-4 h-4" /> : <ArrowUpRight className="w-4 h-4" />}
                            </div>

                            <div>
                              <div className="flex items-center gap-2">
                                <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full border ${
                                  isAbono ? 'bg-emerald-100 text-emerald-800 border-emerald-300' : 'bg-amber-100 text-amber-900 border-amber-300'
                                }`}>
                                  {isAbono ? 'ABONÓ (-)' : 'FIÓ (+)'}
                                </span>
                                <span className="text-xs font-bold text-slate-900">
                                  {tx.desc}
                                </span>
                              </div>

                              <div className="text-[11px] text-slate-400 mt-1 flex items-center gap-2 font-medium">
                                <span>{tx.date} • {tx.time}</span>
                                {tx.paymentMethod && tx.paymentMethod !== '-' && (
                                  <>
                                    <span>•</span>
                                    <span className="font-semibold text-slate-600">Método: {tx.paymentMethod}</span>
                                  </>
                                )}
                              </div>
                            </div>
                          </div>

                          <div className="text-right shrink-0">
                            <div className={`font-mono font-extrabold text-sm ${
                              isAbono ? 'text-emerald-700' : 'text-slate-900'
                            }`}>
                              {isAbono ? '-' : '+'}${tx.amountUsd.toFixed(2)} USD
                            </div>
                            <div className="text-[10px] font-mono text-slate-400">
                              Saldo tras mov: ${tx.balanceAfter.toFixed(2)}
                            </div>
                          </div>

                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Pie de la Libreta */}
            <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-between">
              <span className="text-[11px] text-slate-500 font-medium">
                Límite de fiado asignado: <strong>${selectedClientForPassbook.creditLimit.toFixed(2)} USD</strong>
              </span>
              <button
                onClick={() => setSelectedClientForPassbook(null)}
                className="px-5 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-xl text-xs font-bold transition-all shadow-md shadow-blue-500/20"
              >
                Listo
              </button>
            </div>

          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL 2: REGISTRAR ABONO (PAGO DE DINERO) */}
      {/* ========================================================= */}
      {clientForAbono && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div 
            className="bg-white w-full max-w-md rounded-3xl border border-slate-200 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <form onSubmit={handleConfirmAbono}>
              <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-emerald-50/50">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-xs">
                    <ArrowDownLeft className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">Registrar Abono</h3>
                    <p className="text-[11px] text-slate-500">Cliente: <strong>{clientForAbono.name}</strong></p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setClientForAbono(null)}
                  className="p-1 rounded-xl text-slate-400 hover:text-slate-900"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-4 text-xs">
                
                {/* Deuda actual */}
                <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200 flex items-center justify-between">
                  <span className="text-slate-600 font-bold">Deuda actual en libreta:</span>
                  <div className="text-right">
                    <div className="font-mono font-extrabold text-base text-slate-900">${clientForAbono.debtUsd.toFixed(2)} USD</div>
                    <div className="text-[10px] text-slate-500 font-mono font-medium">
                      Bs. {(clientForAbono.debtUsd * bcvRate).toLocaleString('es-VE', { maximumFractionDigits: 2 })} (BCV)
                    </div>
                  </div>
                </div>

                {/* Moneda y Monto del Abono */}
                <div>
                  <div className="flex items-center justify-between mb-1.5">
                    <label className="font-bold text-slate-700">Monto del Abono:</label>
                    <div className="flex rounded-lg border border-slate-200 bg-white p-0.5 text-[10px] font-bold">
                      <button
                        type="button"
                        onClick={() => setAbonoCurrency('USD')}
                        className={`px-2 py-0.5 rounded-md ${abonoCurrency === 'USD' ? 'bg-blue-600 text-white' : 'text-slate-600'}`}
                      >
                        $ USD
                      </button>
                      <button
                        type="button"
                        onClick={() => setAbonoCurrency('VES')}
                        className={`px-2 py-0.5 rounded-md ${abonoCurrency === 'VES' ? 'bg-blue-600 text-white' : 'text-slate-600'}`}
                      >
                        Bs. VES
                      </button>
                    </div>
                  </div>

                  <div className="relative">
                    <input
                      type="number"
                      step="0.01"
                      required
                      autoFocus
                      value={abonoAmount}
                      onChange={(e) => setAbonoAmount(e.target.value)}
                      placeholder="0.00"
                      className="w-full bg-white border border-slate-300 rounded-xl px-4 py-2.5 text-lg font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500/20 focus:border-emerald-600"
                    />
                    <span className="absolute right-3.5 top-1/2 -translate-y-1/2 font-bold text-slate-400">
                      {abonoCurrency}
                    </span>
                  </div>

                  {/* Botón para pagar la totalidad */}
                  <div className="mt-1.5 flex justify-end">
                    <button
                      type="button"
                      onClick={() => {
                        if (abonoCurrency === 'USD') {
                          setAbonoAmount(clientForAbono.debtUsd.toString());
                        } else {
                          setAbonoAmount((clientForAbono.debtUsd * bcvRate).toFixed(2));
                        }
                      }}
                      className="text-[11px] text-emerald-700 hover:text-emerald-800 font-bold underline"
                    >
                      Pagar deuda total (${clientForAbono.debtUsd.toFixed(2)})
                    </button>
                  </div>
                </div>

                {/* Método de pago */}
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Método con el que abonó:</label>
                  <select
                    value={abonoMethod}
                    onChange={(e) => setAbonoMethod(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  >
                    <option value="Pago Móvil (BCV)">Pago Móvil (Tasa Oficial BCV)</option>
                    <option value="Efectivo Divisas ($ USD)">Efectivo Divisas ($ USD)</option>
                    <option value="Efectivo Bolívares">Efectivo Bolívares (Bs)</option>
                    <option value="Punto de Venta Débito">Punto de Venta Débito</option>
                    <option value="USDT Binance">USDT Binance P2P</option>
                  </select>
                </div>

                {/* Nota o Concepto */}
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Nota / Detalle (Opcional):</label>
                  <input
                    type="text"
                    value={abonoNote}
                    onChange={(e) => setAbonoNote(e.target.value)}
                    placeholder="Ej. Abono quincena, dejó $5 con el hijo..."
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>

              </div>

              <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setClientForAbono(null)}
                  className="px-4 py-2 border border-slate-300 rounded-xl text-slate-600 font-semibold text-xs hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-700 hover:to-teal-700 text-white rounded-xl text-xs font-bold transition-all shadow-md shadow-emerald-500/20"
                >
                  Guardar Abono
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL 3: ANOTAR FIADO RÁPIDO */}
      {/* ========================================================= */}
      {clientForFiado && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div 
            className="bg-white w-full max-w-md rounded-3xl border border-slate-200 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <form onSubmit={handleConfirmFiado}>
              <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-amber-50/50">
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-xl bg-amber-500 text-white flex items-center justify-center shadow-xs">
                    <Plus className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">Anotar Fiado a la Cuenta</h3>
                    <p className="text-[11px] text-slate-500">Cliente: <strong>{clientForFiado.name}</strong></p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setClientForFiado(null)}
                  className="p-1 rounded-xl text-slate-400 hover:text-slate-900"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-4 text-xs">
                
                <div>
                  <label className="font-bold text-slate-700 block mb-1">
                    ¿Qué se llevó fiado? (Productos o concepto):
                  </label>
                  <input
                    type="text"
                    required
                    autoFocus
                    value={fiadoDesc}
                    onChange={(e) => setFiadoDesc(e.target.value)}
                    placeholder="Ej. 1 Harina PAN + 1 Mantequilla + 1 Arroz"
                    className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">
                    Monto total a cargar ($ USD):
                  </label>
                  <div className="relative">
                    <span className="absolute left-3.5 top-1/2 -translate-y-1/2 font-bold text-slate-400">$</span>
                    <input
                      type="number"
                      step="0.01"
                      required
                      value={fiadoAmount}
                      onChange={(e) => setFiadoAmount(e.target.value)}
                      placeholder="0.00"
                      className="w-full bg-white border border-slate-300 rounded-xl pl-8 pr-3.5 py-2.5 text-base font-mono font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-amber-500/20 focus:border-amber-500"
                    />
                  </div>
                  <div className="text-[10px] text-slate-500 font-mono mt-1 font-medium">
                    Equivale a: <strong className="text-slate-800">Bs. {((parseFloat(fiadoAmount) || 0) * bcvRate).toLocaleString('es-VE', { maximumFractionDigits: 2 })}</strong> al BCV
                  </div>
                </div>

                <div className="p-3 bg-amber-50/60 rounded-2xl border border-amber-200/80 text-[11px] text-amber-950 font-medium">
                  Deuda actual: <strong>${clientForFiado.debtUsd.toFixed(2)}</strong> ➔ Nueva deuda estimada:{' '}
                  <strong className="text-amber-950 font-mono font-extrabold text-xs">
                    ${(clientForFiado.debtUsd + (parseFloat(fiadoAmount) || 0)).toFixed(2)} USD
                  </strong>
                </div>

              </div>

              <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setClientForFiado(null)}
                  className="px-4 py-2 border border-slate-300 rounded-xl text-slate-600 font-semibold text-xs hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-600 hover:to-orange-600 text-white rounded-xl text-xs font-bold transition-all shadow-md shadow-amber-500/20"
                >
                  Sumar a la Libreta
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* ========================================================= */}
      {/* MODAL 4: NUEVO CLIENTE */}
      {/* ========================================================= */}
      {showNewClientModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div 
            className="bg-white w-full max-w-md rounded-3xl border border-slate-200 shadow-2xl overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <form onSubmit={handleCreateClient}>
              <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50/80">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-blue-500/20">
                    <UserPlus className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">Nuevo Cliente</h3>
                    <p className="text-[11px] text-slate-500">Agrega un nuevo cliente al directorio y libreta de fiado</p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setShowNewClientModal(false)}
                  className="p-1 rounded-xl text-slate-400 hover:text-slate-900"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              <div className="p-6 space-y-3.5 text-xs">
                {newClientError && (
                  <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl flex items-start gap-2.5 animate-in fade-in duration-200">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    <div className="flex-1">
                      <p className="font-bold text-[11px] text-rose-900">No se pudo guardar el cliente</p>
                      <p className="text-[11px] leading-tight text-rose-700">{newClientError}</p>
                    </div>
                  </div>
                )}
                
                <div>
                  <label className="font-bold text-slate-700 block mb-1">Nombre Completo:</label>
                  <input
                    type="text"
                    required
                    autoFocus
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    placeholder="Ej. Pedro Pérez, María González..."
                    className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Apodo o Referencia:</label>
                  <input
                    type="text"
                    value={newNickname}
                    onChange={(e) => setNewNickname(e.target.value)}
                    placeholder="Ej. Doña Carmen piso 2, El Mecánico..."
                    className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Número de WhatsApp (con código):</label>
                  <input
                    type="text"
                    value={newPhone}
                    onChange={(e) => setNewPhone(e.target.value)}
                    placeholder="+58 412 1234567"
                    className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Límite de Fiado ($ USD):</label>
                    <input
                      type="number"
                      step="1"
                      value={newCreditLimit}
                      onChange={(e) => setNewCreditLimit(e.target.value)}
                      placeholder="50"
                      className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-slate-900 font-mono font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                    />
                  </div>

                  <div>
                    <label className="font-bold text-slate-700 block mb-1">Deuda Inicial ($ USD):</label>
                    <input
                      type="number"
                      step="0.01"
                      value={newInitialDebt}
                      onChange={(e) => setNewInitialDebt(e.target.value)}
                      placeholder="0.00"
                      className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-slate-900 font-mono font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                    />
                  </div>
                </div>

              </div>

              <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowNewClientModal(false)}
                  className="px-4 py-2 border border-slate-300 rounded-xl text-slate-600 font-semibold text-xs hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-xl text-xs font-bold transition-all shadow-md shadow-blue-500/20"
                >
                  Guardar Cliente
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Editar Cliente */}
      {editingClient && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white border border-slate-200 rounded-3xl max-w-md w-full relative shadow-2xl overflow-hidden text-xs">
            
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center">
                  <Edit2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="font-extrabold text-sm text-slate-900">Editar Datos del Cliente</h3>
                  <p className="text-[11px] text-slate-500">Actualiza la información del cliente</p>
                </div>
              </div>
              <button 
                onClick={() => setEditingClient(null)} 
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-900 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveEditClient}>
              <div className="p-6 space-y-4">
                
                {editClientError && (
                  <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs flex items-center gap-2">
                    <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                    <span>{editClientError}</span>
                  </div>
                )}

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Nombre Completo:</label>
                  <input
                    type="text"
                    required
                    value={editClientName}
                    onChange={(e) => setEditClientName(e.target.value)}
                    placeholder="Ej. Juan Pérez"
                    className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Apodo / Alias (Cómo le dices):</label>
                  <input
                    type="text"
                    value={editClientNickname}
                    onChange={(e) => setEditClientNickname(e.target.value)}
                    placeholder="Ej. Don Juan de la esquina"
                    className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Teléfono (WhatsApp):</label>
                  <input
                    type="text"
                    value={editClientPhone}
                    onChange={(e) => setEditClientPhone(e.target.value)}
                    placeholder="04141234567"
                    className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>

                <div>
                  <label className="font-bold text-slate-700 block mb-1">Límite Máximo de Fiado ($ USD):</label>
                  <input
                    type="number"
                    step="1"
                    value={editClientLimit}
                    onChange={(e) => setEditClientLimit(e.target.value)}
                    placeholder="50"
                    className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-slate-900 font-mono font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>

              </div>

              <div className="px-6 py-3.5 bg-slate-50 border-t border-slate-100 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingClient(null)}
                  className="px-4 py-2 border border-slate-300 rounded-xl text-slate-600 font-semibold text-xs hover:bg-slate-100"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 disabled:opacity-50 text-white rounded-xl text-xs font-bold transition-all shadow-md shadow-blue-500/20 flex items-center gap-1.5"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{saving ? 'Guardando...' : 'Guardar Cambios'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ConfirmModal
        isOpen={!!deleteClientTarget}
        title="Eliminar cliente"
        message={deleteClientTarget ? `¿Estás seguro de eliminar al cliente "${deleteClientTarget.name}"? Esta acción se sincronizará con todos tus dispositivos.` : ''}
        confirmText={deletingClient ? 'Eliminando...' : 'Sí, eliminar'}
        cancelText="Cancelar"
        variant="danger"
        loading={deletingClient}
        onConfirm={confirmDeleteClient}
        onCancel={() => !deletingClient && setDeleteClientTarget(null)}
      />

    </div>
  );
}
