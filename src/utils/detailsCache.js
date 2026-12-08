// Caché compartida local de detalles de Ventas y Compras por usuario
// Permite que Ventas, Compras y el Kardex (Inventario) siempre muestren
// los productos exactos y cantidades reales incluso si el endpoint listado
// no incluye el join de detalles.

export function normalizeLineItems(rawList) {
  if (!Array.isArray(rawList)) return [];
  const seenIds = new Set();
  const result = [];

  for (let idx = 0; idx < rawList.length; idx++) {
    const d = rawList[idx];
    if (!d || Number(d.eliminado ?? d.Eliminado ?? 0) === 1) continue;

    // Evitar duplicados si un mismo detalle vino indexado por uuid y por id
    const uniqueKey = d.uuid ? `u:${String(d.uuid).toLowerCase()}` : (d.id ? `i:${String(d.id)}` : null);
    if (uniqueKey) {
      if (seenIds.has(uniqueKey)) continue;
      seenIds.add(uniqueKey);
    }

    const cantidad = Number(d.cantidad ?? d.Cantidad ?? 1) || 1;
    const precio = Number(d.precio ?? d.Precio ?? d.precio_unitario ?? d.PrecioUnitario ?? d.costo ?? d.Costo ?? 0) || 0;
    const total = Number(d.total ?? d.Total ?? d.subtotal ?? d.Subtotal) || (cantidad * precio);

    result.push({
      id: d.id || d.uuid || `det-${idx}`,
      uuid: d.uuid || null,
      producto_uuid: d.producto_uuid || null,
      producto_id: d.producto_id || null,
      producto: String(d.producto ?? d.Producto ?? d.nombre ?? d.Nombre ?? 'Producto').trim() || 'Producto',
      cantidad,
      precio,
      pvp: d.pvp !== undefined && d.pvp !== null ? Number(d.pvp) : null,
      total,
    });
  }

  return result;
}

export function parseResumenToLineItems(resumen) {
  if (!resumen || typeof resumen !== 'string') return [];
  const trimmed = resumen.trim();
  if (!trimmed || /^venta\s+(mostrador|en\s+mostrador|en\s+caja|general)$/i.test(trimmed)) return [];
  if (/^reposici[oó]n\s*\/\s*factura\s+de\s+compra$/i.test(trimmed)) return [];

  return trimmed
    .split(/[,;\n]+/)
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part, idx) => {
      const match = part.match(/^(\d+(?:[.,]\d+)?)\s*x\s+(.+)$/i);
      if (match) {
        return {
          id: `res-${idx}`,
          producto: match[2].trim(),
          cantidad: parseFloat(match[1].replace(',', '.')) || 1,
          precio: 0,
          total: 0,
          fromResumen: true,
        };
      }
      return {
        id: `res-${idx}`,
        producto: part,
        cantidad: 1,
        precio: 0,
        total: 0,
        fromResumen: true,
      };
    });
}

export function buildRecordFingerprint(type, { tercero, total, fecha } = {}) {
  const cleanTercero = String(tercero || '').trim().toLowerCase();
  const cleanTotal = Number(total || 0).toFixed(2);
  const cleanDate = String(fecha || '').trim().slice(0, 10);
  if (!cleanTotal || Number(cleanTotal) <= 0) return '';
  return `fp:${type}:${cleanTercero}|${cleanTotal}|${cleanDate}`;
}

function getStorageKey(type, userKey = 'default') {
  return type === 'compras'
    ? `optimus360_compras_detalles_${userKey}`
    : `optimus360_ventas_detalles_${userKey}`;
}

export function getDetailsCacheMap(type, userKey = 'default') {
  try {
    const raw = localStorage.getItem(getStorageKey(type, userKey));
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') return parsed;
    }
  } catch (e) {}
  return {};
}

export function saveDetailsToCache(type, keys, detalles, userKey = 'default') {
  const normalized = normalizeLineItems(detalles);
  if (normalized.length === 0) return;
  try {
    const map = getDetailsCacheMap(type, userKey);
    keys.filter(Boolean).forEach((k) => {
      map[String(k).toLowerCase()] = normalized;
    });
    localStorage.setItem(getStorageKey(type, userKey), JSON.stringify(map));
  } catch (e) {}
}

