import React, { useState, useEffect, useMemo } from 'react';
import { 
  ShoppingCart, 
  Plus, 
  Search, 
  Calculator,
  Receipt, 
  X, 
  Loader2, 
  RefreshCw, 
  AlertCircle, 
  CheckCircle2,
  Trash2,
  Package,
  Tag,
  Boxes,
  User,
  Eye,
  Calendar,
  Layers,
  ArrowRight,
  QrCode,
  Camera,
  Warehouse
} from 'lucide-react';
import api from '../../services/api';
import BarcodeScannerModal from '../common/BarcodeScannerModal';
import { extractProductCode } from './ProductQrModal';
import {
  PAYMENT_METHODS,
  DEFAULT_PAYMENT_METHOD,
  saveVentaPaymentMethod,
  getPaymentMethodMap,
  resolveVentaPaymentMethod,
  getPaymentMethodMeta,
} from '../../utils/paymentMethods';
import {
  getAppSettings,
  calculateSaleTaxes,
  isProductIvaExempt,
  SETTINGS_UPDATED_EVENT,
} from '../../utils/appSettings';
import {
  getProductStockInWarehouse,
  getStockMapLocal,
  reconcileStockMap,
} from '../../utils/warehouses';
import {
  normalizeLineItems as normalizeVentaDetalles,
  parseResumenToLineItems as parseResumenToItems,
  buildRecordFingerprint,
  saveDetailsToCache,
  lookupDetailsFromCache,
  matchSyncDetallesToRecords,
} from '../../utils/detailsCache';

