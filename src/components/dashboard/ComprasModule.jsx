import React, { useState, useEffect, useMemo } from 'react';
import { ShoppingBag, ShoppingCart, Plus, Minus, Search, Truck, Check, FileText, X, Loader2, RefreshCw, Trash2, AlertCircle, CheckCircle2, Package, Eye, Warehouse } from 'lucide-react';
import api from '../../services/api';
import ConfirmModal from '../common/ConfirmModal';
import {
  matchSyncDetallesToRecords,
  saveDetailsToCache,
  lookupDetailsFromCache,
  buildRecordFingerprint,
  parseResumenToLineItems,
} from '../../utils/detailsCache';
import {
  getProductKey,
  getProductStockInWarehouse,
  getWarehousesLocal,
  getStockMapLocal,
  saveStockMapLocal,
  reconcileStockMap,
} from '../../utils/warehouses';

const normalizeCompraDetalles = (rawList) => {
  if (!Array.isArray(rawList)) return [];
  return rawList
    .filter((d) => d && Number(d.eliminado ?? d.Eliminado ?? 0) !== 1)
    .map((d, idx) => {
      const cantidad = Number(d.cantidad ?? d.Cantidad ?? 1) || 1;
      const precio = Number(d.precio ?? d.Precio ?? d.costo ?? d.Costo ?? 0) || 0;
      const total = Number(d.total ?? d.Total) || (cantidad * precio);
      return {
        id: d.id || d.uuid || `cdet-${idx}`,
        producto_uuid: d.producto_uuid || null,
        producto: String(d.producto ?? d.Producto ?? d.nombre ?? 'Producto').trim() || 'Producto',
        cantidad,
        precio,
        pvp: d.pvp !== undefined && d.pvp !== null ? Number(d.pvp) : null,
        total,
      };
    });
};