export function lookupDetailsFromCache(type, record, userKey = 'default') {
  const map = getDetailsCacheMap(type, userKey);
  const uuidKey = record?.uuid ? String(record.uuid).toLowerCase() : '';
  const idKey = record?.id ? String(record.id).toLowerCase() : '';
  const fpKey = buildRecordFingerprint(type, {
    tercero: type === 'compras' ? (record?.proveedor || record?.Proveedor) : (record?.cliente || record?.Cliente),
    total: record?.total ?? record?.Total ?? record?.total_usd ?? record?.monto ?? 0,
    fecha: record?.fecha || record?.Fecha || record?.created_at || '',
  }).toLowerCase();

  return (
    (uuidKey && map[uuidKey]) ||
    (idKey && map[idKey]) ||
    (fpKey && map[fpKey]) ||
    []
  );
}

function normalizeDateKey(val) {
  if (!val) return '';
  return String(val).trim().replace('T', ' ').replace(/\.\d+Z?$/i, '').replace(/Z$/i, '');
}

function parseDateMs(val) {
  if (!val) return 0;
  const s = normalizeDateKey(val);
  const direct = Date.parse(s.replace(' ', 'T'));
  if (!Number.isNaN(direct)) return direct;
  // Formato DD/MM/YYYY [HH:MM[:SS]]
  const m = s.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{4})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  if (m) {
    const [, dd, mm, yyyy, hh = '0', mi = '0', ss = '0'] = m;
    return new Date(Number(yyyy), Number(mm) - 1, Number(dd), Number(hh), Number(mi), Number(ss)).getTime();
  }
  return 0;
}

/**
 * Empareja detalles de /sync/pull con ventas o compras.
 * 1) Coincidencia directa por uuid / id (incluyendo variantes de columna de app móvil).
 * 2) Respaldo para detalles huérfanos sincronizados desde móvil (cuando venta_uuid viene vacío
 *    o venta_id es el ID local de SQLite): agrupa por clave local o fecha y cruza por fecha + total.
 */
