import React, { useState, useEffect, useMemo } from 'react';
import {
  Warehouse,
  ArrowLeftRight,
  Plus,
  Search,
  Edit2,
  Trash2,
  RefreshCw,
  CheckCircle2,
  Clock,
  XCircle,
  Package,
  MapPin,
  Phone,
  User,
  Eye,
  Printer,
  AlertCircle,
  AlertTriangle,
  ArrowRight,
  Boxes,
  Loader2,
  X,
  Building2,
  Truck,
  Star,
  ClipboardCheck,
  FolderTree,
  ChevronRight,
} from 'lucide-react';
import api from '../../services/api';
import ConfirmModal from '../common/ConfirmModal';
import AlmacenAjustesPanel from './AlmacenAjustesPanel';
import CategoriasModule from './CategoriasModule';
import ProductosModule from './ProductosModule';
import {
  WAREHOUSE_TYPES,
  getWarehouseTypeMeta,
  getTransferStatusMeta,
  getCurrentUserKey,
  getProductKey,
  getStockMapLocal,
  saveStockMapLocal,
  reconcileStockMap,
  getProductStockInWarehouse,
  getInTransitQtyByProduct,
  applyTransferToStockMap,
  confirmTransferInStockMap,
  cancelTransferInStockMap,
} from '../../utils/warehouses';

