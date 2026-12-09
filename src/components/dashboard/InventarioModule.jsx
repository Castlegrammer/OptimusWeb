import React, { useState, useEffect } from 'react';
import { 
  Boxes, 
  AlertTriangle, 
  Search, 
  CheckCircle2, 
  Loader2, 
  RefreshCw, 
  AlertCircle, 
  X,
  FileText,
  ArrowUpRight,
  ArrowDownLeft,
  DollarSign,
  Upload,
  Edit2,
  Package,
  Receipt,
  Truck,
  Info,
  Eye,
  Clock,
  Banknote,
  ArrowLeftRight
} from 'lucide-react';
import api from '../../services/api';
import ImportProductsModal from './ImportProductsModal';
import {
  normalizeLineItems,
  parseResumenToLineItems,
  buildRecordFingerprint,
  saveDetailsToCache,
  lookupDetailsFromCache,
  matchSyncDetallesToRecords,
} from '../../utils/detailsCache';

export default function InventarioModule({ bcvRate = 884.75 }) {
  const currentUser = api.auth.getUser();
  const userKey = currentUser?.id || currentUser?.email || 'default';
  const [activeTab, setActiveTab] = useState('stock'); // 'stock' | 'kardex'
  const [loadingMovementDetail, setLoadingMovementDetail] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);

  // Modal de edición rápida de precio / costo / stock
  const [editingPricingProd, setEditingPricingProd] = useState(null);
  const [quickCost, setQuickCost] = useState('');
  const [quickPrice, setQuickPrice] = useState('');
  const [quickStock, setQuickStock] = useState('');
  const [savingQuickEdit, setSavingQuickEdit] = useState(false);
  
  // Estados para Existencias
  const [products, setProducts] = useState([]);
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState(null);
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState(null);

  // Estados para Kardex
  const [kardexMovements, setKardexMovements] = useState([]);
  const [kardexLoading, setKardexLoading] = useState(false);
  const [kardexFilter, setKardexFilter] = useState('todos'); // 'todos' | 'ventas' | 'abonos' | 'compras'
  const [kardexSearch, setKardexSearch] = useState('');
  const [selectedMovement, setSelectedMovement] = useState(null);
  const [showKardexGuide, setShowKardexGuide] = useState(false);

  const showNotification = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  };

  const fetchStock = async () => {
    setLoading(true);
    try {
      const data = await api.productos.getAll();
      setProducts(Array.isArray(data) ? data : []);
    } catch (err) {
      console.error('Error al cargar inventario de MySQL:', err);
    } finally {
      setLoading(false);
    }
  };

  // Normalizar lista de detalles de productos (ventas o compras)
  const normalizeDetalles = (rawList) => normalizeLineItems(rawList);

  const parseTimestamp = (dateVal) => {
    if (!dateVal) return 0;
    const ts = new Date(dateVal).getTime();
    return Number.isNaN(ts) ? 0 : ts;
  };

  // Cargar movimientos para el Kardex (con desglose de productos y flujo real de caja)
  const fetchKardexData = async () => {
    setKardexLoading(true);
    try {
      const [ventasRes, comprasRes, syncRes, trasladosRes, ajustesRes] = await Promise.allSettled([
        api.ventas.getAll(1, 300),
        api.compras.getAll(),
        api.sync.pull('2000-01-01'),
        api.traslados.getAll(),
        api.almacenes.getAjustes()
      ]);

      const sales = (ventasRes.status === 'fulfilled' && Array.isArray(ventasRes.value)) ? ventasRes.value : [];
      const purchases = (comprasRes.status === 'fulfilled' && Array.isArray(comprasRes.value)) ? comprasRes.value : [];
      const syncData = (syncRes.status === 'fulfilled' && syncRes.value?.data) ? syncRes.value.data : {};
      const traslados = (trasladosRes.status === 'fulfilled' && Array.isArray(trasladosRes.value)) ? trasladosRes.value : [];
      const ajustes = (ajustesRes.status === 'fulfilled' && Array.isArray(ajustesRes.value)) ? ajustesRes.value : [];

      // Extraer abonos desde sync/pull (con fallback seguro si viene vacío)
      let abonos = Array.isArray(syncData.abonos_clientes)
        ? syncData.abonos_clientes.filter((a) => Number(a.eliminado ?? a.Eliminado ?? 0) !== 1)
        : [];

      if (syncRes.status !== 'fulfilled') {
        const [abonosFallback] = await Promise.allSettled([
          api.abonosClientes.getAll()
        ]);
        if (abonosFallback.status === 'fulfilled' && Array.isArray(abonosFallback.value)) {
          abonos = abonosFallback.value;
        }
      }

      // Emparejar detalles de ventas y compras (por UUID/ID + respaldo por fecha y total para móvil)
      const ventaDetallesMap = matchSyncDetallesToRecords(sales, syncData, 'ventas');
      const compraDetallesMap = matchSyncDetallesToRecords(purchases, syncData, 'compras');

      // Helpers para excluir registros de creación de producto del Kardex (no son entradas/salidas operativas)
      const PRODUCT_CREATION_TYPES = new Set([
        'creacion',
        'creacion_producto',
        'producto_nuevo',
        'stock_inicial',
        'inventario_inicial',
        'alta_producto',
        'inicial',
      ]);
      const PRODUCT_CREATION_REGEX = /\b(creaci[oó]n(?:\s+de\s+producto)?|producto\s+nuevo|alta\s+de\s+producto|stock\s+inicial|inventario\s+inicial|registro\s+inicial|saldo\s+inicial|nuevo\s+producto|al\s+crear)\b/i;
      const PURCHASE_INGRESO_REGEX = /^ingreso\s+por\s+compra\s+a\s+proveedor\s*:\s*(.*)$/i;

      const isProductCreationAjuste = (aj) => {
        const tipo = String(aj?.tipo || '').trim().toLowerCase();
        const motivo = String(aj?.motivo || '').trim();
        return PRODUCT_CREATION_TYPES.has(tipo) || PRODUCT_CREATION_REGEX.test(motivo);
      };

      const isProductCreationCompra = (c) => {
        const tipo = String(c?.tipo || c?.origen || '').trim().toLowerCase();
        if (PRODUCT_CREATION_TYPES.has(tipo)) return true;
        const text = `${c?.concepto || ''} ${c?.productos_resumen || ''} ${c?.notas || ''}`.trim();
        if (PRODUCT_CREATION_REGEX.test(text)) return true;
        const prov = String(c?.proveedor || c?.Proveedor || '').trim();
        return /^(stock\s+inicial|inventario\s+inicial|creaci[oó]n\s+de\s+producto|alta\s+de\s+producto)$/i.test(prov);
      };

      // Agrupar ajustes internos de ingreso por compra para usarlos como respaldo de detalles de compras
      // y evitar duplicarlos como "AJUSTE (+)" separados en el Kardex
      const purchaseAjustesByKey = new Map();
      const compraCountByDayProv = new Map();
      for (const c of purchases) {
        if (!c || isProductCreationCompra(c)) continue;
        const provK = String(c.proveedor || c.Proveedor || 'Proveedor General').trim().toLowerCase();
        const dayK = String(c.fecha || c.created_at || '').trim().slice(0, 10);
        const k = `${dayK}|${provK}`;
        compraCountByDayProv.set(k, (compraCountByDayProv.get(k) || 0) + 1);
      }
      for (const aj of ajustes) {
        if (!aj) continue;
        const m = String(aj.motivo || '').trim().match(PURCHASE_INGRESO_REGEX);
        if (!m) continue;
        const provKey = (m[1] || '').trim().toLowerCase();
        const dayKey = String(aj.fecha || '').trim().slice(0, 10);
        const key = `${dayKey}|${provKey}`;
        if (!purchaseAjustesByKey.has(key)) purchaseAjustesByKey.set(key, []);
        const qty = Math.abs(Number(aj.diferencia) || Number(aj.cantidad) || 0);
        const unitCost = Number(aj.costo_unitario) || 0;
        if (qty > 0) {
          purchaseAjustesByKey.get(key).push({
            id: `ajdet-${aj.uuid || aj.id || Math.random()}`,
            producto_uuid: aj.producto_uuid || null,
            producto: aj.producto_nombre || 'Producto',
            cantidad: qty,
            precio: unitCost,
            total: Math.abs(Number(aj.impacto_costo_usd) || (qty * unitCost)),
            _used: false,
          });
        }
      }

      // Mapa local de almacenes asignados a compras (respaldo si backend aún no retorna almacen_nombre)
      let localCompraAlmacenMap = {};
      try {
        const rawAlm = localStorage.getItem(`optimus360_compras_almacen_${userKey}`);
        if (rawAlm) {
          const parsedAlm = JSON.parse(rawAlm);
          if (parsedAlm && typeof parsedAlm === 'object') localCompraAlmacenMap = parsedAlm;
        }
      } catch (e) {}

      const movements = [];

      // 1. Mapear VENTAS (Salida de mercancía + Ingreso real en caja según inicial pagada)
      for (const v of sales) {
        const totalUsd = Number(v.total ?? v.Total ?? v.total_usd ?? 0) || 0;
        const rawInicial = v.inicial !== undefined && v.inicial !== null ? Number(v.inicial) : totalUsd;
        const inicialUsd = Math.min(totalUsd, Math.max(0, Number.isNaN(rawInicial) ? totalUsd : rawInicial));
        const pendienteUsd = Math.max(0, totalUsd - inicialUsd);
        const isFiado = pendienteUsd > 0.009;

        const rawDetalles =
          (Array.isArray(v.detalles) && v.detalles.length > 0 && v.detalles) ||
          (Array.isArray(v.items) && v.items.length > 0 && v.items) ||
          (Array.isArray(v.venta_detalles) && v.venta_detalles.length > 0 && v.venta_detalles) ||
          (ventaDetallesMap.get(String(v.uuid || '').toLowerCase()) ||
           ventaDetallesMap.get(String(v.id || '').toLowerCase()) ||
           []);
        const serverDetalles = normalizeDetalles(rawDetalles);
        const cachedDetalles = normalizeDetalles(lookupDetailsFromCache('ventas', v, userKey));
        const structuredDetalles = cachedDetalles.length > serverDetalles.length ? cachedDetalles : serverDetalles;
        const detalles =
          structuredDetalles.length > 0
            ? structuredDetalles
            : parseResumenToLineItems(v.productos_resumen || v.concepto);
        const totalUnidades = detalles.length > 0
          ? detalles.reduce((acc, d) => acc + (Number(d.cantidad) || 0), 0)
          : (Number(v.total_cantidad) || 0);
        const productosResumen = detalles.length > 0
          ? detalles.map((d) => `${d.cantidad}x ${d.producto}`).join(', ')
          : (v.productos_resumen || v.concepto || 'Venta en mostrador');

        movements.push({
          id: `v-${v.uuid || v.id}`,
          rawUuid: v.uuid || null,
          rawId: v.id || null,
          needsDetailFetch: structuredDetalles.length === 0 && Boolean(v.uuid || v.id),
          categoria: 'ventas',
          tipo: isFiado ? 'VENTA FIADA' : 'VENTA',
          subtipo: isFiado
            ? (inicialUsd > 0 ? 'Crédito con pago inicial' : 'Venta 100% a crédito (Fiado)')
            : 'Venta al contado',
          fecha: v.fecha || v.created_at || 'Reciente',
          timestamp: parseTimestamp(v.fecha || v.created_at),
          comprobante: v.id ? `#V-${String(v.id).padStart(4, '0')}` : `#V-${String(v.uuid || '').substring(0, 6)}`,
          tercero: v.cliente || 'Consumidor Final',
          rolTercero: 'Cliente',
          detalles,
          productosResumen,
          totalUnidades,
          stockDelta: totalUnidades > 0 ? -totalUnidades : 0,
          afectaStock: true,
          isFiado,
          montoFacturaUsd: totalUsd,
          inicialUsd,
          pendienteUsd,
          montoCajaUsd: inicialUsd,
          montoCajaBs: inicialUsd * bcvRate,
          montoFacturaBs: totalUsd * bcvRate,
          signo: inicialUsd > 0 ? '+' : '',
          badgeColor: isFiado
            ? 'bg-amber-100 text-amber-900 border-amber-300'
            : 'bg-emerald-100 text-emerald-800 border-emerald-300',
          explicacion: isFiado
            ? `Factura emitida por $${totalUsd.toFixed(2)}. En caja ingresaron $${inicialUsd.toFixed(2)} como inicial y quedaron $${pendienteUsd.toFixed(2)} pendientes por cobrar (los abonos futuros aparecerán aparte sin duplicar esta factura).`
            : `Venta cobrada al contado por $${totalUsd.toFixed(2)}. Descuenta el stock vendido e ingresa el monto total en caja.`
        });
      }

      // 2. Mapear COMPRAS (Entrada de mercancía + Egreso de caja según inicial pagada)
      for (const c of purchases) {
        if (!c || isProductCreationCompra(c)) continue;
        const totalUsd = Number(c.total ?? c.Total ?? c.monto ?? 0) || 0;
        const rawInicial = c.inicial !== undefined && c.inicial !== null ? Number(c.inicial) : totalUsd;
        const inicialUsd = Math.min(totalUsd, Math.max(0, Number.isNaN(rawInicial) ? totalUsd : rawInicial));
        const pendienteUsd = Math.max(0, totalUsd - inicialUsd);
        const isCredito = pendienteUsd > 0.009;
        const provNombre = c.proveedor || c.Proveedor || 'Proveedor General';
        const fechaCompra = c.fecha || c.created_at || 'Reciente';

        const rawDetalles =
          (Array.isArray(c.detalles) && c.detalles.length > 0 && c.detalles) ||
          (Array.isArray(c.items) && c.items.length > 0 && c.items) ||
          (Array.isArray(c.compra_detalles) && c.compra_detalles.length > 0 && c.compra_detalles) ||
          (Array.isArray(c.productos) && c.productos.length > 0 && c.productos) ||
          (compraDetallesMap.get(String(c.uuid || '').toLowerCase()) ||
           compraDetallesMap.get(String(c.id || '').toLowerCase()) ||
           []);
        const serverDetalles = normalizeDetalles(rawDetalles);
        const cachedDetalles = normalizeDetalles(lookupDetailsFromCache('compras', c, userKey));
        const structuredDetalles = cachedDetalles.length > serverDetalles.length ? cachedDetalles : serverDetalles;

        let detalles =
          structuredDetalles.length > 0
            ? structuredDetalles
            : parseResumenToLineItems(c.productos_resumen || c.concepto);

        if (detalles.length === 0) {
          const ajFallbackKey = `${String(fechaCompra).trim().slice(0, 10)}|${provNombre.trim().toLowerCase()}`;
          const ajItems = purchaseAjustesByKey.get(ajFallbackKey);
          if (Array.isArray(ajItems) && ajItems.length > 0) {
            const unusedAj = ajItems.filter((it) => !it._used);
            const sameDayProvCount = compraCountByDayProv.get(ajFallbackKey) || 1;
            if (unusedAj.length > 0) {
              if (sameDayProvCount === 1) {
                unusedAj.forEach((it) => { it._used = true; });
                detalles = normalizeDetalles(unusedAj);
              } else if (totalUsd > 0) {
                const exactSingle = unusedAj.find((it) => Math.abs((Number(it.total) || 0) - totalUsd) <= 0.15);
                if (exactSingle) {
                  exactSingle._used = true;
                  detalles = normalizeDetalles([exactSingle]);
                } else {
                  const sumUnused = unusedAj.reduce((acc, it) => acc + (Number(it.total) || 0), 0);
                  if (Math.abs(sumUnused - totalUsd) <= 0.25) {
                    unusedAj.forEach((it) => { it._used = true; });
                    detalles = normalizeDetalles(unusedAj);
                  }
                }
              }
            }
          }
        }

        const rawTotalUnidades = detalles.length > 0
          ? detalles.reduce((acc, d) => acc + (Number(d.cantidad) || 0), 0)
          : (Number(c.total_cantidad ?? c.cantidad ?? 0) || 0);
        const totalUnidades = Number(rawTotalUnidades.toFixed(2));
        const productosResumen = detalles.length > 0
          ? detalles.map((d) => `${d.cantidad}x ${d.producto}`).join(', ')
          : (c.productos_resumen || c.concepto || 'Reposición / Factura de compra');

        const compraFpKey = buildRecordFingerprint('compras', {
          tercero: provNombre,
          total: totalUsd,
          fecha: fechaCompra,
        }).toLowerCase();
        const cachedAlm =
          (c.uuid && localCompraAlmacenMap[String(c.uuid).toLowerCase()]) ||
          (c.id && localCompraAlmacenMap[String(c.id).toLowerCase()]) ||
          (compraFpKey && localCompraAlmacenMap[compraFpKey]) ||
          null;
        const almacenNombre = c.almacen_nombre || cachedAlm?.almacen_nombre || '';

        movements.push({
          id: `c-${c.uuid || c.id}`,
          rawUuid: c.uuid || null,
          rawId: c.id || null,
          needsDetailFetch: structuredDetalles.length === 0 && Boolean(c.uuid || c.id),
          categoria: 'compras',
          tipo: isCredito ? 'COMPRA CRÉDITO' : 'COMPRA',
          subtipo: isCredito ? 'Entrada de mercancía a crédito' : 'Entrada de inventario / Compra',
          fecha: fechaCompra,
          timestamp: parseTimestamp(fechaCompra),
          comprobante: c.id ? `#C-${String(c.id).padStart(4, '0')}` : `#C-${String(c.uuid || '').substring(0, 6)}`,
          tercero: provNombre,
          rolTercero: 'Proveedor',
          almacenNombre,
          detalles,
          productosResumen,
          totalUnidades,
          stockDelta: totalUnidades > 0 ? totalUnidades : 0,
          afectaStock: true,
          isFiado: isCredito,
          montoFacturaUsd: totalUsd,
          inicialUsd,
          pendienteUsd,
          montoCajaUsd: inicialUsd,
          montoCajaBs: inicialUsd * bcvRate,
          montoFacturaBs: totalUsd * bcvRate,
          signo: inicialUsd > 0 ? '-' : '',
          badgeColor: 'bg-rose-100 text-rose-800 border-rose-300',
          explicacion: isCredito
            ? `Compra de mercancía por $${totalUsd.toFixed(2)}. Se pagaron $${inicialUsd.toFixed(2)} al momento y quedaron $${pendienteUsd.toFixed(2)} pendientes al proveedor.`
            : `Compra de mercancía pagada al proveedor por $${totalUsd.toFixed(2)}. Suma unidades al inventario${almacenNombre ? ` (${almacenNombre})` : ''} y registra el egreso de caja.`
        });
      }

      // 3. Mapear ABONOS DE CLIENTES (Solo flujo de caja: cobro de deuda fiada, NO mueve stock)
      for (const a of abonos) {
        const montoUsd = Number(a.monto ?? a.Monto ?? 0) || 0;
        if (montoUsd > 0) {
          const fechaAbono = a.fecha || a.Fecha || 'Reciente';
          const clienteNombre = a.cliente || a.Cliente || 'Cliente Registrado';
          const abonoId = a.uuid || a.id || a.IDAbono || '';
          movements.push({
            id: `a-${abonoId}`,
            categoria: 'abonos',
            tipo: 'ABONO CLIENTE',
            subtipo: 'Cobro de deuda (Libreta / Fiado)',
            fecha: fechaAbono,
            timestamp: parseTimestamp(fechaAbono),
            comprobante: `#AB-${String(abonoId).substring(0, 6)}`,
            tercero: clienteNombre,
            rolTercero: 'Cliente (Libreta)',
            detalles: [],
            productosResumen: 'Abono a cuenta fiada',
            totalUnidades: 0,
            stockDelta: 0,
            afectaStock: false,
            isFiado: false,
            montoFacturaUsd: montoUsd,
            inicialUsd: montoUsd,
            pendienteUsd: 0,
            montoCajaUsd: montoUsd,
            montoCajaBs: montoUsd * bcvRate,
            montoFacturaBs: montoUsd * bcvRate,
            signo: '+',
            badgeColor: 'bg-blue-100 text-blue-800 border-blue-300',
            explicacion: `Pago o abono de $${montoUsd.toFixed(2)} recibido de "${clienteNombre}" para reducir su deuda fiada. Suma dinero real a tu caja sin volver a descontar productos del inventario.`
          });
        }
      }

      // 4. Mapear TRASLADOS ENTRE ALMACENES (Movimiento interno entre locales, NO afecta caja ni stock global)
      for (const tr of traslados) {
        if (!tr || tr.estado === 'anulado') continue;
        const detallesTr = Array.isArray(tr.items)
          ? tr.items.map((it) => ({
              producto: it.producto_nombre || 'Producto',
              cantidad: Number(it.cantidad) || 0,
              precio: Number(it.precio_unitario) || 0,
              total: (Number(it.cantidad) || 0) * (Number(it.precio_unitario) || 0),
            }))
          : [];
        const totalUnidadesTr = Number(tr.total_unidades) || detallesTr.reduce((acc, d) => acc + d.cantidad, 0);
        const valorUsd = Number(tr.valor_venta_usd) || 0;
        const isTransit = tr.estado === 'en_transito';
        movements.push({
          id: `tr-${tr.uuid}`,
          categoria: 'traslados',
          tipo: isTransit ? 'TRASLADO EN TRÁNSITO' : 'TRASLADO ALMACÉN',
          subtipo: `${tr.almacen_origen_nombre} → ${tr.almacen_destino_nombre}`,
          fecha: tr.fecha || 'Reciente',
          timestamp: parseTimestamp(tr.fecha),
          comprobante: `#${tr.codigo || 'TR'}`,
          tercero: `${tr.almacen_origen_nombre} → ${tr.almacen_destino_nombre}`,
          rolTercero: 'Movimiento Interno',
          detalles: detallesTr,
          productosResumen: detallesTr.length > 0
            ? detallesTr.map((d) => `${d.cantidad}x ${d.producto}`).join(', ')
            : 'Traslado entre locales',
          totalUnidades: totalUnidadesTr,
          stockDelta: 0,
          afectaStock: false,
          isFiado: false,
          montoFacturaUsd: valorUsd,
          inicialUsd: 0,
          pendienteUsd: 0,
          montoCajaUsd: 0,
          montoCajaBs: 0,
          montoFacturaBs: valorUsd * bcvRate,
          signo: '',
          badgeColor: isTransit
            ? 'bg-amber-100 text-amber-900 border-amber-300'
            : 'bg-indigo-100 text-indigo-800 border-indigo-300',
          explicacion: isTransit
            ? `Traslado interno en tránsito desde "${tr.almacen_origen_nombre}" hacia "${tr.almacen_destino_nombre}" por ${totalUnidadesTr} unidades. No afecta caja ni inventario global.`
            : `Traslado interno completado desde "${tr.almacen_origen_nombre}" hacia "${tr.almacen_destino_nombre}" por ${totalUnidadesTr} unidades. No afecta caja ni inventario global.`
        });
      }

      // 5. Mapear AJUSTES / MERMAS / CONTEO FÍSICO (Afecta stock con motivo auditado, NO afecta flujo de caja)
      const ajLabelMap = {
        merma: 'MERMA',
        vencimiento: 'VENCIMIENTO',
        rotura: 'ROTURA',
        conteo_fisico: 'CONTEO FÍSICO',
        ajuste_positivo: 'AJUSTE (+)',
        ajuste_negativo: 'AJUSTE (-)',
      };
      for (const aj of ajustes) {
        if (!aj) continue;
        // Excluir altas/creaciones de producto (no son movimientos) e ingresos ya registrados en Compras
        if (isProductCreationAjuste(aj) || PURCHASE_INGRESO_REGEX.test(String(aj.motivo || '').trim())) continue;
        const diff = Number(aj.diferencia) || 0;
        const impactoUsd = Math.abs(Number(aj.impacto_costo_usd) || 0);
        const tipoLabel = ajLabelMap[aj.tipo] || 'AJUSTE INVENTARIO';
        movements.push({
          id: `aj-${aj.uuid}`,
          categoria: 'ajustes',
          tipo: tipoLabel,
          subtipo: `${aj.almacen_nombre || 'Almacén'} • ${aj.motivo || 'Ajuste de inventario'}`,
          fecha: aj.fecha || 'Reciente',
          timestamp: parseTimestamp(aj.fecha),
          comprobante: `#${aj.codigo || 'AJ'}`,
          tercero: aj.almacen_nombre || 'Almacén',
          rolTercero: `Por ${aj.responsable || 'Administrador'}`,
          detalles: [{
            producto: aj.producto_nombre || 'Producto',
            cantidad: Math.abs(diff),
            precio: Number(aj.costo_unitario) || 0,
            total: impactoUsd,
          }],
          productosResumen: `${diff > 0 ? '+' : ''}${diff}x ${aj.producto_nombre} (${aj.motivo})`,
          totalUnidades: Math.abs(diff),
          stockDelta: diff,
          afectaStock: true,
          isFiado: false,
          montoFacturaUsd: impactoUsd,
          inicialUsd: 0,
          pendienteUsd: 0,
          montoCajaUsd: 0,
          montoCajaBs: 0,
          montoFacturaBs: impactoUsd * bcvRate,
          signo: '',
          badgeColor: diff < 0
            ? 'bg-amber-100 text-amber-900 border-amber-300'
            : 'bg-teal-100 text-teal-900 border-teal-300',
          explicacion: `${tipoLabel} en "${aj.almacen_nombre}": ${aj.producto_nombre} pasó de ${aj.cantidad_anterior} a ${aj.cantidad_nueva} uds (${diff > 0 ? '+' : ''}${diff} uds). Motivo: "${aj.motivo}". No altera caja.`
        });
      }

      // Ordenar por fecha cronológica descendente (más recientes primero)
      movements.sort((a, b) => b.timestamp - a.timestamp);
      setKardexMovements(movements);

      // Enriquecer en segundo plano los movimientos recientes sin desglose (ventas en caja y compras por separado)
      const pendingVentas = movements
        .filter((m) => m.needsDetailFetch && m.categoria === 'ventas')
        .slice(0, 15);
      const pendingCompras = movements
        .filter((m) => m.needsDetailFetch && m.categoria === 'compras')
        .slice(0, 15);
      const pendingDetails = [...pendingCompras, ...pendingVentas];
      if (pendingDetails.length > 0) {
        Promise.allSettled(
          pendingDetails.map(async (m) => {
            const target = m.rawUuid || m.rawId;
            if (!target) return null;
            const detailData =
              m.categoria === 'ventas'
                ? await api.ventas.getById(target)
                : await api.compras.getById(target);
            const raw =
              (Array.isArray(detailData?.detalles) && detailData.detalles) ||
              (Array.isArray(detailData?.items) && detailData.items) ||
              (Array.isArray(detailData?.venta_detalles) && detailData.venta_detalles) ||
              (Array.isArray(detailData?.compra_detalles) && detailData.compra_detalles) ||
              (Array.isArray(detailData?.productos) && detailData.productos) ||
              [];
            const norm = normalizeDetalles(raw);
            if (norm.length > 0) {
              saveDetailsToCache(
                m.categoria,
                [
                  m.rawUuid,
                  m.rawId,
                  buildRecordFingerprint(m.categoria, {
                    tercero: m.tercero,
                    total: m.montoFacturaUsd,
                    fecha: m.fecha,
                  }),
                ],
                norm,
                userKey
              );
              return { id: m.id, detalles: norm };
            }
            return null;
          })
        ).then((results) => {
          const updates = new Map();
          for (const r of results) {
            if (r.status === 'fulfilled' && r.value) {
              updates.set(r.value.id, r.value.detalles);
            }
          }
          if (updates.size > 0) {
            setKardexMovements((prev) =>
              prev.map((m) => {
                const det = updates.get(m.id);
                if (!det) return m;
                const totalUnidades = Number(
                  det.reduce((acc, d) => acc + (Number(d.cantidad) || 0), 0).toFixed(2)
                );
                return {
                  ...m,
                  detalles: det,
                  needsDetailFetch: false,
                  totalUnidades,
                  stockDelta: m.categoria === 'ventas' ? -totalUnidades : totalUnidades,
                  productosResumen: det.map((d) => `${d.cantidad}x ${d.producto}`).join(', '),
                };
              })
            );
          }
        });
      }
    } catch (e) {
      console.error('Error cargando kardex:', e);
    } finally {
      setKardexLoading(false);
    }
  };

  const handleSelectMovement = async (m) => {
    setSelectedMovement(m);
    if (!m.needsDetailFetch || (m.categoria !== 'ventas' && m.categoria !== 'compras')) {
      return;
    }
    const target = m.rawUuid || m.rawId;
    if (!target) return;

    setLoadingMovementDetail(true);
    try {
      const detailData =
        m.categoria === 'ventas'
          ? await api.ventas.getById(target)
          : await api.compras.getById(target);
      const raw =
        (Array.isArray(detailData?.detalles) && detailData.detalles) ||
        (Array.isArray(detailData?.items) && detailData.items) ||
        (Array.isArray(detailData?.venta_detalles) && detailData.venta_detalles) ||
        (Array.isArray(detailData?.compra_detalles) && detailData.compra_detalles) ||
        (Array.isArray(detailData?.productos) && detailData.productos) ||
        [];
      const norm = normalizeDetalles(raw);
      if (norm.length > 0) {
        const totalUnidades = norm.reduce((acc, d) => acc + (Number(d.cantidad) || 0), 0);
        const enriched = {
          ...m,
          detalles: norm,
          needsDetailFetch: false,
          totalUnidades,
          stockDelta: m.categoria === 'ventas' ? -totalUnidades : totalUnidades,
          productosResumen: norm.map((d) => `${d.cantidad}x ${d.producto}`).join(', '),
        };
        saveDetailsToCache(
          m.categoria,
          [
            m.rawUuid,
            m.rawId,
            buildRecordFingerprint(m.categoria, {
              tercero: m.tercero,
              total: m.montoFacturaUsd,
              fecha: m.fecha,
            }),
          ],
          norm,
          userKey
        );
        setSelectedMovement((curr) => (curr && curr.id === m.id ? enriched : curr));
        setKardexMovements((prev) => prev.map((item) => (item.id === m.id ? enriched : item)));
      }
    } catch (e) {
    } finally {
      setLoadingMovementDetail(false);
    }
  };

  useEffect(() => {
    fetchStock();
    fetchKardexData();

    const handleRefresh = () => {
      fetchStock();
      fetchKardexData();
    };
    window.addEventListener('optimus:inventory_updated', handleRefresh);
    window.addEventListener('optimus:data_updated', handleRefresh);
    return () => {
      window.removeEventListener('optimus:inventory_updated', handleRefresh);
      window.removeEventListener('optimus:data_updated', handleRefresh);
    };
  }, []);

  const handleAddStock = async (prod, amount) => {
    const current = Number(prod.cantidad) || 0;
    const next = current + amount;
    setUpdatingId(prod.uuid || prod.id);

    try {
      if (prod.id || prod.uuid) {
        await api.productos.update(prod.id || prod.uuid, { nombre: prod.nombre, cantidad: next });
      }
      setProducts(prev => prev.map(p => {
        if ((p.uuid || p.id) === (prod.uuid || prod.id)) {
          return { ...p, cantidad: next };
        }
        return p;
      }));
      showNotification(`Stock de "${prod.nombre}" actualizado a ${next} unidades.`);
      fetchKardexData();
    } catch (err) {
      showNotification(err.message || 'Error al actualizar el stock.', 'error');
    } finally {
      setUpdatingId(null);
    }
  };

  const handleOpenQuickEdit = (prod) => {
    setEditingPricingProd(prod);
    setQuickCost(prod.costo !== undefined && prod.costo !== null && Number(prod.costo) > 0 ? String(prod.costo) : '');
    setQuickPrice(prod.precio !== undefined && prod.precio !== null && Number(prod.precio) > 0 ? String(prod.precio) : '');
    setQuickStock(prod.cantidad !== undefined && prod.cantidad !== null ? String(prod.cantidad) : '0');
  };

  const handleSaveQuickEdit = async (e) => {
    e.preventDefault();
    if (!editingPricingProd) return;
    setSavingQuickEdit(true);
    try {
      const targetId = editingPricingProd.id || editingPricingProd.uuid;
      const nextCost = Math.max(0, parseFloat(quickCost) || 0);
      const nextPrice = Math.max(0, parseFloat(quickPrice) || 0);
      const nextStock = Math.max(0, parseFloat(quickStock) || 0);

      await api.productos.update(targetId, {
        nombre: editingPricingProd.nombre,
        costo: nextCost,
        precio: nextPrice,
        cantidad: nextStock,
      });

      setProducts((prev) =>
        prev.map((p) => {
          if ((p.uuid || p.id) === (editingPricingProd.uuid || editingPricingProd.id)) {
            return { ...p, costo: nextCost, precio: nextPrice, cantidad: nextStock };
          }
          return p;
        })
      );

      showNotification(`Precio y stock de "${editingPricingProd.nombre}" actualizados.`);
      setEditingPricingProd(null);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('optimus:inventory_updated'));
        window.dispatchEvent(new Event('optimus:data_updated'));
      }
    } catch (err) {
      showNotification(err.message || 'No se pudo actualizar el producto.', 'error');
    } finally {
      setSavingQuickEdit(false);
    }
  };

  const filteredProducts = products.filter(s => {
    const name = s.nombre || '';
    const desc = s.descripcion || '';
    const cat = s.categoria || '';
    const term = search.toLowerCase();
    return name.toLowerCase().includes(term) || desc.toLowerCase().includes(term) || cat.toLowerCase().includes(term);
  });

  const lowStockCount = products.filter(s => {
    const stock = Number(s.cantidad) || 0;
    const min = Number(s.minimo) || 5;
    return stock <= min * 1.5;
  }).length;

  // Conteos por categoría para filtros del Kardex
  const kardexCounts = {
    todos: kardexMovements.length,
    ventas: kardexMovements.filter((m) => m.categoria === 'ventas').length,
    abonos: kardexMovements.filter((m) => m.categoria === 'abonos').length,
    compras: kardexMovements.filter((m) => m.categoria === 'compras').length,
    traslados: kardexMovements.filter((m) => m.categoria === 'traslados').length,
    ajustes: kardexMovements.filter((m) => m.categoria === 'ajustes').length,
  };

  // Filtrado de Kardex (incluye búsqueda por nombre de producto)
  const filteredKardex = kardexMovements.filter((m) => {
    if (kardexFilter !== 'todos' && m.categoria !== kardexFilter) return false;
    if (kardexSearch) {
      const term = kardexSearch.toLowerCase();
      const matchesProduct = Array.isArray(m.detalles) && m.detalles.some((d) =>
        String(d.producto || '').toLowerCase().includes(term)
      );
      return (
        matchesProduct ||
        String(m.productosResumen || '').toLowerCase().includes(term) ||
        String(m.tercero || '').toLowerCase().includes(term) ||
        String(m.comprobante || '').toLowerCase().includes(term) ||
        String(m.fecha || '').toLowerCase().includes(term) ||
        String(m.tipo || '').toLowerCase().includes(term) ||
        String(m.subtipo || '').toLowerCase().includes(term)
      );
    }
    return true;
  });

  // Métricas reales del Kardex (evita doble conteo en ventas fiadas + abonos)
  const ventasMovs = kardexMovements.filter((m) => m.categoria === 'ventas');
  const abonosMovs = kardexMovements.filter((m) => m.categoria === 'abonos');
  const comprasMovs = kardexMovements.filter((m) => m.categoria === 'compras');

  const ingresosVentasCajaUsd = ventasMovs.reduce((a, b) => a + b.montoCajaUsd, 0);
  const totalAbonosUsd = abonosMovs.reduce((a, b) => a + b.montoCajaUsd, 0);
  const ingresosCajaUsd = ingresosVentasCajaUsd + totalAbonosUsd;

  const totalFiadoEmitidoUsd = ventasMovs.reduce((a, b) => a + b.pendienteUsd, 0);
  const porCobrarUsd = Math.max(0, totalFiadoEmitidoUsd - totalAbonosUsd);

  const totalComprasCajaUsd = comprasMovs.reduce((a, b) => a + b.montoCajaUsd, 0);
  const egresosCajaUsd = totalComprasCajaUsd;

  const balanceNetoUsd = ingresosCajaUsd - egresosCajaUsd;
  const unidadesVendidas = ventasMovs.reduce((a, b) => a + (Number(b.totalUnidades) || 0), 0);
  const unidadesCompradas = comprasMovs.reduce((a, b) => a + (Number(b.totalUnidades) || 0), 0);

  return (
    <div className="space-y-6">
      
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white/95 backdrop-blur-xs p-5 sm:p-6 rounded-3xl border border-slate-200/80 shadow-xs">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-base font-extrabold text-slate-900">Control de Inventario & Kardex</h2>
            <span className="w-2 h-2 rounded-full bg-purple-500 animate-pulse" />
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Monitoreo en tiempo real de existencias, flujo de mercancía, ventas e ingresos (BCV: <strong>Bs. {bcvRate.toFixed(2)}</strong>)
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <button
            onClick={() => {
              fetchStock();
              fetchKardexData();
            }}
            disabled={loading || kardexLoading}
            className="p-2.5 text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-2xl transition-all cursor-pointer"
            title="Actualizar inventario y kardex"
          >
            <RefreshCw className={`w-4 h-4 ${(loading || kardexLoading) ? 'animate-spin' : ''}`} />
          </button>

          <button
            type="button"
            onClick={() => setShowImportModal(true)}
            className="px-4 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-2xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all shadow-md shadow-blue-500/20 hover:shadow-lg hover:shadow-blue-500/30 shrink-0 cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            <span>Importar Excel / CSV</span>
          </button>

          <span className="text-xs font-bold px-3 py-2 rounded-2xl bg-amber-50 text-amber-900 border border-amber-200/80 flex items-center gap-1.5 shadow-2xs">
            <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0" />
            <span>{lowStockCount} artículos por agotarse</span>
          </span>
        </div>
      </div>

      {/* Tabs Selector: Existencias vs Kardex */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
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
          <span>Existencias de Productos</span>
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-mono ${
            activeTab === 'stock' ? 'bg-white/20 text-white' : 'bg-slate-100 text-slate-700'
          }`}>
            {products.length}
          </span>
        </button>

        <button
          type="button"
          onClick={() => {
            setActiveTab('kardex');
            fetchKardexData();
          }}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs font-bold transition-all cursor-pointer ${
            activeTab === 'kardex'
              ? 'bg-gradient-to-r from-blue-600 to-indigo-600 text-white shadow-md shadow-blue-500/20'
              : 'bg-white hover:bg-slate-100 text-slate-600 border border-slate-200'
          }`}
        >
          <FileText className="w-4 h-4" />
          <span>Kardex de Movimientos (Ventas e Ingresos)</span>
          <span className="px-2 py-0.5 rounded-full text-[10px] bg-emerald-100 text-emerald-800 font-extrabold font-mono">
            En vivo
          </span>
        </button>
      </div>

      {/* VISTA 1: EXISTENCIAS DE PRODUCTOS */}
      {activeTab === 'stock' && (
        <div className="space-y-4">
          {/* Search Input */}
          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Buscar producto en stock por nombre o categoría..."
              className="w-full bg-white border border-slate-300/80 rounded-2xl pl-10 pr-4 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 shadow-2xs"
            />
          </div>

          {/* Stock Table */}
          <div className="bg-white/95 backdrop-blur-xs rounded-3xl border border-slate-200/80 overflow-hidden shadow-xs">
            {loading ? (
              <div className="p-12 text-center flex flex-col items-center justify-center gap-3 text-slate-400 text-xs">
                <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
                <span>Cargando inventario...</span>
              </div>
            ) : filteredProducts.length === 0 ? (
              <div className="p-12 text-center text-slate-500 text-xs flex flex-col items-center justify-center gap-2">
                <Boxes className="w-8 h-8 text-slate-300" />
                <p className="font-bold text-slate-700 text-sm">No hay productos registrados en el inventario</p>
                <p className="text-slate-400">Registra productos en el catálogo para monitorear sus existencias.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200/80 text-slate-500 text-[11px] font-bold uppercase tracking-wider">
                    <tr>
                      <th className="py-3.5 px-5">Producto</th>
                      <th className="py-3.5 px-4">Categoría</th>
                      <th className="py-3.5 px-4">Stock Actual</th>
                      <th className="py-3.5 px-4">Precio Venta</th>
                      <th className="py-3.5 px-4">Estado</th>
                      <th className="py-3.5 px-5 text-right">Ajuste / Reposición Rápida</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredProducts.map((p) => {
                      const stock = Number(p.cantidad) || 0;
                      const min = Number(p.minimo) || 5;
                      const isCritical = stock <= 0;
                      const isLow = stock > 0 && stock <= min;
                      const isUpdating = updatingId === (p.uuid || p.id);

                      return (
                        <tr key={p.uuid || p.id} className="hover:bg-slate-50/80 transition-colors">
                          <td className="py-3.5 px-5">
                            <span className="font-bold text-slate-900 block">{p.nombre}</span>
                            {p.descripcion && (
                              <span className="text-[10px] text-slate-400 font-mono block truncate max-w-xs">
                                {p.descripcion}
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-4">
                            <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold border bg-slate-50 text-slate-700 border-slate-200">
                              {p.categoria || 'General'}
                            </span>
                          </td>
                          <td className="py-3.5 px-4">
                            <span className={`px-2.5 py-1 rounded-xl text-xs font-mono font-extrabold ${
                              isCritical 
                                ? 'bg-rose-100 text-rose-800 border border-rose-300' 
                                : isLow 
                                  ? 'bg-amber-100 text-amber-800 border border-amber-300' 
                                  : 'bg-emerald-100 text-emerald-800 border border-emerald-300'
                            }`}>
                              {stock} uds
                            </span>
                          </td>
                          <td className="py-3.5 px-4 font-mono font-bold text-slate-900">
                            <button
                              type="button"
                              onClick={() => handleOpenQuickEdit(p)}
                              className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-lg transition-colors cursor-pointer ${
                                Number(p.precio || 0) <= 0
                                  ? 'bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100'
                                  : 'hover:bg-blue-50 hover:text-blue-700'
                              }`}
                              title="Clic para editar precio, costo o stock"
                            >
                              <span>${Number(p.precio || 0).toFixed(2)}</span>
                              {Number(p.precio || 0) <= 0 && (
                                <span className="text-[10px] font-sans font-bold">Sin precio</span>
                              )}
                              <Edit2 className="w-3 h-3 opacity-60" />
                            </button>
                          </td>
                          <td className="py-3.5 px-4">
                            {isCritical ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-rose-50 text-rose-700 border border-rose-200">
                                <AlertTriangle className="w-3 h-3 text-rose-600" />
                                <span>Agotado</span>
                              </span>
                            ) : isLow ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-50 text-amber-700 border border-amber-200">
                                <AlertTriangle className="w-3 h-3 text-amber-600" />
                                <span>Stock Bajo</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-emerald-50 text-emerald-700 border border-emerald-200">
                                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                <span>Óptimo</span>
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-5 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              {isUpdating ? (
                                <Loader2 className="w-4 h-4 animate-spin text-blue-600" />
                              ) : (
                                <>
                                  <button
                                    onClick={() => handleAddStock(p, 5)}
                                    className="px-2.5 py-1 text-[11px] font-bold text-blue-700 bg-blue-50 hover:bg-blue-100 border border-blue-200/80 rounded-lg transition-colors cursor-pointer"
                                    title="Sumar 5 unidades al stock"
                                  >
                                    +5
                                  </button>
                                  <button
                                    onClick={() => handleAddStock(p, 10)}
                                    className="px-2.5 py-1 text-[11px] font-bold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 border border-indigo-200/80 rounded-lg transition-colors cursor-pointer"
                                    title="Sumar 10 unidades al stock"
                                  >
                                    +10
                                  </button>
                                  <button
                                    onClick={() => handleAddStock(p, 20)}
                                    className="px-2.5 py-1 text-[11px] font-bold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 border border-emerald-200/80 rounded-lg transition-colors cursor-pointer"
                                    title="Sumar 20 unidades al stock"
                                  >
                                    +20
                                  </button>
                                </>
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

      {/* VISTA 2: KARDEX DE MOVIMIENTOS (PRODUCTOS, VENTAS Y FLUJO DE CAJA) */}
      {activeTab === 'kardex' && (
        <div className="space-y-4">
          
          {/* Métricas Principales del Kardex */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            
            {/* Card 1: Ingresos Reales en Caja */}
            <div className="p-4 bg-gradient-to-br from-emerald-50 via-white to-white rounded-3xl border border-emerald-200 shadow-xs">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-800">
                  Ingresos en Caja
                </span>
                <div className="w-8 h-8 rounded-xl bg-emerald-500 text-white flex items-center justify-center shadow-xs">
                  <ArrowUpRight className="w-4 h-4" />
                </div>
              </div>
              <div className="text-lg font-mono font-extrabold text-slate-900">
                ${ingresosCajaUsd.toFixed(2)}
              </div>
              <div className="text-[11px] font-mono font-bold text-emerald-800 mt-0.5">
                Bs. {(ingresosCajaUsd * bcvRate).toLocaleString('es-VE', { minimumFractionDigits: 2 })}
              </div>
              <div className="mt-2 pt-2 border-t border-emerald-100/80 flex flex-wrap items-center gap-1.5 text-[10px]">
                <span className="text-slate-500 font-medium">
                  Ventas: <strong className="text-slate-700">${ingresosVentasCajaUsd.toFixed(2)}</strong>
                </span>
                <span className="text-slate-300">•</span>
                <span className="text-blue-700 font-medium">
                  Abonos: <strong>${totalAbonosUsd.toFixed(2)}</strong>
                </span>
                {porCobrarUsd > 0.009 && (
                  <span className="px-1.5 py-0.5 rounded-md bg-amber-100 text-amber-900 font-bold">
                    Por cobrar: ${porCobrarUsd.toFixed(2)}
                  </span>
                )}
              </div>
            </div>

            {/* Card 2: Egresos Reales de Caja */}
            <div className="p-4 bg-gradient-to-br from-rose-50 via-white to-white rounded-3xl border border-rose-200 shadow-xs">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-rose-800">
                  Egresos de Caja
                </span>
                <div className="w-8 h-8 rounded-xl bg-rose-500 text-white flex items-center justify-center shadow-xs">
                  <ArrowDownLeft className="w-4 h-4" />
                </div>
              </div>
              <div className="text-lg font-mono font-extrabold text-slate-900">
                ${egresosCajaUsd.toFixed(2)}
              </div>
              <div className="text-[11px] font-mono font-bold text-rose-800 mt-0.5">
                Bs. {(egresosCajaUsd * bcvRate).toLocaleString('es-VE', { minimumFractionDigits: 2 })}
              </div>
              <div className="mt-2 pt-2 border-t border-rose-100/80 text-[10px] text-slate-500 font-medium">
                {comprasMovs.length} {comprasMovs.length === 1 ? 'compra registrada' : 'compras registradas'}
              </div>
            </div>

            {/* Card 3: Balance Neto Real */}
            <div className={`p-4 bg-gradient-to-br from-white to-slate-50 rounded-3xl border shadow-xs ${
              balanceNetoUsd >= 0 ? 'border-emerald-200' : 'border-rose-200'
            }`}>
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">
                  Balance Neto Real
                </span>
                <div className={`w-8 h-8 rounded-xl text-white flex items-center justify-center shadow-xs ${
                  balanceNetoUsd >= 0 ? 'bg-emerald-600' : 'bg-rose-600'
                }`}>
                  <DollarSign className="w-4 h-4" />
                </div>
              </div>
              <div className={`text-lg font-mono font-extrabold ${balanceNetoUsd >= 0 ? 'text-emerald-700' : 'text-rose-700'}`}>
                {balanceNetoUsd >= 0 ? '+' : ''}${balanceNetoUsd.toFixed(2)}
              </div>
              <div className="text-[11px] font-mono font-bold text-slate-500 mt-0.5">
                Bs. {(balanceNetoUsd * bcvRate).toLocaleString('es-VE', { minimumFractionDigits: 2 })}
              </div>
              <div className="mt-2 pt-2 border-t border-slate-100 text-[10px] text-slate-500 font-medium">
                Efectivo cobrado menos pagado
              </div>
            </div>

            {/* Card 4: Flujo de Unidades */}
            <div className="p-4 bg-gradient-to-br from-blue-50 via-white to-white rounded-3xl border border-blue-200 shadow-xs">
              <div className="flex items-center justify-between mb-2">
                <span className="text-[11px] font-bold uppercase tracking-wider text-blue-800">
                  Flujo de Mercancía
                </span>
                <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center shadow-xs">
                  <Package className="w-4 h-4" />
                </div>
              </div>
              <div className="flex items-baseline gap-2.5">
                <span className="text-base font-mono font-extrabold text-amber-700" title="Unidades salidas por ventas">
                  -{unidadesVendidas} <span className="text-[10px] font-sans font-bold">vend.</span>
                </span>
                <span className="text-slate-300">/</span>
                <span className="text-base font-mono font-extrabold text-emerald-700" title="Unidades entradas por compras">
                  +{unidadesCompradas} <span className="text-[10px] font-sans font-bold">comp.</span>
                </span>
              </div>
              <div className="text-[11px] text-blue-700 font-semibold mt-0.5">
                {kardexMovements.length} movimientos en total
              </div>
              <div className="mt-2 pt-2 border-t border-blue-100/80 text-[10px] text-slate-500 font-medium">
                Haz clic en cualquier fila para ver factura
              </div>
            </div>

          </div>

          {/* Guía Visual Colapsable (Explica cada tipo de movimiento claramente) */}
          <div className="bg-slate-50/90 border border-slate-200/90 rounded-2xl px-4 py-2.5">
            <button
              type="button"
              onClick={() => setShowKardexGuide((prev) => !prev)}
              className="w-full flex items-center justify-between gap-2 text-left cursor-pointer"
            >
              <div className="flex items-center gap-2 text-xs font-bold text-slate-700">
                <Info className="w-4 h-4 text-blue-600 shrink-0" />
                <span>¿Qué significa cada movimiento en el Kardex?</span>
                <span className="hidden sm:inline text-[11px] font-normal text-slate-500">
                  (Diferencia entre Ventas Fiadas, Abonos y Compras)
                </span>
              </div>
              <span className="text-[11px] font-bold text-blue-600 shrink-0">
                {showKardexGuide ? 'Ocultar guía' : 'Ver guía'}
              </span>
            </button>

            {showKardexGuide && (
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 mt-3 pt-3 border-t border-slate-200/80 text-[11px]">
                <div className="p-2.5 rounded-xl bg-white border border-emerald-200/80 space-y-1">
                  <div className="flex items-center gap-1.5 font-extrabold text-emerald-800">
                    <ArrowUpRight className="w-3.5 h-3.5" />
                    <span>Venta / Venta Fiada</span>
                  </div>
                  <p className="text-slate-600 leading-relaxed">
                    Descuenta unidades del stock. Si es <strong>Fiada</strong>, solo suma a caja la inicial pagada (no el total) para no duplicar cuando el cliente abone después.
                  </p>
                </div>

                <div className="p-2.5 rounded-xl bg-white border border-blue-200/80 space-y-1">
                  <div className="flex items-center gap-1.5 font-extrabold text-blue-800">
                    <Banknote className="w-3.5 h-3.5" />
                    <span>Abono Cliente</span>
                  </div>
                  <p className="text-slate-600 leading-relaxed">
                    Dinero que te entrega un cliente para pagar una deuda de la libreta. <strong>Suma a caja</strong>, pero <strong>no mueve stock</strong>.
                  </p>
                </div>

                <div className="p-2.5 rounded-xl bg-white border border-rose-200/80 space-y-1">
                  <div className="flex items-center gap-1.5 font-extrabold text-rose-800">
                    <ArrowDownLeft className="w-3.5 h-3.5" />
                    <span>Compra</span>
                  </div>
                  <p className="text-slate-600 leading-relaxed">
                    Factura de reposición de mercancía registrada en <em>Compras</em>. <strong>Suma unidades al stock</strong> y descuenta lo pagado de caja.
                  </p>
                </div>
              </div>
            )}
          </div>

          {/* Filtros del Kardex */}
          <div className="flex flex-col lg:flex-row items-stretch lg:items-center justify-between gap-3 bg-white p-3.5 rounded-2xl border border-slate-200 shadow-2xs">
            
            {/* Botones de filtro por categoría */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 lg:pb-0">
              <button
                type="button"
                onClick={() => setKardexFilter('todos')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer shrink-0 ${
                  kardexFilter === 'todos'
                    ? 'bg-slate-900 text-white shadow-xs'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                }`}
              >
                Todos ({kardexCounts.todos})
              </button>

              <button
                type="button"
                onClick={() => setKardexFilter('ventas')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1 shrink-0 ${
                  kardexFilter === 'ventas'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'bg-emerald-50 text-emerald-800 border border-emerald-200 hover:bg-emerald-100'
                }`}
              >
                <ArrowUpRight className="w-3.5 h-3.5" />
                <span>Ventas ({kardexCounts.ventas})</span>
              </button>

              <button
                type="button"
                onClick={() => setKardexFilter('abonos')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1 shrink-0 ${
                  kardexFilter === 'abonos'
                    ? 'bg-blue-600 text-white shadow-xs'
                    : 'bg-blue-50 text-blue-800 border border-blue-200 hover:bg-blue-100'
                }`}
              >
                <Banknote className="w-3.5 h-3.5" />
                <span>Abonos ({kardexCounts.abonos})</span>
              </button>

              <button
                type="button"
                onClick={() => setKardexFilter('compras')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1 shrink-0 ${
                  kardexFilter === 'compras'
                    ? 'bg-rose-600 text-white shadow-xs'
                    : 'bg-rose-50 text-rose-800 border border-rose-200 hover:bg-rose-100'
                }`}
              >
                <ArrowDownLeft className="w-3.5 h-3.5" />
                <span>Compras ({kardexCounts.compras})</span>
              </button>

              <button
                type="button"
                onClick={() => setKardexFilter('traslados')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1 shrink-0 ${
                  kardexFilter === 'traslados'
                    ? 'bg-indigo-600 text-white shadow-xs'
                    : 'bg-indigo-50 text-indigo-800 border border-indigo-200 hover:bg-indigo-100'
                }`}
              >
                <ArrowLeftRight className="w-3.5 h-3.5" />
                <span>Traslados ({kardexCounts.traslados})</span>
              </button>

              <button
                type="button"
                onClick={() => setKardexFilter('ajustes')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-all cursor-pointer flex items-center gap-1 shrink-0 ${
                  kardexFilter === 'ajustes'
                    ? 'bg-amber-600 text-white shadow-xs'
                    : 'bg-amber-50 text-amber-800 border border-amber-200 hover:bg-amber-100'
                }`}
              >
                <AlertTriangle className="w-3.5 h-3.5" />
                <span>Ajustes / Mermas ({kardexCounts.ajustes})</span>
              </button>
            </div>

            {/* Input de búsqueda del Kardex */}
            <div className="relative w-full lg:w-72 shrink-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={kardexSearch}
                onChange={(e) => setKardexSearch(e.target.value)}
                placeholder="Buscar producto, cliente, proveedor o #ticket..."
                className="w-full bg-slate-50 border border-slate-300 rounded-xl pl-9 pr-3 py-1.5 text-xs text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
              />
            </div>
          </div>

          {/* Tabla de Movimientos Kardex */}
          <div className="bg-white/95 backdrop-blur-xs rounded-3xl border border-slate-200/80 overflow-hidden shadow-xs">
            {kardexLoading ? (
              <div className="p-12 text-center flex flex-col items-center justify-center gap-3 text-slate-400 text-xs">
                <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
                <span>Cargando movimientos del Kardex...</span>
              </div>
            ) : filteredKardex.length === 0 ? (
              <div className="p-12 text-center text-slate-500 text-xs flex flex-col items-center justify-center gap-2">
                <FileText className="w-8 h-8 text-slate-300" />
                <p className="font-bold text-slate-700 text-sm">No se encontraron movimientos registrados</p>
                <p className="text-slate-400">Prueba cambiando el filtro o registra ventas y compras para verlas aquí.</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-50 border-b border-slate-200/80 text-slate-500 text-[11px] font-bold uppercase tracking-wider">
                    <tr>
                      <th className="py-3.5 px-4">Fecha / Ticket</th>
                      <th className="py-3.5 px-3">Operación</th>
                      <th className="py-3.5 px-4">Producto(s) / Detalle</th>
                      <th className="py-3.5 px-3">Cliente / Proveedor</th>
                      <th className="py-3.5 px-3">Cantidad</th>
                      <th className="py-3.5 px-4 text-right">Movimiento Caja ($)</th>
                      <th className="py-3.5 px-4 text-right">Equiv. BCV</th>
                      <th className="py-3.5 px-3 text-right">Ver</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredKardex.map((m) => {
                      const isIngreso = m.categoria === 'ventas' || m.categoria === 'abonos';
                      const visibleDetalles = Array.isArray(m.detalles) ? m.detalles.slice(0, 2) : [];
                      const extraCount = Array.isArray(m.detalles) && m.detalles.length > 2 ? m.detalles.length - 2 : 0;

                      const renderOpIcon = () => {
                        if (m.categoria === 'abonos') return <Banknote className="w-3.5 h-3.5" />;
                        if (m.categoria === 'compras') return <ArrowDownLeft className="w-3.5 h-3.5" />;
                        return <ArrowUpRight className="w-3.5 h-3.5" />;
                      };

                      return (
                        <tr
                          key={m.id}
                          onClick={() => handleSelectMovement(m)}
                          className="hover:bg-blue-50/40 transition-colors cursor-pointer group"
                        >
                          {/* Fecha y Comprobante */}
                          <td className="py-3.5 px-4 whitespace-nowrap">
                            <span className="font-mono font-extrabold text-blue-600 block">
                              {m.comprobante}
                            </span>
                            <span className="font-mono text-[10px] text-slate-400">
                              {m.fecha}
                            </span>
                          </td>

                          {/* Tipo de Operación */}
                          <td className="py-3.5 px-3 whitespace-nowrap">
                            <span className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[10px] font-extrabold border ${m.badgeColor}`}>
                              {renderOpIcon()}
                              <span>{m.tipo}</span>
                            </span>
                          </td>

                          {/* Producto(s) / Concepto */}
                          <td className="py-3.5 px-4 min-w-[220px] max-w-[300px]">
                            {m.afectaStock ? (
                              visibleDetalles.length > 0 ? (
                                <div className="space-y-1">
                                  {visibleDetalles.map((d, idx) => (
                                    <div key={idx} className="flex items-center gap-1.5 text-xs">
                                      <span className={`px-1.5 py-0.5 rounded-md font-mono text-[10px] font-extrabold shrink-0 ${
                                        m.categoria === 'ventas'
                                          ? 'bg-amber-100 text-amber-900'
                                          : 'bg-emerald-100 text-emerald-900'
                                      }`}>
                                        {d.cantidad}x
                                      </span>
                                      <span className="font-semibold text-slate-900 truncate" title={d.producto}>
                                        {d.producto}
                                      </span>
                                    </div>
                                  ))}
                                  {extraCount > 0 && (
                                    <span className="inline-block text-[10px] font-bold text-blue-600 bg-blue-50 px-2 py-0.5 rounded-md">
                                      +{extraCount} {extraCount === 1 ? 'producto más' : 'productos más'}
                                    </span>
                                  )}
                                </div>
                              ) : (
                                <div>
                                  <span className="font-semibold text-slate-800 block truncate" title={m.productosResumen}>
                                    {m.productosResumen}
                                  </span>
                                  <span className="text-[10px] text-slate-400">{m.subtipo}</span>
                                </div>
                              )
                            ) : (
                              <div>
                                <span className="font-semibold text-slate-800 block">
                                  {m.productosResumen}
                                </span>
                                <span className="text-[10px] text-slate-500">
                                  Cobro en libreta · No descuenta stock
                                </span>
                              </div>
                            )}
                          </td>

                          {/* Tercero */}
                          <td className="py-3.5 px-3 whitespace-nowrap">
                            <span className="font-bold text-slate-900 block max-w-[150px] truncate" title={m.tercero}>
                              {m.tercero}
                            </span>
                            <span className="text-[10px] text-slate-400">{m.rolTercero}</span>
                          </td>

                          {/* Impacto en Stock */}
                          <td className="py-3.5 px-3 whitespace-nowrap">
                            {m.afectaStock ? (
                              m.stockDelta < 0 ? (
                                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-mono font-extrabold bg-amber-50 text-amber-900 border border-amber-200">
                                  {m.stockDelta} uds
                                </span>
                              ) : m.stockDelta > 0 ? (
                                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-mono font-extrabold bg-emerald-50 text-emerald-800 border border-emerald-200">
                                  +{m.stockDelta} uds
                                </span>
                              ) : (
                                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-semibold bg-slate-100 text-slate-600 border border-slate-200">
                                  {m.categoria === 'ventas' ? 'Salida stock' : 'Entrada stock'}
                                </span>
                              )
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-semibold bg-slate-100 text-slate-500 border border-slate-200/80">
                                Solo caja
                              </span>
                            )}
                          </td>

                          {/* Movimiento Real en Caja ($) */}
                          <td className="py-3.5 px-4 text-right whitespace-nowrap">
                            {m.isFiado ? (
                              <div className="flex flex-col items-end">
                                <span className={`font-mono font-extrabold text-sm ${
                                  m.montoCajaUsd > 0
                                    ? (isIngreso ? 'text-emerald-700' : 'text-rose-700')
                                    : 'text-slate-500'
                                }`}>
                                  {m.montoCajaUsd > 0
                                    ? `${m.signo}$${m.montoCajaUsd.toFixed(2)}`
                                    : '$0.00 caja'}
                                </span>
                                <span className="text-[10px] font-mono font-bold text-amber-700">
                                  Fact. ${m.montoFacturaUsd.toFixed(2)} · Pend. ${m.pendienteUsd.toFixed(2)}
                                </span>
                              </div>
                            ) : (
                              <div className="flex flex-col items-end">
                                <span className={`font-mono font-extrabold text-sm ${
                                  m.categoria === 'abonos'
                                    ? 'text-blue-700'
                                    : isIngreso
                                      ? 'text-emerald-700'
                                      : 'text-rose-700'
                                }`}>
                                  {m.signo}${m.montoCajaUsd.toFixed(2)}
                                </span>
                                <span className="text-[10px] text-slate-400">
                                  {m.categoria === 'abonos'
                                    ? 'Abono a deuda'
                                    : m.categoria === 'ventas'
                                      ? 'Contado'
                                      : 'Pagado'}
                                </span>
                              </div>
                            )}
                          </td>

                          {/* Equivalente BCV */}
                          <td className="py-3.5 px-4 text-right font-mono font-bold text-slate-700 whitespace-nowrap">
                            Bs. {(m.montoCajaUsd * bcvRate).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                          </td>

                          {/* Botón Ver Detalle */}
                          <td className="py-3.5 px-3 text-right whitespace-nowrap">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleSelectMovement(m);
                              }}
                              className="p-1.5 rounded-xl text-slate-400 group-hover:text-blue-700 group-hover:bg-blue-100/70 transition-colors cursor-pointer"
                              title="Ver detalle completo del movimiento"
                            >
                              <Eye className="w-4 h-4" />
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

      {/* Modal de Detalle Completo del Movimiento Kardex */}
      {selectedMovement && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/50 backdrop-blur-xs animate-in fade-in duration-150"
          onClick={() => setSelectedMovement(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 max-w-md w-full relative shadow-2xl text-xs space-y-4 max-h-[90vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header Modal */}
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className={`w-10 h-10 rounded-2xl flex items-center justify-center shrink-0 shadow-xs ${
                  selectedMovement.categoria === 'ventas'
                    ? (selectedMovement.isFiado ? 'bg-amber-500 text-white' : 'bg-emerald-600 text-white')
                    : selectedMovement.categoria === 'abonos'
                      ? 'bg-blue-600 text-white'
                      : 'bg-rose-600 text-white'
                }`}>
                  {selectedMovement.categoria === 'abonos' ? (
                    <Banknote className="w-5 h-5" />
                  ) : selectedMovement.categoria === 'compras' ? (
                    <Truck className="w-5 h-5" />
                  ) : (
                    <Receipt className="w-5 h-5" />
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <h3 className="text-sm font-extrabold text-slate-900">
                      {selectedMovement.comprobante}
                    </h3>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-extrabold border ${selectedMovement.badgeColor}`}>
                      {selectedMovement.tipo}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 flex items-center gap-1 mt-0.5">
                    <Clock className="w-3 h-3" />
                    <span>{selectedMovement.fecha}</span>
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setSelectedMovement(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Info Tercero y Stock */}
            <div className="p-3 bg-slate-50 rounded-2xl border border-slate-200/80 space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-semibold">{selectedMovement.rolTercero}:</span>
                <span className="font-extrabold text-slate-900">{selectedMovement.tercero}</span>
              </div>
              {selectedMovement.almacenNombre && (
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 font-semibold">Almacén Destino:</span>
                  <span className="font-bold text-blue-700">{selectedMovement.almacenNombre}</span>
                </div>
              )}
              <div className="flex items-center justify-between">
                <span className="text-slate-500 font-semibold">Cantidad:</span>
                {selectedMovement.afectaStock ? (
                  <span className={`font-mono font-extrabold ${
                    selectedMovement.stockDelta < 0 ? 'text-amber-800' : 'text-emerald-700'
                  }`}>
                    {selectedMovement.stockDelta < 0
                      ? `${selectedMovement.stockDelta} unidades (Salida)`
                      : selectedMovement.stockDelta > 0
                        ? `+${selectedMovement.stockDelta} unidades (Entrada)`
                        : (selectedMovement.categoria === 'ventas' ? 'Salida de mercancía' : 'Entrada de mercancía')}
                  </span>
                ) : (
                  <span className="font-bold text-slate-600">No modifica stock (Solo flujo de caja)</span>
                )}
              </div>
            </div>

            {/* Desglose de Productos (para Ventas y Compras) */}
            {selectedMovement.afectaStock && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <h4 className="font-bold text-slate-800 flex items-center gap-1.5">
                    <Package className="w-3.5 h-3.5 text-blue-600" />
                    <span>
                      {selectedMovement.categoria === 'ventas' ? 'Productos Vendidos' : 'Productos Comprados'}
                    </span>
                  </h4>
                  {selectedMovement.totalUnidades > 0 && (
                    <span className="px-2 py-0.5 rounded-lg bg-slate-100 text-slate-700 font-mono text-[10px] font-extrabold">
                      {selectedMovement.totalUnidades} {selectedMovement.totalUnidades === 1 ? 'unidad' : 'unidades'}
                    </span>
                  )}
                </div>

                <div className="border border-slate-200 rounded-2xl divide-y divide-slate-100 bg-white overflow-hidden">
                  {loadingMovementDetail ? (
                    <div className="p-6 text-center flex flex-col items-center justify-center gap-2 text-slate-400">
                      <Loader2 className="w-5 h-5 animate-spin text-blue-600" />
                      <span className="text-[11px]">Cargando productos del movimiento...</span>
                    </div>
                  ) : Array.isArray(selectedMovement.detalles) && selectedMovement.detalles.length > 0 ? (
                    selectedMovement.detalles.map((d, idx) => (
                      <div key={idx} className="p-3 flex items-center justify-between gap-3">
                        <div className="min-w-0 flex-1">
                          <span className="font-bold text-slate-900 block truncate">{d.producto}</span>
                          <span className="text-[10px] text-slate-500 font-mono">
                            {d.fromResumen
                              ? `${d.cantidad} ${d.cantidad === 1 ? 'ud' : 'uds'}`
                              : `${d.cantidad} ${d.cantidad === 1 ? 'ud' : 'uds'} × $${Number(d.precio || 0).toFixed(2)}`}
                          </span>
                        </div>
                        {!d.fromResumen && (
                          <span className="font-mono font-extrabold text-slate-900 text-sm shrink-0">
                            ${Number(d.total || 0).toFixed(2)}
                          </span>
                        )}
                      </div>
                    ))
                  ) : (
                    <div className="p-4 text-center text-slate-500">
                      <p className="font-semibold text-slate-700">{selectedMovement.productosResumen}</p>
                      <p className="text-[10px] text-slate-400 mt-0.5">
                        Este registro no incluye desglose por ítem individual.
                      </p>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Resumen Financiero */}
            <div className="p-3.5 rounded-2xl border border-slate-200 bg-gradient-to-br from-slate-50 to-white space-y-2">
              {selectedMovement.isFiado ? (
                <>
                  <div className="flex items-center justify-between">
                    <span className="text-slate-600 font-semibold">Total de la Factura:</span>
                    <span className="font-mono font-bold text-slate-900">${selectedMovement.montoFacturaUsd.toFixed(2)}</span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-emerald-700 font-semibold">Pagado al momento (Caja):</span>
                    <span className="font-mono font-extrabold text-emerald-700">
                      {selectedMovement.inicialUsd > 0 ? `+$${selectedMovement.inicialUsd.toFixed(2)}` : '$0.00'}
                    </span>
                  </div>
                  <div className="flex items-center justify-between">
                    <span className="text-amber-800 font-semibold">Saldo Fiado / Pendiente:</span>
                    <span className="font-mono font-extrabold text-amber-800">${selectedMovement.pendienteUsd.toFixed(2)}</span>
                  </div>
                  {/* Barra de progreso del pago inicial */}
                  <div className="pt-1">
                    <div className="w-full h-2 rounded-full bg-amber-100 overflow-hidden">
                      <div
                        className="h-full bg-emerald-500 rounded-full transition-all"
                        style={{
                          width: `${selectedMovement.montoFacturaUsd > 0 ? Math.min(100, (selectedMovement.inicialUsd / selectedMovement.montoFacturaUsd) * 100) : 0}%`
                        }}
                      />
                    </div>
                  </div>
                </>
              ) : (
                <div className="flex items-center justify-between">
                  <span className="text-slate-600 font-semibold">Movimiento en Caja:</span>
                  <div className="text-right">
                    <span className="font-mono font-extrabold text-base text-slate-900 block">
                      {selectedMovement.signo}${selectedMovement.montoCajaUsd.toFixed(2)} USD
                    </span>
                    <span className="font-mono text-[11px] font-bold text-slate-500">
                      Bs. {(selectedMovement.montoCajaUsd * bcvRate).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                </div>
              )}
            </div>

            {/* Nota explicativa contextual */}
            {selectedMovement.explicacion && (
              <div className="p-3 rounded-2xl bg-blue-50/80 border border-blue-200/80 text-[11px] text-blue-950 flex items-start gap-2 leading-relaxed">
                <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                <span>{selectedMovement.explicacion}</span>
              </div>
            )}

            <div className="pt-2 flex justify-end border-t border-slate-100">
              <button
                type="button"
                onClick={() => setSelectedMovement(null)}
                className="px-4 py-2 bg-slate-900 hover:bg-slate-800 text-white rounded-xl font-bold transition-colors cursor-pointer"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal de Edición Rápida de Precio / Costo / Stock */}
      {editingPricingProd && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/50 backdrop-blur-xs animate-in fade-in duration-150"
          onClick={() => !savingQuickEdit && setEditingPricingProd(null)}
        >
          <div
            className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 max-w-sm w-full relative shadow-2xl text-xs space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5 min-w-0">
                <div className="w-9 h-9 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center shrink-0">
                  <Edit2 className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h3 className="text-sm font-extrabold text-slate-900 truncate">
                    Editar Precio y Stock
                  </h3>
                  <p className="text-[11px] text-slate-500 truncate">
                    {editingPricingProd.nombre}
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={savingQuickEdit}
                onClick={() => setEditingPricingProd(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-900 hover:bg-slate-100 transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveQuickEdit} className="space-y-3.5">
              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Costo ($):</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    placeholder="0.00"
                    value={quickCost}
                    onChange={(e) => setQuickCost(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900 font-mono font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-slate-700 font-bold mb-1">PVP ($):</label>
                  <input
                    type="number"
                    step="0.01"
                    min="0"
                    autoFocus
                    placeholder="0.00"
                    value={quickPrice}
                    onChange={(e) => setQuickPrice(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900 font-mono font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Stock:</label>
                  <input
                    type="number"
                    min="0"
                    step="any"
                    value={quickStock}
                    onChange={(e) => setQuickStock(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900 font-mono font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>
              </div>

              {quickPrice && !isNaN(parseFloat(quickPrice)) && (
                <div className="p-2.5 bg-emerald-50 rounded-2xl border border-emerald-200 text-[11px] text-emerald-950 font-mono">
                  PVP en Bolívares (BCV):{' '}
                  <strong>
                    Bs. {(parseFloat(quickPrice) * bcvRate).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </strong>
                </div>
              )}

              <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  disabled={savingQuickEdit}
                  onClick={() => setEditingPricingProd(null)}
                  className="px-4 py-2 border border-slate-300 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold cursor-pointer"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={savingQuickEdit}
                  className="px-4 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 disabled:opacity-50 text-white rounded-xl font-bold flex items-center gap-1.5 cursor-pointer"
                >
                  {savingQuickEdit && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{savingQuickEdit ? 'Guardando...' : 'Guardar'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ImportProductsModal
        isOpen={showImportModal}
        onClose={() => setShowImportModal(false)}
        onImported={async (summary) => {
          await fetchStock();
          const totalOk = (summary?.created || 0) + (summary?.updated || 0);
          if (totalOk > 0) {
            showNotification(
              `Importación lista: ${summary.created} creado(s), ${summary.updated} actualizado(s).`
            );
          }
        }}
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
