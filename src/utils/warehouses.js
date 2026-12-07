// Gestión de Almacenes / Locales, Stock por Almacén y Traslados de Inventario
// Respaldo local por usuario mientras el backend expone /almacenes y /traslados

export const WAREHOUSE_TYPES = [
  {
    id: 'principal',
    label: 'Sede Principal',
    badge: 'bg-blue-50 text-blue-800 border-blue-200',
  },
  {
    id: 'sucursal',
    label: 'Local / Sucursal',
    badge: 'bg-indigo-50 text-indigo-800 border-indigo-200',
  },
  {
    id: 'deposito',
    label: 'Depósito / Bodega',
    badge: 'bg-amber-50 text-amber-800 border-amber-200',
  },
];

export const TRANSFER_STATUSES = {
  completado: {
    id: 'completado',
    label: 'Completado',
    badge: 'bg-emerald-100 text-emerald-800 border-emerald-300',
  },
  en_transito: {
    id: 'en_transito',
    label: 'En Tránsito',
    badge: 'bg-amber-100 text-amber-900 border-amber-300',
  },
  anulado: {
    id: 'anulado',
    label: 'Anulado',
    badge: 'bg-rose-100 text-rose-800 border-rose-300',
  },
};

export function getWarehouseTypeMeta(typeId) {
  return WAREHOUSE_TYPES.find((t) => t.id === typeId) || WAREHOUSE_TYPES[1];
}

export function getTransferStatusMeta(statusId) {
  return TRANSFER_STATUSES[statusId] || TRANSFER_STATUSES.completado;
}

export function getCurrentUserKey(user) {
  return user?.id || user?.uuid || user?.email || 'default';
}

export function getProductKey(product) {
  if (!product) return '';
  if (product.uuid) return String(product.uuid);
  if (product.id !== undefined && product.id !== null) return `id:${product.id}`;
  return `name:${String(product.nombre || '').trim().toLowerCase()}`;
}

