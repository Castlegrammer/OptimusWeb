import { extractProductCode } from '../components/dashboard/ProductQrModal';

export const IMPORT_FIELDS = [
  { key: 'nombre', label: 'Nombre del Producto', required: true },
  { key: 'categoria', label: 'Categoría', required: true },
  { key: 'proveedor', label: 'Proveedor', required: true },
  { key: 'sku', label: 'Código / SKU', required: false },
  { key: 'costo', label: 'Costo Compra ($)', required: false },
  { key: 'precio', label: 'PVP Venta ($)', required: false },
  { key: 'cantidad', label: 'Stock Inicial', required: false },
  { key: 'unidad', label: 'Unidad', required: false },
  { key: 'exento_iva', label: 'Exento de IVA', required: false },
];

const HEADER_ALIASES = {
  nombre: [
    'nombre',
    'nombre del producto',
    'nombre producto',
    'producto',
    'articulo',
    'articulos',
    'item',
    'name',
    'product',
    'product name',
    'title',
  ],
  categoria: [
    'categoria',
    'categorias',
    'category',
    'rubro',
    'grupo',
    'departamento',
    'linea',
    'familia',
  ],
  proveedor: [
    'proveedor',
    'proveedores',
    'distribuidor',
    'distribuidora',
    'supplier',
    'vendor',
    'suplidor',
  ],
  sku: [
    'sku',
    'codigo',
    'codigo sku',
    'codigo de barras',
    'codigo barras',
    'cod',
    'barcode',
    'bar code',
    'ean',
    'upc',
    'referencia',
    'ref',
  ],
  costo: [
    'costo',
    'costo usd',
    'costo unitario',
    'precio compra',
    'precio de compra',
    'compra',
    'valor compra',
    'cost',
    'unit cost',
    'cost price',
  ],
  precio: [
    'precio',
    'pvp',
    'pvp usd',
    'precio usd',
    'precio venta',
    'precio de venta',
    'venta',
    'valor venta',
    'price',
    'sale price',
    'selling price',
  ],
  cantidad: [
    'stock',
    'stock inicial',
    'stock actual',
    'cantidad',
    'existencia',
    'existencias',
    'inventario',
    'qty',
    'quantity',
    'unidades',
  ],
  unidad: ['unidad', 'unidad medida', 'unidad de medida', 'und', 'medida', 'unit', 'uom'],
  exento_iva: [
    'exento iva',
    'exento de iva',
    'exento',
    'sin iva',
    'iva exento',
    'no iva',
    'iva 0',
    'tax exempt',
    'exempt',
  ],
};

