import React, { useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Loader2,
  Package,
  RefreshCw,
  Upload,
  X,
} from 'lucide-react';
import api from '../../services/api';
import { extractProductCode, generateAutoProductCode } from './ProductQrModal';
import {
  IMPORT_FIELDS,
  detectColumnMapping,
  downloadCsvTemplate,
  downloadExcelTemplate,
  evaluateImportRows,
  normalizeText,
  parseSpreadsheetFile,
} from '../../utils/productImport';

export default function ImportProductsModal({ isOpen, onClose, onImported }) {
  const fileInputRef = useRef(null);

  const [step, setStep] = useState('upload'); // 'upload' | 'preview' | 'importing' | 'done'
  const [parsing, setParsing] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const [fileName, setFileName] = useState('');
  const [sheetName, setSheetName] = useState('');
  const [headers, setHeaders] = useState([]);
  const [rawRows, setRawRows] = useState([]);
  const [columnMapping, setColumnMapping] = useState({});
  const [showMappingEditor, setShowMappingEditor] = useState(false);

  const [existingProducts, setExistingProducts] = useState([]);
  const [existingCategories, setExistingCategories] = useState([]);
  const [existingSuppliers, setExistingSuppliers] = useState([]);

  const [duplicateMode, setDuplicateMode] = useState('skip'); // 'skip' | 'update' | 'create'
  const [previewFilter, setPreviewFilter] = useState('all'); // 'all' | 'ready' | 'duplicate' | 'error'
  const [rowOverrides, setRowOverrides] = useState({}); // { [rowNumber]: { costo?, precio?, cantidad? } }

  const [progress, setProgress] = useState({ current: 0, total: 0, phase: '' });
  const [resultSummary, setResultSummary] = useState(null);

  const resetState = () => {
    setStep('upload');
    setParsing(false);
    setErrorMsg('');
    setFileName('');
    setSheetName('');
    setHeaders([]);
    setRawRows([]);
    setColumnMapping({});
    setShowMappingEditor(false);
    setDuplicateMode('skip');
    setPreviewFilter('all');
    setRowOverrides({});
    setProgress({ current: 0, total: 0, phase: '' });
    setResultSummary(null);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleRowOverride = (rowNumber, field, rawVal) => {
    const parsed = rawVal === '' ? '' : Math.max(0, parseFloat(rawVal));
    setRowOverrides((prev) => ({
      ...prev,
      [rowNumber]: {
        ...(prev[rowNumber] || {}),
        [field]: parsed === '' || Number.isNaN(parsed) ? 0 : parsed,
        [`${field}Provided`]: rawVal !== '',
      },
    }));
  };

  const handleClose = () => {
    if (step === 'importing') return;
    resetState();
    onClose();
  };

  const handleFileSelected = async (file) => {
    if (!file) return;
    setParsing(true);
    setErrorMsg('');

    try {
      const [parsed, prodsRes, catsRes, supsRes] = await Promise.all([
        parseSpreadsheetFile(file),
        api.productos.getAll().catch(() => []),
        api.categorias.getAll().catch(() => []),
        api.proveedores.getAll().catch(() => []),
      ]);

      const detected = detectColumnMapping(parsed.headers);
      const missingRequired = IMPORT_FIELDS.filter(
        (f) => f.required && detected[f.key] === undefined
      );

      setFileName(file.name);
      setSheetName(parsed.sheetName);
      setHeaders(parsed.headers);
      setRawRows(parsed.rows);
      setColumnMapping(detected);
      setShowMappingEditor(missingRequired.length > 0);

      setExistingProducts(Array.isArray(prodsRes) ? prodsRes : []);
      setExistingCategories(Array.isArray(catsRes) ? catsRes : []);
      setExistingSuppliers(Array.isArray(supsRes) ? supsRes : []);

      setStep('preview');
    } catch (err) {
      setErrorMsg(err.message || 'No se pudo leer el archivo seleccionado.');
    } finally {
      setParsing(false);
    }
  };

  const evaluation = useMemo(() => {
    if (rawRows.length === 0) {
      return { evaluatedRows: [], newCategories: [], newSuppliers: [] };
    }
    const base = evaluateImportRows({
      rows: rawRows,
      columnMapping,
      existingProducts,
      existingCategories,
      existingSuppliers,
    });
    if (Object.keys(rowOverrides).length === 0) return base;
    return {
      ...base,
      evaluatedRows: base.evaluatedRows.map((r) => {
        const ov = rowOverrides[r.rowNumber];
        if (!ov) return r;
        return {
          ...r,
          ...(ov.costo !== undefined ? { costo: ov.costo, costoProvided: ov.costoProvided ?? true } : {}),
          ...(ov.precio !== undefined ? { precio: ov.precio, precioProvided: ov.precioProvided ?? true } : {}),
          ...(ov.cantidad !== undefined ? { cantidad: ov.cantidad, cantidadProvided: ov.cantidadProvided ?? true } : {}),
        };
      }),
    };
  }, [rawRows, columnMapping, existingProducts, existingCategories, existingSuppliers, rowOverrides]);

  const stats = useMemo(() => {
    const rows = evaluation.evaluatedRows;
    const ready = rows.filter((r) => r.status === 'ready').length;
    const duplicateExisting = rows.filter((r) => r.status === 'duplicate_existing').length;
    const duplicateFile = rows.filter((r) => r.status === 'duplicate_file').length;
    const errors = rows.filter((r) => r.status === 'error').length;

    let actionable = ready;
    if (duplicateMode === 'update' || duplicateMode === 'create') {
      actionable += duplicateExisting;
    }
    if (duplicateMode === 'create') {
      actionable += duplicateFile;
    }

    return {
      total: rows.length,
      ready,
      duplicateExisting,
      duplicateFile,
      duplicatesTotal: duplicateExisting + duplicateFile,
      errors,
      actionable,
    };
  }, [evaluation.evaluatedRows, duplicateMode]);

  const filteredPreviewRows = useMemo(() => {
    return evaluation.evaluatedRows.filter((r) => {
      if (previewFilter === 'ready') return r.status === 'ready';
      if (previewFilter === 'duplicate') {
        return r.status === 'duplicate_existing' || r.status === 'duplicate_file';
      }
      if (previewFilter === 'error') return r.status === 'error';
      return true;
    });
  }, [evaluation.evaluatedRows, previewFilter]);

  const requiredMappingComplete =
    columnMapping.nombre !== undefined &&
    columnMapping.categoria !== undefined &&
    columnMapping.proveedor !== undefined;

  const handleStartImport = async () => {
    if (!requiredMappingComplete || stats.actionable === 0) return;

    setStep('importing');
    setErrorMsg('');

    const rowsToProcess = evaluation.evaluatedRows.filter((r) => {
      if (r.status === 'error') return false;
      if (r.status === 'ready') return true;
      if (r.status === 'duplicate_existing') return duplicateMode !== 'skip';
      if (r.status === 'duplicate_file') return duplicateMode === 'create';
      return false;
    });

    const summary = {
      created: 0,
      updated: 0,
      skipped: evaluation.evaluatedRows.length - rowsToProcess.length,
      categoriesCreated: 0,
      suppliersCreated: 0,
      rowErrors: [],
    };

    try {
      // 1. Crear categorías nuevas automáticamente
      const catsNeeded = new Map();
      const supNeeded = new Map();
      rowsToProcess.forEach((r) => {
        const nc = normalizeText(r.categoria);
        if (nc && evaluation.newCategories.some((c) => normalizeText(c) === nc)) {
          if (!catsNeeded.has(nc)) catsNeeded.set(nc, r.categoria);
        }
        const ns = normalizeText(r.proveedor);
        if (ns && evaluation.newSuppliers.some((s) => normalizeText(s) === ns)) {
          if (!supNeeded.has(ns)) supNeeded.set(ns, r.proveedor);
        }
      });

      const totalSteps = catsNeeded.size + supNeeded.size + rowsToProcess.length;
      let doneSteps = 0;

      if (catsNeeded.size > 0) {
        setProgress({
          current: doneSteps,
          total: totalSteps,
          phase: 'Creando categorías nuevas...',
        });
        for (const catName of catsNeeded.values()) {
          try {
            await api.categorias.create(catName);
            summary.categoriesCreated += 1;
          } catch (e) {
            // Ignorar si ya existía en servidor
          }
          doneSteps += 1;
          setProgress({
            current: doneSteps,
            total: totalSteps,
            phase: `Creando categoría "${catName}"...`,
          });
        }
      }

      // 2. Crear proveedores nuevos automáticamente
      if (supNeeded.size > 0) {
        for (const supName of supNeeded.values()) {
          try {
            await api.proveedores.create({
              nombre: supName,
              responsable: 'Contacto Comercial',
              direccion: '',
              telefono: '',
              zona: 'Principal',
            });
            summary.suppliersCreated += 1;
          } catch (e) {
            // Ignorar si ya existía
          }
          doneSteps += 1;
          setProgress({
            current: doneSteps,
            total: totalSteps,
            phase: `Creando proveedor "${supName}"...`,
          });
        }
      }

      // 3. Re-cargar catálogos para enlazar UUIDs reales de categorías y proveedores
      const [freshCats, freshSups] = await Promise.all([
        api.categorias.getAll().catch(() => existingCategories),
        api.proveedores.getAll().catch(() => existingSuppliers),
      ]);

      const catByNorm = new Map(
        (Array.isArray(freshCats) ? freshCats : []).map((c) => [normalizeText(c.nombre), c])
      );
      const supByNorm = new Map(
        (Array.isArray(freshSups) ? freshSups : []).map((s) => [
          normalizeText(s.nombre || s.name),
          s,
        ])
      );

      // 4. Crear o actualizar productos
      for (const row of rowsToProcess) {
        const matchedCat = catByNorm.get(normalizeText(row.categoria));
        const matchedSup = supByNorm.get(normalizeText(row.proveedor));

        setProgress({
          current: doneSteps,
          total: totalSteps,
          phase: `Procesando "${row.nombre}"...`,
        });

        try {
          if (row.status === 'duplicate_existing' && duplicateMode === 'update' && row.existingMatch) {
            const targetUuid = row.existingMatch.id || row.existingMatch.uuid;
            const resolvedSku = row.sku || extractProductCode(row.existingMatch);
            const updatePayload = {
              nombre: row.nombre,
              descripcion: resolvedSku
                ? `SKU: ${resolvedSku}`
                : row.existingMatch.descripcion || '',
              categoria: row.categoria,
              categoria_uuid: matchedCat?.uuid || row.existingMatch.categoria_uuid || null,
              proveedor: row.proveedor,
              proveedor_uuid: matchedSup?.uuid || row.existingMatch.proveedor_uuid || null,
              costo: row.costoProvided ? row.costo : Number(row.existingMatch.costo) || 0,
              precio: row.precioProvided ? row.precio : Number(row.existingMatch.precio) || 0,
              cantidad: row.cantidadProvided
                ? row.cantidad
                : Number(row.existingMatch.cantidad) || 0,
              unidad: row.unidad || row.existingMatch.unidad || 'Unidad',
              ...(row.exentoIvaProvided ? { exento_iva: row.exento_iva ? 1 : 0 } : {}),
            };
            await api.productos.update(targetUuid, updatePayload);
            summary.updated += 1;
          } else {
            const resolvedSku = row.sku || generateAutoProductCode();
            const createPayload = {
              nombre: row.nombre,
              descripcion: `SKU: ${resolvedSku}`,
              categoria: row.categoria,
              categoria_uuid: matchedCat?.uuid || null,
              proveedor: row.proveedor,
              proveedor_uuid: matchedSup?.uuid || null,
              costo: row.costo,
              precio: row.precio,
              cantidad: row.cantidad,
              unidad: row.unidad || 'Unidad',
              exento_iva: row.exento_iva ? 1 : 0,
            };
            await api.productos.create(createPayload);
            summary.created += 1;
          }
        } catch (err) {
          summary.rowErrors.push({
            rowNumber: row.rowNumber,
            nombre: row.nombre,
            message: err.message || 'Error al guardar producto',
          });
        }

        doneSteps += 1;
        setProgress({
          current: doneSteps,
          total: totalSteps,
          phase: `Procesando "${row.nombre}"...`,
        });
      }

      setResultSummary(summary);
      setStep('done');

      if (onImported) {
        await onImported(summary);
      }
      if (typeof window !== 'undefined') {
        window.dispatchEvent(new Event('optimus:inventory_updated'));
        window.dispatchEvent(new Event('optimus:data_updated'));
      }
    } catch (err) {
      setErrorMsg(err.message || 'Ocurrió un error durante la importación.');
      setStep('preview');
    }
  };

  if (!isOpen) return null;

  const progressPct =
    progress.total > 0 ? Math.min(100, Math.round((progress.current / progress.total) * 100)) : 0;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/55 backdrop-blur-xs animate-in fade-in duration-150"
      onClick={handleClose}
    >
      <div
        className="bg-white border border-slate-200 rounded-3xl p-5 sm:p-6 max-w-4xl w-full relative shadow-2xl text-xs space-y-4 max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Cabecera */}
        <div className="flex items-center justify-between pb-3 border-b border-slate-100 shrink-0">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-blue-500/20">
              <FileSpreadsheet className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-extrabold text-slate-900">
                Importar Productos desde Excel o CSV
              </h3>
              <p className="text-[11px] text-slate-500">
                Carga tu inventario actual con precios, costos, proveedores y stock de forma masiva
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={step === 'importing'}
            onClick={handleClose}
            className="p-1.5 rounded-xl text-slate-400 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-40 transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Error banner */}
        {errorMsg && (
          <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl flex items-start gap-2.5 shrink-0">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
            <div className="flex-1">
              <p className="font-bold text-[11px] text-rose-900">Error al procesar archivo</p>
              <p className="text-[11px] leading-tight text-rose-700">{errorMsg}</p>
            </div>
          </div>
        )}

        {/* Cuerpo scrolleable */}
        <div className="flex-1 overflow-y-auto space-y-4 pr-0.5">
          {/* PASO 1: SUBIR ARCHIVO */}
          {step === 'upload' && (
            <div className="space-y-4">
              <div
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const dropped = e.dataTransfer?.files?.[0];
                  if (dropped) handleFileSelected(dropped);
                }}
                onClick={() => !parsing && fileInputRef.current?.click()}
                className="border-2 border-dashed border-slate-300 hover:border-blue-500 bg-slate-50/70 hover:bg-blue-50/30 rounded-3xl p-8 text-center transition-all cursor-pointer space-y-2.5"
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".xlsx,.xls,.csv"
                  className="hidden"
                  onChange={(e) => handleFileSelected(e.target.files?.[0])}
                />

                <div className="w-12 h-12 rounded-2xl bg-blue-100 text-blue-600 flex items-center justify-center mx-auto">
                  {parsing ? (
                    <Loader2 className="w-6 h-6 animate-spin" />
                  ) : (
                    <Upload className="w-6 h-6" />
                  )}
                </div>

                <div>
                  <p className="text-sm font-extrabold text-slate-900">
                    {parsing
                      ? 'Leyendo archivo y validando catálogo...'
                      : 'Haz clic o arrastra tu archivo Excel (.xlsx, .xls) o CSV aquí'}
                  </p>
                  <p className="text-[11px] text-slate-500 mt-1">
                    No importa si ya tienes tus columnas con otros nombres: podrás revisar el mapeo antes de importar.
                  </p>
                </div>
              </div>

              {/* Plantillas descargables */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div>
                  <p className="font-bold text-slate-900">¿Aún no tienes el archivo armado?</p>
                  <p className="text-[11px] text-slate-500">
                    Descarga una plantilla con ejemplos listos para rellenar en Excel o Google Sheets.
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => downloadExcelTemplate()}
                    className="px-3 py-2 bg-emerald-600 hover:bg-emerald-700 text-white rounded-xl font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Plantilla Excel (.xlsx)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => downloadCsvTemplate()}
                    className="px-3 py-2 bg-white hover:bg-slate-100 text-slate-700 border border-slate-300 rounded-xl font-bold flex items-center gap-1.5 transition-colors cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Plantilla CSV</span>
                  </button>
                </div>
              </div>

              {/* Reglas rápidas */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[11px]">
                <div className="p-3.5 rounded-2xl bg-blue-50/70 border border-blue-200/70">
                  <p className="font-extrabold text-blue-900 mb-1">Campos obligatorios</p>
                  <p className="text-blue-800">
                    Solo <strong>Nombre</strong>, <strong>Categoría</strong> y <strong>Proveedor</strong> son obligatorios. Si la categoría o el proveedor no existen, el sistema los creará automáticamente.
                  </p>
                </div>
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80">
                  <p className="font-extrabold text-slate-800 mb-1">Campos opcionales incluidos</p>
                  <p className="text-slate-600">
                    Puedes traer <strong>Costo de compra ($)</strong>, <strong>PVP ($)</strong>, <strong>Stock inicial</strong>, <strong>SKU / Código</strong> (se genera automático si falta) y <strong>Unidad</strong>.
                  </p>
                </div>
              </div>
            </div>
          )}

          {/* PASO 2: VISTA PREVIA Y MAPEO */}
          {step === 'preview' && (
            <div className="space-y-3.5">
              {/* Info archivo + toggle mapeo */}
              <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-2xl bg-slate-50 border border-slate-200">
                <div className="flex items-center gap-2 min-w-0">
                  <FileSpreadsheet className="w-4 h-4 text-blue-600 shrink-0" />
                  <span className="font-bold text-slate-900 truncate">{fileName}</span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-white border border-slate-200 text-slate-600 font-mono">
                    {sheetName} • {stats.total} filas
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowMappingEditor((v) => !v)}
                    className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 font-bold text-[11px] cursor-pointer"
                  >
                    {showMappingEditor ? 'Ocultar columnas' : 'Ajustar columnas'}
                  </button>
                  <button
                    type="button"
                    onClick={resetState}
                    className="px-2.5 py-1.5 rounded-xl bg-white hover:bg-slate-100 border border-slate-300 text-slate-700 font-bold text-[11px] flex items-center gap-1 cursor-pointer"
                  >
                    <RefreshCw className="w-3 h-3" />
                    <span>Otro archivo</span>
                  </button>
                </div>
              </div>

              {/* Editor de mapeo de columnas */}
              {showMappingEditor && (
                <div className="p-3.5 rounded-2xl bg-indigo-50/50 border border-indigo-200/80 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <p className="font-extrabold text-indigo-950 text-[11px]">
                      Asignación de Columnas del Archivo
                    </p>
                    {!requiredMappingComplete && (
                      <span className="text-[10px] font-bold text-rose-700 bg-rose-100 px-2 py-0.5 rounded-full">
                        Asigna Nombre, Categoría y Proveedor para continuar
                      </span>
                    )}
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                    {IMPORT_FIELDS.map((field) => (
                      <div key={field.key}>
                        <label className="block text-[10px] font-bold text-slate-700 mb-1">
                          {field.label} {field.required && <span className="text-rose-500">*</span>}
                        </label>
                        <select
                          value={columnMapping[field.key] ?? ''}
                          onChange={(e) => {
                            const val = e.target.value;
                            setColumnMapping((prev) => ({
                              ...prev,
                              [field.key]: val === '' ? undefined : Number(val),
                            }));
                          }}
                          className="w-full bg-white border border-slate-300 rounded-xl px-2 py-1.5 text-[11px] text-slate-900 font-semibold"
                        >
                          <option value="">-- No usar --</option>
                          {headers.map((h, i) => (
                            <option key={i} value={i}>
                              {h}
                            </option>
                          ))}
                        </select>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Tarjetas resumen */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                <div className="p-3 rounded-2xl bg-emerald-50 border border-emerald-200">
                  <div className="text-[10px] font-bold uppercase text-emerald-800">Listos nuevos</div>
                  <div className="text-lg font-mono font-extrabold text-emerald-950">{stats.ready}</div>
                </div>
                <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200">
                  <div className="text-[10px] font-bold uppercase text-amber-800">Duplicados</div>
                  <div className="text-lg font-mono font-extrabold text-amber-950">
                    {stats.duplicatesTotal}
                  </div>
                </div>
                <div className="p-3 rounded-2xl bg-rose-50 border border-rose-200">
                  <div className="text-[10px] font-bold uppercase text-rose-800">Con errores</div>
                  <div className="text-lg font-mono font-extrabold text-rose-950">{stats.errors}</div>
                </div>
                <div className="p-3 rounded-2xl bg-blue-50 border border-blue-200">
                  <div className="text-[10px] font-bold uppercase text-blue-800">Auto-creación</div>
                  <div className="text-[11px] font-bold text-blue-950 mt-0.5">
                    {evaluation.newCategories.length} cat. / {evaluation.newSuppliers.length} prov.
                  </div>
                </div>
              </div>

              {/* Opciones para duplicados */}
              {stats.duplicatesTotal > 0 && (
                <div className="p-3 rounded-2xl bg-amber-50/80 border border-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div className="text-[11px] text-amber-950">
                    <strong>Se detectaron {stats.duplicatesTotal} productos ya existentes o repetidos.</strong>{' '}
                    ¿Qué hacemos con ellos?
                  </div>
                  <select
                    value={duplicateMode}
                    onChange={(e) => setDuplicateMode(e.target.value)}
                    className="bg-white border border-amber-300 rounded-xl px-3 py-1.5 text-xs font-bold text-slate-900 cursor-pointer"
                  >
                    <option value="skip">Omitir duplicados (solo crear nuevos)</option>
                    <option value="update">Actualizar existentes (precio, costo y stock)</option>
                    <option value="create">Importar como productos nuevos</option>
                  </select>
                </div>
              )}

              {/* Filtros de vista previa */}
              <div className="flex flex-wrap items-center gap-1.5">
                {[
                  { id: 'all', label: `Todos (${stats.total})` },
                  { id: 'ready', label: `Listos (${stats.ready})` },
                  { id: 'duplicate', label: `Duplicados (${stats.duplicatesTotal})` },
                  { id: 'error', label: `Errores (${stats.errors})` },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setPreviewFilter(tab.id)}
                    className={`px-3 py-1 rounded-xl text-[11px] font-bold cursor-pointer transition-colors ${
                      previewFilter === tab.id
                        ? 'bg-slate-900 text-white'
                        : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              {/* Aviso de edición directa de precios */}
              {evaluation.evaluatedRows.some((r) => r.status !== 'error' && Number(r.precio) <= 0) && (
                <div className="p-2.5 rounded-2xl bg-blue-50/80 border border-blue-200 text-[11px] text-blue-900">
                  <strong>Tip:</strong> Algunas filas vienen sin PVP ($0.00). Puedes escribir el <strong>Costo</strong>, <strong>PVP</strong> o <strong>Stock</strong> directamente en la tabla antes de importar, o editarlos luego en <strong>Inventario</strong> o <strong>Productos</strong>.
                </div>
              )}

              {/* Tabla de vista previa */}
              <div className="border border-slate-200 rounded-2xl overflow-hidden">
                <div className="overflow-x-auto max-h-64">
                  <table className="w-full text-left text-[11px]">
                    <thead className="bg-slate-50 border-b border-slate-200 text-slate-500 font-bold uppercase sticky top-0">
                      <tr>
                        <th className="py-2.5 px-3">Fila</th>
                        <th className="py-2.5 px-3">Producto</th>
                        <th className="py-2.5 px-3">Categoría</th>
                        <th className="py-2.5 px-3">Proveedor</th>
                        <th className="py-2.5 px-2">Costo ($)</th>
                        <th className="py-2.5 px-2">PVP ($)</th>
                        <th className="py-2.5 px-2">Stock</th>
                        <th className="py-2.5 px-3">Estado</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredPreviewRows.slice(0, 150).map((row) => (
                        <tr key={row.rowNumber} className="hover:bg-slate-50/70">
                          <td className="py-2 px-3 font-mono text-slate-400">#{row.rowNumber}</td>
                          <td className="py-2 px-3">
                            <div className="flex items-center gap-1.5 flex-wrap">
                              <span className="font-bold text-slate-900">
                                {row.nombre || <span className="text-rose-500 italic">Sin nombre</span>}
                              </span>
                              {row.exento_iva && (
                                <span className="px-1.5 py-0.5 rounded-md text-[9px] font-extrabold uppercase bg-emerald-50 text-emerald-700 border border-emerald-200">
                                  Exento IVA
                                </span>
                              )}
                            </div>
                            {row.sku && (
                              <span className="text-[10px] font-mono text-slate-400 block">
                                SKU: {row.sku}
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-slate-700">
                            {row.categoria || <span className="text-rose-500 italic">Falta</span>}
                          </td>
                          <td className="py-2 px-3 text-slate-700">
                            {row.proveedor || <span className="text-rose-500 italic">Falta</span>}
                          </td>
                          <td className="py-1.5 px-2">
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={row.costo}
                              onChange={(e) => handleRowOverride(row.rowNumber, 'costo', e.target.value)}
                              className="w-16 bg-white border border-slate-200 focus:border-blue-500 rounded-lg px-1.5 py-0.5 font-mono text-slate-700"
                            />
                          </td>
                          <td className="py-1.5 px-2">
                            <input
                              type="number"
                              step="0.01"
                              min="0"
                              value={row.precio}
                              onChange={(e) => handleRowOverride(row.rowNumber, 'precio', e.target.value)}
                              className={`w-16 rounded-lg px-1.5 py-0.5 font-mono font-bold border ${
                                Number(row.precio) <= 0
                                  ? 'bg-amber-50 border-amber-300 text-amber-900'
                                  : 'bg-white border-slate-200 text-slate-900 focus:border-blue-500'
                              }`}
                              title={Number(row.precio) <= 0 ? 'Sin precio asignado — puedes escribirlo aquí' : 'Editar PVP'}
                            />
                          </td>
                          <td className="py-1.5 px-2">
                            <input
                              type="number"
                              min="0"
                              step="any"
                              value={row.cantidad}
                              onChange={(e) => handleRowOverride(row.rowNumber, 'cantidad', e.target.value)}
                              className="w-14 bg-white border border-slate-200 focus:border-blue-500 rounded-lg px-1.5 py-0.5 font-mono text-slate-800"
                            />
                          </td>
                          <td className="py-2 px-3">
                            {row.status === 'ready' && (
                              <span className="px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-bold text-[10px]">
                                Nuevo
                              </span>
                            )}
                            {row.status === 'duplicate_existing' && (
                              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 font-bold text-[10px]">
                                Ya existe
                              </span>
                            )}
                            {row.status === 'duplicate_file' && (
                              <span className="px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 font-bold text-[10px]">
                                Repetido en archivo
                              </span>
                            )}
                            {row.status === 'error' && (
                              <span className="px-2 py-0.5 rounded-full bg-rose-100 text-rose-800 font-bold text-[10px]">
                                {row.errors.join(', ')}
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                {filteredPreviewRows.length > 150 && (
                  <div className="px-3 py-2 bg-slate-50 border-t border-slate-200 text-[10px] text-slate-500">
                    Mostrando primeras 150 filas de {filteredPreviewRows.length} (se procesarán todas al importar).
                  </div>
                )}
              </div>
            </div>
          )}

          {/* PASO 3: PROGRESO */}
          {step === 'importing' && (
            <div className="py-10 px-4 text-center space-y-4">
              <div className="w-14 h-14 rounded-3xl bg-blue-50 text-blue-600 flex items-center justify-center mx-auto">
                <Loader2 className="w-7 h-7 animate-spin" />
              </div>
              <div>
                <p className="text-sm font-extrabold text-slate-900">
                  Importando inventario... ({progressPct}%)
                </p>
                <p className="text-xs text-slate-500 mt-1">{progress.phase}</p>
              </div>
              <div className="max-w-md mx-auto w-full bg-slate-100 h-2.5 rounded-full overflow-hidden">
                <div
                  className="bg-gradient-to-r from-blue-600 to-indigo-600 h-full transition-all duration-200"
                  style={{ width: `${progressPct}%` }}
                />
              </div>
              <p className="text-[11px] font-mono text-slate-400">
                {progress.current} de {progress.total} pasos completados
              </p>
            </div>
          )}

          {/* PASO 4: RESULTADO FINAL */}
          {step === 'done' && resultSummary && (
            <div className="space-y-4 py-2">
              <div className="p-4 rounded-2xl bg-emerald-50 border border-emerald-200 flex items-center gap-3">
                <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0" />
                <div>
                  <p className="text-sm font-extrabold text-emerald-950">
                    Importación completada
                  </p>
                  <p className="text-[11px] text-emerald-800">
                    Tu inventario, categorías y proveedores fueron sincronizados con el catálogo.
                  </p>
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2.5">
                <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                  <div className="text-[10px] font-bold uppercase text-slate-500">Creados</div>
                  <div className="text-lg font-mono font-extrabold text-emerald-700">
                    {resultSummary.created}
                  </div>
                </div>
                <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                  <div className="text-[10px] font-bold uppercase text-slate-500">Actualizados</div>
                  <div className="text-lg font-mono font-extrabold text-blue-700">
                    {resultSummary.updated}
                  </div>
                </div>
                <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                  <div className="text-[10px] font-bold uppercase text-slate-500">Omitidos</div>
                  <div className="text-lg font-mono font-extrabold text-slate-700">
                    {resultSummary.skipped}
                  </div>
                </div>
                <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                  <div className="text-[10px] font-bold uppercase text-slate-500">Cat. nuevas</div>
                  <div className="text-lg font-mono font-extrabold text-indigo-700">
                    {resultSummary.categoriesCreated}
                  </div>
                </div>
                <div className="p-3 rounded-2xl bg-slate-50 border border-slate-200">
                  <div className="text-[10px] font-bold uppercase text-slate-500">Prov. nuevos</div>
                  <div className="text-lg font-mono font-extrabold text-indigo-700">
                    {resultSummary.suppliersCreated}
                  </div>
                </div>
              </div>

              {resultSummary.rowErrors.length > 0 && (
                <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 space-y-1.5">
                  <p className="font-bold text-rose-900">
                    {resultSummary.rowErrors.length} fila(s) no se pudieron guardar:
                  </p>
                  <div className="max-h-32 overflow-y-auto space-y-1 text-[11px] text-rose-800">
                    {resultSummary.rowErrors.map((err, i) => (
                      <div key={i}>
                        Fila #{err.rowNumber} ({err.nombre}): {err.message}
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="pt-3 flex items-center justify-end gap-2 border-t border-slate-100 shrink-0">
          {step === 'upload' && (
            <button
              type="button"
              onClick={handleClose}
              className="px-4 py-2 border border-slate-300 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold transition-colors cursor-pointer"
            >
              Cerrar
            </button>
          )}

          {step === 'preview' && (
            <>
              <button
                type="button"
                onClick={handleClose}
                className="px-4 py-2 border border-slate-300 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold transition-colors cursor-pointer"
              >
                Cancelar
              </button>
              <button
                type="button"
                disabled={!requiredMappingComplete || stats.actionable === 0}
                onClick={handleStartImport}
                className="px-4 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 disabled:opacity-50 text-white rounded-xl font-bold transition-all shadow-md shadow-blue-500/20 flex items-center gap-1.5 cursor-pointer"
              >
                <Package className="w-3.5 h-3.5" />
                <span>Importar {stats.actionable} Producto(s)</span>
              </button>
            </>
          )}

          {step === 'done' && (
            <button
              type="button"
              onClick={handleClose}
              className="px-5 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-xl font-bold transition-all shadow-md shadow-blue-500/20 cursor-pointer"
            >
              Listo
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