export function generateUuid(prefix = 'id') {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 100000)}`;
}

export function getNowIsoLocal() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
}

function warehousesKey(userKey) {
  return `optimus360_almacenes_${userKey}`;
}

function stockMapKey(userKey) {
  return `optimus360_almacen_stock_${userKey}`;
}

function transfersKey(userKey) {
  return `optimus360_traslados_${userKey}`;
}

export function createDefaultWarehouse() {
  return {
    uuid: 'alm-principal-default',
    codigo: 'ALM-01',
    nombre: 'Almacén Principal',
    tipo: 'principal',
    direccion: 'Sede central',
    telefono: '',
    responsable: 'Administrador',
    notas: 'Almacén principal asignado automáticamente para el inventario existente.',
    es_principal: true,
    activo: true,
    fecha_creacion: getNowIsoLocal(),
  };
}

export function getWarehousesLocal(userKey = 'default') {
  try {
    const raw = localStorage.getItem(warehousesKey(userKey));
    const parsed = raw ? JSON.parse(raw) : [];
    if (Array.isArray(parsed) && parsed.length > 0) {
      return ensurePrincipalFlag(parsed);
    }
  } catch {}
  const initial = [createDefaultWarehouse()];
  saveWarehousesLocal(initial, userKey);
  return initial;
}

export function ensurePrincipalFlag(list) {
  if (!Array.isArray(list) || list.length === 0) return [createDefaultWarehouse()];
  const hasPrincipal = list.some((w) => w.es_principal);
  if (hasPrincipal) return list;
  return list.map((w, idx) => (idx === 0 ? { ...w, es_principal: true } : w));
}

export function saveWarehousesLocal(warehouses, userKey = 'default') {
  try {
    localStorage.setItem(warehousesKey(userKey), JSON.stringify(ensurePrincipalFlag(warehouses)));
  } catch {}
}

export function getStockMapLocal(userKey = 'default') {
  try {
    const raw = localStorage.getItem(stockMapKey(userKey));
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveStockMapLocal(stockMap, userKey = 'default') {
  try {
    localStorage.setItem(stockMapKey(userKey), JSON.stringify(stockMap || {}));
  } catch {}
}

export function getTransfersLocal(userKey = 'default') {
  try {
    const raw = localStorage.getItem(transfersKey(userKey));
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveTransfersLocal(transfers, userKey = 'default') {
  try {
    localStorage.setItem(transfersKey(userKey), JSON.stringify(Array.isArray(transfers) ? transfers : []));
  } catch {}
}

export function getPrincipalWarehouse(warehouses) {
  if (!Array.isArray(warehouses) || warehouses.length === 0) return createDefaultWarehouse();
  return warehouses.find((w) => w.es_principal) || warehouses[0];
}

/**
 * Calcula las unidades actualmente en tránsito por producto (traslados con estado 'en_transito').
 */
export function getInTransitQtyByProduct(transfers = []) {
  const map = {};
  if (!Array.isArray(transfers)) return map;
  for (const t of transfers) {
    if (t?.estado !== 'en_transito' || !Array.isArray(t.items)) continue;
    for (const item of t.items) {
      const pKey = item.producto_key || item.producto_uuid || '';
      if (!pKey) continue;
      map[pKey] = (map[pKey] || 0) + (Number(item.cantidad) || 0);
    }
  }
  return map;
}

/**
 * Reconcilia el mapa de stock por almacén con el stock global real de cada producto en MySQL.
 * Garantiza compatibilidad hacia atrás: cualquier producto sin distribución previa o cualquier
 * delta por ventas/compras/ajustes en otros módulos se refleja en el Almacén Principal
 * sin generar valores negativos ni desfasar el stock total.
 */
export function reconcileStockMap(products = [], warehouses = [], currentStockMap = {}, transfers = []) {
  const validWarehouses = ensurePrincipalFlag(warehouses);
  const principal = getPrincipalWarehouse(validWarehouses);
  const validIds = new Set(validWarehouses.map((w) => w.uuid));
  const inTransitByProd = getInTransitQtyByProduct(transfers);

  const nextMap = {};

  for (const prod of products) {
    const pKey = getProductKey(prod);
    if (!pKey) continue;
    const globalQty = Math.max(0, Number(prod.cantidad) || 0);
    const inTransitQty = Math.max(0, Number(inTransitByProd[pKey]) || 0);
    const targetAllocated = Math.max(0, globalQty - inTransitQty);

    const existingDist = currentStockMap[pKey];
    const dist = {};

    if (!existingDist || typeof existingDist !== 'object') {
      dist[principal.uuid] = targetAllocated;
      nextMap[pKey] = dist;
      continue;
    }

    // Copiar solo almacenes vigentes con cantidades >= 0
    let allocatedSum = 0;
    for (const [wId, qty] of Object.entries(existingDist)) {
      if (!validIds.has(wId)) continue;
      const safeQty = Math.max(0, Number(qty) || 0);
      if (safeQty > 0) {
        dist[wId] = safeQty;
        allocatedSum += safeQty;
      }
    }

    const diff = targetAllocated - allocatedSum;

    if (Math.abs(diff) > 0.0001) {
      if (diff > 0) {
        // Entró stock (compra o ajuste): sumar al almacén principal
        dist[principal.uuid] = Number(((dist[principal.uuid] || 0) + diff).toFixed(4));
      } else {
        // Salió stock (venta o ajuste negativo): descontar primero del principal y luego de otros con saldo
        let remainingToDeduct = Math.abs(diff);
        const order = [
          principal.uuid,
          ...validWarehouses.filter((w) => w.uuid !== principal.uuid).map((w) => w.uuid),
        ];
        for (const wId of order) {
          if (remainingToDeduct <= 0) break;
          const avail = dist[wId] || 0;
          if (avail <= 0) continue;
          const take = Math.min(avail, remainingToDeduct);
          dist[wId] = Number((avail - take).toFixed(4));
          remainingToDeduct = Number((remainingToDeduct - take).toFixed(4));
        }
      }
    }

    // Limpiar ceros redundantes manteniendo siempre el objeto limpio
    for (const wId of Object.keys(dist)) {
      if ((dist[wId] || 0) <= 0) {
        delete dist[wId];
      }
    }

    nextMap[pKey] = dist;
  }

  return nextMap;
}

export function getProductStockInWarehouse(stockMap, product, warehouseUuid) {
  const pKey = getProductKey(product);
  if (!pKey || !warehouseUuid) return 0;
  return Number(stockMap?.[pKey]?.[warehouseUuid] || 0);
}

/**
 * Aplica un traslado al stockMap local.
 * - Si mode === 'completado': descuenta de origen y suma en destino.
 * - Si mode === 'en_transito': descuenta de origen y queda en tránsito hasta confirmar recepción.
 */
export function applyTransferToStockMap(stockMap, { origenUuid, destinoUuid, items, estado }) {
  const nextMap = JSON.parse(JSON.stringify(stockMap || {}));

  for (const item of items) {
    const pKey = item.producto_key || item.producto_uuid;
    const qty = Number(item.cantidad) || 0;
    if (!pKey || qty <= 0) continue;

    if (!nextMap[pKey]) nextMap[pKey] = {};
    const origenActual = Number(nextMap[pKey][origenUuid] || 0);
    if (qty > origenActual + 0.0001) {
      throw new Error(
        `Stock insuficiente para "${item.producto_nombre}" en el almacén origen (disponible: ${origenActual}, solicitado: ${qty}).`
      );
    }

    nextMap[pKey][origenUuid] = Number(Math.max(0, origenActual - qty).toFixed(4));
    if (nextMap[pKey][origenUuid] <= 0) {
      delete nextMap[pKey][origenUuid];
    }

    if (estado === 'completado') {
      const destinoActual = Number(nextMap[pKey][destinoUuid] || 0);
      nextMap[pKey][destinoUuid] = Number((destinoActual + qty).toFixed(4));
    }
  }

  return nextMap;
}

/**
 * Confirma la recepción de un traslado 'en_transito', acreditando el stock en destino.
 */
export function confirmTransferInStockMap(stockMap, transfer) {
  if (!transfer || transfer.estado !== 'en_transito') return stockMap;
  const nextMap = JSON.parse(JSON.stringify(stockMap || {}));
  const destinoUuid = transfer.almacen_destino_uuid;

  for (const item of transfer.items || []) {
    const pKey = item.producto_key || item.producto_uuid;
    const qty = Number(item.cantidad) || 0;
    if (!pKey || qty <= 0) continue;

    if (!nextMap[pKey]) nextMap[pKey] = {};
    const destinoActual = Number(nextMap[pKey][destinoUuid] || 0);
    nextMap[pKey][destinoUuid] = Number((destinoActual + qty).toFixed(4));
  }

  return nextMap;
}

/**
 * Anula un traslado y revierte el stock al almacén origen de forma segura.
 * - Si estaba 'en_transito': devuelve unidades al origen.
 * - Si estaba 'completado': valida que el destino aún tenga saldo (o revierte lo disponible) y devuelve al origen.
 */
export function cancelTransferInStockMap(stockMap, transfer) {
  if (!transfer || transfer.estado === 'anulado') return stockMap;
  const nextMap = JSON.parse(JSON.stringify(stockMap || {}));
  const origenUuid = transfer.almacen_origen_uuid;
  const destinoUuid = transfer.almacen_destino_uuid;

  if (transfer.estado === 'completado') {
    for (const item of transfer.items || []) {
      const pKey = item.producto_key || item.producto_uuid;
      const qty = Number(item.cantidad) || 0;
      if (!pKey || qty <= 0) continue;
      const destinoActual = Number(nextMap[pKey]?.[destinoUuid] || 0);
      if (destinoActual + 0.0001 < qty) {
        throw new Error(
          `No se puede anular: "${item.producto_nombre}" ya solo tiene ${destinoActual} uds en destino (se requieren ${qty} uds para revertir).`
        );
      }
    }
  }

  for (const item of transfer.items || []) {
    const pKey = item.producto_key || item.producto_uuid;
    const qty = Number(item.cantidad) || 0;
    if (!pKey || qty <= 0) continue;

    if (!nextMap[pKey]) nextMap[pKey] = {};

    if (transfer.estado === 'completado') {
      const destinoActual = Number(nextMap[pKey][destinoUuid] || 0);
      nextMap[pKey][destinoUuid] = Number(Math.max(0, destinoActual - qty).toFixed(4));
      if (nextMap[pKey][destinoUuid] <= 0) {
        delete nextMap[pKey][destinoUuid];
      }
    }

    const origenActual = Number(nextMap[pKey][origenUuid] || 0);
    nextMap[pKey][origenUuid] = Number((origenActual + qty).toFixed(4));
  }

  return nextMap;
}

export function generateNextTransferCode(transfers = []) {
  const nextNum = (Array.isArray(transfers) ? transfers.length : 0) + 1;
  return `TR-${String(nextNum).padStart(4, '0')}`;
}
