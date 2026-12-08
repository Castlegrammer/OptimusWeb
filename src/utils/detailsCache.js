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