export default function ComprasModule({ bcvRate = 884.75 }) {
  const currentUser = api.auth.getUser();
  const userKey = currentUser?.id || currentUser?.email || 'default';
  const COMPRAS_CACHE_KEY = `optimus360_compras_cache_${userKey}`;
  const COMPRAS_DETALLES_CACHE_KEY = `optimus360_compras_detalles_${userKey}`;
  const COMPRAS_ALMACEN_CACHE_KEY = `optimus360_compras_almacen_${userKey}`;

  const getLocalAlmacenMap = () => {
    try {
      const raw = localStorage.getItem(COMPRAS_ALMACEN_CACHE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && typeof parsed === 'object') return parsed;
      }
    } catch (e) {}
    return {};
  };

  const saveLocalAlmacen = (keys, almacenInfo) => {
    if (!almacenInfo?.almacen_uuid && !almacenInfo?.almacen_nombre) return;
    try {
      const map = getLocalAlmacenMap();
      keys.filter(Boolean).forEach((k) => {
        map[String(k).toLowerCase()] = almacenInfo;
      });
      localStorage.setItem(COMPRAS_ALMACEN_CACHE_KEY, JSON.stringify(map));
    } catch (e) {}
  };

  const saveLocalDetalles = (keys, detalles) => {
    saveDetailsToCache('compras', keys, detalles, userKey);
  };

  const [purchases, setPurchases] = useState(() => {
    try {
      const cached = localStorage.getItem(COMPRAS_CACHE_KEY);
      if (cached) return JSON.parse(cached);
    } catch (e) {}
    return [];
  });
  const [suppliersList, setSuppliersList] = useState([]);
  const [productsList, setProductsList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [viewingPurchase, setViewingPurchase] = useState(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [modalError, setModalError] = useState('');
  const [toast, setToast] = useState(null); // { type: 'success' | 'error', message: '' }
  const [supplier, setSupplier] = useState('');
  const [amount, setAmount] = useState('');
  const [prodSearch, setProdSearch] = useState('');
  const [selectedProdId, setSelectedProdId] = useState('');
  const [prodQty, setProdQty] = useState('1');
  const [prodCost, setProdCost] = useState('');
  const [prodPvp, setProdPvp] = useState('');
  const [purchaseItems, setPurchaseItems] = useState([]);

  // Almacén / Sucursal destino de la compra (bloqueado si es subusuario asignado a un local)
  const lockedWarehouseUuid = currentUser?.es_subusuario ? (currentUser?.almacen_uuid || '') : '';
  const [warehousesList, setWarehousesList] = useState(() => getWarehousesLocal(userKey));
  const [warehouseStockMap, setWarehouseStockMap] = useState(null);
  const [selectedWarehouseUuid, setSelectedWarehouseUuid] = useState(() => {
    if (lockedWarehouseUuid) return lockedWarehouseUuid;
    const localWhs = getWarehousesLocal(userKey);
    const principal = localWhs.find((w) => w.es_principal) || localWhs[0];
    return principal?.uuid || '';
  });

  const loadWarehousesAndStock = () => {
    Promise.allSettled([api.almacenes.getAll(), api.almacenes.getStockMap()])
      .then(([whsRes, sMapRes]) => {
        const remoteWhs = whsRes.status === 'fulfilled' && Array.isArray(whsRes.value) && whsRes.value.length > 0
          ? whsRes.value
          : getWarehousesLocal(userKey);
        setWarehousesList(remoteWhs);

        if (sMapRes.status === 'fulfilled' && sMapRes.value) {
          setWarehouseStockMap(sMapRes.value);
        }

        if (lockedWarehouseUuid) {
          setSelectedWarehouseUuid(lockedWarehouseUuid);
        } else if (remoteWhs.length > 0) {
          setSelectedWarehouseUuid((prev) => {
            if (prev && remoteWhs.some((w) => w.uuid === prev)) return prev;
            const principal = remoteWhs.find((w) => w.es_principal) || remoteWhs[0];
            return principal.uuid;
          });
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    loadWarehousesAndStock();
  }, [lockedWarehouseUuid]);

  const effectiveStockMap = useMemo(() => {
    const base = warehouseStockMap && typeof warehouseStockMap === 'object'
      ? warehouseStockMap
      : getStockMapLocal(userKey);
    if (warehousesList.length === 0) return base;
    return reconcileStockMap(productsList, warehousesList, base, []);
  }, [warehouseStockMap, productsList, warehousesList, userKey]);

  const resolveWarehouseName = (almacenUuid, fallbackName = '') => {
    if (almacenUuid) {
      const found = warehousesList.find((w) => w.uuid === almacenUuid);
      if (found?.nombre) return found.nombre;
    }
    return fallbackName || '';
  };

  const showNotification = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  };

  const fetchPurchases = async () => {
    setLoading(true);
    try {
      const [comprasRes, syncRes] = await Promise.allSettled([
        api.compras.getAll(),
        api.sync.pull('2000-01-01'),
      ]);

      const data = comprasRes.status === 'fulfilled' && Array.isArray(comprasRes.value) ? comprasRes.value : [];
      const syncData = syncRes.status === 'fulfilled' && syncRes.value?.data ? syncRes.value.data : {};
      const localAlmacenMap = getLocalAlmacenMap();

      const compraDetallesMap = matchSyncDetallesToRecords(data, syncData, 'compras');

      if (Array.isArray(data)) {
        // Normalizar montos numéricos y adjuntar desglose de productos comprados
        const normalized = data.map((item) => {
          const uuidKey = item.uuid ? String(item.uuid).toLowerCase() : '';
          const idKey = item.id ? String(item.id).toLowerCase() : '';
          const cachedAlmacen = (uuidKey && localAlmacenMap[uuidKey]) || (idKey && localAlmacenMap[idKey]) || null;
          const rawDetalles =
            (Array.isArray(item.detalles) && item.detalles.length > 0 && item.detalles) ||
            (Array.isArray(item.items) && item.items.length > 0 && item.items) ||
            (Array.isArray(item.compra_detalles) && item.compra_detalles.length > 0 && item.compra_detalles) ||
            (Array.isArray(item.productos) && item.productos.length > 0 && item.productos) ||
            (uuidKey && compraDetallesMap.get(uuidKey)) ||
            (idKey && compraDetallesMap.get(idKey)) ||
            [];

          const serverDetalles = normalizeCompraDetalles(rawDetalles);
          const cachedDetalles = normalizeCompraDetalles(lookupDetailsFromCache('compras', item, userKey));
          const detalles = cachedDetalles.length > serverDetalles.length ? cachedDetalles : serverDetalles;
          const totalCantidad = detalles.reduce((acc, d) => acc + (Number(d.cantidad) || 0), 0);
          const productosResumen =
            detalles.length > 0
              ? detalles.map((d) => `${d.cantidad}x ${d.producto}`).join(', ')
              : (item.productos_resumen || '');

          return {
            ...item,
            total: Number(item.total ?? item.Total ?? item.monto ?? item.Monto ?? 0) || 0,
            inicial: Number(item.inicial ?? item.Inicial ?? item.total ?? 0) || 0,
            proveedor: item.proveedor || item.Proveedor || 'Proveedor Directo',
            fecha: item.fecha || item.Fecha || 'Reciente',
            almacen_uuid: item.almacen_uuid || cachedAlmacen?.almacen_uuid || null,
            almacen_nombre: item.almacen_nombre || cachedAlmacen?.almacen_nombre || '',
            detalles,
            total_cantidad: totalCantidad,
            productos_resumen: productosResumen,
          };
        });

        if (normalized.length > 0) {
          setPurchases(normalized);
          try {
            localStorage.setItem(COMPRAS_CACHE_KEY, JSON.stringify(normalized));
          } catch (e) {}
        } else {
          setPurchases([]);
          try {
            localStorage.removeItem(COMPRAS_CACHE_KEY);
          } catch (e) {}
        }
      }
    } catch (err) {
      console.error('Error al cargar compras:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleViewPurchase = async (purchase) => {
    setViewingPurchase(purchase);
    if (Array.isArray(purchase.detalles) && purchase.detalles.length > 0) {
      return;
    }

    const targetId = purchase.uuid || purchase.id;
    if (!targetId) return;

    setLoadingDetail(true);
    try {
      let fetchedDetalles = [];
      try {
        const detailData = await api.compras.getById(targetId);
        const raw =
          (Array.isArray(detailData?.detalles) && detailData.detalles) ||
          (Array.isArray(detailData?.items) && detailData.items) ||
          (Array.isArray(detailData?.compra_detalles) && detailData.compra_detalles) ||
          [];
        fetchedDetalles = normalizeCompraDetalles(raw);
      } catch (e) {}

      if (fetchedDetalles.length === 0) {
        try {
          const syncRes = await api.sync.pull('2000-01-01');
          const allDet = syncRes?.data?.compra_detalles || [];
          const uuidKey = purchase.uuid ? String(purchase.uuid).toLowerCase() : '';
          const idKey = purchase.id ? String(purchase.id).toLowerCase() : '';
          const matched = allDet.filter((d) => {
            if (Number(d.eliminado ?? d.Eliminado ?? 0) === 1) return false;
            const keys = [d.compra_uuid, d.compra_id, d.id_compra, d.IDCompra, d.CompraUUID]
              .filter(Boolean)
              .map((k) => String(k).toLowerCase());
            return (uuidKey && keys.includes(uuidKey)) || (idKey && keys.includes(idKey));
          });
          fetchedDetalles = normalizeCompraDetalles(matched);
        } catch (e2) {}
      }

      if (fetchedDetalles.length > 0) {
        const totalCantidad = fetchedDetalles.reduce((acc, d) => acc + (Number(d.cantidad) || 0), 0);
        const productosResumen = fetchedDetalles.map((d) => `${d.cantidad}x ${d.producto}`).join(', ');
        saveLocalDetalles([purchase.uuid, purchase.id], fetchedDetalles);
        const enriched = {
          ...purchase,
          detalles: fetchedDetalles,
          total_cantidad: totalCantidad,
          productos_resumen: productosResumen,
        };
        setViewingPurchase((curr) =>
          curr && (curr.uuid || curr.id) === (purchase.uuid || purchase.id) ? enriched : curr
        );
        setPurchases((prev) =>
          prev.map((p) => ((p.uuid || p.id) === (purchase.uuid || purchase.id) ? enriched : p))
        );
      }
    } finally {
      setLoadingDetail(false);
    }
  };

  // Cargar lista de proveedores y productos registrados para autocompletar en el modal
  useEffect(() => {
    fetchPurchases();

    api.proveedores.getAll().then(res => {
      if (Array.isArray(res)) setSuppliersList(res);
      else if (res && Array.isArray(res.data)) setSuppliersList(res.data);
    }).catch(() => {});

    api.productos.getAll().then(res => {
      if (Array.isArray(res)) setProductsList(res);
    }).catch(() => {});
  }, []);

  const handleOpenModal = () => {
    setModalError('');
    setPurchaseItems([]);
    setProdSearch('');
    setSelectedProdId('');
    setProdQty('1');
    setProdCost('');
    setProdPvp('');
    setAmount('');
    if (lockedWarehouseUuid) {
      setSelectedWarehouseUuid(lockedWarehouseUuid);
    } else if (warehousesList.length > 0) {
      const principal = warehousesList.find((w) => w.es_principal) || warehousesList[0];
      setSelectedWarehouseUuid(principal.uuid);
    }
    loadWarehousesAndStock();
    api.productos.getAll()
      .then((prodsRes) => {
        if (Array.isArray(prodsRes)) setProductsList(prodsRes);
      })
      .catch(() => {});
    setShowModal(true);
  };

  const syncAmountFromItems = (items) => {
    const totalCalc = items.reduce((acc, i) => acc + (Number(i.total) || 0), 0);
    setAmount(totalCalc > 0 ? totalCalc.toFixed(2) : '');
  };

  const handleAddPurchaseItem = () => {
    if (!selectedProdId) {
      setModalError('Selecciona un producto para agregar al carrito de compra.');
      return;
    }
    const prod = productsList.find(p => String(p.id || p.uuid) === String(selectedProdId));
    if (!prod) return;

    const qty = parseFloat(prodQty);
    if (!qty || qty <= 0) {
      setModalError('La cantidad debe ser mayor a 0.');
      return;
    }

    const cost = prodCost !== '' ? parseFloat(prodCost) : (Number(prod.costo) || 0);
    if (isNaN(cost) || cost < 0) {
      setModalError('Ingresa un costo unitario válido.');
      return;
    }

    const pvpVal = prodPvp !== '' ? parseFloat(prodPvp) : (Number(prod.precio) || 0);
    const resolvedPvp = isNaN(pvpVal) || pvpVal < 0 ? (Number(prod.precio) || 0) : pvpVal;

    setModalError('');

    const existingIdx = purchaseItems.findIndex(
      (item) =>
        (prod.uuid && item.producto_uuid === prod.uuid) ||
        (prod.id && String(item.producto_id) === String(prod.id))
    );

    let nextItems;
    if (existingIdx >= 0) {
      nextItems = purchaseItems.map((item, idx) => {
        if (idx !== existingIdx) return item;
        const nextQty = (Number(item.cantidad) || 0) + qty;
        return {
          ...item,
          cantidad: nextQty,
          precio: cost,
          pvp: resolvedPvp,
          total: nextQty * cost,
        };
      });
    } else {
      nextItems = [
        ...purchaseItems,
        {
          id: Date.now() + Math.random(),
          producto_id: prod.id,
          producto_uuid: prod.uuid,
          producto: prod.nombre,
          categoria: prod.categoria || 'General',
          cantidad: qty,
          precio: cost,
          pvp: resolvedPvp,
          original_pvp: Number(prod.precio) || 0,
          total: qty * cost,
          stock_actual: Number(prod.cantidad) || 0,
        },
      ];
    }

    setPurchaseItems(nextItems);
    syncAmountFromItems(nextItems);
    setSelectedProdId('');
    setProdQty('1');
    setProdCost('');
    setProdPvp('');
  };

  const handleUpdatePurchaseItem = (itemId, field, rawVal) => {
    const nextItems = purchaseItems.map((item) => {
      if (item.id !== itemId) return item;
      const updated = { ...item };
      if (field === 'cantidad') {
        const nextQty = Math.max(0.01, parseFloat(rawVal) || 0);
        updated.cantidad = nextQty;
      } else if (field === 'precio') {
        updated.precio = Math.max(0, parseFloat(rawVal) || 0);
      } else if (field === 'pvp') {
        updated.pvp = Math.max(0, parseFloat(rawVal) || 0);
      }
      updated.total = (Number(updated.cantidad) || 0) * (Number(updated.precio) || 0);
      return updated;
    });
    setPurchaseItems(nextItems);
    syncAmountFromItems(nextItems);
  };

  const handleRemovePurchaseItem = (itemId) => {
    const nextItems = purchaseItems.filter((item) => item.id !== itemId);
    setPurchaseItems(nextItems);
    syncAmountFromItems(nextItems);
  };

  const filteredModalProducts = productsList.filter((p) => {
    if (!prodSearch.trim()) return true;
    const term = prodSearch.toLowerCase();
    return (
      String(p.nombre || '').toLowerCase().includes(term) ||
      String(p.descripcion || '').toLowerCase().includes(term) ||
      String(p.categoria || '').toLowerCase().includes(term) ||
      String(p.proveedor || '').toLowerCase().includes(term)
    );
  });

  const handleAddPurchase = async (e) => {
    e.preventDefault();

    // Si seleccionó un producto pero olvidó pulsar "+ Agregar", incluirlo automáticamente
    let finalItems = [...purchaseItems];
    if (selectedProdId) {
      const prod = productsList.find(p => String(p.id || p.uuid) === String(selectedProdId));
      const qty = parseFloat(prodQty) || 0;
      const cost = prodCost !== '' ? parseFloat(prodCost) : (Number(prod?.costo) || 0);
      const pvpVal = prodPvp !== '' ? parseFloat(prodPvp) : (Number(prod?.precio) || 0);
      if (prod && qty > 0 && !isNaN(cost) && cost >= 0) {
        const existingIdx = finalItems.findIndex(
          (item) =>
            (prod.uuid && item.producto_uuid === prod.uuid) ||
            (prod.id && String(item.producto_id) === String(prod.id))
        );
        if (existingIdx >= 0) {
          const nextQty = (Number(finalItems[existingIdx].cantidad) || 0) + qty;
          finalItems[existingIdx] = {
            ...finalItems[existingIdx],
            cantidad: nextQty,
            precio: cost,
            pvp: isNaN(pvpVal) ? finalItems[existingIdx].pvp : pvpVal,
            total: nextQty * cost,
          };
        } else {
          finalItems.push({
            id: Date.now() + Math.random(),
            producto_id: prod.id,
            producto_uuid: prod.uuid,
            producto: prod.nombre,
            categoria: prod.categoria || 'General',
            cantidad: qty,
            precio: cost,
            pvp: isNaN(pvpVal) ? (Number(prod.precio) || 0) : pvpVal,
            original_pvp: Number(prod.precio) || 0,
            total: qty * cost,
            stock_actual: Number(prod.cantidad) || 0,
          });
        }
      }
    }

    const itemsTotal = finalItems.reduce((acc, i) => acc + (Number(i.total) || 0), 0);
    const numTotal = parseFloat(amount) || itemsTotal;

    if (!numTotal || numTotal <= 0) {
      setModalError('Por favor agrega productos al carrito o ingresa un monto total válido para la factura.');
      return;
    }
    setSaving(true);
    setModalError('');

    try {
      const cleanProv = supplier.trim() || 'Proveedor Directo';
      const matchProv = suppliersList.find(s => (s.nombre || s.name || '').toLowerCase() === cleanProv.toLowerCase());
      const todayDate = new Date().toISOString().split('T')[0];
      const activeWhObj = warehousesList.find((w) => w.uuid === selectedWarehouseUuid)
        || warehousesList.find((w) => w.es_principal)
        || warehousesList[0]
        || null;
      const targetAlmacenUuid = lockedWarehouseUuid || selectedWarehouseUuid || activeWhObj?.uuid || null;
      const targetAlmacenNombre = resolveWarehouseName(targetAlmacenUuid, currentUser?.almacen_nombre || activeWhObj?.nombre || '');

      const res = await api.compras.create({
        proveedor: cleanProv,
        proveedor_uuid: matchProv?.uuid || null,
        total: numTotal,
        inicial: numTotal,
        fecha: todayDate,
        almacen_uuid: targetAlmacenUuid,
        almacen_nombre: targetAlmacenNombre,
        detalles: finalItems
      });

      // Si se agregaron productos al carrito de compra, acreditar stock en el almacén destino y actualizar costo / PVP
      const nextLocalStockMap = JSON.parse(JSON.stringify(effectiveStockMap || {}));
      for (const item of finalItems) {
        if (item.cantidad > 0 && (item.producto_id || item.producto_uuid)) {
          const qtyToAdd = Number(item.cantidad);
          const newStock = (Number(item.stock_actual) || 0) + qtyToAdd;

          if (targetAlmacenUuid) {
            try {
              await api.almacenes.createAjuste({
                almacen_uuid: targetAlmacenUuid,
                producto_uuid: item.producto_uuid || `PROD-${item.producto_id}`,
                producto_nombre: item.producto,
                tipo: 'ajuste_positivo',
                cantidad: qtyToAdd,
                motivo: `Ingreso por compra a proveedor: ${cleanProv}`,
                costo_unitario: Number(item.precio) || 0,
              });
            } catch (eAdj) {
              console.warn('Aviso acreditando stock en almacén destino:', eAdj);
            }

            const pKey = getProductKey({ uuid: item.producto_uuid, id: item.producto_id, nombre: item.producto });
            if (pKey) {
              if (!nextLocalStockMap[pKey]) nextLocalStockMap[pKey] = {};
              const currWhQty = Number(nextLocalStockMap[pKey][targetAlmacenUuid] || 0);
              nextLocalStockMap[pKey][targetAlmacenUuid] = Number((currWhQty + qtyToAdd).toFixed(4));
            }
          }

          try {
            await api.productos.update(item.producto_id || item.producto_uuid, {
              nombre: item.producto,
              cantidad: newStock,
              ...(item.precio > 0 ? { costo: item.precio } : {}),
              ...(item.pvp !== undefined && item.pvp !== item.original_pvp ? { precio: item.pvp } : {}),
            });
          } catch (eUp) {
            console.warn('Error sumando stock por compra:', eUp);
          }
        }
      }

      if (finalItems.length > 0 && targetAlmacenUuid) {
        saveStockMapLocal(nextLocalStockMap, userKey);
        setWarehouseStockMap(nextLocalStockMap);
      }

      const normalizedFinalItems = normalizeCompraDetalles(finalItems);
      const createdId =
        res?.id || res?.data?.id || res?.compra?.id || res?.data?.compra?.id || Date.now();
      const createdUuid =
        res?.uuid || res?.data?.uuid || res?.compra?.uuid || res?.data?.compra?.uuid || `com-${Date.now()}`;
      const newPurchaseObj = {
        id: createdId,
        uuid: createdUuid,
        proveedor: cleanProv,
        total: numTotal,
        inicial: numTotal,
        fecha: todayDate,
        almacen_uuid: targetAlmacenUuid,
        almacen_nombre: targetAlmacenNombre,
        detalles: normalizedFinalItems,
        total_cantidad: normalizedFinalItems.reduce((acc, d) => acc + (Number(d.cantidad) || 0), 0),
        productos_resumen: normalizedFinalItems.map((d) => `${d.cantidad}x ${d.producto}`).join(', '),
      };

      const compraFp = buildRecordFingerprint('compras', {
        tercero: cleanProv,
        total: numTotal,
        fecha: res?.fecha || res?.data?.fecha || todayDate,
      });

      if (normalizedFinalItems.length > 0) {
        saveLocalDetalles([newPurchaseObj.uuid, newPurchaseObj.id, compraFp], normalizedFinalItems);
      }
      if (targetAlmacenUuid || targetAlmacenNombre) {
        saveLocalAlmacen([newPurchaseObj.uuid, newPurchaseObj.id, compraFp], {
          almacen_uuid: targetAlmacenUuid,
          almacen_nombre: targetAlmacenNombre,
        });
      }

      // Actualizar inmediatamente en estado y caché
      setPurchases(prev => {
        const updated = [newPurchaseObj, ...prev];
        try {
          localStorage.setItem(COMPRAS_CACHE_KEY, JSON.stringify(updated));
        } catch (e) {}
        return updated;
      });

      setShowModal(false);
      setSupplier('');
      setAmount('');
      setProdSearch('');
      setSelectedProdId('');
      setProdQty('1');
      setProdCost('');
      setProdPvp('');
      setPurchaseItems([]);
      showNotification(
        finalItems.length > 0
          ? `Compra de ${finalItems.length} producto(s) por $${numTotal.toFixed(2)} USD registrada y stock acreditado${targetAlmacenNombre ? ` en ${targetAlmacenNombre}` : ''}.`
          : `Factura de $${numTotal.toFixed(2)} USD registrada exitosamente.`
      );
      await fetchPurchases();
      api.almacenes.getStockMap().then((sMap) => {
        if (sMap) setWarehouseStockMap(sMap);
      }).catch(() => {});
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('optimus:inventory_updated'));
        window.dispatchEvent(new CustomEvent('optimus:data_updated'));
      }
    } catch (err) {
      setModalError(err.message || 'No se pudo registrar la compra. Intenta nuevamente.');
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
    const { uuid } = deleteTarget;
    setDeleting(true);
    try {
      await api.compras.delete(uuid);
      setPurchases(prev => {
        const updated = prev.filter(p => (p.uuid || p.id) !== uuid);
        try {
          localStorage.setItem(COMPRAS_CACHE_KEY, JSON.stringify(updated));
        } catch (e) {}
        return updated;
      });
      setDeleteTarget(null);
      showNotification('Factura de compra eliminada.');
    } catch (err) {
      setDeleteTarget(null);
      showNotification(err.message || 'Error al eliminar factura.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  // Expandir cada factura de compra en una fila independiente por producto
  const purchaseRows = useMemo(() => {
    const rows = [];
    for (const p of purchases) {
      if (lockedWarehouseUuid) {
        const principalWh = warehousesList.find((w) => w.es_principal) || warehousesList[0];
        const purchaseWh = p.almacen_uuid || (principalWh ? principalWh.uuid : '');
        if (purchaseWh !== lockedWarehouseUuid) continue;
      }

      const invoiceTotal = Number(p.total ?? p.Total ?? p.monto ?? p.Monto ?? 0) || 0;
      const itemUuid = p.id || p.uuid;
      const rawDetalles =
        Array.isArray(p.detalles) && p.detalles.length > 0
          ? p.detalles
          : parseResumenToLineItems(p.productos_resumen || p.concepto);

      if (rawDetalles.length > 0) {
        const isMultiItem = rawDetalles.length > 1;
        rawDetalles.forEach((d, idx) => {
          const qty = Number(d.cantidad) || 0;
          const unitCost = Number(d.precio) || 0;
          const rawSub = !d.fromResumen
            ? (Number(d.total) > 0 ? Number(d.total) : (qty > 0 && unitCost > 0 ? qty * unitCost : 0))
            : 0;
          const subtotalUsd = rawSub > 0 ? rawSub : (!isMultiItem ? invoiceTotal : null);

          rows.push({
            rowKey: `${itemUuid}-item-${idx}`,
            parent: p,
            producto: d.producto || 'Producto',
            cantidad: qty,
            precio: unitCost,
            fromResumen: Boolean(d.fromResumen),
            isMultiItem,
            subtotalUsd,
            invoiceTotal,
          });
        });
      } else {
        rows.push({
          rowKey: `${itemUuid}-single`,
          parent: p,
          producto: p.productos_resumen || '',
          cantidad: Number(p.total_cantidad) || 0,
          precio: 0,
          fromResumen: false,
          isMultiItem: false,
          subtotalUsd: invoiceTotal,
          invoiceTotal,
        });
      }
    }
    return rows;
  }, [purchases, lockedWarehouseUuid, warehousesList]);

  const filtered = purchaseRows.filter((row) => {
    if (!search) return true;
    const p = row.parent;
    const prov = p.proveedor || '';
    const id = String(p.id || p.uuid || '');
    const fecha = String(p.fecha || '');
    const whName = resolveWarehouseName(p.almacen_uuid, p.almacen_nombre);
    const term = search.toLowerCase();
    return (
      prov.toLowerCase().includes(term) ||
      id.toLowerCase().includes(term) ||
      String(row.producto || '').toLowerCase().includes(term) ||
      fecha.toLowerCase().includes(term) ||
      whName.toLowerCase().includes(term)
    );
  });

  const totalSpent = purchases.reduce((sum, p) => {
    const t = Number(p.total ?? p.Total ?? p.monto ?? p.Monto ?? 0);
    return sum + (isNaN(t) ? 0 : t);
  }, 0);

  return (
    <div className="space-y-6">
      
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white/95 backdrop-blur-xs p-5 sm:p-6 rounded-3xl border border-slate-200/80 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-extrabold text-slate-900">Compras a Proveedores & Reposición</h2>
            <span className="w-2 h-2 rounded-full bg-blue-500 animate-pulse" />
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Registro de facturas de mercancía y reposición de inventario (BCV: <strong>Bs. {bcvRate.toFixed(2)}</strong>)
          </p>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          <button
            onClick={fetchPurchases}
            disabled={loading}
            className="p-2.5 text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-2xl transition-all"
            title="Actualizar compras"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <button
            onClick={handleOpenModal}
            className="px-4 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-2xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all shadow-md shadow-blue-500/20 hover:shadow-lg hover:shadow-blue-500/30 shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Registrar Factura</span>
          </button>
        </div>
      </div>

      {/* Tarjetas de Resumen */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-gradient-to-br from-blue-500/10 via-white to-white p-5 rounded-3xl border border-blue-200/90 shadow-2xs">
          <div className="text-xs font-bold uppercase tracking-wider text-slate-500">Total en Compras Registradas</div>
          <div className="text-3xl font-mono font-extrabold text-slate-900 mt-1.5">${totalSpent.toFixed(2)} USD</div>
          <div className="text-xs font-mono text-emerald-800 font-bold mt-1">
            Bs. {(totalSpent * bcvRate).toLocaleString('es-VE', { maximumFractionDigits: 2 })} VES (Tasa BCV)
          </div>
        </div>

        <div className="bg-white/95 backdrop-blur-xs p-5 rounded-3xl border border-slate-200/80 shadow-2xs flex items-center justify-between">
          <div>
            <div className="text-xs font-bold uppercase tracking-wider text-slate-500">Facturas Registradas</div>
            <div className="text-3xl font-mono font-extrabold text-slate-900 mt-1.5">{purchases.length} compras</div>
            <div className="text-xs text-slate-500 font-medium mt-1">Historial de facturas</div>
          </div>
          <div className="w-12 h-12 rounded-2xl bg-blue-50 text-blue-600 flex items-center justify-center">
            <ShoppingBag className="w-6 h-6" />
          </div>
        </div>
      </div>

      {/* Buscador */}
      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar factura por proveedor, producto o número de documento..."
          className="w-full bg-white border border-slate-300/80 rounded-2xl pl-10 pr-4 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 shadow-2xs"
        />
      </div>

      {/* Tabla */}
      <div className="bg-white/95 backdrop-blur-xs rounded-3xl border border-slate-200/80 overflow-hidden shadow-xs">
        {loading ? (
          <div className="p-12 text-center flex flex-col items-center justify-center gap-3 text-slate-400 text-xs">
            <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
            <span>Cargando compras...</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center text-slate-500 text-xs flex flex-col items-center justify-center gap-2">
            <ShoppingBag className="w-8 h-8 text-slate-300" />
            <p className="font-bold text-slate-700 text-sm">No hay compras registradas</p>
            <p className="text-slate-400">Registra las facturas de tus proveedores para llevar el control contable.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200/80 text-slate-500 text-[11px] font-bold uppercase tracking-wider">
                <tr>
                  <th className="py-3.5 px-5">Ref / ID</th>
                  <th className="py-3.5 px-4">Fecha</th>
                  <th className="py-3.5 px-4">Proveedor</th>
                  <th className="py-3.5 px-4">Producto Comprado</th>
                  <th className="py-3.5 px-4">Monto USD</th>
                  <th className="py-3.5 px-4">Monto en Bs (BCV)</th>
                  <th className="py-3.5 px-5 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((row) => {
                  const item = row.parent;
                  const displayUsd = row.subtotalUsd;
                  const totalBs = displayUsd !== null
                    ? (displayUsd * bcvRate).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                    : null;
                  const itemUuid = item.id || item.uuid;
                  const provName = item.proveedor || 'Proveedor Directo';
                  const whName = resolveWarehouseName(item.almacen_uuid, item.almacen_nombre);

                  return (
                    <tr
                      key={row.rowKey}
                      onClick={() => handleViewPurchase(item)}
                      className="hover:bg-blue-50/40 transition-colors cursor-pointer group"
                      title="Toca para ver el detalle completo de esta compra"
                    >
                      <td className="py-3.5 px-5 font-mono font-bold text-blue-600 whitespace-nowrap">
                        #{item.id ? String(item.id).padStart(4, '0') : (item.uuid ? String(item.uuid).substring(0, 8) : 'COMPRA')}
                      </td>
                      <td className="py-3.5 px-4 text-slate-500 font-mono text-[11px] whitespace-nowrap">{item.fecha || 'Reciente'}</td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        <span className="font-bold text-slate-900 block">{provName}</span>
                        {whName && (
                          <span className="inline-flex items-center gap-1 mt-0.5 px-1.5 py-0.5 rounded-md bg-blue-50 text-blue-700 border border-blue-200/70 text-[10px] font-semibold">
                            <Warehouse className="w-2.5 h-2.5" />
                            <span>{whName}</span>
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 min-w-[200px]">
                        {row.producto ? (
                          <div className="flex flex-col gap-0.5">
                            <div className="flex items-center gap-1.5">
                              {row.cantidad > 0 && (
                                <span className="px-1.5 py-0.5 rounded-md font-mono text-[10px] font-extrabold bg-emerald-100 text-emerald-900 shrink-0">
                                  {row.cantidad}x
                                </span>
                              )}
                              <span className="font-semibold text-slate-900 text-xs truncate max-w-[240px]" title={row.producto}>
                                {row.producto}
                              </span>
                            </div>
                            <span className="inline-flex items-center gap-1 text-[10px] font-mono font-bold text-slate-500">
                              <span className="w-1.5 h-1.5 rounded-full bg-blue-500" />
                              {!row.fromResumen && row.precio > 0
                                ? `$${row.precio.toFixed(2)} c/u`
                                : `${row.cantidad} ${row.cantidad === 1 ? 'unidad' : 'unidades'}`}
                            </span>
                          </div>
                        ) : (
                          <span className="text-[11px] text-slate-400 italic">Toca para ver detalle</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 font-mono font-extrabold text-slate-950 text-sm whitespace-nowrap">
                        {displayUsd !== null ? (
                          `$${displayUsd.toFixed(2)}`
                        ) : (
                          <span className="text-xs text-slate-500 font-semibold">Fact. ${row.invoiceTotal.toFixed(2)}</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 font-mono font-bold text-emerald-800 whitespace-nowrap">
                        {totalBs !== null ? `Bs. ${totalBs}` : '—'}
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5 justify-end">
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleViewPurchase(item);
                            }}
                            className="px-2.5 py-1 text-slate-600 hover:text-blue-700 bg-slate-100 hover:bg-blue-50 border border-slate-200 rounded-xl transition-all font-semibold inline-flex items-center gap-1 cursor-pointer"
                            title="Ver factura completa"
                          >
                            <Eye className="w-3.5 h-3.5 text-blue-600" />
                            <span>Ver Detalle</span>
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDelete(itemUuid, provName);
                            }}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                            title="Eliminar factura de compra"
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

      {/* Modal Ver Detalle Completo de Compra */}
      {viewingPurchase && (() => {
        const totalUsd = Number(viewingPurchase.total ?? viewingPurchase.Total ?? viewingPurchase.monto ?? 0) || 0;
        const inicialUsd = Number(viewingPurchase.inicial ?? viewingPurchase.Inicial ?? totalUsd) || 0;
        const pendienteUsd = Math.max(0, totalUsd - inicialUsd);
        const isCredito = pendienteUsd > 0.009;
        const detalles = Array.isArray(viewingPurchase.detalles) ? viewingPurchase.detalles : [];
        const totalUnidades = detalles.reduce((acc, d) => acc + (Number(d.cantidad) || 0), 0);

        return (
          <div
            onClick={() => setViewingPurchase(null)}
            className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/50 backdrop-blur-xs animate-in fade-in duration-150"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 max-w-lg w-full relative shadow-2xl text-xs space-y-4 max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-blue-500/20">
                    <ShoppingBag className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">
                      Factura de Compra #{viewingPurchase.id ? String(viewingPurchase.id).padStart(4, '0') : (viewingPurchase.uuid ? String(viewingPurchase.uuid).substring(0, 8) : '')}
                    </h3>
                    <p className="text-[11px] text-slate-500">{viewingPurchase.fecha || 'Compra Registrada'}</p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setViewingPurchase(null)}
                  className="p-1.5 rounded-xl text-slate-400 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Resumen Proveedor y Estado */}
              <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200 space-y-1.5">
                <div className="flex items-center justify-between text-xs gap-2">
                  <span className="text-slate-500 font-semibold">Proveedor:</span>
                  <span className="font-extrabold text-slate-900 text-right">{viewingPurchase.proveedor || 'Proveedor Directo'}</span>
                </div>
                <div className="flex items-center justify-between text-xs gap-2">
                  <span className="text-slate-500 font-semibold">Fecha:</span>
                  <span className="font-mono text-slate-700">{viewingPurchase.fecha || 'Reciente'}</span>
                </div>
                {resolveWarehouseName(viewingPurchase.almacen_uuid, viewingPurchase.almacen_nombre) && (
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="text-slate-500 font-semibold">Almacén Destino:</span>
                    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-50 text-blue-800 border border-blue-200">
                      <Warehouse className="w-3 h-3" />
                      <span>{resolveWarehouseName(viewingPurchase.almacen_uuid, viewingPurchase.almacen_nombre)}</span>
                    </span>
                  </div>
                )}
                <div className="flex items-center justify-between text-xs gap-2">
                  <span className="text-slate-500 font-semibold">Condición:</span>
                  <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${isCredito ? 'bg-amber-50 text-amber-800 border-amber-200' : 'bg-emerald-50 text-emerald-800 border-emerald-200'}`}>
                    {isCredito ? 'Compra a Crédito' : 'Pagada al Contado'}
                  </span>
                </div>
                {detalles.length > 0 && (
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="text-slate-500 font-semibold">Artículos / Unidades:</span>
                    <span className="font-mono font-bold text-blue-700">
                      {detalles.length} {detalles.length === 1 ? 'producto' : 'productos'} ({totalUnidades} {totalUnidades === 1 ? 'unidad' : 'unidades'})
                    </span>
                  </div>
                )}
              </div>

              {/* Desglose de Productos Comprados */}
              <div className="space-y-2">
                <h4 className="font-bold text-slate-800 text-xs flex items-center gap-1.5">
                  <Package className="w-3.5 h-3.5 text-blue-600" />
                  <span>Productos Comprados en esta Factura:</span>
                </h4>

                <div className="border border-slate-200 rounded-2xl divide-y divide-slate-100 bg-white overflow-hidden">
                  {loadingDetail ? (
                    <div className="p-6 text-center flex flex-col items-center justify-center gap-2 text-slate-400">
                      <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
                      <span className="text-[11px]">Cargando productos de la compra...</span>
                    </div>
                  ) : detalles.length > 0 ? (
                    detalles.map((d, idx) => {
                      const lineTotalUsd = Number(d.total) || ((Number(d.cantidad) || 1) * (Number(d.precio) || 0));
                      const lineTotalBs = (lineTotalUsd * bcvRate).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                      return (
                        <div key={d.id || idx} className="p-3 flex items-center justify-between gap-3 text-xs hover:bg-slate-50/70">
                          <div className="min-w-0 flex-1">
                            <span className="font-bold text-slate-900 block truncate">{d.producto}</span>
                            <div className="flex flex-wrap items-center gap-2 mt-0.5">
                              <span className="text-[10px] text-slate-500 font-mono">
                                {d.cantidad} {d.cantidad === 1 ? 'ud' : 'uds'} × ${Number(d.precio || 0).toFixed(2)} costo
                              </span>
                              {d.pvp !== null && d.pvp > 0 && (
                                <span className="text-[10px] font-mono font-bold text-emerald-700 bg-emerald-50 border border-emerald-200 px-1.5 py-0.2 rounded-md">
                                  PVP: ${Number(d.pvp).toFixed(2)}
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <span className="font-mono font-extrabold text-slate-900 text-sm block">
                              ${lineTotalUsd.toFixed(2)}
                            </span>
                            <span className="font-mono text-[10px] text-emerald-700 block">
                              Bs. {lineTotalBs}
                            </span>
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    <div className="p-5 text-center text-slate-500 space-y-1">
                      <Package className="w-6 h-6 text-slate-300 mx-auto" />
                      <p className="font-semibold text-xs text-slate-700">
                        {viewingPurchase.productos_resumen || 'Factura registrada sin productos detallados'}
                      </p>
                      <p className="text-[10px] text-slate-400">
                        Esta compra fue guardada únicamente con el monto total de la factura.
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Totales */}
              <div className="p-4 bg-blue-50 rounded-2xl border border-blue-200 space-y-1.5 font-mono">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-slate-900 font-sans">Total Factura (USD):</span>
                  <strong className="text-base text-slate-950 font-extrabold">
                    ${totalUsd.toFixed(2)}
                  </strong>
                </div>
                <div className="flex items-center justify-between text-xs pt-1 border-t border-blue-200/70">
                  <span className="text-emerald-900 font-semibold font-sans">Total en Bolívares (BCV):</span>
                  <strong className="text-emerald-900 font-bold">
                    Bs. {(totalUsd * bcvRate).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </strong>
                </div>
                {isCredito && (
                  <div className="flex items-center justify-between text-[11px] pt-1 border-t border-blue-200/70">
                    <span className="text-slate-600 font-sans">Pagado: <strong>${inicialUsd.toFixed(2)}</strong></span>
                    <span className="text-amber-800 font-sans font-bold">Pendiente: ${pendienteUsd.toFixed(2)}</span>
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setViewingPurchase(null)}
                className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-bold transition-colors cursor-pointer"
              >
                Cerrar Detalle
              </button>
            </div>
          </div>
        );
      })()}

      {/* Modal Registrar Compra con Carrito Multi-Producto */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 max-w-2xl w-full relative shadow-2xl text-xs space-y-4 max-h-[92vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-blue-500/20">
                  <ShoppingCart className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">Registrar Factura de Compra</h3>
                  <p className="text-[11px] text-slate-500">Agrega varios productos al carrito para sumar stock y actualizar costos</p>
                </div>
              </div>

              <button 
                onClick={() => setShowModal(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Error banner en el modal */}
            {modalError && (
              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl flex items-start gap-2.5 animate-in fade-in duration-200">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="font-bold text-[11px] text-rose-900">No se pudo guardar la compra</p>
                  <p className="text-[11px] leading-tight text-rose-700">{modalError}</p>
                </div>
              </div>
            )}

            <form onSubmit={handleAddPurchase} className="space-y-4">
              <div>
                <label className="block text-slate-700 font-bold mb-1">
                  Proveedor / Distribuidor: <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  list="suppliers-datalist"
                  placeholder="Ej. Distribuidora Santa Elena C.A."
                  value={supplier}
                  onChange={(e) => setSupplier(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                />
                <datalist id="suppliers-datalist">
                  {suppliersList.map(s => (
                    <option key={s.uuid || s.id} value={s.nombre || s.name} />
                  ))}
                </datalist>
                <span className="text-[10px] text-slate-400 mt-1 block">Selecciona uno registrado o escribe uno nuevo</span>
              </div>

              {/* Selector de Almacén / Sucursal Destino */}
              {warehousesList.length > 0 && (
                <div className="p-3 bg-blue-50/50 rounded-2xl border border-blue-200/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                    <Warehouse className="w-4 h-4 text-blue-600 shrink-0" />
                    <span>Almacén / Sucursal de Destino:</span>
                  </div>
                  {lockedWarehouseUuid ? (
                    <span className="px-3 py-1 rounded-xl bg-blue-100 text-blue-900 text-xs font-extrabold">
                      {resolveWarehouseName(lockedWarehouseUuid, currentUser?.almacen_nombre || 'Local Asignado')} (Asignado)
                    </span>
                  ) : (
                    <select
                      value={selectedWarehouseUuid}
                      onChange={(e) => setSelectedWarehouseUuid(e.target.value)}
                      className="bg-white border border-slate-300 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-800 cursor-pointer"
                    >
                      {warehousesList.map((w) => (
                        <option key={w.uuid} value={w.uuid}>
                          {w.nombre} {w.es_principal ? '(Principal)' : ''}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )}

              {/* Selector + Carrito de Productos */}
              <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-slate-800 font-extrabold text-[11px] flex items-center gap-1.5">
                    <Package className="w-4 h-4 text-blue-600" />
                    <span>Carrito de Productos Recibidos (Suma al Stock):</span>
                  </label>
                  {purchaseItems.length > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-blue-100 text-blue-800 font-bold text-[10px]">
                      {purchaseItems.length} artículo(s) • {purchaseItems.reduce((a, i) => a + (Number(i.cantidad) || 0), 0)} uds
                    </span>
                  )}
                </div>

                {/* Buscador rápido + selector */}
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={prodSearch}
                      onChange={(e) => setProdSearch(e.target.value)}
                      placeholder="Filtrar producto por nombre o SKU..."
                      className="w-full bg-white border border-slate-300 rounded-xl pl-8 pr-3 py-1.5 text-xs text-slate-900"
                    />
                  </div>
                  <select
                    value={selectedProdId}
                    onChange={(e) => {
                      const val = e.target.value;
                      setSelectedProdId(val);
                      const p = productsList.find(x => String(x.id || x.uuid) === String(val));
                      if (p) {
                        setProdCost(p.costo ? String(p.costo) : '');
                        setProdPvp(p.precio ? String(p.precio) : '');
                        if (!prodQty || parseFloat(prodQty) <= 0) setProdQty('1');
                      }
                    }}
                    className="w-full bg-white border border-slate-300 rounded-xl px-2.5 py-1.5 text-xs text-slate-900 font-semibold cursor-pointer"
                  >
                    <option value="">-- Seleccionar producto ({filteredModalProducts.length}) --</option>
                    {filteredModalProducts.map(p => {
                      const whStock = selectedWarehouseUuid && warehousesList.length > 0
                        ? getProductStockInWarehouse(effectiveStockMap, p, selectedWarehouseUuid)
                        : null;
                      return (
                        <option key={p.id || p.uuid} value={p.id || p.uuid}>
                          {p.nombre} ({whStock !== null ? `Almacén: ${whStock} • Total: ${p.cantidad ?? 0}` : `Stock: ${p.cantidad ?? 0}`} • Costo: ${Number(p.costo || 0).toFixed(2)})
                        </option>
                      );
                    })}
                  </select>
                </div>

                {/* Controles para agregar producto seleccionado */}
                {selectedProdId && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 pt-1">
                    <div>
                      <span className="text-[10px] text-slate-500 font-bold block mb-0.5">Cantidad (+):</span>
                      <input
                        type="number"
                        min="1"
                        step="any"
                        value={prodQty}
                        onChange={(e) => setProdQty(e.target.value)}
                        className="w-full bg-white border border-slate-300 rounded-xl px-2.5 py-1.5 font-mono font-bold text-xs"
                      />
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500 font-bold block mb-0.5">Costo Unit. ($):</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="0.00"
                        value={prodCost}
                        onChange={(e) => setProdCost(e.target.value)}
                        className="w-full bg-white border border-slate-300 rounded-xl px-2.5 py-1.5 font-mono font-bold text-xs"
                      />
                    </div>
                    <div>
                      <span className="text-[10px] text-slate-500 font-bold block mb-0.5">PVP Venta ($):</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        placeholder="Opcional"
                        value={prodPvp}
                        onChange={(e) => setProdPvp(e.target.value)}
                        className="w-full bg-white border border-slate-300 rounded-xl px-2.5 py-1.5 font-mono font-bold text-xs"
                      />
                    </div>
                    <div className="flex items-end">
                      <button
                        type="button"
                        onClick={handleAddPurchaseItem}
                        className="w-full py-1.5 px-3 bg-blue-600 hover:bg-blue-700 text-white rounded-xl font-bold text-xs flex items-center justify-center gap-1 cursor-pointer transition-colors"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Agregar</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Lista / Tabla del Carrito */}
                {purchaseItems.length > 0 ? (
                  <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                    <div className="overflow-x-auto max-h-56">
                      <table className="w-full text-left text-[11px]">
                        <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase text-[10px] sticky top-0">
                          <tr>
                            <th className="py-2 px-3">Producto</th>
                            <th className="py-2 px-2 text-center">Cant.</th>
                            <th className="py-2 px-2">Costo ($)</th>
                            <th className="py-2 px-2">PVP ($)</th>
                            <th className="py-2 px-2 text-right">Subtotal</th>
                            <th className="py-2 px-2 text-right"></th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {purchaseItems.map(item => (
                            <tr key={item.id} className="hover:bg-slate-50/70">
                              <td className="py-2 px-3">
                                <span className="font-bold text-slate-900 block truncate max-w-[160px]">
                                  {item.producto}
                                </span>
                                <span className="text-[10px] text-emerald-700 font-mono">
                                  {selectedWarehouseUuid && warehousesList.length > 0 ? (() => {
                                    const whCurr = getProductStockInWarehouse(
                                      effectiveStockMap,
                                      { uuid: item.producto_uuid, id: item.producto_id, nombre: item.producto },
                                      selectedWarehouseUuid
                                    );
                                    return `Almacén: ${whCurr} → ${whCurr + Number(item.cantidad || 0)}`;
                                  })() : (
                                    `Stock: ${item.stock_actual} → ${item.stock_actual + Number(item.cantidad || 0)}`
                                  )}
                                </span>
                              </td>
                              <td className="py-2 px-2">
                                <div className="flex items-center justify-center gap-1">
                                  <button
                                    type="button"
                                    onClick={() => handleUpdatePurchaseItem(item.id, 'cantidad', Math.max(1, Number(item.cantidad) - 1))}
                                    className="p-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                                  >
                                    <Minus className="w-3 h-3" />
                                  </button>
                                  <input
                                    type="number"
                                    min="1"
                                    step="any"
                                    value={item.cantidad}
                                    onChange={(e) => handleUpdatePurchaseItem(item.id, 'cantidad', e.target.value)}
                                    className="w-12 text-center bg-white border border-slate-300 rounded-lg py-0.5 font-mono font-bold text-[11px]"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleUpdatePurchaseItem(item.id, 'cantidad', Number(item.cantidad) + 1)}
                                    className="p-1 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 cursor-pointer"
                                  >
                                    <Plus className="w-3 h-3" />
                                  </button>
                                </div>
                              </td>
                              <td className="py-2 px-2">
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  value={item.precio}
                                  onChange={(e) => handleUpdatePurchaseItem(item.id, 'precio', e.target.value)}
                                  className="w-16 bg-white border border-slate-300 rounded-lg px-1.5 py-0.5 font-mono font-bold text-[11px]"
                                />
                              </td>
                              <td className="py-2 px-2">
                                <input
                                  type="number"
                                  step="0.01"
                                  min="0"
                                  value={item.pvp ?? 0}
                                  onChange={(e) => handleUpdatePurchaseItem(item.id, 'pvp', e.target.value)}
                                  className="w-16 bg-white border border-slate-300 rounded-lg px-1.5 py-0.5 font-mono font-bold text-[11px] text-emerald-800"
                                />
                              </td>
                              <td className="py-2 px-2 text-right font-mono font-extrabold text-blue-700">
                                ${(Number(item.total) || 0).toFixed(2)}
                              </td>
                              <td className="py-2 px-2 text-right">
                                <button
                                  type="button"
                                  onClick={() => handleRemovePurchaseItem(item.id)}
                                  className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                                  title="Quitar del carrito"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                ) : (
                  <p className="text-[11px] text-slate-400 text-center py-2">
                    Selecciona productos arriba y pulsa <strong>+ Agregar</strong> para armar tu factura de compra, o ingresa solo el monto total abajo.
                  </p>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Monto Total Factura ($ USD):</label>
                  <input
                    type="number"
                    step="0.01"
                    required
                    placeholder="150.00"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2.5 text-slate-900 font-mono font-bold text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>

                {amount && !isNaN(parseFloat(amount)) ? (
                  <div className="p-3 bg-emerald-50 rounded-2xl border border-emerald-200 text-[11px] text-emerald-950 font-mono">
                    Equivalente BCV:{' '}
                    <strong className="font-extrabold text-emerald-900 block text-xs mt-0.5">
                      Bs. {(parseFloat(amount) * bcvRate).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </strong>
                  </div>
                ) : (
                  <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200 text-[11px] text-slate-500">
                    El total se calcula automáticamente al agregar productos al carrito.
                  </div>
                )}
              </div>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 border border-slate-300 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-5 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 disabled:opacity-50 text-white rounded-xl font-bold transition-all shadow-md shadow-blue-500/20 flex items-center gap-1.5 cursor-pointer"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>
                    {saving
                      ? 'Guardando...'
                      : purchaseItems.length > 0
                        ? `Guardar Compra (${purchaseItems.length})`
                        : 'Guardar Factura'}
                  </span>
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
        title="Eliminar compra"
        message={deleteTarget ? `¿Estás seguro de eliminar esta factura de compra de "${deleteTarget.provName}"?` : ''}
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