export function normalizeText(value) {
  return String(value ?? '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[_-]+/g, ' ')
    .replace(/[()$]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function detectColumnMapping(headers = []) {
  const normalizedHeaders = headers.map((h) => normalizeText(h));
  const mapping = {};
  const usedIndices = new Set();

  // Primera pasada: coincidencia exacta contra alias
  for (const field of IMPORT_FIELDS) {
    const aliases = HEADER_ALIASES[field.key] || [];
    const idx = normalizedHeaders.findIndex(
      (h, i) => !usedIndices.has(i) && h && aliases.includes(h)
    );
    if (idx !== -1) {
      mapping[field.key] = idx;
      usedIndices.add(idx);
    }
  }

  // Segunda pasada: coincidencia parcial para encabezados compuestos
  for (const field of IMPORT_FIELDS) {
    if (mapping[field.key] !== undefined) continue;
    const aliases = HEADER_ALIASES[field.key] || [];
    const idx = normalizedHeaders.findIndex(
      (h, i) =>
        !usedIndices.has(i) &&
        h &&
        aliases.some((alias) => h.includes(alias) || alias.includes(h))
    );
    if (idx !== -1) {
      mapping[field.key] = idx;
      usedIndices.add(idx);
    }
  }

  return mapping;
}

export function parseFlexibleNumber(raw) {
  if (raw === null || raw === undefined || raw === '') {
    return { value: 0, provided: false, valid: true };
  }
  if (typeof raw === 'number') {
    return Number.isFinite(raw)
      ? { value: raw, provided: true, valid: raw >= 0 }
      : { value: 0, provided: true, valid: false };
  }

  let cleaned = String(raw)
    .trim()
    .replace(/^(usd|bs\.?|ves|\$)\s*/i, '')
    .replace(/\s*(usd|bs\.?|ves|\$)$/i, '')
    .replace(/\s+/g, '');

  if (!cleaned) {
    return { value: 0, provided: false, valid: true };
  }

  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');

  if (lastComma !== -1 && lastDot !== -1) {
    if (lastComma > lastDot) {
      // Formato 1.250,50
      cleaned = cleaned.replace(/\./g, '').replace(',', '.');
    } else {
      // Formato 1,250.50
      cleaned = cleaned.replace(/,/g, '');
    }
  } else if (lastComma !== -1) {
    // Formato 12,50 vs 1,250
    if (/^-?\d+,\d{1,2}$/.test(cleaned)) {
      cleaned = cleaned.replace(',', '.');
    } else {
      cleaned = cleaned.replace(/,/g, '');
    }
  }

  const num = Number(cleaned);
  if (!Number.isFinite(num)) {
    return { value: 0, provided: true, valid: false };
  }
  return { value: num, provided: true, valid: num >= 0 };
}

export async function parseSpreadsheetFile(file) {
  if (!file) throw new Error('No se seleccionó ningún archivo.');

  const XLSX = await import('xlsx');
  const fileName = String(file.name || '').toLowerCase();
  let workbook;

  if (fileName.endsWith('.csv') || fileName.endsWith('.txt')) {
    const rawText = await file.text();
    const cleanText = rawText.replace(/^\uFEFF/, '');
    workbook = XLSX.read(cleanText, { type: 'string', raw: false });
  } else {
    const buffer = await file.arrayBuffer();
    workbook = XLSX.read(buffer, { type: 'array' });
  }

  const firstSheetName = workbook.SheetNames?.[0];
  if (!firstSheetName) {
    throw new Error('El archivo no contiene hojas válidas.');
  }

  const sheet = workbook.Sheets[firstSheetName];
  const matrix = XLSX.utils.sheet_to_json(sheet, { header: 1, defval: '' });

  // Buscar primera fila con al menos una celda con contenido
  const headerRowIdx = matrix.findIndex(
    (row) => Array.isArray(row) && row.some((cell) => String(cell ?? '').trim() !== '')
  );

  if (headerRowIdx === -1) {
    throw new Error('El archivo está vacío.');
  }

  const rawHeaders = matrix[headerRowIdx];
  const headers = rawHeaders.map((h, i) => {
    const text = String(h ?? '').trim();
    return text || `Columna ${i + 1}`;
  });

  const rows = matrix
    .slice(headerRowIdx + 1)
    .filter((row) => Array.isArray(row) && row.some((cell) => String(cell ?? '').trim() !== ''));

  if (rows.length === 0) {
    throw new Error('El archivo tiene encabezados pero no contiene filas de productos.');
  }

  return {
    sheetName: firstSheetName,
    headers,
    rows,
  };
}

export function evaluateImportRows({
  rows = [],
  columnMapping = {},
  existingProducts = [],
  existingCategories = [],
  existingSuppliers = [],
}) {
  const existingCatSet = new Set(
    existingCategories.map((c) => normalizeText(c.nombre)).filter(Boolean)
  );
  const existingSupSet = new Set(
    existingSuppliers.map((s) => normalizeText(s.nombre || s.name)).filter(Boolean)
  );

  const existingBySku = new Map();
  const existingByName = new Map();
  existingProducts.forEach((p) => {
    const code = normalizeText(extractProductCode(p));
    if (code) existingBySku.set(code, p);
    const rawSku = normalizeText(p.codigo || p.sku || '');
    if (rawSku) existingBySku.set(rawSku, p);
    const nameKey = normalizeText(p.nombre);
    if (nameKey && !existingByName.has(nameKey)) existingByName.set(nameKey, p);
  });

  const seenNamesInFile = new Set();
  const seenSkusInFile = new Set();
  const newCategoriesMap = new Map();
  const newSuppliersMap = new Map();

  const evaluatedRows = rows.map((row, index) => {
    const getCell = (fieldKey) => {
      const colIdx = columnMapping[fieldKey];
      if (colIdx === undefined || colIdx === null || colIdx === '') return '';
      return String(row[colIdx] ?? '').trim();
    };

    const getRawCell = (fieldKey) => {
      const colIdx = columnMapping[fieldKey];
      if (colIdx === undefined || colIdx === null || colIdx === '') return '';
      return row[colIdx];
    };

    const nombre = getCell('nombre');
    const categoria = getCell('categoria');
    const proveedor = getCell('proveedor');
    const sku = getCell('sku');
    const unidad = getCell('unidad') || 'Unidad';
    const rawExento = getRawCell('exento_iva');
    const exentoStr = normalizeText(rawExento);
    const exentoIvaProvided = rawExento !== undefined && rawExento !== null && String(rawExento).trim() !== '';
    const exentoIva =
      rawExento === true ||
      rawExento === 1 ||
      ['si', 's', '1', 'true', 'x', 'exento', 'yes', 'y'].includes(exentoStr);

    const costoParsed = parseFlexibleNumber(getRawCell('costo'));
    const precioParsed = parseFlexibleNumber(getRawCell('precio'));
    const cantidadParsed = parseFlexibleNumber(getRawCell('cantidad'));

    const errors = [];
    if (!nombre) errors.push('Falta nombre');
    if (!categoria) errors.push('Falta categoría');
    if (!proveedor) errors.push('Falta proveedor');
    if (!costoParsed.valid) errors.push('Costo inválido');
    if (!precioParsed.valid) errors.push('PVP inválido');
    if (!cantidadParsed.valid) errors.push('Stock inválido');

    const normName = normalizeText(nombre);
    const normSku = normalizeText(sku);
    const normCat = normalizeText(categoria);
    const normSup = normalizeText(proveedor);

    const existingMatch =
      (normSku && existingBySku.get(normSku)) ||
      (normName && existingByName.get(normName)) ||
      null;

    const duplicateInFile =
      (normSku && seenSkusInFile.has(normSku)) ||
      (normName && seenNamesInFile.has(normName));

    if (normName) seenNamesInFile.add(normName);
    if (normSku) seenSkusInFile.add(normSku);

    if (errors.length === 0) {
      if (normCat && !existingCatSet.has(normCat) && !newCategoriesMap.has(normCat)) {
        newCategoriesMap.set(normCat, categoria);
      }
      if (normSup && !existingSupSet.has(normSup) && !newSuppliersMap.has(normSup)) {
        newSuppliersMap.set(normSup, proveedor);
      }
    }

    let status = 'ready';
    if (errors.length > 0) status = 'error';
    else if (existingMatch) status = 'duplicate_existing';
    else if (duplicateInFile) status = 'duplicate_file';

    return {
      rowNumber: index + 2,
      nombre,
      categoria,
      proveedor,
      sku,
      costo: Number(costoParsed.value.toFixed(2)),
      costoProvided: costoParsed.provided,
      precio: Number(precioParsed.value.toFixed(2)),
      precioProvided: precioParsed.provided,
      cantidad: Number(cantidadParsed.value),
      cantidadProvided: cantidadParsed.provided,
      unidad,
      exento_iva: exentoIva,
      exentoIvaProvided,
      errors,
      status,
      existingMatch,
    };
  });

  return {
    evaluatedRows,
    newCategories: Array.from(newCategoriesMap.values()),
    newSuppliers: Array.from(newSuppliersMap.values()),
  };
}

const TEMPLATE_HEADERS = [
  'Nombre',
  'Categoria',
  'Proveedor',
  'Codigo_SKU',
  'Costo_USD',
  'PVP_USD',
  'Stock',
  'Unidad',
  'Exento_IVA',
];

const TEMPLATE_SAMPLE_ROWS = [
  ['Harina de Maíz Blanco 1kg', 'Abarrotes', 'Alimentos Polar', '759100100101', 0.95, 1.35, 24, 'Unidad', 'SI'],
  ['Aceite Vegetal 1L', 'Abarrotes', 'Distribuidora Santa Elena C.A.', '759100200202', 2.4, 3.2, 12, 'Unidad', 'NO'],
  ['Refresco Cola 1.5L', 'Bebidas', 'Pepsi-Cola Venezuela', '', 1.1, 1.65, 18, 'Unidad', 'NO'],
];

export async function downloadExcelTemplate() {
  const XLSX = await import('xlsx');
  const wb = XLSX.utils.book_new();

  const dataSheet = XLSX.utils.aoa_to_sheet([TEMPLATE_HEADERS, ...TEMPLATE_SAMPLE_ROWS]);
  dataSheet['!cols'] = [
    { wch: 28 },
    { wch: 16 },
    { wch: 28 },
    { wch: 18 },
    { wch: 12 },
    { wch: 12 },
    { wch: 10 },
    { wch: 12 },
    { wch: 12 },
  ];
  XLSX.utils.book_append_sheet(wb, dataSheet, 'Productos');

  const instructionsRows = [
    ['Columna', 'Obligatorio', 'Descripción'],
    ['Nombre', 'Sí', 'Nombre comercial del producto'],
    ['Categoria', 'Sí', 'Categoría del producto (si no existe, se crea automáticamente)'],
    ['Proveedor', 'Sí', 'Proveedor o distribuidor (si no existe, se crea automáticamente)'],
    ['Codigo_SKU', 'No', 'Código de barras o SKU. Si se deja vacío se genera automáticamente'],
    ['Costo_USD', 'No', 'Costo unitario de compra en USD (por defecto 0)'],
    ['PVP_USD', 'No', 'Precio de venta al público en USD (por defecto 0)'],
    ['Stock', 'No', 'Existencias iniciales en inventario (por defecto 0)'],
    ['Unidad', 'No', 'Unidad de medida (ej. Unidad, Kg, Caja). Por defecto Unidad'],
    ['Exento_IVA', 'No', 'Escribe SI o 1 si el producto está exento de IVA (0%). Por defecto NO'],
  ];
  const infoSheet = XLSX.utils.aoa_to_sheet(instructionsRows);
  infoSheet['!cols'] = [{ wch: 16 }, { wch: 14 }, { wch: 62 }];
  XLSX.utils.book_append_sheet(wb, infoSheet, 'Instrucciones');

  XLSX.writeFile(wb, 'plantilla_productos_optimus360.xlsx');
}

export function downloadCsvTemplate() {
  const escapeCsv = (val) => {
    const str = String(val ?? '');
    if (str.includes(';') || str.includes('"') || str.includes('\n')) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };

  const lines = [
    TEMPLATE_HEADERS.map(escapeCsv).join(';'),
    ...TEMPLATE_SAMPLE_ROWS.map((row) => row.map(escapeCsv).join(';')),
  ];

  const csvContent = '\uFEFF' + lines.join('\r\n');
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute('download', 'plantilla_productos_optimus360.csv');
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