export default function AlmacenesModule({ bcvRate = 884.75, resetSignal = 0 }) {
  const currentUser = api.auth.getUser();
  const userKey = getCurrentUserKey(currentUser);

  const [activeTab, setActiveTab] = useState('locales'); // 'locales' | 'stock' | 'traslados'
  const [selectedWarehouse, setSelectedWarehouse] = useState(null); // Almacén abierto -> muestra categorías
  const [selectedCategory, setSelectedCategory] = useState(null); // Categoría abierta -> muestra productos
  const [warehouses, setWarehouses] = useState([]);
  const [products, setProducts] = useState([]);
  const [transfers, setTransfers] = useState([]);
  const [stockMap, setStockMap] = useState({});
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState(null);

  // Filtros de Stock por Almacén
  const [selectedWarehouseFilter, setSelectedWarehouseFilter] = useState('todos');
  const [stockSearch, setStockSearch] = useState('');

  // Filtros de Traslados
  const [transferStatusFilter, setTransferStatusFilter] = useState('todos');
  const [transferSearch, setTransferSearch] = useState('');

  // Modal Crear / Editar Almacén
  const [showWarehouseModal, setShowWarehouseModal] = useState(false);
  const [editingWarehouse, setEditingWarehouse] = useState(null);
  const [whName, setWhName] = useState('');
  const [whCode, setWhCode] = useState('');
  const [whType, setWhType] = useState('sucursal');
  const [whAddress, setWhAddress] = useState('');
  const [whPhone, setWhPhone] = useState('');
  const [whManager, setWhManager] = useState('');
  const [whNotes, setWhNotes] = useState('');
  const [whIsPrincipal, setWhIsPrincipal] = useState(false);
  const [whError, setWhError] = useState('');

  // Modal Nuevo Traslado
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [originUuid, setOriginUuid] = useState('');
  const [destUuid, setDestUuid] = useState('');
  const [transferMode, setTransferMode] = useState('completado'); // 'completado' | 'en_transito'
  const [transferManager, setTransferManager] = useState(currentUser?.nombre || '');
  const [transferNotes, setTransferNotes] = useState('');
  const [transferProdSearch, setTransferProdSearch] = useState('');
  const [selectedProdKey, setSelectedProdKey] = useState('');
  const [transferQty, setTransferQty] = useState('1');
  const [transferItems, setTransferItems] = useState([]);
  const [transferError, setTransferError] = useState('');

  // Modal Ver Guía de Traslado
  const [viewingTransfer, setViewingTransfer] = useState(null);

  // Modal de Confirmación
  const [confirmState, setConfirmState] = useState(null);

  const showNotification = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4500);
  };

  const loadAllData = async () => {
    setLoading(true);
    try {
      const [whRes, prodRes, trRes, remoteStockMap] = await Promise.all([
        api.almacenes.getAll(),
        api.productos.getAll(),
        api.traslados.getAll(),
        api.almacenes.getStockMap(),
      ]);

      const safeWh = Array.isArray(whRes) ? whRes : [];
      const safeProd = Array.isArray(prodRes) ? prodRes : [];
      const safeTr = Array.isArray(trRes) ? trRes : [];

      const baseStock = remoteStockMap && typeof remoteStockMap === 'object'
        ? remoteStockMap
        : getStockMapLocal(userKey);
      const reconciled = reconcileStockMap(safeProd, safeWh, baseStock, safeTr);
      saveStockMapLocal(reconciled, userKey);

      setWarehouses(safeWh);
      setProducts(safeProd);
      setTransfers(safeTr);
      setStockMap(reconciled);
    } catch (err) {
      console.error('Error cargando almacenes:', err);
      showNotification('No se pudieron cargar los datos de almacenes.', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (resetSignal > 0) {
      setSelectedWarehouse(null);
      setSelectedCategory(null);
    }
  }, [resetSignal]);

  const handleProductChangedFromDrilldown = (info) => {
    if (info?.action === 'create' && info.product && info.warehouseUuid && info.initialStock > 0) {
      const pKey = getProductKey(info.product);
      if (pKey) {
        const currentLocal = getStockMapLocal(userKey);
        const nextLocal = {
          ...currentLocal,
          [pKey]: { [info.warehouseUuid]: info.initialStock },
        };
        saveStockMapLocal(nextLocal, userKey);
        setStockMap((prev) => ({
          ...prev,
          [pKey]: { [info.warehouseUuid]: info.initialStock },
        }));
      }
    }
    loadAllData();
  };

  useEffect(() => {
    loadAllData();
    const handleRefresh = () => loadAllData();
    window.addEventListener('optimus:inventory_updated', handleRefresh);
    window.addEventListener('optimus:data_updated', handleRefresh);
    return () => {
      window.removeEventListener('optimus:inventory_updated', handleRefresh);
      window.removeEventListener('optimus:data_updated', handleRefresh);
    };
  }, []);

  const inTransitByProd = useMemo(() => getInTransitQtyByProduct(transfers), [transfers]);

  // Estadísticas por almacén
  const warehouseStats = useMemo(() => {
    const stats = {};
    for (const w of warehouses) {
      stats[w.uuid] = { skus: 0, units: 0, valueCostUsd: 0, valueSaleUsd: 0 };
    }
    for (const p of products) {
      const pKey = getProductKey(p);
      const dist = stockMap[pKey] || {};
      const cost = Number(p.costo) || 0;
      const price = Number(p.precio) || 0;
      for (const [wId, qtyRaw] of Object.entries(dist)) {
        const qty = Number(qtyRaw) || 0;
        if (qty <= 0 || !stats[wId]) continue;
        stats[wId].skus += 1;
        stats[wId].units += qty;
        stats[wId].valueCostUsd += qty * cost;
        stats[wId].valueSaleUsd += qty * price;
      }
    }
    return stats;
  }, [warehouses, products, stockMap]);

  // KPIs globales
  const totalNetworkUnits = useMemo(
    () => products.reduce((acc, p) => acc + Math.max(0, Number(p.cantidad) || 0), 0),
    [products]
  );
  const totalNetworkValueUsd = useMemo(
    () => products.reduce((acc, p) => acc + Math.max(0, Number(p.cantidad) || 0) * (Number(p.precio) || 0), 0),
    [products]
  );
  const inTransitCount = useMemo(
    () => transfers.filter((t) => t.estado === 'en_transito').length,
    [transfers]
  );
  const totalInTransitUnits = useMemo(
    () => Object.values(inTransitByProd).reduce((acc, n) => acc + (Number(n) || 0), 0),
    [inTransitByProd]
  );

  // Abrir modal crear / editar almacén
  const handleOpenWarehouseModal = (wh = null) => {
    setWhError('');
    if (wh) {
      setEditingWarehouse(wh);
      setWhName(wh.nombre || '');
      setWhCode(wh.codigo || '');
      setWhType(wh.tipo || 'sucursal');
      setWhAddress(wh.direccion || '');
      setWhPhone(wh.telefono || '');
      setWhManager(wh.responsable || '');
      setWhNotes(wh.notas || '');
      setWhIsPrincipal(Boolean(wh.es_principal));
    } else {
      setEditingWarehouse(null);
      setWhName('');
      setWhCode(`LOC-${String(warehouses.length + 1).padStart(2, '0')}`);
      setWhType('sucursal');
      setWhAddress('');
      setWhPhone('');
      setWhManager('');
      setWhNotes('');
      setWhIsPrincipal(false);
    }
    setShowWarehouseModal(true);
  };

  const handleSaveWarehouse = async (e) => {
    e.preventDefault();
    if (!whName.trim()) {
      setWhError('Ingresa el nombre del almacén o local.');
      return;
    }
    setSaving(true);
    setWhError('');
    try {
      const payload = {
        nombre: whName.trim(),
        codigo: whCode.trim().toUpperCase(),
        tipo: whIsPrincipal ? 'principal' : whType,
        direccion: whAddress.trim(),
        telefono: whPhone.trim(),
        responsable: whManager.trim(),
        notas: whNotes.trim(),
        es_principal: whIsPrincipal,
      };
      if (editingWarehouse) {
        await api.almacenes.update(editingWarehouse.uuid, payload);
        showNotification(`Almacén "${payload.nombre}" actualizado correctamente.`);
      } else {
        await api.almacenes.create(payload);
        showNotification(`Almacén "${payload.nombre}" creado correctamente.`);
      }
      setShowWarehouseModal(false);
      await loadAllData();
    } catch (err) {
      setWhError(err.message || 'No se pudo guardar el almacén.');
    } finally {
      setSaving(false);
    }
  };

  const handleRequestDeleteWarehouse = (wh) => {
    if (wh.es_principal) {
      showNotification('No puedes eliminar el Almacén Principal. Asigna otro como principal primero.', 'error');
      return;
    }
    const stat = warehouseStats[wh.uuid] || { units: 0 };
    if (stat.units > 0) {
      showNotification(
        `El almacén "${wh.nombre}" aún tiene ${stat.units} unidades. Traslada su inventario antes de eliminarlo.`,
        'error'
      );
      return;
    }
    const hasActiveTransit = transfers.some(
      (t) =>
        t.estado === 'en_transito' &&
        (t.almacen_origen_uuid === wh.uuid || t.almacen_destino_uuid === wh.uuid)
    );
    if (hasActiveTransit) {
      showNotification(
        `El almacén "${wh.nombre}" tiene traslados en tránsito pendientes. Confírmalos o anúlalos primero.`,
        'error'
      );
      return;
    }

    setConfirmState({
      title: `¿Eliminar "${wh.nombre}"?`,
      message: 'Esta acción eliminará el local de tu lista de almacenes activos. El historial de traslados previos se conservará.',
      confirmText: 'Sí, eliminar',
      danger: true,
      onConfirm: async () => {
        try {
          await api.almacenes.delete(wh.uuid);
          showNotification(`Almacén "${wh.nombre}" eliminado.`);
          if (selectedWarehouseFilter === wh.uuid) setSelectedWarehouseFilter('todos');
          await loadAllData();
        } catch (err) {
          showNotification(err.message || 'Error al eliminar almacén.', 'error');
        } finally {
          setConfirmState(null);
        }
      },
    });
  };

  // Abrir modal de Nuevo Traslado (opcionalmente prellenado)
  const handleOpenTransferModal = (presetOriginUuid = '', presetProduct = null) => {
    if (warehouses.length < 2) {
      showNotification('Crea al menos un segundo almacén o local para poder realizar traslados de inventario.', 'error');
      handleOpenWarehouseModal(null);
      return;
    }

    const defaultOrigin = presetOriginUuid || warehouses.find((w) => w.es_principal)?.uuid || warehouses[0]?.uuid || '';
    const defaultDest = warehouses.find((w) => w.uuid !== defaultOrigin)?.uuid || '';

    setOriginUuid(defaultOrigin);
    setDestUuid(defaultDest);
    setTransferMode('completado');
    setTransferManager(currentUser?.nombre || 'Administrador');
    setTransferNotes('');
    setTransferProdSearch('');
    setTransferQty('1');
    setTransferError('');

    if (presetProduct) {
      const pKey = getProductKey(presetProduct);
      const avail = getProductStockInWarehouse(stockMap, presetProduct, defaultOrigin);
      setSelectedProdKey(pKey);
      setTransferItems([]);
      if (avail <= 0) {
        setTransferError(`"${presetProduct.nombre}" no tiene stock disponible en el almacén origen seleccionado.`);
      }
    } else {
      setSelectedProdKey('');
      setTransferItems([]);
    }

    setShowTransferModal(true);
  };

  // Productos disponibles en el almacén origen seleccionado
  const originAvailableProducts = useMemo(() => {
    if (!originUuid) return [];
    const term = transferProdSearch.trim().toLowerCase();
    return products
      .map((p) => {
        const pKey = getProductKey(p);
        const stockInOrigin = getProductStockInWarehouse(stockMap, p, originUuid);
        const alreadyAdded = transferItems
          .filter((it) => it.producto_key === pKey)
          .reduce((acc, it) => acc + (Number(it.cantidad) || 0), 0);
        return {
          product: p,
          pKey,
          stockInOrigin,
          remainingAvailable: Math.max(0, stockInOrigin - alreadyAdded),
        };
      })
      .filter((entry) => entry.stockInOrigin > 0)
      .filter((entry) => {
        if (!term) return true;
        return (
          String(entry.product.nombre || '').toLowerCase().includes(term) ||
          String(entry.product.descripcion || '').toLowerCase().includes(term) ||
          String(entry.product.categoria || '').toLowerCase().includes(term)
        );
      });
  }, [products, stockMap, originUuid, transferItems, transferProdSearch]);

  const handleOriginChange = (nextOrigin) => {
    setOriginUuid(nextOrigin);
    setTransferItems([]);
    setSelectedProdKey('');
    setTransferError('');
    if (nextOrigin === destUuid) {
      const altDest = warehouses.find((w) => w.uuid !== nextOrigin)?.uuid || '';
      setDestUuid(altDest);
    }
  };

  const handleAddTransferItem = () => {
    setTransferError('');
    if (!selectedProdKey) {
      setTransferError('Selecciona un producto con stock disponible en el almacén origen.');
      return;
    }
    const entry = originAvailableProducts.find((e) => e.pKey === selectedProdKey);
    if (!entry) {
      setTransferError('El producto seleccionado no tiene stock en el almacén origen.');
      return;
    }
    const qty = parseFloat(transferQty);
    if (!qty || qty <= 0) {
      setTransferError('Ingresa una cantidad válida mayor a cero.');
      return;
    }
    if (qty > entry.remainingAvailable + 0.0001) {
      setTransferError(
        `Solo quedan ${entry.remainingAvailable} unidades disponibles de "${entry.product.nombre}" en origen.`
      );
      return;
    }

    setTransferItems((prev) => {
      const existingIdx = prev.findIndex((it) => it.producto_key === entry.pKey);
      if (existingIdx >= 0) {
        return prev.map((it, idx) =>
          idx === existingIdx ? { ...it, cantidad: Number((it.cantidad + qty).toFixed(4)) } : it
        );
      }
      return [
        ...prev,
        {
          producto_key: entry.pKey,
          producto_uuid: entry.product.uuid || null,
          producto_id: entry.product.id || null,
          producto_nombre: entry.product.nombre || 'Producto',
          categoria: entry.product.categoria || 'General',
          cantidad: qty,
          costo_unitario: Number(entry.product.costo) || 0,
          precio_unitario: Number(entry.product.precio) || 0,
        },
      ];
    });
    setSelectedProdKey('');
    setTransferQty('1');
  };

  const handleRemoveTransferItem = (pKey) => {
    setTransferItems((prev) => prev.filter((it) => it.producto_key !== pKey));
  };

  const transferTotals = useMemo(() => {
    return transferItems.reduce(
      (acc, it) => {
        const qty = Number(it.cantidad) || 0;
        acc.units += qty;
        acc.costUsd += qty * (Number(it.costo_unitario) || 0);
        acc.saleUsd += qty * (Number(it.precio_unitario) || 0);
        return acc;
      },
      { units: 0, costUsd: 0, saleUsd: 0 }
    );
  }, [transferItems]);

  const handleSubmitTransfer = async (e) => {
    e.preventDefault();
    setTransferError('');

    if (!originUuid || !destUuid) {
      setTransferError('Selecciona el almacén origen y el almacén destino.');
      return;
    }
    if (originUuid === destUuid) {
      setTransferError('El almacén origen y destino deben ser diferentes.');
      return;
    }
    if (transferItems.length === 0) {
      setTransferError('Agrega al menos un producto a la guía de traslado.');
      return;
    }

    const originWh = warehouses.find((w) => w.uuid === originUuid);
    const destWh = warehouses.find((w) => w.uuid === destUuid);

    setSaving(true);
    try {
      const nextStockMap = applyTransferToStockMap(stockMap, {
        origenUuid: originUuid,
        destinoUuid: destUuid,
        items: transferItems,
        estado: transferMode,
      });

      const created = await api.traslados.create({
        almacen_origen_uuid: originUuid,
        almacen_origen_nombre: originWh?.nombre || 'Origen',
        almacen_destino_uuid: destUuid,
        almacen_destino_nombre: destWh?.nombre || 'Destino',
        estado: transferMode,
        responsable: transferManager.trim() || currentUser?.nombre || 'Administrador',
        observacion: transferNotes.trim(),
        items: transferItems,
        total_unidades: transferTotals.units,
        valor_costo_usd: Number(transferTotals.costUsd.toFixed(2)),
        valor_venta_usd: Number(transferTotals.saleUsd.toFixed(2)),
      });

      saveStockMapLocal(nextStockMap, userKey);
      setStockMap(nextStockMap);
      setShowTransferModal(false);
      await loadAllData();

      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('optimus:inventory_updated'));
        window.dispatchEvent(new Event('optimus:data_updated'));
      }

      showNotification(
        transferMode === 'en_transito'
          ? `Traslado ${created.codigo} despachado EN TRÁNSITO hacia "${destWh?.nombre}".`
          : `Traslado ${created.codigo} completado: ${transferTotals.units} uds enviadas a "${destWh?.nombre}".`
      );
      setActiveTab('traslados');
    } catch (err) {
      setTransferError(err.message || 'No se pudo procesar el traslado.');
    } finally {
      setSaving(false);
    }
  };

  const handleConfirmReceipt = (transfer) => {
    setConfirmState({
      title: `Confirmar recepción de ${transfer.codigo}`,
      message: `Se acreditarán ${transfer.total_unidades} unidades en "${transfer.almacen_destino_nombre}" y el traslado pasará a estado Completado.`,
      confirmText: 'Confirmar Recepción',
      danger: false,
      onConfirm: async () => {
        try {
          const nextStockMap = confirmTransferInStockMap(stockMap, transfer);
          await api.traslados.updateStatus(transfer.uuid, 'completado');
          saveStockMapLocal(nextStockMap, userKey);
          setStockMap(nextStockMap);
          if (viewingTransfer?.uuid === transfer.uuid) {
            setViewingTransfer({ ...transfer, estado: 'completado' });
          }
          await loadAllData();
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new Event('optimus:inventory_updated'));
          }
          showNotification(`Recepción confirmada: stock ingresado en "${transfer.almacen_destino_nombre}".`);
        } catch (err) {
          showNotification(err.message || 'No se pudo confirmar la recepción.', 'error');
        } finally {
          setConfirmState(null);
        }
      },
    });
  };

  const handleCancelTransfer = (transfer) => {
    setConfirmState({
      title: `¿Anular traslado ${transfer.codigo}?`,
      message:
        transfer.estado === 'en_transito'
          ? `Las ${transfer.total_unidades} unidades en tránsito volverán al stock de "${transfer.almacen_origen_nombre}".`
          : `Se revertirán ${transfer.total_unidades} unidades desde "${transfer.almacen_destino_nombre}" de vuelta a "${transfer.almacen_origen_nombre}".`,
      confirmText: 'Sí, anular y revertir',
      danger: true,
      onConfirm: async () => {
        try {
          const nextStockMap = cancelTransferInStockMap(stockMap, transfer);
          await api.traslados.updateStatus(transfer.uuid, 'anulado');
          saveStockMapLocal(nextStockMap, userKey);
          setStockMap(nextStockMap);
          if (viewingTransfer?.uuid === transfer.uuid) {
            setViewingTransfer({ ...transfer, estado: 'anulado' });
          }
          await loadAllData();
          if (typeof window !== 'undefined') {
            window.dispatchEvent(new Event('optimus:inventory_updated'));
          }
          showNotification(`Traslado ${transfer.codigo} anulado y stock devuelto a "${transfer.almacen_origen_nombre}".`);
        } catch (err) {
          showNotification(err.message || 'No se pudo anular el traslado.', 'error');
        } finally {
          setConfirmState(null);
        }
      },
    });
  };

  // Filtrado de productos para la tabla de Stock por Almacén
  const filteredStockProducts = useMemo(() => {
    const term = stockSearch.trim().toLowerCase();
    return products.filter((p) => {
      if (term) {
        const match =
          String(p.nombre || '').toLowerCase().includes(term) ||
          String(p.descripcion || '').toLowerCase().includes(term) ||
          String(p.categoria || '').toLowerCase().includes(term);
        if (!match) return false;
      }
      if (selectedWarehouseFilter !== 'todos') {
        const qty = getProductStockInWarehouse(stockMap, p, selectedWarehouseFilter);
        return qty > 0 || term.length > 0;
      }
      return true;
    });
  }, [products, stockSearch, selectedWarehouseFilter, stockMap]);

  // Filtrado de Traslados
  const filteredTransfers = useMemo(() => {
    const term = transferSearch.trim().toLowerCase();
    return transfers.filter((t) => {
      if (transferStatusFilter !== 'todos' && t.estado !== transferStatusFilter) return false;
      if (term) {
        const matchesItem = (t.items || []).some((it) =>
          String(it.producto_nombre || '').toLowerCase().includes(term)
        );
        return (
          matchesItem ||
          String(t.codigo || '').toLowerCase().includes(term) ||
          String(t.almacen_origen_nombre || '').toLowerCase().includes(term) ||
          String(t.almacen_destino_nombre || '').toLowerCase().includes(term) ||
          String(t.responsable || '').toLowerCase().includes(term) ||
          String(t.observacion || '').toLowerCase().includes(term)
        );
      }
      return true;
    });
  }, [transfers, transferStatusFilter, transferSearch]);

  const handlePrintGuide = (transfer) => {
    const itemsHtml = (transfer.items || [])
      .map(
        (it) => `
        <tr>
          <td style="padding:8px;border-bottom:1px solid #e2e8f0;">${it.producto_nombre}</td>
          <td style="padding:8px;border-bottom:1px solid #e2e8f0;text-align:center;font-weight:700;">${it.cantidad}</td>
          <td style="padding:8px;border-bottom:1px solid #e2e8f0;text-align:right;">$${Number(it.precio_unitario || 0).toFixed(2)}</td>
          <td style="padding:8px;border-bottom:1px solid #e2e8f0;text-align:right;font-weight:700;">$${(Number(it.cantidad || 0) * Number(it.precio_unitario || 0)).toFixed(2)}</td>
        </tr>`
      )
      .join('');

    const win = window.open('', '_blank', 'width=760,height=640');
    if (!win) return;
    win.document.write(`
      <html>
        <head>
          <title>Guía de Traslado ${transfer.codigo} - Optimus360</title>
          <style>
            body { font-family: system-ui, -apple-system, sans-serif; color: #0f172a; padding: 28px; }
            h1 { margin: 0 0 4px 0; font-size: 20px; }
            .meta { display: flex; justify-content: space-between; margin: 16px 0 20px; padding: 14px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 12px; font-size: 13px; }
            table { width: 100%; border-collapse: collapse; font-size: 13px; margin-top: 12px; }
            th { text-align: left; background: #f1f5f9; padding: 8px; border-bottom: 2px solid #cbd5e1; }
            .signs { display: flex; justify-content: space-between; margin-top: 56px; gap: 32px; }
            .sign-box { flex: 1; border-top: 1px solid #64748b; padding-top: 8px; text-align: center; font-size: 12px; color: #475569; }
          </style>
        </head>
        <body>
          <h1>Optimus360 — Guía de Traslado de Inventario</h1>
          <div style="font-size:13px;color:#475569;">Comprobante: <strong>${transfer.codigo}</strong> • Fecha: ${transfer.fecha} • Estado: <strong>${getTransferStatusMeta(transfer.estado).label}</strong></div>
          <div class="meta">
            <div><strong>Origen:</strong> ${transfer.almacen_origen_nombre}</div>
            <div><strong>Destino:</strong> ${transfer.almacen_destino_nombre}</div>
            <div><strong>Responsable:</strong> ${transfer.responsable || 'Administrador'}</div>
          </div>
          ${transfer.observacion ? `<p style="font-size:13px;"><strong>Observación:</strong> ${transfer.observacion}</p>` : ''}
          <table>
            <thead>
              <tr>
                <th>Producto</th>
                <th style="text-align:center;">Cantidad</th>
                <th style="text-align:right;">PVP Unit.</th>
                <th style="text-align:right;">Subtotal PVP</th>
              </tr>
            </thead>
            <tbody>${itemsHtml}</tbody>
          </table>
          <div style="margin-top:16px;text-align:right;font-size:14px;">
            <div>Total Unidades: <strong>${transfer.total_unidades} uds</strong></div>
            <div>Valorizado PVP: <strong>$${Number(transfer.valor_venta_usd || 0).toFixed(2)}</strong> (Bs. ${(Number(transfer.valor_venta_usd || 0) * bcvRate).toLocaleString('es-VE', { minimumFractionDigits: 2 })})</div>
          </div>
          <div class="signs">
            <div class="sign-box">Entregado por (${transfer.almacen_origen_nombre})</div>
            <div class="sign-box">Transportado por (${transfer.responsable || 'Responsable'})</div>
            <div class="sign-box">Recibido por (${transfer.almacen_destino_nombre})</div>
          </div>
          <script>window.onload = function() { window.print(); };</script>
        </body>
      </html>
    `);
    win.document.close();
  };

  // NIVEL 3: Dentro de un Almacén -> Dentro de una Categoría -> Productos
  if (selectedWarehouse && selectedCategory) {
    return (
      <ProductosModule
        bcvRate={bcvRate}
        warehouse={selectedWarehouse}
        initialCategory={selectedCategory}
        stockMap={stockMap}
        onBackToWarehouses={() => {
          setSelectedWarehouse(null);
          setSelectedCategory(null);
        }}
        onBackToCategories={() => setSelectedCategory(null)}
        onProductChanged={handleProductChangedFromDrilldown}
      />
    );
  }

  // NIVEL 2: Dentro de un Almacén -> Categorías
  if (selectedWarehouse) {
    return (
      <CategoriasModule
        warehouse={selectedWarehouse}
        products={products}
        stockMap={stockMap}
        onSelectCategory={(cat) => setSelectedCategory(cat)}
        onBack={() => {
          setSelectedWarehouse(null);
          setSelectedCategory(null);
        }}
        onDataChanged={loadAllData}
      />
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white/95 backdrop-blur-xs p-5 sm:p-6 rounded-3xl border border-slate-200/80 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-extrabold text-slate-900">Almacenes, Locales & Traslados</h2>
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
              Multi-local
            </span>
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Administra tus sucursales o depósitos, consulta existencias por local y ejecuta traslados con guía de control.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-2.5">
          <button
            type="button"
            onClick={loadAllData}
            disabled={loading}
            className="p-2.5 text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-2xl transition-all cursor-pointer"
            title="Actualizar almacenes y stock"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => handleOpenWarehouseModal(null)}
            className="px-4 py-2.5 bg-white hover:bg-slate-50 text-slate-800 border border-slate-300/80 rounded-2xl text-xs font-bold flex items-center gap-1.5 transition-all shadow-2xs cursor-pointer"
          >
            <Plus className="w-4 h-4 text-blue-600" />
            <span>Nuevo Almacén</span>
          </button>

          <button
            type="button"
            onClick={() => handleOpenTransferModal()}
            className="px-4 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-2xl text-xs font-bold flex items-center gap-1.5 transition-all shadow-md shadow-blue-500/20 hover:shadow-lg hover:shadow-blue-500/30 cursor-pointer"
          >
            <ArrowLeftRight className="w-4 h-4" />
            <span>Nuevo Traslado</span>
          </button>
        </div>
      </div>

      {/* KPIs de la Red de Almacenes */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="p-4 bg-gradient-to-br from-blue-50 via-white to-white rounded-3xl border border-blue-200/80 shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-blue-800">Almacenes Activos</span>
            <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-xs">
              <Warehouse className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl font-mono font-extrabold text-slate-900">{warehouses.length}</div>
          <div className="text-[11px] text-slate-500 mt-1">
            {warehouses.length < 2
              ? 'Agrega otro local para trasladar stock'
              : `${warehouses.filter((w) => w.tipo === 'sucursal').length} sucursal(es) • ${warehouses.filter((w) => w.tipo === 'deposito').length} depósito(s)`}
          </div>
        </div>

        <div className="p-4 bg-gradient-to-br from-emerald-50 via-white to-white rounded-3xl border border-emerald-200/80 shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">Unidades en Red</span>
            <div className="w-8 h-8 rounded-xl bg-emerald-600 text-white flex items-center justify-center shadow-xs">
              <Boxes className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl font-mono font-extrabold text-slate-900">
            {totalNetworkUnits.toLocaleString('es-VE')} <span className="text-xs font-sans font-bold text-slate-500">uds</span>
          </div>
          <div className="text-[11px] text-emerald-700 font-semibold mt-1">
            {products.length} productos en catálogo
          </div>
        </div>

        <div className="p-4 bg-gradient-to-br from-indigo-50 via-white to-white rounded-3xl border border-indigo-200/80 shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-indigo-800">Valorizado Total</span>
            <div className="w-8 h-8 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-xs">
              <Building2 className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl font-mono font-extrabold text-slate-900">
            ${totalNetworkValueUsd.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
          <div className="text-[11px] font-mono font-bold text-indigo-700 mt-1">
            Bs. {(totalNetworkValueUsd * bcvRate).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
          </div>
        </div>

        <div className="p-4 bg-gradient-to-br from-amber-50 via-white to-white rounded-3xl border border-amber-200/80 shadow-xs">
          <div className="flex items-center justify-between mb-2">
            <span className="text-[11px] font-bold uppercase tracking-wider text-amber-800">Traslados</span>
            <div className="w-8 h-8 rounded-xl bg-amber-500 text-white flex items-center justify-center shadow-xs">
              <Truck className="w-4 h-4" />
            </div>
          </div>
          <div className="text-xl font-mono font-extrabold text-slate-900">{transfers.length}</div>
          <div className="text-[11px] font-semibold mt-1">
            {inTransitCount > 0 ? (
              <span className="text-amber-800">
                {inTransitCount} en tránsito ({totalInTransitUnits} uds)
              </span>
            ) : (
              <span className="text-slate-500">Sin envíos pendientes por recibir</span>
            )}
          </div>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 pb-3">
        <button
          type="button"
          onClick={() => setActiveTab('locales')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs font-bold transition-all cursor-pointer ${
            activeTab === 'locales'
              ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-md shadow-blue-500/20'
              : 'bg-white hover:bg-slate-100 text-slate-600 border border-slate-200'
          }`}
        >
          <Warehouse className="w-4 h-4" />
          <span>Almacenes y Locales</span>
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono ${activeTab === 'locales' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'}`}>
            {warehouses.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('stock')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs font-bold transition-all cursor-pointer ${
            activeTab === 'stock'
              ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-md shadow-blue-500/20'
              : 'bg-white hover:bg-slate-100 text-slate-600 border border-slate-200'
          }`}
        >
          <Boxes className="w-4 h-4" />
          <span>Stock por Almacén</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('traslados')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs font-bold transition-all cursor-pointer ${
            activeTab === 'traslados'
              ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-md shadow-blue-500/20'
              : 'bg-white hover:bg-slate-100 text-slate-600 border border-slate-200'
          }`}
        >
          <ArrowLeftRight className="w-4 h-4" />
          <span>Historial de Traslados</span>
          {inTransitCount > 0 && (
            <span className="px-2 py-0.5 rounded-full text-[10px] bg-amber-100 text-amber-900 font-extrabold">
              {inTransitCount} en tránsito
            </span>
          )}
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('ajustes')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs font-bold transition-all cursor-pointer ${
            activeTab === 'ajustes'
              ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-md shadow-blue-500/20'
              : 'bg-white hover:bg-slate-100 text-slate-600 border border-slate-200'
          }`}
        >
          <ClipboardCheck className="w-4 h-4" />
          <span>Ajustes y Conteo</span>
        </button>
      </div>

      {/* TAB 1: ALMACENES Y LOCALES */}
      {activeTab === 'locales' && (
        <div className="space-y-4">
          {warehouses.length < 2 && !loading && (
            <div className="p-4 sm:p-5 rounded-3xl bg-gradient-to-r from-indigo-50 via-blue-50 to-white border border-blue-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div className="flex items-start gap-3">
                <div className="w-10 h-10 rounded-2xl bg-blue-600 text-white flex items-center justify-center shrink-0 shadow-xs">
                  <ArrowLeftRight className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-xs font-extrabold text-slate-900">¿Tienes más de un local o depósito?</h3>
                  <p className="text-xs text-slate-600 mt-0.5">
                    Agrega tu segunda sucursal o depósito para empezar a distribuir y trasladar inventario entre locales con guía de control.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => handleOpenWarehouseModal(null)}
                className="px-4 py-2.5 bg-blue-600 hover:bg-blue-700 text-white rounded-2xl text-xs font-bold shrink-0 transition-colors cursor-pointer"
              >
                + Agregar segundo local
              </button>
            </div>
          )}

          {loading ? (
            <div className="bg-white rounded-3xl border border-slate-200/80 p-12 text-center flex flex-col items-center gap-3 text-slate-400 text-xs">
              <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
              <span>Cargando almacenes y existencias...</span>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
              {warehouses.map((wh) => {
                const stat = warehouseStats[wh.uuid] || { skus: 0, units: 0, valueSaleUsd: 0 };
                const typeMeta = getWarehouseTypeMeta(wh.tipo);
                return (
                  <div
                    key={wh.uuid}
                    onClick={() => {
                      setSelectedWarehouse(wh);
                      setSelectedCategory(null);
                    }}
                    className="group bg-white/95 rounded-3xl border border-slate-200/80 hover:border-blue-300 p-5 shadow-xs hover:shadow-md hover:-translate-y-0.5 transition-all flex flex-col justify-between gap-4 cursor-pointer"
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-2.5">
                          <div className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 ${
                            wh.es_principal
                              ? 'bg-gradient-to-tr from-blue-600 to-indigo-600 text-white shadow-md shadow-blue-500/20'
                              : 'bg-slate-100 text-slate-700'
                          }`}>
                            <Warehouse className="w-5 h-5" />
                          </div>
                          <div>
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <h3 className="text-sm font-extrabold text-slate-900 group-hover:text-blue-700 transition-colors">{wh.nombre}</h3>
                              {wh.es_principal && (
                                <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-800">
                                  <Star className="w-2.5 h-2.5 fill-blue-600 text-blue-600" />
                                  Principal
                                </span>
                              )}
                            </div>
                            <div className="flex items-center gap-1.5 mt-0.5">
                              <span className="text-[10px] font-mono font-bold text-slate-400">{wh.codigo || 'ALM'}</span>
                              <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${typeMeta.badge}`}>
                                {typeMeta.label}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleOpenWarehouseModal(wh);
                            }}
                            className="p-1.5 rounded-xl text-slate-400 hover:text-blue-600 hover:bg-blue-50 transition-colors cursor-pointer"
                            title="Editar almacén"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          {!wh.es_principal && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleRequestDeleteWarehouse(wh);
                              }}
                              className="p-1.5 rounded-xl text-slate-400 hover:text-rose-600 hover:bg-rose-50 transition-colors cursor-pointer"
                              title="Eliminar almacén"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="mt-3 space-y-1 text-[11px] text-slate-500">
                        {wh.direccion && (
                          <div className="flex items-center gap-1.5">
                            <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span className="truncate">{wh.direccion}</span>
                          </div>
                        )}
                        {wh.responsable && (
                          <div className="flex items-center gap-1.5">
                            <User className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span>Encargado: <strong className="text-slate-700">{wh.responsable}</strong></span>
                          </div>
                        )}
                        {wh.telefono && (
                          <div className="flex items-center gap-1.5">
                            <Phone className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                            <span>{wh.telefono}</span>
                          </div>
                        )}
                      </div>

                      <div className="mt-4 grid grid-cols-3 gap-2 p-3 rounded-2xl bg-slate-50 border border-slate-100">
                        <div>
                          <div className="text-[10px] text-slate-400 font-bold uppercase">Productos</div>
                          <div className="text-sm font-mono font-extrabold text-slate-900">{stat.skus}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-400 font-bold uppercase">Unidades</div>
                          <div className="text-sm font-mono font-extrabold text-emerald-700">{stat.units}</div>
                        </div>
                        <div>
                          <div className="text-[10px] text-slate-400 font-bold uppercase">Valor PVP</div>
                          <div className="text-sm font-mono font-extrabold text-indigo-700">
                            ${stat.valueSaleUsd.toFixed(0)}
                          </div>
                        </div>
                      </div>

                      <div className="mt-3 flex items-center justify-between text-[11px] font-bold text-blue-700 px-1">
                        <span className="inline-flex items-center gap-1.5">
                          <FolderTree className="w-3.5 h-3.5" />
                          <span>Ver categorías y productos</span>
                        </span>
                        <ChevronRight className="w-4 h-4 group-hover:translate-x-0.5 transition-transform" />
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-2 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedWarehouseFilter(wh.uuid);
                          setActiveTab('stock');
                        }}
                        className="flex-1 py-2 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-bold transition-colors cursor-pointer"
                      >
                        Ver Stock
                      </button>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          handleOpenTransferModal(wh.uuid);
                        }}
                        className="flex-1 py-2 px-3 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200/80 text-xs font-bold flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                      >
                        <ArrowLeftRight className="w-3.5 h-3.5" />
                        <span>Trasladar</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB 2: STOCK POR ALMACÉN */}
      {activeTab === 'stock' && (
        <div className="space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => setSelectedWarehouseFilter('todos')}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  selectedWarehouseFilter === 'todos'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
                }`}
              >
                Vista Comparativa (Todos)
              </button>
              {warehouses.map((wh) => (
                <button
                  key={wh.uuid}
                  type="button"
                  onClick={() => setSelectedWarehouseFilter(wh.uuid)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    selectedWarehouseFilter === wh.uuid
                      ? 'bg-blue-600 text-white shadow-xs'
                      : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {wh.nombre}
                  <span className={`ml-1.5 px-1.5 py-0.5 rounded-md text-[10px] font-mono ${
                    selectedWarehouseFilter === wh.uuid ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'
                  }`}>
                    {warehouseStats[wh.uuid]?.units || 0}
                  </span>
                </button>
              ))}
            </div>

            <div className="relative w-full md:w-72">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={stockSearch}
                onChange={(e) => setStockSearch(e.target.value)}
                placeholder="Buscar producto o categoría..."
                className="w-full bg-white border border-slate-300/80 rounded-2xl pl-10 pr-4 py-2 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
              />
            </div>
          </div>

          <div className="bg-white/95 rounded-3xl border border-slate-200/80 overflow-hidden shadow-xs">
            {loading ? (
              <div className="p-12 text-center flex flex-col items-center gap-3 text-slate-400 text-xs">
                <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
                <span>Cargando distribución de inventario...</span>
              </div>
            ) : filteredStockProducts.length === 0 ? (
              <div className="p-12 text-center text-slate-500 text-xs flex flex-col items-center gap-2">
                <Package className="w-8 h-8 text-slate-300" />
                <p className="font-bold text-slate-700 text-sm">No hay productos con existencias en esta vista</p>
                <p className="text-slate-400">Traslada mercancía hacia este almacén o ajusta el filtro de búsqueda.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200/80 text-slate-500 text-[11px] font-bold uppercase tracking-wider">
                    <tr>
                      <th className="py-3.5 px-5">Producto</th>
                      <th className="py-3.5 px-4">Categoría</th>
                      <th className="py-3.5 px-4 text-center">Stock Global</th>
                      {selectedWarehouseFilter === 'todos' ? (
                        warehouses.map((wh) => (
                          <th key={wh.uuid} className="py-3.5 px-4 text-center">
                            {wh.nombre}
                          </th>
                        ))
                      ) : (
                        <th className="py-3.5 px-4 text-center">
                          Stock en {warehouses.find((w) => w.uuid === selectedWarehouseFilter)?.nombre}
                        </th>
                      )}
                      <th className="py-3.5 px-5 text-right">Acción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredStockProducts.map((p) => {
                      const pKey = getProductKey(p);
                      const globalStock = Math.max(0, Number(p.cantidad) || 0);
                      const inTransit = inTransitByProd[pKey] || 0;
                      const activeWhStock =
                        selectedWarehouseFilter !== 'todos'
                          ? getProductStockInWarehouse(stockMap, p, selectedWarehouseFilter)
                          : null;

                      return (
                        <tr key={pKey} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3.5 px-5">
                            <span className="font-bold text-slate-900 block">{p.nombre}</span>
                            {inTransit > 0 && (
                              <span className="inline-flex items-center gap-1 mt-0.5 px-2 py-0.5 rounded-md text-[10px] font-bold bg-amber-50 text-amber-800 border border-amber-200">
                                <Truck className="w-3 h-3" />
                                {inTransit} uds en tránsito
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-4">
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold border bg-slate-50 text-slate-700 border-slate-200">
                              {p.categoria || 'General'}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-center font-mono font-extrabold text-slate-900">
                            {globalStock} uds
                          </td>

                          {selectedWarehouseFilter === 'todos' ? (
                            warehouses.map((wh) => {
                              const qty = getProductStockInWarehouse(stockMap, p, wh.uuid);
                              return (
                                <td key={wh.uuid} className="py-3.5 px-4 text-center">
                                  <span
                                    className={`px-2.5 py-1 rounded-xl text-xs font-mono font-extrabold ${
                                      qty <= 0
                                        ? 'bg-slate-100 text-slate-400'
                                        : qty <= (Number(p.minimo) || 5)
                                          ? 'bg-amber-100 text-amber-800 border border-amber-200'
                                          : 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                                    }`}
                                  >
                                    {qty}
                                  </span>
                                </td>
                              );
                            })
                          ) : (
                            <td className="py-3.5 px-4 text-center">
                              <span
                                className={`px-2.5 py-1 rounded-xl text-xs font-mono font-extrabold ${
                                  activeWhStock <= 0
                                    ? 'bg-slate-100 text-slate-400'
                                    : 'bg-blue-50 text-blue-800 border border-blue-200'
                                }`}
                              >
                                {activeWhStock} uds
                              </span>
                            </td>
                          )}

                          <td className="py-3.5 px-5 text-right">
                            <button
                              type="button"
                              onClick={() => {
                                const bestOrigin =
                                  selectedWarehouseFilter !== 'todos'
                                    ? selectedWarehouseFilter
                                    : warehouses.find((w) => getProductStockInWarehouse(stockMap, p, w.uuid) > 0)?.uuid || '';
                                handleOpenTransferModal(bestOrigin, p);
                              }}
                              disabled={globalStock <= 0}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-blue-50 hover:bg-blue-100 disabled:opacity-40 text-blue-700 border border-blue-200/80 text-[11px] font-bold transition-colors cursor-pointer"
                            >
                              <ArrowLeftRight className="w-3.5 h-3.5" />
                              <span>Trasladar</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: HISTORIAL DE TRASLADOS */}
      {activeTab === 'traslados' && (
        <div className="space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1.5">
              {[
                { id: 'todos', label: 'Todos' },
                { id: 'completado', label: 'Completados' },
                { id: 'en_transito', label: 'En Tránsito' },
                { id: 'anulado', label: 'Anulados' },
              ].map((chip) => (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setTransferStatusFilter(chip.id)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold transition-all cursor-pointer ${
                    transferStatusFilter === chip.id
                      ? 'bg-slate-900 text-white shadow-xs'
                      : 'bg-white text-slate-600 border border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  {chip.label}
                </button>
              ))}
            </div>

            <div className="relative w-full md:w-80">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={transferSearch}
                onChange={(e) => setTransferSearch(e.target.value)}
                placeholder="Buscar por #TR, almacén, producto o responsable..."
                className="w-full bg-white border border-slate-300/80 rounded-2xl pl-10 pr-4 py-2 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
              />
            </div>
          </div>

          <div className="bg-white/95 rounded-3xl border border-slate-200/80 overflow-hidden shadow-xs">
            {filteredTransfers.length === 0 ? (
              <div className="p-12 text-center text-slate-500 text-xs flex flex-col items-center gap-2.5">
                <ArrowLeftRight className="w-9 h-9 text-slate-300" />
                <p className="font-bold text-slate-700 text-sm">Aún no hay traslados registrados</p>
                <p className="text-slate-400 max-w-md">
                  Mueve mercancía entre tus locales o depósitos manteniendo el control exacto de stock y generando su guía de entrega.
                </p>
                <button
                  type="button"
                  onClick={() => handleOpenTransferModal()}
                  className="mt-1 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-bold transition-colors cursor-pointer"
                >
                  Crear primer traslado
                </button>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200/80 text-slate-500 text-[11px] font-bold uppercase tracking-wider">
                    <tr>
                      <th className="py-3.5 px-5">Guía / Fecha</th>
                      <th className="py-3.5 px-4">Ruta (Origen → Destino)</th>
                      <th className="py-3.5 px-4">Mercancía</th>
                      <th className="py-3.5 px-4">Valor PVP</th>
                      <th className="py-3.5 px-4">Estado</th>
                      <th className="py-3.5 px-5 text-right">Acciones</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredTransfers.map((tr) => {
                      const statusMeta = getTransferStatusMeta(tr.estado);
                      const resumen = (tr.items || [])
                        .slice(0, 2)
                        .map((it) => `${it.cantidad}x ${it.producto_nombre}`)
                        .join(', ');
                      const extraCount = Math.max(0, (tr.items || []).length - 2);

                      return (
                        <tr key={tr.uuid} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3.5 px-5">
                            <span className="font-mono font-extrabold text-slate-900 block">#{tr.codigo}</span>
                            <span className="text-[10px] text-slate-400 block">{tr.fecha}</span>
                          </td>
                          <td className="py-3.5 px-4">
                            <div className="flex items-center gap-1.5 font-bold text-slate-800">
                              <span>{tr.almacen_origen_nombre}</span>
                              <ArrowRight className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                              <span className="text-blue-700">{tr.almacen_destino_nombre}</span>
                            </div>
                            <span className="text-[10px] text-slate-400">Resp: {tr.responsable || 'Administrador'}</span>
                          </td>
                          <td className="py-3.5 px-4">
                            <span className="font-bold text-slate-800 block">
                              {tr.total_unidades} uds ({(tr.items || []).length} productos)
                            </span>
                            <span className="text-[10px] text-slate-500 block truncate max-w-xs">
                              {resumen}
                              {extraCount > 0 ? ` +${extraCount} más` : ''}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 font-mono">
                            <span className="font-bold text-slate-900 block">
                              ${Number(tr.valor_venta_usd || 0).toFixed(2)}
                            </span>
                            <span className="text-[10px] text-slate-400">
                              Bs. {(Number(tr.valor_venta_usd || 0) * bcvRate).toLocaleString('es-VE', { minimumFractionDigits: 2 })}
                            </span>
                          </td>
                          <td className="py-3.5 px-4">
                            <span className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${statusMeta.badge}`}>
                              {tr.estado === 'completado' && <CheckCircle2 className="w-3 h-3" />}
                              {tr.estado === 'en_transito' && <Clock className="w-3 h-3" />}
                              {tr.estado === 'anulado' && <XCircle className="w-3 h-3" />}
                              <span>{statusMeta.label}</span>
                            </span>
                          </td>
                          <td className="py-3.5 px-5 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                onClick={() => setViewingTransfer(tr)}
                                className="p-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors cursor-pointer"
                                title="Ver guía de traslado"
                              >
                                <Eye className="w-3.5 h-3.5" />
                              </button>
                              {tr.estado === 'en_transito' && (
                                <button
                                  type="button"
                                  onClick={() => handleConfirmReceipt(tr)}
                                  className="px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold transition-colors cursor-pointer"
                                  title="Confirmar recepción en destino"
                                >
                                  Recibir
                                </button>
                              )}
                              {tr.estado !== 'anulado' && (
                                <button
                                  type="button"
                                  onClick={() => handleCancelTransfer(tr)}
                                  className="px-2.5 py-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-[11px] font-bold transition-colors cursor-pointer"
                                  title="Anular y revertir stock"
                                >
                                  Anular
                                </button>
                              )}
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
        </div>
      )}

      {/* TAB 4: AJUSTES, MERMAS Y CONTEO FÍSICO */}
      {activeTab === 'ajustes' && (
        <AlmacenAjustesPanel
          warehouses={warehouses}
          products={products}
          stockMap={stockMap}
          bcvRate={bcvRate}
          onDataChanged={loadAllData}
          onNotify={showNotification}
        />
      )}

      {/* MODAL CREAR / EDITAR ALMACÉN */}
      {showWarehouseModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-lg overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center">
                  <Warehouse className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">
                    {editingWarehouse ? 'Editar Almacén / Local' : 'Nuevo Almacén / Local'}
                  </h3>
                  <p className="text-[11px] text-slate-500">Configura los datos de la sucursal o depósito.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowWarehouseModal(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveWarehouse} className="p-6 space-y-4">
              {whError && (
                <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{whError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Nombre del Almacén / Local *</label>
                  <input
                    type="text"
                    required
                    value={whName}
                    onChange={(e) => setWhName(e.target.value)}
                    placeholder="Ej. Sucursal Centro, Depósito Norte..."
                    className="w-full px-3.5 py-2.5 rounded-2xl border border-slate-300/80 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Código</label>
                  <input
                    type="text"
                    value={whCode}
                    onChange={(e) => setWhCode(e.target.value)}
                    placeholder="LOC-02"
                    className="w-full px-3.5 py-2.5 rounded-2xl border border-slate-300/80 text-xs font-mono uppercase focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Tipo</label>
                  <select
                    value={whType}
                    onChange={(e) => setWhType(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-2xl border border-slate-300/80 text-xs bg-white focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  >
                    {WAREHOUSE_TYPES.map((t) => (
                      <option key={t.id} value={t.id}>{t.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Encargado / Responsable</label>
                  <input
                    type="text"
                    value={whManager}
                    onChange={(e) => setWhManager(e.target.value)}
                    placeholder="Nombre del encargado"
                    className="w-full px-3.5 py-2.5 rounded-2xl border border-slate-300/80 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Dirección / Ubicación</label>
                  <input
                    type="text"
                    value={whAddress}
                    onChange={(e) => setWhAddress(e.target.value)}
                    placeholder="Av. Principal, Local 4..."
                    className="w-full px-3.5 py-2.5 rounded-2xl border border-slate-300/80 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Teléfono</label>
                  <input
                    type="text"
                    value={whPhone}
                    onChange={(e) => setWhPhone(e.target.value)}
                    placeholder="0414-0000000"
                    className="w-full px-3.5 py-2.5 rounded-2xl border border-slate-300/80 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-700 mb-1">Notas</label>
                <textarea
                  rows={2}
                  value={whNotes}
                  onChange={(e) => setWhNotes(e.target.value)}
                  placeholder="Horario, referencias de despacho..."
                  className="w-full px-3.5 py-2 rounded-2xl border border-slate-300/80 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                />
              </div>

              <label className="flex items-center gap-2.5 p-3 rounded-2xl bg-blue-50/70 border border-blue-200/70 cursor-pointer">
                <input
                  type="checkbox"
                  checked={whIsPrincipal}
                  onChange={(e) => setWhIsPrincipal(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span className="text-xs font-semibold text-slate-700">
                  Establecer como <strong>Almacén Principal</strong> (recibe el stock por defecto de compras y ajustes)
                </span>
              </label>

              <div className="flex items-center justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowWarehouseModal(false)}
                  className="px-4 py-2.5 rounded-2xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white text-xs font-bold flex items-center gap-1.5 shadow-md shadow-blue-500/20 cursor-pointer"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{editingWarehouse ? 'Guardar Cambios' : 'Crear Almacén'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL NUEVO TRASLADO DE INVENTARIO */}
      {showTransferModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-2xl overflow-hidden my-auto max-h-[92vh] flex flex-col">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between shrink-0">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-xs">
                  <ArrowLeftRight className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">Nuevo Traslado de Inventario</h3>
                  <p className="text-[11px] text-slate-500">Mueve uno o varios productos entre tus locales con control de stock.</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowTransferModal(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSubmitTransfer} className="p-6 space-y-4 overflow-y-auto">
              {transferError && (
                <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{transferError}</span>
                </div>
              )}

              {/* Origen y Destino */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Almacén Origen (Sale mercancía) *</label>
                  <select
                    value={originUuid}
                    onChange={(e) => handleOriginChange(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-2xl border border-slate-300/80 text-xs bg-white font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  >
                    {warehouses.map((w) => (
                      <option key={w.uuid} value={w.uuid}>
                        {w.nombre} ({warehouseStats[w.uuid]?.units || 0} uds)
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Almacén Destino (Recibe mercancía) *</label>
                  <select
                    value={destUuid}
                    onChange={(e) => setDestUuid(e.target.value)}
                    className="w-full px-3.5 py-2.5 rounded-2xl border border-slate-300/80 text-xs bg-white font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  >
                    {warehouses
                      .filter((w) => w.uuid !== originUuid)
                      .map((w) => (
                        <option key={w.uuid} value={w.uuid}>
                          {w.nombre} ({warehouseStats[w.uuid]?.units || 0} uds)
                        </option>
                      ))}
                  </select>
                </div>
              </div>

              {/* Modo de Traslado */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <button
                  type="button"
                  onClick={() => setTransferMode('completado')}
                  className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                    transferMode === 'completado'
                      ? 'bg-emerald-50 border-emerald-400 ring-2 ring-emerald-500/20'
                      : 'bg-white border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900">
                    <CheckCircle2 className={`w-4 h-4 ${transferMode === 'completado' ? 'text-emerald-600' : 'text-slate-400'}`} />
                    <span>Traslado Inmediato</span>
                  </div>
                  <p className="text-[10px] text-slate-500 mt-0.5">
                    Descuenta del origen y suma al destino al instante.
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setTransferMode('en_transito')}
                  className={`p-3 rounded-2xl border text-left transition-all cursor-pointer ${
                    transferMode === 'en_transito'
                      ? 'bg-amber-50 border-amber-400 ring-2 ring-amber-500/20'
                      : 'bg-white border-slate-200 hover:bg-slate-50'
                  }`}
                >
                  <div className="flex items-center gap-1.5 text-xs font-extrabold text-slate-900">
                    <Truck className={`w-4 h-4 ${transferMode === 'en_transito' ? 'text-amber-600' : 'text-slate-400'}`} />
                    <span>Despachar En Tránsito</span>
                  </div>
                  <p className="text-[10px] text-slate-500 mt-0.5">
                    Sale del origen ahora y entra al destino al confirmar recepción.
                  </p>
                </button>
              </div>

              {/* Selector de Productos */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-extrabold text-slate-800">Agregar Productos a Trasladar</span>
                  <span className="text-[10px] text-slate-500">
                    {originAvailableProducts.length} productos con stock en origen
                  </span>
                </div>

                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={transferProdSearch}
                    onChange={(e) => setTransferProdSearch(e.target.value)}
                    placeholder="Filtrar productos disponibles en el almacén origen..."
                    className="w-full bg-white border border-slate-200 rounded-xl pl-8 pr-3 py-2 text-xs focus:outline-none focus:border-blue-500"
                  />
                </div>

                <div className="flex flex-col sm:flex-row gap-2">
                  <select
                    value={selectedProdKey}
                    onChange={(e) => setSelectedProdKey(e.target.value)}
                    className="flex-1 bg-white border border-slate-300/80 rounded-xl px-3 py-2 text-xs focus:outline-none focus:border-blue-600"
                  >
                    <option value="">— Selecciona un producto —</option>
                    {originAvailableProducts.map((entry) => (
                      <option key={entry.pKey} value={entry.pKey} disabled={entry.remainingAvailable <= 0}>
                        {entry.product.nombre} (Disp: {entry.remainingAvailable} uds • ${Number(entry.product.precio || 0).toFixed(2)})
                      </option>
                    ))}
                  </select>

                  <input
                    type="number"
                    min="1"
                    step="any"
                    value={transferQty}
                    onChange={(e) => setTransferQty(e.target.value)}
                    placeholder="Cant."
                    className="w-full sm:w-24 bg-white border border-slate-300/80 rounded-xl px-3 py-2 text-xs font-mono font-bold text-center focus:outline-none focus:border-blue-600"
                  />

                  <button
                    type="button"
                    onClick={handleAddTransferItem}
                    className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl text-xs font-bold flex items-center justify-center gap-1 shrink-0 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Agregar</span>
                  </button>
                </div>

                {/* Lista de items en la guía */}
                {transferItems.length > 0 && (
                  <div className="bg-white rounded-2xl border border-slate-200 overflow-hidden mt-2">
                    <table className="w-full text-left text-xs">
                      <thead className="bg-slate-50 text-[10px] uppercase text-slate-500 font-bold">
                        <tr>
                          <th className="py-2 px-3">Producto</th>
                          <th className="py-2 px-2 text-center">Cant.</th>
                          <th className="py-2 px-3 text-right">Valor PVP</th>
                          <th className="py-2 px-2"></th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {transferItems.map((it) => (
                          <tr key={it.producto_key}>
                            <td className="py-2 px-3 font-semibold text-slate-800">{it.producto_nombre}</td>
                            <td className="py-2 px-2 text-center font-mono font-extrabold text-blue-700">{it.cantidad}</td>
                            <td className="py-2 px-3 text-right font-mono text-slate-700">
                              ${(it.cantidad * it.precio_unitario).toFixed(2)}
                            </td>
                            <td className="py-2 px-2 text-right">
                              <button
                                type="button"
                                onClick={() => handleRemoveTransferItem(it.producto_key)}
                                className="p-1 text-slate-400 hover:text-rose-600 cursor-pointer"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    <div className="px-3 py-2 bg-blue-50/60 border-t border-slate-100 flex items-center justify-between text-[11px] font-bold text-slate-700">
                      <span>Total: {transferTotals.units} unidades ({transferItems.length} productos)</span>
                      <span className="font-mono text-blue-800">
                        PVP: ${transferTotals.saleUsd.toFixed(2)} (Bs. {(transferTotals.saleUsd * bcvRate).toLocaleString('es-VE', { minimumFractionDigits: 2 })})
                      </span>
                    </div>
                  </div>
                )}
              </div>

              {/* Responsable y Observación */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Responsable / Chofer</label>
                  <input
                    type="text"
                    value={transferManager}
                    onChange={(e) => setTransferManager(e.target.value)}
                    placeholder="Quién despacha o transporta"
                    className="w-full px-3.5 py-2.5 rounded-2xl border border-slate-300/80 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">Observación / Motivo</label>
                  <input
                    type="text"
                    value={transferNotes}
                    onChange={(e) => setTransferNotes(e.target.value)}
                    placeholder="Reposición semanal, pedido de sucursal..."
                    className="w-full px-3.5 py-2.5 rounded-2xl border border-slate-300/80 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowTransferModal(false)}
                  className="px-4 py-2.5 rounded-2xl text-xs font-bold text-slate-600 hover:bg-slate-100 cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving || transferItems.length === 0}
                  className="px-5 py-2.5 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 shadow-md shadow-blue-500/20 cursor-pointer"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>
                    {transferMode === 'en_transito' ? 'Despachar En Tránsito' : 'Ejecutar Traslado'}
                  </span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* MODAL VER GUÍA DE TRASLADO */}
      {viewingTransfer && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white rounded-3xl border border-slate-200 shadow-2xl w-full max-w-xl overflow-hidden max-h-[90vh] flex flex-col">
            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <h3 className="text-sm font-extrabold text-slate-900">Guía de Traslado #{viewingTransfer.codigo}</h3>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${getTransferStatusMeta(viewingTransfer.estado).badge}`}>
                    {getTransferStatusMeta(viewingTransfer.estado).label}
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 mt-0.5">Emitida: {viewingTransfer.fecha}</p>
              </div>
              <button
                type="button"
                onClick={() => setViewingTransfer(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-6 space-y-4 overflow-y-auto">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 p-4 rounded-2xl bg-slate-50 border border-slate-200/70 text-xs">
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Almacén Origen</span>
                  <strong className="text-slate-900">{viewingTransfer.almacen_origen_nombre}</strong>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Almacén Destino</span>
                  <strong className="text-blue-700">{viewingTransfer.almacen_destino_nombre}</strong>
                </div>
                <div>
                  <span className="text-[10px] uppercase font-bold text-slate-400 block">Responsable</span>
                  <span className="text-slate-700 font-semibold">{viewingTransfer.responsable || 'Administrador'}</span>
                </div>
                {viewingTransfer.fecha_recepcion && (
                  <div>
                    <span className="text-[10px] uppercase font-bold text-slate-400 block">Recepción Confirmada</span>
                    <span className="text-emerald-700 font-semibold">{viewingTransfer.fecha_recepcion}</span>
                  </div>
                )}
              </div>

              {viewingTransfer.observacion && (
                <div className="p-3 rounded-2xl bg-blue-50/50 border border-blue-100 text-xs text-slate-700">
                  <strong>Observación:</strong> {viewingTransfer.observacion}
                </div>
              )}

              <div className="border border-slate-200 rounded-2xl overflow-hidden">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 text-[10px] uppercase font-bold text-slate-500">
                    <tr>
                      <th className="py-2.5 px-4">Producto</th>
                      <th className="py-2.5 px-3 text-center">Cant.</th>
                      <th className="py-2.5 px-4 text-right">Valor PVP</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {(viewingTransfer.items || []).map((it, idx) => (
                      <tr key={`${it.producto_key || idx}`}>
                        <td className="py-2.5 px-4 font-semibold text-slate-800">{it.producto_nombre}</td>
                        <td className="py-2.5 px-3 text-center font-mono font-extrabold text-slate-900">{it.cantidad}</td>
                        <td className="py-2.5 px-4 text-right font-mono text-slate-700">
                          ${(Number(it.cantidad || 0) * Number(it.precio_unitario || 0)).toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                <div className="px-4 py-3 bg-slate-50 border-t border-slate-200 flex items-center justify-between text-xs font-bold">
                  <span>Total: {viewingTransfer.total_unidades} unidades</span>
                  <span className="font-mono text-slate-900">
                    ${Number(viewingTransfer.valor_venta_usd || 0).toFixed(2)} • Bs. {(Number(viewingTransfer.valor_venta_usd || 0) * bcvRate).toLocaleString('es-VE', { minimumFractionDigits: 2 })}
                  </span>
                </div>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-slate-100 flex flex-wrap items-center justify-between gap-2 bg-slate-50/50">
              <button
                type="button"
                onClick={() => handlePrintGuide(viewingTransfer)}
                className="px-4 py-2 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <Printer className="w-3.5 h-3.5" />
                <span>Imprimir Guía</span>
              </button>

              <div className="flex items-center gap-2">
                {viewingTransfer.estado === 'en_transito' && (
                  <button
                    type="button"
                    onClick={() => handleConfirmReceipt(viewingTransfer)}
                    className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold cursor-pointer"
                  >
                    Confirmar Recepción
                  </button>
                )}
                {viewingTransfer.estado !== 'anulado' && (
                  <button
                    type="button"
                    onClick={() => handleCancelTransfer(viewingTransfer)}
                    className="px-4 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 border border-rose-200 text-xs font-bold cursor-pointer"
                  >
                    Anular Traslado
                  </button>
                )}
              </div>
            </div>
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
          variant={confirmState.danger ? 'danger' : 'info'}
          onConfirm={confirmState.onConfirm}
          onCancel={() => setConfirmState(null)}
        />
      )}

      {/* Toast Notification */}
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