export default function VentasModule({ bcvRate = 884.75, onOpenCalculator }) {
  const currentUser = api.auth.getUser();
  const userKey = currentUser?.id || currentUser?.email || 'default';

  const saveLocalVentaDetalles = (keys, detalles) => {
    saveDetailsToCache('ventas', keys, detalles, userKey);
  };

  const [salesList, setSalesList] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  
  // Modales
  const [showNewSaleModal, setShowNewSaleModal] = useState(false);
  const [showQrScanner, setShowQrScanner] = useState(false);
  const [quickScanCode, setQuickScanCode] = useState('');
  const [viewingSale, setViewingSale] = useState(null);
  const [loadingSaleDetail, setLoadingSaleDetail] = useState(false);
  const [modalError, setModalError] = useState('');
  const [toast, setToast] = useState(null); // { type: 'success' | 'error', message: '' }

  // Datos para la venta
  const [newClient, setNewClient] = useState('Consumidor Final');
  const [isCreditSale, setIsCreditSale] = useState(false);
  const [initialPaidAmount, setInitialPaidAmount] = useState('');
  const [paymentMethod, setPaymentMethod] = useState(DEFAULT_PAYMENT_METHOD);
  const [availableClients, setAvailableClients] = useState([]);
  const [availableProducts, setAvailableProducts] = useState([]);

  // Producto actualmente seleccionado para agregar
  const [selectedProductUuid, setSelectedProductUuid] = useState('');
  const [selectedProductCustom, setSelectedProductCustom] = useState('');
  const [itemQuantity, setItemQuantity] = useState('1');
  const [itemPrice, setItemPrice] = useState('');

  // Lista de items agregados al ticket de venta
  const [saleItems, setSaleItems] = useState([]);

  // Configuración de impuestos (IVA e IGTF)
  const [appSettings, setAppSettings] = useState(() => getAppSettings(userKey));

  // Almacenes / Sucursales para facturación POS (bloqueado si es cajero asignado)
  const lockedWarehouseUuid = currentUser?.es_subusuario ? (currentUser?.almacen_uuid || '') : '';
  const [warehousesList, setWarehousesList] = useState([]);
  const [warehouseStockMap, setWarehouseStockMap] = useState(null);
  const [selectedWarehouseUuid, setSelectedWarehouseUuid] = useState(lockedWarehouseUuid);

  useEffect(() => {
    setAppSettings(getAppSettings(userKey));
    const handleSettingsUpdated = () => setAppSettings(getAppSettings(userKey));
    window.addEventListener(SETTINGS_UPDATED_EVENT, handleSettingsUpdated);
    return () => window.removeEventListener(SETTINGS_UPDATED_EVENT, handleSettingsUpdated);
  }, [userKey]);

  useEffect(() => {
    Promise.all([api.almacenes.getAll(), api.almacenes.getStockMap()])
      .then(([whs, sMap]) => {
        const safeWhs = Array.isArray(whs) ? whs : [];
        setWarehousesList(safeWhs);
        if (sMap) setWarehouseStockMap(sMap);
        if (lockedWarehouseUuid) {
          setSelectedWarehouseUuid(lockedWarehouseUuid);
        } else if (safeWhs.length > 0 && !selectedWarehouseUuid) {
          const principal = safeWhs.find((w) => w.es_principal) || safeWhs[0];
          setSelectedWarehouseUuid(principal.uuid);
        }
      })
      .catch(() => {});
  }, [lockedWarehouseUuid]);

  const showNotification = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  };

  const fetchSales = async () => {
    setLoading(true);
    try {
      const [ventasRes, syncRes] = await Promise.allSettled([
        api.ventas.getAll(1, 200),
        api.sync.pull('2000-01-01'),
      ]);

      const rawSales = ventasRes.status === 'fulfilled' && Array.isArray(ventasRes.value) ? ventasRes.value : [];
      const syncData = syncRes.status === 'fulfilled' && syncRes.value?.data ? syncRes.value.data : {};

      const ventaDetallesMap = matchSyncDetallesToRecords(rawSales, syncData, 'ventas');

      const enrichedSales = rawSales.map((s) => {
        const uuidKey = s.uuid ? String(s.uuid).trim().toLowerCase() : '';
        const idKey = s.id !== undefined && s.id !== null ? String(s.id).trim().toLowerCase() : '';
        const serverRaw =
          (Array.isArray(s.detalles) && s.detalles.length > 0 && s.detalles) ||
          (Array.isArray(s.items) && s.items.length > 0 && s.items) ||
          (Array.isArray(s.venta_detalles) && s.venta_detalles.length > 0 && s.venta_detalles) ||
          (Array.isArray(s.productos) && s.productos.length > 0 && s.productos) ||
          (uuidKey && ventaDetallesMap.get(uuidKey)) ||
          (idKey && ventaDetallesMap.get(idKey)) ||
          [];

        const serverDetalles = normalizeVentaDetalles(serverRaw);
        const cachedDetalles = normalizeVentaDetalles(lookupDetailsFromCache('ventas', s, userKey));
        const detalles = cachedDetalles.length > serverDetalles.length ? cachedDetalles : serverDetalles;

        const parsedResumen = detalles.length === 0 ? parseResumenToItems(s.productos_resumen || s.concepto) : [];
        const totalCantidad =
          detalles.length > 0
            ? detalles.reduce((acc, d) => acc + (Number(d.cantidad) || 0), 0)
            : parsedResumen.length > 0
              ? parsedResumen.reduce((acc, d) => acc + (Number(d.cantidad) || 1), 0)
              : (Number(s.total_cantidad) || 0);
        const productosResumen =
          detalles.length > 0
            ? detalles.map((d) => `${d.cantidad}x ${d.producto}`).join(', ')
            : (s.productos_resumen || '');

        return {
          ...s,
          detalles,
          total_cantidad: totalCantidad,
          productos_resumen: productosResumen,
        };
      });

      setSalesList(enrichedSales);

      // Enriquecer en segundo plano las ventas recientes sin detalles desde GET /ventas/:uuid
      const missingSales = enrichedSales
        .filter((s) => (!Array.isArray(s.detalles) || s.detalles.length === 0) && (s.uuid || s.id))
        .slice(0, 15);
      if (missingSales.length > 0) {
        Promise.allSettled(
          missingSales.map(async (sale) => {
            const detailData = await api.ventas.getById(sale.uuid || sale.id);
            const raw =
              (Array.isArray(detailData?.detalles) && detailData.detalles) ||
              (Array.isArray(detailData?.items) && detailData.items) ||
              (Array.isArray(detailData?.venta_detalles) && detailData.venta_detalles) ||
              (Array.isArray(detailData?.productos) && detailData.productos) ||
              [];
            const norm = normalizeVentaDetalles(raw);
            if (norm.length > 0) {
              saveLocalVentaDetalles(
                [
                  sale.uuid,
                  sale.id,
                  buildRecordFingerprint('ventas', {
                    tercero: sale.cliente,
                    total: sale.total ?? sale.total_usd ?? 0,
                    fecha: sale.fecha,
                  }),
                ],
                norm
              );
              return { key: sale.uuid || sale.id, detalles: norm };
            }
            return null;
          })
        ).then((results) => {
          const updates = new Map();
          for (const r of results) {
            if (r.status === 'fulfilled' && r.value) {
              updates.set(r.value.key, r.value.detalles);
            }
          }
          if (updates.size > 0) {
            setSalesList((prev) =>
              prev.map((item) => {
                const det = updates.get(item.uuid || item.id);
                if (!det) return item;
                return {
                  ...item,
                  detalles: det,
                  total_cantidad: det.reduce((acc, d) => acc + (Number(d.cantidad) || 0), 0),
                  productos_resumen: det.map((d) => `${d.cantidad}x ${d.producto}`).join(', '),
                };
              })
            );
          }
        });
      }
    } catch (err) {
      console.error('Error al cargar ventas:', err);
    } finally {
      setLoading(false);
    }
  };

  const handleViewSale = async (sale) => {
    setViewingSale(sale);
    if (Array.isArray(sale.detalles) && sale.detalles.length > 0) {
      return;
    }

    const targetId = sale.uuid || sale.id;
    if (!targetId) return;

    setLoadingSaleDetail(true);
    try {
      let fetchedDetalles = [];
      try {
        const detailData = await api.ventas.getById(targetId);
        const raw =
          (Array.isArray(detailData?.detalles) && detailData.detalles) ||
          (Array.isArray(detailData?.items) && detailData.items) ||
          (Array.isArray(detailData?.venta_detalles) && detailData.venta_detalles) ||
          (Array.isArray(detailData?.productos) && detailData.productos) ||
          [];
        fetchedDetalles = normalizeVentaDetalles(raw);
      } catch (e) {}

      if (fetchedDetalles.length === 0) {
        try {
          const syncRes = await api.sync.pull('2000-01-01');
          const allDet = syncRes?.data?.venta_detalles || [];
          const uuidKey = sale.uuid ? String(sale.uuid).toLowerCase() : '';
          const idKey = sale.id ? String(sale.id).toLowerCase() : '';
          const matched = allDet.filter((d) => {
            if (Number(d.eliminado ?? d.Eliminado ?? 0) === 1) return false;
            const keys = [d.venta_uuid, d.venta_id, d.id_venta, d.IDVenta, d.VentaUUID]
              .filter(Boolean)
              .map((k) => String(k).toLowerCase());
            return (uuidKey && keys.includes(uuidKey)) || (idKey && keys.includes(idKey));
          });
          fetchedDetalles = normalizeVentaDetalles(matched);
        } catch (e2) {}
      }

      if (fetchedDetalles.length > 0) {
        const totalCantidad = fetchedDetalles.reduce((acc, d) => acc + (Number(d.cantidad) || 0), 0);
        const productosResumen = fetchedDetalles.map((d) => `${d.cantidad}x ${d.producto}`).join(', ');
        saveLocalVentaDetalles([sale.uuid, sale.id], fetchedDetalles);
        const enriched = {
          ...sale,
          detalles: fetchedDetalles,
          total_cantidad: totalCantidad,
          productos_resumen: productosResumen,
        };
        setViewingSale((curr) =>
          curr && (curr.uuid || curr.id) === (sale.uuid || sale.id) ? enriched : curr
        );
        setSalesList((prev) =>
          prev.map((item) => ((item.uuid || item.id) === (sale.uuid || sale.id) ? enriched : item))
        );
      }
    } finally {
      setLoadingSaleDetail(false);
    }
  };

  const fetchAvailableClients = async () => {
    try {
      const cls = await api.clientes.getAll();
      if (Array.isArray(cls)) {
        const seen = new Set();
        const unique = cls.filter(c => {
          const k = c.uuid || `CLI-${c.id}`;
          if (seen.has(k)) return false;
          seen.add(k);
          return true;
        });
        setAvailableClients(unique);
      } else {
        setAvailableClients([]);
      }
    } catch (e) {}
  };

  const fetchAvailableProducts = async () => {
    try {
      const prods = await api.productos.getAll();
      setAvailableProducts(Array.isArray(prods) ? prods : []);
    } catch (e) {}
  };

  useEffect(() => {
    fetchSales();
    fetchAvailableClients();
    fetchAvailableProducts();
  }, []);

  const handleOpenNewSaleModal = () => {
    setModalError('');
    setSaleItems([]);
    setSelectedProductUuid('');
    setSelectedProductCustom('');
    setItemQuantity('1');
    setItemPrice('');
    setQuickScanCode('');
    setIsCreditSale(false);
    setInitialPaidAmount('');
    if (!newClient) setNewClient('Consumidor Final');
    setIsCreditSale(false);
    setInitialPaidAmount('');
    setPaymentMethod(DEFAULT_PAYMENT_METHOD);
    fetchAvailableProducts();
    fetchAvailableClients();
    setShowNewSaleModal(true);
  };

  // Al seleccionar un producto en el select
  const handleSelectProduct = (prodIdOrUuid) => {
    setSelectedProductUuid(prodIdOrUuid);
    setModalError('');

    if (!prodIdOrUuid) {
      setItemPrice('');
      return;
    }

    if (prodIdOrUuid === 'manual') {
      setItemPrice('');
      setItemQuantity('1');
      return;
    }

    const prod = availableProducts.find(p => String(p.uuid || p.id) === String(prodIdOrUuid));
    if (prod) {
      setItemPrice(String(prod.precio || ''));
      if (!itemQuantity || parseFloat(itemQuantity) <= 0) {
        setItemQuantity('1');
      }
    }
  };

  // Obtener producto seleccionado actual
  const currentSelectedProd = availableProducts.find(
    p => String(p.uuid || p.id) === String(selectedProductUuid)
  );

  // Agregar producto actual al ticket
  const handleAddItemToTicket = () => {
    if (!selectedProductUuid) {
      setModalError('Por favor selecciona un producto de la lista.');
      return;
    }

    const qty = parseFloat(itemQuantity);
    if (!qty || qty <= 0) {
      setModalError('La cantidad a vender debe ser mayor a 0.');
      return;
    }

    const price = parseFloat(itemPrice);
    if (isNaN(price) || price < 0) {
      setModalError('Por favor ingresa un precio unitario válido.');
      return;
    }

    let prodName = '';
    let prodUuid = null;
    let prodId = null;
    let currentStock = null;
    let exentoIva = false;

    if (selectedProductUuid === 'manual') {
      if (!selectedProductCustom.trim()) {
        setModalError('Por favor escribe el nombre o concepto del producto manual.');
        return;
      }
      prodName = selectedProductCustom.trim();
    } else {
      if (!currentSelectedProd) return;
      prodName = currentSelectedProd.nombre;
      prodUuid = currentSelectedProd.uuid || null;
      prodId = currentSelectedProd.id || null;
      currentStock = Number(currentSelectedProd.cantidad) || 0;
      exentoIva = isProductIvaExempt(currentSelectedProd);
    }

    // Verificar si ya está en el ticket para sumar cantidad
    const existingIndex = saleItems.findIndex(
      item => (item.producto_uuid && item.producto_uuid === prodUuid) || (item.producto_id && item.producto_id === prodId)
    );

    if (existingIndex >= 0 && selectedProductUuid !== 'manual') {
      const updated = [...saleItems];
      const newQty = updated[existingIndex].cantidad + qty;
      updated[existingIndex].cantidad = newQty;
      updated[existingIndex].total = newQty * updated[existingIndex].precio;
      updated[existingIndex].exento_iva = exentoIva;
      setSaleItems(updated);
    } else {
      const newItem = {
        id: Date.now() + Math.random(),
        producto_uuid: prodUuid,
        producto_id: prodId,
        producto: prodName,
        cantidad: qty,
        precio: price,
        total: qty * price,
        stock_actual: currentStock,
        exento_iva: exentoIva
      };
      setSaleItems(prev => [...prev, newItem]);
    }

    // Limpiar selector para agregar más productos
    setSelectedProductUuid('');
    setSelectedProductCustom('');
    setItemQuantity('1');
    setItemPrice('');
    setModalError('');
  };

  const handleRemoveItem = (itemId) => {
    setSaleItems(prev => prev.filter(i => i.id !== itemId));
  };

  // Mapa reconciliado de stock por almacén para la sucursal activa
  const effectiveStockMap = React.useMemo(() => {
    const base = warehouseStockMap && typeof warehouseStockMap === 'object'
      ? warehouseStockMap
      : getStockMapLocal(userKey);
    if (warehousesList.length === 0) return base;
    return reconcileStockMap(availableProducts, warehousesList, base, []);
  }, [warehouseStockMap, availableProducts, warehousesList, userKey]);

  // Productos disponibles EXCLUSIVAMENTE en la sucursal / almacén seleccionado
  const warehouseAvailableProducts = React.useMemo(() => {
    if (!selectedWarehouseUuid || warehousesList.length === 0) {
      return availableProducts.filter((p) => Number(p.cantidad || 0) > 0);
    }
    return availableProducts
      .map((p) => ({
        ...p,
        stock_sucursal: getProductStockInWarehouse(effectiveStockMap, p, selectedWarehouseUuid),
      }))
      .filter((p) => p.stock_sucursal > 0);
  }, [availableProducts, effectiveStockMap, selectedWarehouseUuid, warehousesList]);

  // Buscar producto por QR / Código de barras / SKU y cargarlo directo al ticket con su precio
  const handleProductCodeScanned = (rawCode) => {
    const clean = String(rawCode || '').trim();
    if (!clean) return;
    const normalized = clean.toLowerCase();

    const matched = warehouseAvailableProducts.find((p) => {
      const extracted = extractProductCode(p).toLowerCase();
      const uuid = String(p.uuid || '').toLowerCase();
      const idStr = String(p.id || '').toLowerCase();
      const codigo = String(p.codigo || p.sku || '').toLowerCase();
      const desc = String(p.descripcion || '').toLowerCase();
      return (
        extracted === normalized ||
        codigo === normalized ||
        uuid === normalized ||
        idStr === normalized ||
        (desc && desc.includes(normalized))
      );
    });

    setShowQrScanner(false);
    setQuickScanCode('');

    if (!matched) {
      const msg = `No se encontró ningún producto con stock en esta sucursal para el código "${clean}".`;
      if (showNewSaleModal) {
        setModalError(msg);
      } else {
        showNotification(msg, 'error');
      }
      return;
    }

    const prodPrice = Number(matched.precio) || 0;
    const prodUuid = matched.uuid || null;
    const prodId = matched.id || null;
    const prodStock = Number(matched.cantidad) || 0;

    // Abrir el modal de venta automáticamente si se escaneó desde la barra superior
    if (!showNewSaleModal) {
      setModalError('');
      setNewClient((prev) => prev || 'Consumidor Final');
      setPaymentMethod(DEFAULT_PAYMENT_METHOD);
      setIsCreditSale(false);
      setInitialPaidAmount('');
      setShowNewSaleModal(true);
    }

    setSaleItems((prev) => {
      const existingIndex = prev.findIndex(
        (item) =>
          (prodUuid && item.producto_uuid === prodUuid) ||
          (prodId && String(item.producto_id) === String(prodId))
      );

      if (existingIndex >= 0) {
        const updated = [...prev];
        const nextQty = (Number(updated[existingIndex].cantidad) || 0) + 1;
        updated[existingIndex] = {
          ...updated[existingIndex],
          cantidad: nextQty,
          total: nextQty * updated[existingIndex].precio,
        };
        return updated;
      }

      return [
        ...prev,
        {
          id: Date.now() + Math.random(),
          producto_uuid: prodUuid,
          producto_id: prodId,
          producto: matched.nombre,
          cantidad: 1,
          precio: prodPrice,
          total: prodPrice,
          stock_actual: prodStock,
          exento_iva: isProductIvaExempt(matched),
        },
      ];
    });

    setModalError('');
    const priceBs = (prodPrice * bcvRate).toLocaleString('es-VE', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
    showNotification(
      `Escaneado: ${matched.nombre} — $${prodPrice.toFixed(2)} (Bs. ${priceBs}) agregado al ticket.`
    );
  };

  // Calcular subtotal total y subtotal exento de IVA de la venta actual
  const calculateTotals = () => {
    let sum = 0;
    let exemptSum = 0;
    for (const curr of saleItems) {
      const lineTotal = parseFloat(curr.total) || 0;
      sum += lineTotal;
      if (isProductIvaExempt(curr)) exemptSum += lineTotal;
    }

    // Si aún no agregó al ticket pero hay un producto seleccionado con cantidad y precio válidos:
    if (selectedProductUuid && itemPrice && itemQuantity) {
      const pendingQty = parseFloat(itemQuantity) || 0;
      const pendingPrice = parseFloat(itemPrice) || 0;
      if (pendingQty > 0 && pendingPrice >= 0) {
        const pendingTotal = pendingQty * pendingPrice;
        sum += pendingTotal;
        if (selectedProductUuid !== 'manual' && isProductIvaExempt(currentSelectedProd)) {
          exemptSum += pendingTotal;
        }
      }
    }
    return { sum, exemptSum };
  };

  const { sum: currentSubtotalUsd, exemptSum: currentExemptSubtotalUsd } = calculateTotals();
  const activePaymentForTax = isCreditSale && (parseFloat(initialPaidAmount) || 0) <= 0 ? 'Fiado / Crédito' : paymentMethod;
  const taxBreakdown = calculateSaleTaxes(currentSubtotalUsd, activePaymentForTax, appSettings, {
    exemptSubtotal: currentExemptSubtotalUsd,
  });
  const currentTotalUsd = taxBreakdown.total;

  // Guardar la venta en la base de datos MySQL y descontar stock
  const handleCreateSale = async (e) => {
    e.preventDefault();
    setSaving(true);
    setModalError('');

    try {
      let finalItems = [...saleItems];

      // Si el usuario seleccionó un producto pero no presionó "Agregar al Ticket", lo agregamos automáticamente
      if (selectedProductUuid) {
        const qty = parseFloat(itemQuantity) || 0;
        const price = parseFloat(itemPrice) || 0;
        
        if (qty > 0 && price >= 0) {
          let pName = 'Venta Mostrador';
          let pUuid = null;
          let pId = null;
          let pExentoIva = false;

          if (selectedProductUuid === 'manual') {
            pName = selectedProductCustom.trim() || 'Concepto manual';
          } else if (currentSelectedProd) {
            pName = currentSelectedProd.nombre;
            pUuid = currentSelectedProd.uuid || null;
            pId = currentSelectedProd.id || null;
            pExentoIva = isProductIvaExempt(currentSelectedProd);
          }

          const existingIdx = finalItems.findIndex(
            (item) =>
              (pUuid && item.producto_uuid === pUuid) ||
              (pId && String(item.producto_id) === String(pId))
          );
          if (existingIdx >= 0 && selectedProductUuid !== 'manual') {
            const nextQty = (Number(finalItems[existingIdx].cantidad) || 0) + qty;
            finalItems[existingIdx] = {
              ...finalItems[existingIdx],
              cantidad: nextQty,
              total: nextQty * finalItems[existingIdx].precio,
              exento_iva: pExentoIva,
            };
          } else {
            finalItems.push({
              id: Date.now(),
              producto_uuid: pUuid,
              producto_id: pId,
              producto: pName,
              cantidad: qty,
              precio: price,
              total: qty * price,
              exento_iva: pExentoIva,
            });
          }
        }
      }

      if (finalItems.length === 0) {
        setModalError('Debes seleccionar al menos un producto e indicar su cantidad para registrar la venta.');
        setSaving(false);
        return;
      }

      const subtotalSale = finalItems.reduce((acc, curr) => acc + (parseFloat(curr.total) || 0), 0);
      const exemptSubtotalSale = finalItems.reduce(
        (acc, curr) => acc + (isProductIvaExempt(curr) ? (parseFloat(curr.total) || 0) : 0),
        0
      );
      const preMetodoPago = (isCreditSale && (parseFloat(initialPaidAmount) || 0) <= 0)
        ? 'Fiado / Crédito'
        : paymentMethod;
      const saleTaxCalc = calculateSaleTaxes(subtotalSale, preMetodoPago, appSettings, {
        exemptSubtotal: exemptSubtotalSale,
      });
      const totalSale = saleTaxCalc.total;
      const totalBsSale = totalSale * bcvRate;
      const cleanClientName = newClient.trim() || 'Consumidor Final';
      const matchedClientObj = availableClients.find(
        c => (c.nombre || c.name || '').trim().toLowerCase() === cleanClientName.toLowerCase()
      );
      const clientUuidToSend = matchedClientObj?.uuid || null;
      const inicialToSend = isCreditSale
        ? Math.min(totalSale, Math.max(0, parseFloat(initialPaidAmount) || 0))
        : totalSale;
      const metodoPagoToSend = (isCreditSale && inicialToSend <= 0)
        ? 'Fiado / Crédito'
        : paymentMethod;

      const activeWhObj = warehousesList.find((w) => w.uuid === selectedWarehouseUuid);

      // 1. Guardar la venta en el backend central (inserta en Ventas, VentaDetalles y descuenta en Productos e InventarioAlmacen)
      const createdSale = await api.ventas.create({
        cliente: cleanClientName,
        cliente_uuid: clientUuidToSend,
        total: totalSale,
        total_usd: totalSale,
        total_bs: totalBsSale,
        tasa_bcv: bcvRate,
        subtotal: saleTaxCalc.subtotal,
        iva_monto: saleTaxCalc.ivaAmount,
        igtf_monto: saleTaxCalc.igtfAmount,
        iva_pct: saleTaxCalc.ivaRate,
        igtf_pct: saleTaxCalc.igtfRate,
        inicial: inicialToSend,
        metodo_pago: metodoPagoToSend,
        almacen_uuid: selectedWarehouseUuid || null,
        almacen_nombre: activeWhObj?.nombre || currentUser?.almacen_nombre || '',
        detalles: finalItems.map(item => ({
          producto_uuid: item.producto_uuid || null,
          producto_id: item.producto_id || null,
          producto: item.producto,
          cantidad: item.cantidad,
          precio: item.precio,
          total: item.total
        }))
      });

      // Respaldo local de método de pago y detalles por ID/UUID/fingerprint para Ventas y Kardex
      const createdId = createdSale?.id || createdSale?.data?.id || createdSale?.venta?.id || null;
      const createdUuid = createdSale?.uuid || createdSale?.data?.uuid || createdSale?.venta?.uuid || null;
      const todayIso = new Date().toISOString().slice(0, 10);
      saveVentaPaymentMethod(
        { id: createdId, uuid: createdUuid },
        metodoPagoToSend,
        userKey
      );
      saveLocalVentaDetalles(
        [
          createdUuid,
          createdId,
          buildRecordFingerprint('ventas', {
            tercero: cleanClientName,
            total: totalSale,
            fecha: createdSale?.fecha || createdSale?.data?.fecha || todayIso,
          }),
        ],
        normalizeVentaDetalles(finalItems)
      );

      // 2. Descontar inventario acumulando cantidades por producto para evitar sobrescrituras
      const deductionsByProd = new Map();
      for (const item of finalItems) {
        if (item.cantidad > 0) {
          const matchProd = availableProducts.find(p => 
            (item.producto_uuid && p.uuid === item.producto_uuid) ||
            (item.producto_id && String(p.id) === String(item.producto_id)) ||
            (p.nombre && p.nombre.toLowerCase() === item.producto.toLowerCase())
          );
          if (matchProd) {
            const targetId = matchProd.id || matchProd.uuid;
            const prevEntry = deductionsByProd.get(targetId) || { prod: matchProd, qty: 0 };
            prevEntry.qty += Number(item.cantidad) || 0;
            deductionsByProd.set(targetId, prevEntry);
          }
        }
      }
      for (const [targetId, { prod: matchProd, qty: totalQtyToDeduct }] of deductionsByProd.entries()) {
        const currentStock = Number(matchProd.cantidad) || 0;
        const newStock = Math.max(0, currentStock - totalQtyToDeduct);
        try {
          await api.productos.update(targetId, {
            nombre: matchProd.nombre,
            cantidad: newStock,
          });
        } catch (eStockUp) {
          console.warn('Actualización complementaria de stock:', eStockUp.message);
        }
      }

      setShowNewSaleModal(false);
      setNewClient('Consumidor Final');
      setIsCreditSale(false);
      setInitialPaidAmount('');
      setPaymentMethod(DEFAULT_PAYMENT_METHOD);
      setSaleItems([]);
      setSelectedProductUuid('');
      setSelectedProductCustom('');
      setItemQuantity('1');
      setItemPrice('');
      showNotification(`Venta de $${totalSale.toFixed(2)} (Bs. ${totalBsSale.toLocaleString('es-VE', { minimumFractionDigits: 2 })}) registrada exitosamente.`);
      
      // Recargar ventas y productos para ver el stock actualizado
      await fetchSales();
      await fetchAvailableProducts();

      // Notificar a toda la aplicación para refrescar inventario y reportes en tiempo real
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new CustomEvent('optimus:inventory_updated'));
      }
    } catch (err) {
      setModalError(err.message || 'No se pudo registrar la venta. Intenta nuevamente.');
    } finally {
      setSaving(false);
    }
  };

  // Expandir cada factura de venta en una fila independiente por producto
  const saleRows = useMemo(() => {
    const rows = [];
    for (const s of salesList) {
      if (lockedWarehouseUuid) {
        const principalWh = warehousesList.find((w) => w.es_principal) || warehousesList[0];
        const saleWh = s.almacen_uuid || (principalWh ? principalWh.uuid : '');
        if (saleWh !== lockedWarehouseUuid) continue;
      }

      const invoiceTotal = Number(s.total ?? s.Total ?? s.total_usd ?? s.monto ?? 0) || 0;
      const saleKey = s.uuid || s.id;
      const rawDetalles =
        Array.isArray(s.detalles) && s.detalles.length > 0
          ? s.detalles
          : parseResumenToItems(s.productos_resumen || s.concepto);

      if (rawDetalles.length > 0) {
        const isMultiItem = rawDetalles.length > 1;
        rawDetalles.forEach((d, idx) => {
          const qty = Number(d.cantidad) || 0;
          const unitPrice = Number(d.precio) || 0;
          const rawSub = !d.fromResumen
            ? (Number(d.total) > 0 ? Number(d.total) : (qty > 0 && unitPrice > 0 ? qty * unitPrice : 0))
            : 0;
          const subtotalUsd = rawSub > 0 ? rawSub : (!isMultiItem ? invoiceTotal : null);

          rows.push({
            rowKey: `${saleKey}-item-${idx}`,
            parent: s,
            producto: d.producto || 'Producto',
            cantidad: qty,
            precio: unitPrice,
            fromResumen: Boolean(d.fromResumen),
            isMultiItem,
            subtotalUsd,
            invoiceTotal,
          });
        });
      } else {
        rows.push({
          rowKey: `${saleKey}-single`,
          parent: s,
          producto: s.productos_resumen || s.concepto || 'Venta Mostrador',
          cantidad: Number(s.total_cantidad) || 0,
          precio: 0,
          fromResumen: false,
          isMultiItem: false,
          subtotalUsd: invoiceTotal,
          invoiceTotal,
        });
      }
    }
    return rows;
  }, [salesList, lockedWarehouseUuid, warehousesList]);

  const filtered = saleRows.filter((row) => {
    if (!search) return true;
    const s = row.parent;
    const cli = s.cliente || '';
    const idStr = String(s.id || s.uuid || '');
    const fecha = String(s.fecha || '');
    const term = search.toLowerCase();
    return (
      cli.toLowerCase().includes(term) ||
      idStr.toLowerCase().includes(term) ||
      String(row.producto || '').toLowerCase().includes(term) ||
      fecha.toLowerCase().includes(term)
    );
  });

  return (
    <div className="space-y-6">
      
      {/* Top Action Bar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white/95 backdrop-blur-xs p-5 sm:p-6 rounded-3xl border border-slate-200/80 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-extrabold text-slate-900">Ventas & Facturación</h2>
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Registro de ventas con descuento automático de inventario (BCV: <strong>Bs. {bcvRate.toFixed(2)}</strong>)
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={() => {
              fetchSales();
              fetchAvailableProducts();
              fetchAvailableClients();
            }}
            disabled={loading}
            className="p-2.5 text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-2xl transition-all cursor-pointer"
            title="Recargar ventas e inventario"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => {
              fetchAvailableProducts();
              setShowQrScanner(true);
            }}
            className="px-3.5 py-2.5 bg-white hover:bg-indigo-50 text-indigo-700 border border-indigo-200 hover:border-indigo-400 rounded-2xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all shadow-2xs cursor-pointer"
            title="Escanear QR de producto para vender rápido"
          >
            <QrCode className="w-4 h-4 text-indigo-600" />
            <span className="hidden sm:inline">Escanear QR</span>
          </button>

          <button
            onClick={handleOpenNewSaleModal}
            className="px-4 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-2xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all shadow-md shadow-blue-500/20 hover:shadow-lg hover:shadow-blue-500/30 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            <span>Registrar Venta</span>
          </button>
        </div>
      </div>

      {/* Search Bar */}
      <div className="relative">
        <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Buscar por cliente, producto o número de ticket..."
          className="w-full bg-white border border-slate-300/80 rounded-2xl pl-10 pr-4 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 shadow-2xs"
        />
      </div>

      {/* Sales Table con Productos, Cantidades, Dólares y Bolívares */}
      <div className="bg-white/95 backdrop-blur-xs rounded-3xl border border-slate-200/80 overflow-hidden shadow-xs">
        {loading ? (
          <div className="p-12 text-center flex flex-col items-center justify-center gap-3 text-slate-400 text-xs">
            <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
            <span>Cargando ventas...</span>
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-12 text-center text-slate-500 text-xs flex flex-col items-center justify-center gap-2">
            <Receipt className="w-8 h-8 text-slate-300" />
            <p className="font-bold text-slate-700 text-sm">No hay ventas registradas aún</p>
            <p className="text-slate-400">Haz clic en "Registrar Venta" para crear tu primera factura.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200/80 text-slate-500 text-[11px] font-bold uppercase tracking-wider">
                <tr>
                  <th className="py-3.5 px-5">Ticket / Ref</th>
                  <th className="py-3.5 px-4">Fecha</th>
                  <th className="py-3.5 px-4">Cliente</th>
                  <th className="py-3.5 px-4">Producto Vendido</th>
                  <th className="py-3.5 px-4">Monto USD ($)</th>
                  <th className="py-3.5 px-4">Monto Bolívares (BCV)</th>
                  <th className="py-3.5 px-5 text-right">Comprobante</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((row) => {
                  const s = row.parent;
                  const displayUsd = row.subtotalUsd;
                  const totalBsVal = displayUsd !== null
                    ? (!row.isMultiItem && (s.total_bs || s.TotalBs) ? (Number(s.total_bs ?? s.TotalBs) || (displayUsd * bcvRate)) : (displayUsd * bcvRate))
                    : null;
                  const totalBsFormatted = totalBsVal !== null
                    ? totalBsVal.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
                    : null;
                  const methodMap = getPaymentMethodMap(userKey);
                  const resolvedMethod = resolveVentaPaymentMethod(s, methodMap);
                  const methodMeta = getPaymentMethodMeta(resolvedMethod);

                  return (
                    <tr
                      key={row.rowKey}
                      onClick={() => handleViewSale(s)}
                      className="hover:bg-blue-50/40 transition-colors cursor-pointer"
                      title="Toca para ver el detalle completo del ticket"
                    >
                      <td className="py-3.5 px-5 font-mono font-bold text-blue-600 whitespace-nowrap">
                        #{s.id ? String(s.id).padStart(4, '0') : (s.uuid ? s.uuid.substring(0, 8) : 'VENTA')}
                      </td>
                      <td className="py-3.5 px-4 text-slate-500 font-mono text-[11px] whitespace-nowrap">
                        {s.fecha || 'Reciente'}
                      </td>
                      <td className="py-3.5 px-4 font-bold text-slate-900 whitespace-nowrap">
                        <div>{s.cliente || 'Consumidor Final'}</div>
                        {resolvedMethod && (
                          <span className={`inline-block mt-1 px-2 py-0.5 rounded-full text-[10px] font-bold border ${methodMeta ? methodMeta.badge : 'bg-slate-100 text-slate-700 border-slate-200'}`}>
                            {methodMeta ? methodMeta.shortLabel : resolvedMethod}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 min-w-[200px]">
                        <div className="flex flex-col gap-0.5">
                          <div className="flex items-center gap-1.5">
                            {row.cantidad > 0 && (
                              <span className="px-1.5 py-0.5 rounded-md font-mono text-[10px] font-extrabold bg-amber-100 text-amber-900 shrink-0">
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
                              : row.cantidad > 0
                                ? `${row.cantidad} ${row.cantidad === 1 ? 'unidad vendida' : 'unidades vendidas'}`
                                : 'Sin desglose sincronizado'}
                          </span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-mono font-extrabold text-slate-950 text-sm whitespace-nowrap">
                        {displayUsd !== null ? (
                          `$${displayUsd.toFixed(2)}`
                        ) : (
                          <span className="text-xs text-slate-500 font-semibold">Fact. ${row.invoiceTotal.toFixed(2)}</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 font-mono font-bold text-emerald-800 whitespace-nowrap">
                        {totalBsFormatted !== null ? `Bs. ${totalBsFormatted}` : '—'}
                      </td>
                      <td className="py-3.5 px-5 text-right whitespace-nowrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleViewSale(s);
                          }}
                          className="px-2.5 py-1 text-slate-600 hover:text-blue-700 bg-slate-100 hover:bg-blue-50 border border-slate-200 rounded-xl transition-all font-semibold flex items-center gap-1 ml-auto cursor-pointer"
                          title="Ver detalle del ticket de venta"
                        >
                          <Receipt className="w-3.5 h-3.5 text-blue-600" />
                          <span>Ver Ticket</span>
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

      {/* Modal Ver Detalle del Ticket */}
      {viewingSale && (() => {
        const saleDetalles = Array.isArray(viewingSale.detalles) ? viewingSale.detalles : [];
        const parsedFallbackItems = saleDetalles.length === 0 ? parseResumenToItems(viewingSale.productos_resumen || viewingSale.concepto) : [];
        const totalUnidades = saleDetalles.length > 0
          ? saleDetalles.reduce((acc, d) => acc + (Number(d.cantidad) || 0), 0)
          : parsedFallbackItems.reduce((acc, d) => acc + (Number(d.cantidad) || 1), 0);
        const viewMethodMap = getPaymentMethodMap(userKey);
        const viewMethod = resolveVentaPaymentMethod(viewingSale, viewMethodMap);
        const viewMethodMeta = getPaymentMethodMeta(viewMethod);
        const saleTotalUsd = Number(viewingSale.total ?? viewingSale.Total ?? viewingSale.total_usd ?? 0) || 0;
        const saleTotalBs = Number(viewingSale.total_bs ?? viewingSale.TotalBs ?? (saleTotalUsd * bcvRate)) || (saleTotalUsd * bcvRate);

        return (
          <div
            onClick={() => setViewingSale(null)}
            className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/50 backdrop-blur-xs animate-in fade-in duration-150"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="bg-white border border-slate-200 rounded-3xl p-6 max-w-md w-full relative shadow-2xl text-xs space-y-4 max-h-[90vh] overflow-y-auto"
            >
              <div className="flex items-center justify-between pb-3 border-b border-slate-100">
                <div className="flex items-center gap-2.5">
                  <div className="w-9 h-9 rounded-2xl bg-gradient-to-tr from-emerald-600 to-teal-600 text-white flex items-center justify-center shadow-md shadow-emerald-500/20">
                    <Receipt className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900">
                      Comprobante de Venta #{viewingSale.id ? String(viewingSale.id).padStart(4, '0') : (viewingSale.uuid ? viewingSale.uuid.substring(0, 8) : '')}
                    </h3>
                    <p className="text-[11px] text-slate-500">{viewingSale.fecha || 'Venta Registrada'}</p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setViewingSale(null)}
                  className="p-1.5 rounded-xl text-slate-400 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200 space-y-1.5">
                <div className="flex items-center justify-between text-xs gap-2">
                  <span className="text-slate-500 font-semibold">Cliente:</span>
                  <span className="font-extrabold text-slate-900 text-right">{viewingSale.cliente || 'Consumidor Final'}</span>
                </div>
                <div className="flex items-center justify-between text-xs gap-2">
                  <span className="text-slate-500 font-semibold">Fecha:</span>
                  <span className="font-mono text-slate-700">{viewingSale.fecha || 'Reciente'}</span>
                </div>
                {viewMethod && (
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="text-slate-500 font-semibold">Método de Pago:</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${viewMethodMeta ? viewMethodMeta.badge : 'bg-slate-100 text-slate-700 border-slate-200'}`}>
                      {viewMethodMeta ? viewMethodMeta.shortLabel : viewMethod}
                    </span>
                  </div>
                )}
                {viewingSale.almacen_nombre && (
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="text-slate-500 font-semibold">Sucursal / Caja:</span>
                    <span className="font-bold text-slate-700">{viewingSale.almacen_nombre}</span>
                  </div>
                )}
                {(saleDetalles.length > 0 || parsedFallbackItems.length > 0) && (
                  <div className="flex items-center justify-between text-xs gap-2">
                    <span className="text-slate-500 font-semibold">Artículos Vendidos:</span>
                    <span className="font-mono font-bold text-blue-700">
                      {saleDetalles.length || parsedFallbackItems.length} {(saleDetalles.length || parsedFallbackItems.length) === 1 ? 'producto' : 'productos'}
                      {totalUnidades > 0 ? ` (${totalUnidades} ${totalUnidades === 1 ? 'ud' : 'uds'})` : ''}
                    </span>
                  </div>
                )}
              </div>

              {/* Desglose de Productos Vendidos */}
              <div className="space-y-2">
                <h4 className="font-bold text-slate-800 text-xs flex items-center gap-1.5">
                  <Package className="w-3.5 h-3.5 text-blue-600" />
                  <span>Productos Vendidos en este Ticket:</span>
                </h4>

                <div className="border border-slate-200 rounded-2xl divide-y divide-slate-100 bg-white overflow-hidden">
                  {loadingSaleDetail ? (
                    <div className="p-6 text-center flex flex-col items-center justify-center gap-2 text-slate-400">
                      <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
                      <span className="text-[11px]">Cargando productos vendidos...</span>
                    </div>
                  ) : saleDetalles.length > 0 ? (
                    saleDetalles.map((d, idx) => {
                      const lineTotalUsd = Number(d.total) || ((Number(d.cantidad) || 1) * (Number(d.precio) || 0));
                      const lineTotalBs = (lineTotalUsd * bcvRate).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                      return (
                        <div key={d.id || idx} className="p-3 flex items-center justify-between gap-3 text-xs hover:bg-slate-50/70">
                          <div className="min-w-0 flex-1">
                            <span className="font-bold text-slate-900 block truncate">{d.producto}</span>
                            <span className="text-[10px] text-slate-500 font-mono">
                              {d.cantidad} {d.cantidad === 1 ? 'ud' : 'uds'} × ${Number(d.precio || 0).toFixed(2)}
                            </span>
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
                  ) : parsedFallbackItems.length > 0 ? (
                    parsedFallbackItems.map((item) => (
                      <div key={item.id} className="p-3 flex items-center justify-between gap-3 text-xs">
                        <div className="min-w-0 flex-1">
                          <span className="font-bold text-slate-900 block truncate">{item.producto}</span>
                          {item.cantidad !== null && (
                            <span className="text-[10px] text-slate-500 font-mono">
                              Cantidad: {item.cantidad} {item.cantidad === 1 ? 'ud' : 'uds'}
                            </span>
                          )}
                        </div>
                      </div>
                    ))
                  ) : (
                    <div className="p-4 text-center text-slate-500 space-y-1">
                      <Package className="w-5 h-5 text-slate-300 mx-auto" />
                      <p className="font-semibold text-xs text-slate-700">
                        {viewingSale.concepto || viewingSale.productos_resumen || 'Sin desglose de productos disponible'}
                      </p>
                      <p className="text-[10px] text-slate-400">
                        No se encontraron líneas de productos asociadas a este ticket.
                      </p>
                    </div>
                  )}
                </div>
              </div>

              {/* Totales */}
              <div className="p-4 bg-emerald-50 rounded-2xl border border-emerald-200 space-y-1 font-mono">
                {((Number(viewingSale.iva_monto) || 0) > 0 || (Number(viewingSale.igtf_monto) || 0) > 0) && (
                  <div className="space-y-1 pb-2 mb-1.5 border-b border-emerald-200/70 text-[11px]">
                    {viewingSale.subtotal !== null && viewingSale.subtotal !== undefined && (
                      <div className="flex items-center justify-between text-emerald-900">
                        <span className="font-sans font-semibold">Subtotal:</span>
                        <span className="font-bold">${Number(viewingSale.subtotal).toFixed(2)}</span>
                      </div>
                    )}
                    {(Number(viewingSale.iva_monto) || 0) > 0 && (
                      <div className="flex items-center justify-between text-blue-800">
                        <span className="font-sans font-semibold">
                          IVA{viewingSale.iva_pct ? ` (${Number(viewingSale.iva_pct)}%)` : ''}:
                        </span>
                        <span className="font-bold">+${Number(viewingSale.iva_monto).toFixed(2)}</span>
                      </div>
                    )}
                    {(Number(viewingSale.igtf_monto) || 0) > 0 && (
                      <div className="flex items-center justify-between text-amber-800">
                        <span className="font-sans font-semibold">
                          IGTF{viewingSale.igtf_pct ? ` (${Number(viewingSale.igtf_pct)}%)` : ''}:
                        </span>
                        <span className="font-bold">+${Number(viewingSale.igtf_monto).toFixed(2)}</span>
                      </div>
                    )}
                  </div>
                )}
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-emerald-950 font-sans">Total en Dólares (USD):</span>
                  <strong className="text-base text-emerald-950 font-extrabold">
                    ${saleTotalUsd.toFixed(2)}
                  </strong>
                </div>
                <div className="flex items-center justify-between text-xs pt-1 border-t border-emerald-200/60">
                  <span className="text-emerald-800 font-semibold font-sans">Total en Bolívares (BCV):</span>
                  <strong className="text-emerald-900 font-bold">
                    Bs. {saleTotalBs.toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </strong>
                </div>
              </div>

              <button
                type="button"
                onClick={() => setViewingSale(null)}
                className="w-full py-2.5 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-bold transition-colors cursor-pointer"
              >
                Cerrar Comprobante
              </button>
            </div>
          </div>
        );
      })()}

      {/* Modal Registrar Venta con Select de Productos e Inventario */}
      {showNewSaleModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 max-w-lg w-full relative shadow-2xl text-xs space-y-4 max-h-[92vh] overflow-y-auto">
            
            {/* Header del Modal */}
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-blue-500/20">
                  <ShoppingCart className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">Registrar Venta</h3>
                  <p className="text-[11px] text-slate-500">Selecciona los productos y descuenta stock en vivo</p>
                </div>
              </div>

              <button 
                onClick={() => setShowNewSaleModal(false)}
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
                  <p className="font-bold text-[11px] text-rose-900">No se pudo registrar la venta</p>
                  <p className="text-[11px] leading-tight text-rose-700">{modalError}</p>
                </div>
              </div>
            )}

            <form onSubmit={handleCreateSale} className="space-y-4">
              
              {/* Cliente (Select dinámico desde la Base de Datos) */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-slate-700 font-bold flex items-center gap-1.5">
                    <User className="w-3.5 h-3.5 text-blue-600" />
                    <span>Cliente:</span>
                  </label>
                  <span className="text-[10px] text-slate-400 font-medium">
                    {availableClients.length} clientes disponibles
                  </span>
                </div>
                <select
                  value={newClient}
                  onChange={(e) => setNewClient(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-slate-900 font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 text-xs cursor-pointer"
                >
                  <option value="Consumidor Final">Consumidor Final (Venta Mostrador)</option>
                  {availableClients.map((c) => {
                    const cName = c.nombre || c.name;
                    const cTel = c.telefono ? ` • Tel: ${c.telefono}` : '';
                    const cZona = c.zona ? ` (${c.zona})` : '';
                    return (
                      <option key={c.uuid || c.id} value={cName}>
                        {cName}{cTel}{cZona}
                      </option>
                    );
                  })}
                </select>
              </div>

              {/* Selector de Sucursal / Almacén de Facturación */}
              {warehousesList.length > 0 && (
                <div className="p-3 bg-blue-50/50 rounded-2xl border border-blue-200/70 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-800">
                    <Warehouse className="w-4 h-4 text-blue-600 shrink-0" />
                    <span>Sucursal / Almacén de Venta:</span>
                  </div>
                  {lockedWarehouseUuid ? (
                    <span className="px-3 py-1 rounded-xl bg-blue-100 text-blue-900 text-xs font-extrabold">
                      {warehousesList.find((w) => w.uuid === lockedWarehouseUuid)?.nombre || currentUser?.almacen_nombre || 'Local Asignado'} (Asignado)
                    </span>
                  ) : (
                    <select
                      value={selectedWarehouseUuid}
                      onChange={(e) => {
                        setSelectedWarehouseUuid(e.target.value);
                        setSelectedProductUuid('');
                        setSaleItems([]);
                        setModalError('');
                      }}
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

              {/* Selector de Producto desde la Base de Datos */}
              <div className="p-3.5 bg-slate-50/80 rounded-2xl border border-slate-200/90 space-y-3">
                <div className="flex items-center justify-between">
                  <label className="text-slate-900 font-bold flex items-center gap-1.5 text-xs">
                    <Package className="w-4 h-4 text-indigo-600" />
                    <span>Seleccionar Producto a Vender:</span>
                  </label>
                  <span className="text-[10px] text-slate-500 font-medium">
                    {warehouseAvailableProducts.length} productos con stock en esta sucursal
                  </span>
                </div>

                {/* Escaneo rápido de QR / Código de barras (Lector USB o Cámara) */}
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <QrCode className="w-3.5 h-3.5 text-indigo-500 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={quickScanCode}
                      onChange={(e) => setQuickScanCode(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleProductCodeScanned(quickScanCode);
                        }
                      }}
                      placeholder="Escanea QR/SKU (lector USB) y presiona Enter..."
                      className="w-full bg-white border border-indigo-200 rounded-xl pl-8 pr-3 py-2 text-xs font-mono text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500/20 focus:border-indigo-500"
                    />
                  </div>
                  <button
                    type="button"
                    onClick={() => setShowQrScanner(true)}
                    className="px-3 py-2 bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-700 hover:to-blue-700 text-white rounded-xl font-bold flex items-center gap-1.5 shadow-sm shadow-indigo-500/20 transition-all shrink-0 cursor-pointer text-xs"
                    title="Abrir cámara para escanear QR del producto"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>Escanear QR</span>
                  </button>
                </div>

                {/* Select de Productos disponibles en la sucursal seleccionada */}
                <select
                  value={selectedProductUuid}
                  onChange={(e) => handleSelectProduct(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900 font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 text-xs cursor-pointer"
                >
                  <option value="">
                    {warehouseAvailableProducts.length === 0
                      ? '-- Sin productos con stock en esta sucursal --'
                      : '-- Elige un producto de esta sucursal --'}
                  </option>
                  {warehouseAvailableProducts.map((p) => {
                    const price = Number(p.precio || 0).toFixed(2);
                    const stock = Number(p.stock_sucursal ?? p.cantidad ?? 0);
                    return (
                      <option key={p.uuid || p.id} value={p.uuid || p.id}>
                        {p.nombre} — ${price} (Stock local: {stock} uds)
                      </option>
                    );
                  })}
                  <option value="manual">📝 Otro / Concepto manual</option>
                </select>

                {/* Si seleccionó concepto manual */}
                {selectedProductUuid === 'manual' && (
                  <div>
                    <label className="block text-[11px] font-bold text-slate-700 mb-1">
                      Concepto o Descripción:
                    </label>
                    <input
                      type="text"
                      placeholder="Ej. Servicio de delivery, Producto especial..."
                      value={selectedProductCustom}
                      onChange={(e) => setSelectedProductCustom(e.target.value)}
                      className="w-full bg-white border border-slate-300 rounded-xl px-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                    />
                  </div>
                )}

                {/* Fila con Cantidad, Precio Unitario y Subtotal */}
                {selectedProductUuid && (
                  <div className="space-y-2 pt-1 border-t border-slate-200/60">
                    
                    {/* Alerta de Stock Disponible */}
                    {currentSelectedProd && (
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="flex items-center gap-1.5 font-medium text-slate-600">
                          <Boxes className="w-3.5 h-3.5 text-slate-400" />
                          <span>Existencia en Inventario:</span>
                        </span>
                        <span className={`px-2 py-0.5 rounded-lg font-mono font-bold ${
                          Number(currentSelectedProd.cantidad) <= 0
                            ? 'bg-rose-100 text-rose-800 border border-rose-200'
                            : (parseFloat(itemQuantity) > Number(currentSelectedProd.cantidad))
                              ? 'bg-amber-100 text-amber-900 border border-amber-300'
                              : 'bg-emerald-100 text-emerald-900 border border-emerald-300'
                        }`}>
                          {Number(currentSelectedProd.cantidad)} uds disponibles
                        </span>
                      </div>
                    )}

                    <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          Cantidad a Vender:
                        </label>
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              const curr = parseFloat(itemQuantity) || 1;
                              if (curr > 1) setItemQuantity(String(curr - 1));
                            }}
                            className="px-2 py-1.5 bg-slate-200 hover:bg-slate-300 rounded-lg font-bold text-slate-700"
                          >
                            -
                          </button>
                          <input
                            type="number"
                            step="any"
                            min="0.01"
                            required
                            value={itemQuantity}
                            onChange={(e) => setItemQuantity(e.target.value)}
                            className="w-full bg-white border border-slate-300 rounded-xl px-2 py-1.5 text-center font-mono font-bold text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const curr = parseFloat(itemQuantity) || 0;
                              setItemQuantity(String(curr + 1));
                            }}
                            className="px-2 py-1.5 bg-slate-200 hover:bg-slate-300 rounded-lg font-bold text-slate-700"
                          >
                            +
                          </button>
                        </div>
                      </div>

                      <div>
                        <label className="block text-[11px] font-bold text-slate-700 mb-1">
                          Precio Unitario ($):
                        </label>
                        <input
                          type="number"
                          step="0.01"
                          required
                          value={itemPrice}
                          onChange={(e) => setItemPrice(e.target.value)}
                          placeholder="0.00"
                          className="w-full bg-white border border-slate-300 rounded-xl px-3 py-1.5 font-mono font-bold text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                        />
                      </div>

                      <div className="col-span-2 sm:col-span-1 flex flex-col justify-end">
                        <button
                          type="button"
                          onClick={handleAddItemToTicket}
                          className="w-full py-1.5 px-2.5 bg-indigo-600 hover:bg-indigo-700 text-white rounded-xl text-xs font-bold transition-all shadow-xs flex items-center justify-center gap-1 cursor-pointer"
                          title="Añadir este producto a la lista de venta"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>Agregar al Ticket</span>
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>

              {/* Lista de Items Agregados al Ticket */}
              {saleItems.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-[11px] font-bold text-slate-700">
                    <span>Productos en el Ticket ({saleItems.length}):</span>
                    <button
                      type="button"
                      onClick={() => setSaleItems([])}
                      className="text-rose-600 hover:underline text-[10px]"
                    >
                      Vaciar ticket
                    </button>
                  </div>

                  <div className="border border-slate-200 rounded-2xl divide-y divide-slate-100 max-h-36 overflow-y-auto bg-white">
                    {saleItems.map((item) => (
                      <div key={item.id} className="p-2.5 flex items-center justify-between gap-2 hover:bg-slate-50 transition-colors">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <p className="font-bold text-slate-900 truncate text-xs">{item.producto}</p>
                            {isProductIvaExempt(item) && (
                              <span className="px-1.5 py-0.5 rounded-md text-[9px] font-extrabold uppercase bg-emerald-50 text-emerald-700 border border-emerald-200 shrink-0">
                                Exento IVA
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] text-slate-500 font-mono">
                            {item.cantidad} uds × ${Number(item.precio).toFixed(2)}
                          </p>
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-extrabold text-slate-900 text-xs">
                            ${Number(item.total).toFixed(2)}
                          </span>
                          <button
                            type="button"
                            onClick={() => handleRemoveItem(item.id)}
                            className="p-1 text-slate-400 hover:text-rose-600 rounded-lg hover:bg-rose-50 transition-colors cursor-pointer"
                            title="Eliminar del ticket"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Selector de Condición de Pago: Contado vs Fiado / Crédito (Sincroniza inicial con Libreta de Clientes y App Móvil) */}
              {newClient && newClient !== 'Consumidor Final' && (
                <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-slate-700">Condición de Pago:</span>
                    <div className="flex rounded-xl border border-slate-200 bg-white p-0.5 text-[11px] font-bold">
                      <button
                        type="button"
                        onClick={() => {
                          setIsCreditSale(false);
                          setInitialPaidAmount('');
                        }}
                        className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                          !isCreditSale ? 'bg-emerald-600 text-white' : 'text-slate-600'
                        }`}
                      >
                        De Contado
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setIsCreditSale(true);
                          setInitialPaidAmount('0');
                        }}
                        className={`px-2.5 py-1 rounded-lg transition-colors cursor-pointer ${
                          isCreditSale ? 'bg-amber-500 text-white' : 'text-slate-600'
                        }`}
                      >
                        Fiado / Crédito
                      </button>
                    </div>
                  </div>

                  {isCreditSale && (
                    <div className="flex items-center justify-between gap-3 pt-1 border-t border-slate-200/70">
                      <span className="text-[11px] text-amber-900 font-semibold">Inicial abonada hoy ($ USD):</span>
                      <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={initialPaidAmount}
                        onChange={(e) => setInitialPaidAmount(e.target.value)}
                        placeholder="0.00"
                        className="w-28 bg-white border border-amber-300 rounded-xl px-2.5 py-1 text-right font-mono font-bold text-xs text-slate-900"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Selector de Método de Pago Real (para Arqueo de Caja) */}
              {(!isCreditSale || (parseFloat(initialPaidAmount) || 0) > 0) ? (
                <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200 space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-bold text-slate-700">
                      {isCreditSale ? 'Método de Pago de la Inicial:' : 'Método de Pago:'}
                    </span>
                    <span className="text-[10px] font-semibold text-blue-700">
                      {paymentMethod}
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                    {PAYMENT_METHODS.map((m) => {
                      const active = paymentMethod === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setPaymentMethod(m.id)}
                          className={`px-2.5 py-2 rounded-xl text-[11px] font-bold border transition-all cursor-pointer text-left truncate ${
                            active
                              ? 'bg-blue-600 text-white border-blue-600 shadow-xs'
                              : 'bg-white text-slate-700 border-slate-200 hover:border-blue-300 hover:bg-blue-50/40'
                          }`}
                        >
                          {m.shortLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className="px-3 py-2 bg-amber-50/80 border border-amber-200 rounded-2xl text-[11px] text-amber-900 font-semibold">
                  Esta venta se registrará 100% como Fiado / Crédito (por cobrar).
                </div>
              )}

              {/* Banner de Total Calculado */}
              <div className="p-3.5 bg-gradient-to-br from-emerald-50 via-teal-50 to-emerald-50 rounded-2xl border border-emerald-300/80 shadow-2xs space-y-1">
                {(taxBreakdown.ivaAmount > 0 || taxBreakdown.igtfAmount > 0 || taxBreakdown.exemptSubtotal > 0) && (
                  <div className="space-y-1 pb-1.5 mb-1 border-b border-emerald-200/60 text-[11px]">
                    <div className="flex items-center justify-between text-emerald-900">
                      <span>Subtotal:</span>
                      <span className="font-mono font-bold">${taxBreakdown.subtotal.toFixed(2)}</span>
                    </div>
                    {taxBreakdown.exemptSubtotal > 0 && (
                      <div className="flex items-center justify-between text-teal-800">
                        <span>Exento de IVA (0%):</span>
                        <span className="font-mono font-bold">${taxBreakdown.exemptSubtotal.toFixed(2)}</span>
                      </div>
                    )}
                    {taxBreakdown.ivaAmount > 0 && (
                      <div className="flex items-center justify-between text-blue-800">
                        <span>
                          IVA ({taxBreakdown.ivaRate}%{taxBreakdown.exemptSubtotal > 0 ? ` sobre $${taxBreakdown.taxableSubtotal.toFixed(2)}` : ''}):
                        </span>
                        <span className="font-mono font-bold">+${taxBreakdown.ivaAmount.toFixed(2)}</span>
                      </div>
                    )}
                    {taxBreakdown.igtfAmount > 0 && (
                      <div className="flex items-center justify-between text-amber-800">
                        <span>IGTF ({taxBreakdown.igtfRate}%):</span>
                        <span className="font-mono font-bold">+${taxBreakdown.igtfAmount.toFixed(2)}</span>
                      </div>
                    )}
                  </div>
                )}
                <div className="flex items-center justify-between text-xs">
                  <span className="font-bold text-emerald-950">Total Venta (USD):</span>
                  <span className="font-mono font-extrabold text-base text-emerald-950">
                    ${currentTotalUsd.toFixed(2)}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[11px] pt-1 border-t border-emerald-200/60">
                  <span className="text-emerald-800 font-semibold">Total en Bolívares (BCV):</span>
                  <strong className="font-mono font-extrabold text-emerald-950">
                    Bs. {(currentTotalUsd * bcvRate).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </strong>
                </div>
              </div>

              {/* Botones de Acción */}
              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowNewSaleModal(false)}
                  className="px-4 py-2 border border-slate-300 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving || currentTotalUsd <= 0}
                  className="px-5 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 disabled:opacity-50 text-white rounded-xl font-bold transition-all shadow-md shadow-blue-500/20 flex items-center gap-1.5 cursor-pointer"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{saving ? 'Guardando...' : `Confirmar Venta ($${currentTotalUsd.toFixed(2)})`}</span>
                </button>
              </div>

            </form>
          </div>
        </div>
      )}

      {/* Modal Escáner de QR / Código de Barras para Caja POS */}
      <BarcodeScannerModal
        isOpen={showQrScanner}
        onClose={() => setShowQrScanner(false)}
        onScan={handleProductCodeScanned}
        title="Escanear QR / Código del Producto"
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