export function matchSyncDetallesToRecords(records, syncData, type = 'ventas') {
  const resultMap = new Map(); // recordKey -> normalized detalles[]
  if (!Array.isArray(records) || records.length === 0 || !syncData || typeof syncData !== 'object') {
    return resultMap;
  }

  const rawDetalles =
    type === 'compras'
      ? (syncData.compra_detalles || syncData.compras_detalles || syncData.detalles_compras || syncData.CompraDetalles || [])
      : (syncData.venta_detalles || syncData.ventas_detalles || syncData.detalles_ventas || syncData.VentaDetalles || []);

  if (!Array.isArray(rawDetalles) || rawDetalles.length === 0) {
    return resultMap;
  }

  const activeDetalles = rawDetalles.filter((d) => d && Number(d.eliminado ?? d.Eliminado ?? 0) !== 1);

  const getParentKeys = (d) => {
    const candidates =
      type === 'compras'
        ? [d.compra_uuid, d.compra_id, d.id_compra, d.IDCompra, d.CompraUUID, d.compra, d.factura_uuid, d.factura_id]
        : [d.venta_uuid, d.venta_id, d.id_venta, d.IDVenta, d.VentaUUID, d.venta, d.factura_uuid, d.factura_id];
    return candidates
      .filter((k) => k !== undefined && k !== null && String(k).trim() !== '' && String(k).trim() !== '0')
      .map((k) => String(k).trim().toLowerCase());
  };

  // Mapa de claves conocidas de cada registro (uuid e id)
  const keyToRecordIndex = new Map();
  records.forEach((rec, idx) => {
    if (rec?.uuid) keyToRecordIndex.set(String(rec.uuid).trim().toLowerCase(), idx);
    if (rec?.id !== undefined && rec?.id !== null && String(rec.id).trim() !== '') {
      keyToRecordIndex.set(String(rec.id).trim().toLowerCase(), idx);
    }
  });

  // Paso 1: Emparejamiento directo
  const matchedByIndex = new Map();
  const orphanDetalles = [];

  for (const d of activeDetalles) {
    const pKeys = getParentKeys(d);
    let matchedIdx = -1;
    for (const k of pKeys) {
      if (keyToRecordIndex.has(k)) {
        matchedIdx = keyToRecordIndex.get(k);
        break;
      }
    }
    if (matchedIdx >= 0) {
      if (!matchedByIndex.has(matchedIdx)) matchedByIndex.set(matchedIdx, []);
      matchedByIndex.get(matchedIdx).push(d);
    } else {
      // Si el detalle ya tiene un UUID real de otra venta (con guiones), NO tratarlo como huérfano ni cruzarlo con otra venta
      const explicitUuid = String(type === 'compras' ? (d.compra_uuid || d.CompraUUID || '') : (d.venta_uuid || d.VentaUUID || '')).trim();
      if (!explicitUuid || !explicitUuid.includes('-')) {
        orphanDetalles.push({ detail: d, pKeys });
      }
    }
  }

  // Paso 2: Emparejar detalles huérfanos (p. ej. móvil sin venta_uuid o con ID local SQLite)
  if (orphanDetalles.length > 0) {
    const orphanGroups = new Map();
    for (const { detail, pKeys } of orphanDetalles) {
      const fechaNorm = normalizeDateKey(detail.fecha || detail.Fecha || detail.created_at || '');
      const groupKey = pKeys[0] ? `pk:${pKeys[0]}` : (fechaNorm ? `dt:${fechaNorm}` : `solo:${detail.uuid || detail.id || Math.random()}`);
      if (!orphanGroups.has(groupKey)) orphanGroups.set(groupKey, []);
      orphanGroups.get(groupKey).push(detail);
    }

    const groupsArr = Array.from(orphanGroups.values()).map((items) => {
      const normItems = normalizeLineItems(items);
      const sumTotal = normItems.reduce((acc, it) => acc + (Number(it.total) || 0), 0);
      const sampleDate = normalizeDateKey(items[0]?.fecha || items[0]?.Fecha || items[0]?.created_at || '');
      const sampleMs = parseDateMs(sampleDate);
      return { items, normItems, sumTotal, sampleDate, sampleMs, used: false };
    });

    records.forEach((rec, idx) => {
      if (matchedByIndex.has(idx) && matchedByIndex.get(idx).length > 0) return;
      if (Array.isArray(rec?.detalles) && rec.detalles.length > 0) return;

      const recTotal = Number(rec?.total ?? rec?.Total ?? rec?.total_usd ?? rec?.monto ?? 0) || 0;
      const recDate = normalizeDateKey(rec?.fecha || rec?.Fecha || rec?.created_at || '');
      const recMs = parseDateMs(recDate);
      const recDay = recDate.slice(0, 10);

      // 2a. Coincidencia exacta de fecha + hora/segundo Y total compatible (nunca cruzar solo por día sin hora)
      let best = groupsArr.find(
        (g) =>
          !g.used &&
          g.sampleDate &&
          recDate &&
          recDate.length >= 16 &&
          g.sampleDate === recDate &&
          (recTotal <= 0 || Math.abs(g.sumTotal - recTotal) <= 0.5)
      );

      // 2b. Coincidencia por ventana de ±120s + total similar
      if (!best && recMs > 0 && recTotal > 0) {
        best = groupsArr.find(
          (g) =>
            !g.used &&
            g.sampleMs > 0 &&
            Math.abs(g.sampleMs - recMs) <= 120000 &&
            Math.abs(g.sumTotal - recTotal) <= 0.15
        );
      }

      // 2c. Coincidencia mismo día + total exacto (margen 0.02)
      if (!best && recDay && recTotal > 0) {
        best = groupsArr.find(
          (g) =>
            !g.used &&
            g.sampleDate &&
            g.sampleDate.slice(0, 10) === recDay &&
            Math.abs(g.sumTotal - recTotal) <= 0.02
        );
      }

      if (best) {
        best.used = true;
        matchedByIndex.set(idx, best.items);
      }
    });
  }

  // Construir mapa final indexado por uuid e id de cada registro
  records.forEach((rec, idx) => {
    const rawList = matchedByIndex.get(idx);
    if (!rawList || rawList.length === 0) return;
    const norm = normalizeLineItems(rawList);
    if (norm.length === 0) return;
    if (rec?.uuid) resultMap.set(String(rec.uuid).trim().toLowerCase(), norm);
    if (rec?.id !== undefined && rec?.id !== null) resultMap.set(String(rec.id).trim().toLowerCase(), norm);
  });

  return resultMap;
}

