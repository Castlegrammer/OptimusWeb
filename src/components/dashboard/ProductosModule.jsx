import React, { useState, useEffect } from 'react';
import {
  Package,
  Plus,
  Search,
  QrCode,
  X,
  Trash2,
  Edit2,
  RefreshCw,
  Loader2,
  Camera,
  AlertCircle,
  CheckCircle2,
  Barcode,
  Tag,
  ArrowLeft,
  ChevronRight,
  Warehouse,
  FolderTree,
} from 'lucide-react';
import api from '../../services/api';
import BarcodeScannerModal from '../common/BarcodeScannerModal';
import ConfirmModal from '../common/ConfirmModal';
import ProductQrModal, { generateAutoProductCode } from './ProductQrModal';
import { getProductStockInWarehouse } from '../../utils/warehouses';

export default function ProductosModule({
  bcvRate = 884.75,
  warehouse = null,
  initialCategory = null,
  stockMap = null,
  onBackToWarehouses = null,
  onBackToCategories = null,
  onProductChanged = null,
}) {
  const lockedCategoryName =
    initialCategory && !initialCategory.isAll
      ? (typeof initialCategory === 'string' ? initialCategory : initialCategory.nombre)
      : null;

  const [products, setProducts] = useState([]);
  const [categories, setCategories] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState(lockedCategoryName || 'Todas');
  
  // Modales
  const [showAddModal, setShowAddModal] = useState(false);
  const [editingProduct, setEditingProduct] = useState(null);
  const [qrModalState, setQrModalState] = useState(null); // { product, isNew } | null
  const [scannerTarget, setScannerTarget] = useState(null); // 'newSku' | 'editSku' | 'search' | null
  const [modalError, setModalError] = useState('');
  const [toast, setToast] = useState(null); // { type: 'success' | 'error', message: '' }

  const showNotification = (message, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 4000);
  };

  // Form states (Nuevo Producto)
  const [newName, setNewName] = useState('');
  const [newSku, setNewSku] = useState('');
  const [newCategory, setNewCategory] = useState('');
  const [newSupplier, setNewSupplier] = useState('');
  const [availableSuppliers, setAvailableSuppliers] = useState([]);
  const [newCost, setNewCost] = useState('');
  const [newPrice, setNewPrice] = useState('');
  const [newStock, setNewStock] = useState('');
  const [newExentoIva, setNewExentoIva] = useState(false);

  // Form states (Editar Producto)
  const [editName, setEditName] = useState('');
  const [editSku, setEditSku] = useState('');
  const [editCategory, setEditCategory] = useState('');
  const [editSupplier, setEditSupplier] = useState('');
  const [editCost, setEditCost] = useState('');
  const [editPrice, setEditPrice] = useState('');
  const [editStock, setEditStock] = useState('');
  const [editExentoIva, setEditExentoIva] = useState(false);

  // Cargar productos de la base de datos MySQL (vía API REST)
  const fetchProducts = async () => {
    setLoading(true);
    try {
      const data = await api.productos.getAll(search, selectedCategory);
      setProducts(data);
    } catch (err) {
      console.error('Error al cargar productos del servidor:', err);
    } finally {
      setLoading(false);
    }
  };

  // Cargar categorías guardadas en la base de datos por el usuario autenticado
  const fetchCategories = async () => {
    try {
      const cats = await api.categorias.getAll();
      if (Array.isArray(cats)) {
        setCategories(cats);
        if (cats.length > 0 && !newCategory) {
          setNewCategory(cats[0].nombre);
        }
      }
    } catch (err) {
      console.warn('Error al cargar categorías de BD:', err);
    }
  };

  const fetchSuppliers = async () => {
    try {
      const sups = await api.proveedores.getAll();
      setAvailableSuppliers(sups);
    } catch (e) {}
  };

  useEffect(() => {
    setSelectedCategory(lockedCategoryName || 'Todas');
  }, [lockedCategoryName]);

  useEffect(() => {
    fetchProducts();
    fetchCategories();
    fetchSuppliers();
  }, [selectedCategory]);

  const handleSearchSubmit = (e) => {
    if (e.key === 'Enter') {
      fetchProducts();
    }
  };

  // Manejo del código escaneado con la cámara
  const handleBarcodeDetected = (code) => {
    if (scannerTarget === 'newSku') {
      setNewSku(code);
      showNotification(`Código de barras escaneado: ${code}`);
    } else if (scannerTarget === 'editSku') {
      setEditSku(code);
      showNotification(`Código de barras escaneado: ${code}`);
    } else if (scannerTarget === 'search') {
      setSearch(code);
      showNotification(`Buscando código: ${code}`);
      api.productos.getAll(code, selectedCategory).then(data => setProducts(data)).catch(() => {});
    }
    setScannerTarget(null);
  };

  const handleOpenAddModal = () => {
    setModalError('');
    fetchCategories();
    fetchSuppliers();
    if (lockedCategoryName) {
      setNewCategory(lockedCategoryName);
    } else if (selectedCategory && selectedCategory !== 'Todas') {
      setNewCategory(selectedCategory);
    } else if (categories.length > 0 && !newCategory) {
      setNewCategory(categories[0].nombre);
    } else if (categories.length === 0) {
      setNewCategory('');
    }
    setShowAddModal(true);
  };

  const handleAddProduct = async (e) => {
    e.preventDefault();
    const trimmedName = newName.trim();
    const trimmedCategory = (newCategory || '').trim();
    const trimmedSupplier = newSupplier.trim();
    if (!trimmedName || !trimmedCategory || !trimmedSupplier) {
      setModalError('El nombre, la categoría y el proveedor son obligatorios.');
      return;
    }
    setSaving(true);
    setModalError('');

    try {
      const selectedCat = trimmedCategory;
      const matchedCatObj = categories.find(c => (c.nombre || '').toLowerCase() === selectedCat.toLowerCase());
      const matchedSupObj = availableSuppliers.find(s => (s.nombre || s.name || '').toLowerCase() === trimmedSupplier.toLowerCase());
      const resolvedSku = newSku.trim() || generateAutoProductCode();
      const skuText = `SKU: ${resolvedSku}`;

      const initialStockVal = parseFloat(newStock) || 0;
      const createPayload = {
        nombre: trimmedName,
        descripcion: skuText,
        categoria: selectedCat,
        categoria_uuid: matchedCatObj?.uuid || null,
        proveedor: trimmedSupplier,
        proveedor_uuid: matchedSupObj?.uuid || null,
        costo: parseFloat(newCost) || 0,
        precio: parseFloat(newPrice) || 0,
        cantidad: initialStockVal,
        unidad: 'Unidad',
        exento_iva: newExentoIva ? 1 : 0,
        ...(warehouse?.uuid ? { almacen_uuid: warehouse.uuid } : {}),
      };

      const createdRes = await api.productos.create(createPayload);
      const createdObj = createdRes?.data || createdRes?.producto || createdRes || {};
      const savedProduct = {
        ...createPayload,
        ...createdObj,
        nombre: createPayload.nombre,
        descripcion: createPayload.descripcion,
        categoria: createPayload.categoria,
        precio: createPayload.precio,
        codigo: resolvedSku,
      };

      const prodName = newName.trim();
      setShowAddModal(false);
      setNewName('');
      setNewSku('');
      setNewCategory(lockedCategoryName || (categories.length > 0 ? categories[0].nombre : 'General'));
      setNewSupplier('');
      setNewCost('');
      setNewPrice('');
      setNewStock('');
      setNewExentoIva(false);
      showNotification(`Producto "${prodName}" registrado y QR generado.`);
      setQrModalState({ product: savedProduct, isNew: true });
      if (onProductChanged) {
        onProductChanged({
          action: 'create',
          product: savedProduct,
          warehouseUuid: warehouse?.uuid || null,
          initialStock: initialStockVal,
        });
      }
      window.dispatchEvent(new Event('optimus:inventory_updated'));
      window.dispatchEvent(new Event('optimus:data_updated'));
      await fetchProducts();
    } catch (err) {
      setModalError(err.message || 'No se pudo guardar el producto. Intenta nuevamente.');
    } finally {
      setSaving(false);
    }
  };

  const handleStartEdit = (item) => {
    fetchCategories();
    fetchSuppliers();
    setEditingProduct(item);
    setEditName(item.nombre || '');
    
    // Extraer SKU si viene en la descripción con formato "SKU: 123..."
    const desc = item.descripcion || '';
    const skuMatch = desc.match(/SKU:\s*([^\s,]+)/i);
    setEditSku(skuMatch ? skuMatch[1] : (desc.startsWith('SKU:') ? desc.replace('SKU:', '').trim() : desc));
    
    setEditCategory(item.categoria || (categories.length > 0 ? categories[0].nombre : 'General'));
    setEditSupplier(item.proveedor || '');
    setEditCost(String(item.costo || ''));
    setEditPrice(String(item.precio || ''));
    setEditStock(String(item.cantidad || ''));
    setEditExentoIva(Boolean(item.exento_iva === true || Number(item.exento_iva) === 1));
    setModalError('');
  };

  const handleSaveEditProduct = async (e) => {
    e.preventDefault();
    const trimmedName = editName.trim();
    const trimmedCategory = (editCategory || '').trim();
    const trimmedSupplier = editSupplier.trim();
    if (!trimmedName || !trimmedCategory || !trimmedSupplier) {
      setModalError('El nombre, la categoría y el proveedor son obligatorios.');
      return;
    }
    setSaving(true);
    setModalError('');

    try {
      const targetUuid = editingProduct.id || editingProduct.uuid;
      const skuText = editSku.trim() ? `SKU: ${editSku.trim()}` : '';
      const selectedCat = trimmedCategory;
      const matchedCatObj = categories.find(c => (c.nombre || '').toLowerCase() === selectedCat.toLowerCase());
      const matchedSupObj = availableSuppliers.find(s => (s.nombre || s.name || '').toLowerCase() === trimmedSupplier.toLowerCase());

      const updatePayload = {
        nombre: trimmedName,
        descripcion: skuText,
        categoria: selectedCat,
        categoria_uuid: matchedCatObj?.uuid || null,
        proveedor: trimmedSupplier,
        proveedor_uuid: matchedSupObj?.uuid || null,
        costo: parseFloat(editCost) || 0,
        precio: parseFloat(editPrice) || 0,
        cantidad: parseFloat(editStock) || 0,
        unidad: 'Unidad',
        exento_iva: editExentoIva ? 1 : 0
      };

      await api.productos.update(targetUuid, updatePayload);

      setProducts(prev => prev.map(p => {
        if ((p.uuid || p.id) === targetUuid) {
          return { ...p, ...updatePayload };
        }
        return p;
      }));

      setEditingProduct(null);
      showNotification(`Producto "${editName.trim()}" actualizado correctamente.`);
      if (onProductChanged) onProductChanged({ action: 'update' });
      window.dispatchEvent(new Event('optimus:inventory_updated'));
      await fetchProducts();
    } catch (err) {
      setModalError(err.message || 'Error al actualizar el producto.');
    } finally {
      setSaving(false);
    }
  };

  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const handleDeleteProduct = (uuid, name) => {
    setDeleteTarget({ uuid, name });
  };

  const confirmDeleteProduct = async () => {
    if (!deleteTarget) return;
    const { uuid, name } = deleteTarget;
    setDeleting(true);
    try {
      await api.productos.delete(uuid);
      setProducts(products.filter(p => (p.id || p.uuid) !== uuid && p.uuid !== uuid));
      setDeleteTarget(null);
      showNotification(`Producto "${name}" eliminado correctamente.`);
      if (onProductChanged) onProductChanged({ action: 'delete' });
      window.dispatchEvent(new Event('optimus:inventory_updated'));
    } catch (err) {
      setDeleteTarget(null);
      showNotification(err.message || 'Error al eliminar producto.', 'error');
    } finally {
      setDeleting(false);
    }
  };

  const getCategoryBadge = (cat) => {
    if (!cat) return 'bg-slate-100 text-slate-700 border-slate-200';
    const c = cat.toLowerCase();
    if (c.includes('abarrote')) return 'bg-blue-50 text-blue-800 border-blue-200';
    if (c.includes('bebida')) return 'bg-amber-50 text-amber-800 border-amber-200';
    if (c.includes('limpieza')) return 'bg-emerald-50 text-emerald-800 border-emerald-200';
    if (c.includes('charcut')) return 'bg-purple-50 text-purple-800 border-purple-200';
    if (c.includes('dulce') || c.includes('golosina')) return 'bg-rose-50 text-rose-800 border-rose-200';
    return 'bg-indigo-50 text-indigo-800 border-indigo-200';
  };

  return (
    <div className="space-y-6">
      {/* Breadcrumb cuando está embebido dentro de un almacén y categoría */}
      {warehouse && (
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <button
            type="button"
            onClick={onBackToWarehouses}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 font-bold transition-colors cursor-pointer shadow-2xs"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Almacenes</span>
          </button>
          <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
          <button
            type="button"
            onClick={onBackToCategories}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 border border-slate-200 font-bold transition-colors cursor-pointer shadow-2xs"
          >
            <Warehouse className="w-3.5 h-3.5 text-blue-600" />
            <span>{warehouse.nombre}</span>
          </button>
          <ChevronRight className="w-3.5 h-3.5 text-slate-400" />
          <span className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-indigo-50 text-indigo-800 border border-indigo-200 font-extrabold">
            <FolderTree className="w-3.5 h-3.5" />
            <span>{selectedCategory !== 'Todas' ? selectedCategory : 'Todos los productos'}</span>
          </span>
        </div>
      )}
      
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 bg-white/95 backdrop-blur-xs p-5 sm:p-6 rounded-3xl border border-slate-200/80 shadow-xs">
        <div>
          <div className="flex items-center gap-2 flex-wrap">
            <h2 className="text-base font-extrabold text-slate-900">
              {warehouse
                ? (selectedCategory !== 'Todas' ? `${selectedCategory} — Productos` : `Productos — ${warehouse.nombre}`)
                : 'Catálogo de Productos & Precios'}
            </h2>
            <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse" />
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            {warehouse
              ? <>Gestiona y carga productos en <strong>{warehouse.nombre}</strong>. (Tasa Oficial BCV: <strong>Bs. {bcvRate.toFixed(2)}</strong>)</>
              : <>Administra los artículos y precios de tu negocio. (Tasa Oficial BCV: <strong>Bs. {bcvRate.toFixed(2)}</strong>)</>}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={fetchProducts}
            disabled={loading}
            className="p-2.5 text-slate-600 hover:text-slate-900 bg-slate-100 hover:bg-slate-200 rounded-2xl transition-all"
            title="Actualizar catálogo"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>

          <button
            onClick={handleOpenAddModal}
            className="px-4 py-2.5 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-2xl text-xs font-bold flex items-center justify-center gap-1.5 transition-all shadow-md shadow-blue-500/20 hover:shadow-lg hover:shadow-blue-500/30 shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Nuevo Producto</span>
          </button>
        </div>
      </div>

      {/* Filters and search */}
      <div className="flex flex-col sm:flex-row items-center gap-3">
        <div className="relative flex-1 w-full flex items-center gap-2">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={handleSearchSubmit}
              placeholder="Buscar por nombre o código... (Presione Enter)"
              className="w-full bg-white border border-slate-300/80 rounded-2xl pl-10 pr-4 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 shadow-2xs"
            />
          </div>

          {/* Botón de escanear código en la barra de búsqueda */}
          <button
            type="button"
            onClick={() => setScannerTarget('search')}
            className="p-2.5 bg-white border border-slate-300/80 hover:border-blue-500 text-slate-700 hover:text-blue-600 hover:bg-blue-50/50 rounded-2xl transition-all shadow-2xs flex items-center gap-1.5 shrink-0"
            title="Escanear código de barras para buscar producto"
          >
            <Camera className="w-4 h-4 text-blue-600" />
            <span className="hidden sm:inline text-xs font-bold">Escanear</span>
          </button>
        </div>

        {/* Filtro dinámico con las categorías del usuario en BD */}
        <div className="flex items-center gap-2 w-full sm:w-auto">
          <select
            value={selectedCategory}
            onChange={(e) => setSelectedCategory(e.target.value)}
            className="bg-white border border-slate-300/80 rounded-2xl px-3.5 py-2.5 text-xs text-slate-800 font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 shadow-2xs w-full sm:w-auto"
          >
            <option value="Todas">Todas las categorías</option>
            {categories.map((c) => (
              <option key={c.uuid || c.id} value={c.nombre}>{c.nombre}</option>
            ))}
            {categories.length === 0 && (
              <option disabled value="">Sin categorías creadas</option>
            )}
          </select>
        </div>
      </div>

      {/* Products Table */}
      <div className="bg-white/95 backdrop-blur-xs rounded-3xl border border-slate-200/80 overflow-hidden shadow-xs">
        {loading ? (
          <div className="p-12 text-center flex flex-col items-center justify-center gap-3 text-slate-400 text-xs">
            <Loader2 className="w-6 h-6 animate-spin text-blue-600" />
            <span>Cargando productos...</span>
          </div>
        ) : products.length === 0 ? (
          <div className="p-12 text-center text-slate-500 text-xs flex flex-col items-center justify-center gap-2">
            <Package className="w-8 h-8 text-slate-300" />
            <p className="font-bold text-slate-700 text-sm">No hay productos registrados</p>
            <p className="text-slate-400">Haz clic en "Nuevo Producto" para añadir tus artículos al catálogo.</p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-slate-50 border-b border-slate-200/80 text-slate-500 text-[11px] font-bold uppercase tracking-wider">
                <tr>
                  <th className="py-3.5 px-5">Producto</th>
                  <th className="py-3.5 px-4">Categoría</th>
                  <th className="py-3.5 px-4">Costo USD</th>
                  <th className="py-3.5 px-4">PVP USD ($)</th>
                  <th className="py-3.5 px-4">PVP en Bs (BCV)</th>
                  <th className="py-3.5 px-4">{warehouse && stockMap ? `Stock (${warehouse.nombre})` : 'Stock'}</th>
                  <th className="py-3.5 px-5 text-right">Acciones</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {products.map((item) => {
                  const price = Number(item.precio) || 0;
                  const cost = Number(item.costo) || 0;
                  const globalStock = Number(item.cantidad) || 0;
                  const warehouseStock =
                    warehouse && stockMap
                      ? getProductStockInWarehouse(stockMap, item, warehouse.uuid)
                      : globalStock;
                  const stock = warehouse && stockMap ? warehouseStock : globalStock;
                  const priceBs = (price * bcvRate).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
                  const isLow = stock <= 5;
                  const itemUuid = item.id || item.uuid;

                  return (
                    <tr key={itemUuid} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-3.5 px-5">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          <span className="font-bold text-slate-900">{item.nombre}</span>
                          {(item.exento_iva === true || Number(item.exento_iva) === 1) && (
                            <span className="px-1.5 py-0.5 rounded-md text-[9px] font-extrabold uppercase tracking-wide bg-emerald-50 text-emerald-700 border border-emerald-200">
                              Exento IVA
                            </span>
                          )}
                        </div>
                        {item.descripcion && (
                          <span className="text-[10px] text-slate-400 font-mono block">
                            {item.descripcion}
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-4">
                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${getCategoryBadge(item.categoria)}`}>
                          {item.categoria || 'General'}
                        </span>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-slate-500">${cost.toFixed(2)}</td>
                      <td className="py-3.5 px-4 font-mono font-extrabold text-slate-950 text-sm">${price.toFixed(2)}</td>
                      <td className="py-3.5 px-4 font-mono font-bold text-emerald-800">
                        Bs. {priceBs}
                      </td>
                      <td className="py-3.5 px-4 font-bold">
                        <span className={`px-2 py-0.5 rounded-lg text-xs font-mono font-bold ${
                          isLow ? 'bg-amber-100 text-amber-900 border border-amber-300/80' : 'text-slate-800'
                        }`}>
                          {stock} uds
                        </span>
                        {warehouse && stockMap && globalStock !== warehouseStock && (
                          <span className="block text-[10px] font-mono text-slate-400 mt-0.5">
                            Global: {globalStock} uds
                          </span>
                        )}
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            onClick={() => setQrModalState({ product: item, isNew: false })}
                            className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-indigo-50 rounded-lg transition-colors cursor-pointer"
                            title="Ver / Descargar QR"
                          >
                            <QrCode className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleStartEdit(item)}
                            className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded-lg transition-colors cursor-pointer"
                            title="Editar producto"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleDeleteProduct(itemUuid, item.nombre)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg transition-colors cursor-pointer"
                            title="Eliminar producto"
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

      {/* Modal Nuevo Producto */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white border border-slate-200 rounded-3xl p-6 max-w-md w-full relative shadow-2xl text-xs space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-blue-500/20">
                  <Package className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">Agregar Producto al Catálogo</h3>
                  <p className="text-[11px] text-slate-500">Añade un nuevo artículo a tu inventario</p>
                </div>
              </div>

              <button 
                onClick={() => setShowAddModal(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-900 hover:bg-slate-100 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Error banner en el modal */}
            {modalError && (
              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl flex items-start gap-2.5 animate-in fade-in duration-200">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="font-bold text-[11px] text-rose-900">No se pudo guardar</p>
                  <p className="text-[11px] leading-tight text-rose-700">{modalError}</p>
                </div>
              </div>
            )}

            <form onSubmit={handleAddProduct} className="space-y-3.5">
              <div>
                <label className="block text-slate-700 font-bold mb-1">
                  Nombre del Producto: <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  autoFocus
                  placeholder="Ej. Harina de Maíz 1kg"
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                />
              </div>

              {/* Código de barras con botón de escanear destacado */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-slate-700 font-bold flex items-center gap-1.5">
                    <Barcode className="w-4 h-4 text-blue-600" />
                    <span>Código de Barras / SKU:</span>
                  </label>
                  <span className="text-[10px] text-slate-400 font-medium">Lector USB o Cámara</span>
                </div>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <input
                      type="text"
                      placeholder="Escanea o déjalo vacío para generar QR automático"
                      value={newSku}
                      onChange={(e) => setNewSku(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                        }
                      }}
                      className="w-full bg-white border border-slate-300 rounded-xl pl-3.5 pr-8 py-2 text-slate-900 font-mono text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                    />
                    {newSku && (
                      <button
                        type="button"
                        onClick={() => setNewSku('')}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1"
                        title="Borrar código"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setScannerTarget('newSku')}
                    className="px-3.5 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-xl font-bold flex items-center gap-1.5 shadow-sm shadow-blue-500/20 transition-all shrink-0 cursor-pointer text-xs"
                    title="Escanear con la cámara del dispositivo"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>Escanear</span>
                  </button>
                </div>
              </div>

              {/* Categoría desde la BD del usuario */}
              <div>
                <label className="block text-slate-700 font-bold mb-1 flex items-center gap-1.5">
                  <Tag className="w-4 h-4 text-indigo-600" />
                  <span>Categoría: <span className="text-rose-500">*</span></span>
                </label>
                <select
                  required
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-slate-900 font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 text-xs cursor-pointer"
                >
                  <option value="" disabled>-- Selecciona una categoría --</option>
                  {categories.length === 0 ? (
                    <option value="General">General (Sin categorías creadas)</option>
                  ) : (
                    categories.map((c) => (
                      <option key={c.uuid || c.id} value={c.nombre}>
                        {c.nombre}
                      </option>
                    ))
                  )}
                </select>
                {categories.length === 0 && (
                  <p className="text-[10px] text-amber-600 mt-1 font-medium">
                    Tip: Crea tus categorías directamente al ingresar a un almacén.
                  </p>
                )}
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">
                  Proveedor / Distribuidor: <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  list="product-suppliers-datalist"
                  placeholder="Ej. Distribuidora Santa Elena C.A., Polar..."
                  value={newSupplier}
                  onChange={(e) => setNewSupplier(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                />
                <datalist id="product-suppliers-datalist">
                  {availableSuppliers.map((s) => (
                    <option key={s.uuid || s.id} value={s.nombre || s.name} />
                  ))}
                </datalist>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Costo ($ USD):</label>
                  <input
                    type="number"
                    step="0.01"
                    placeholder="1.00"
                    value={newCost}
                    onChange={(e) => setNewCost(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900 font-mono font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-slate-700 font-bold mb-1">PVP ($ USD):</label>
                  <input
                    type="number"
                    step="0.01"
                    placeholder="1.50"
                    value={newPrice}
                    onChange={(e) => setNewPrice(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900 font-mono font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Stock Inicial:</label>
                  <input
                    type="number"
                    placeholder="20"
                    value={newStock}
                    onChange={(e) => setNewStock(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900 font-mono font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-2xl border border-slate-200 bg-slate-50/80 hover:bg-emerald-50/40 hover:border-emerald-200 transition-colors cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={newExentoIva}
                  onChange={(e) => setNewExentoIva(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                />
                <div className="min-w-0">
                  <span className="font-bold text-slate-800 block">Exento de IVA (0%)</span>
                  <span className="text-[10px] text-slate-500 block leading-snug">
                    No se sumará IVA a este producto al venderlo (el IGTF aplica normal).
                  </span>
                </div>
              </label>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setShowAddModal(false)}
                  className="px-4 py-2 border border-slate-300 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 disabled:opacity-50 text-white rounded-xl font-bold transition-all shadow-md shadow-blue-500/20 flex items-center gap-1.5"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{saving ? 'Guardando...' : 'Guardar Producto'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal Editar Producto */}
      {editingProduct && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-4 bg-slate-950/50 backdrop-blur-xs animate-in fade-in duration-150">
          <div className="bg-white border border-slate-200 rounded-3xl p-6 max-w-md w-full relative shadow-2xl text-xs space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-2xl bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-md shadow-blue-500/20">
                  <Edit2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm font-extrabold text-slate-900">Editar Producto</h3>
                  <p className="text-[11px] text-slate-500">Los cambios se reflejarán en tu punto de venta</p>
                </div>
              </div>

              <button 
                onClick={() => setEditingProduct(null)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-900 hover:bg-slate-100 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Error banner en el modal */}
            {modalError && (
              <div className="p-3 bg-rose-50 border border-rose-200 text-rose-800 rounded-2xl flex items-start gap-2.5 animate-in fade-in duration-200">
                <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                <div className="flex-1">
                  <p className="font-bold text-[11px] text-rose-900">No se pudo actualizar</p>
                  <p className="text-[11px] leading-tight text-rose-700">{modalError}</p>
                </div>
              </div>
            )}

            <form onSubmit={handleSaveEditProduct} className="space-y-3.5">
              <div>
                <label className="block text-slate-700 font-bold mb-1">
                  Nombre del Producto: <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                />
              </div>

              {/* Código de barras con botón de escanear destacado */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-slate-700 font-bold flex items-center gap-1.5">
                    <Barcode className="w-4 h-4 text-blue-600" />
                    <span>Código de Barras / SKU:</span>
                  </label>
                  <span className="text-[10px] text-slate-400 font-medium">Lector USB o Cámara</span>
                </div>
                <div className="flex gap-2">
                  <div className="relative flex-1">
                    <input
                      type="text"
                      placeholder="Escanea o déjalo vacío para generar QR automático"
                      value={editSku}
                      onChange={(e) => setEditSku(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                        }
                      }}
                      className="w-full bg-white border border-slate-300 rounded-xl pl-3.5 pr-8 py-2 text-slate-900 font-mono text-xs font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                    />
                    {editSku && (
                      <button
                        type="button"
                        onClick={() => setEditSku('')}
                        className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 p-1"
                        title="Borrar código"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setScannerTarget('editSku')}
                    className="px-3.5 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white rounded-xl font-bold flex items-center gap-1.5 shadow-sm shadow-blue-500/20 transition-all shrink-0 cursor-pointer text-xs"
                    title="Escanear con la cámara del dispositivo"
                  >
                    <Camera className="w-3.5 h-3.5" />
                    <span>Escanear</span>
                  </button>
                </div>
              </div>

              {/* Categoría desde la BD del usuario */}
              <div>
                <label className="block text-slate-700 font-bold mb-1 flex items-center gap-1.5">
                  <Tag className="w-4 h-4 text-indigo-600" />
                  <span>Categoría: <span className="text-rose-500">*</span></span>
                </label>
                <select
                  required
                  value={editCategory}
                  onChange={(e) => setEditCategory(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-slate-900 font-semibold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600 text-xs cursor-pointer"
                >
                  <option value="" disabled>-- Selecciona una categoría --</option>
                  {categories.length === 0 ? (
                    <option value="General">General (Sin categorías creadas)</option>
                  ) : (
                    categories.map((c) => (
                      <option key={c.uuid || c.id} value={c.nombre}>
                        {c.nombre}
                      </option>
                    ))
                  )}
                </select>
              </div>

              <div>
                <label className="block text-slate-700 font-bold mb-1">
                  Proveedor / Distribuidor: <span className="text-rose-500">*</span>
                </label>
                <input
                  type="text"
                  required
                  list="product-suppliers-datalist-edit"
                  placeholder="Ej. Distribuidora Santa Elena C.A., Polar..."
                  value={editSupplier}
                  onChange={(e) => setEditSupplier(e.target.value)}
                  className="w-full bg-white border border-slate-300 rounded-xl px-3.5 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                />
                <datalist id="product-suppliers-datalist-edit">
                  {availableSuppliers.map((s) => (
                    <option key={s.uuid || s.id} value={s.nombre || s.name} />
                  ))}
                </datalist>
              </div>

              <div className="grid grid-cols-3 gap-2.5">
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Costo ($ USD):</label>
                  <input
                    type="number"
                    step="0.01"
                    placeholder="1.00"
                    value={editCost}
                    onChange={(e) => setEditCost(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900 font-mono font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-slate-700 font-bold mb-1">PVP ($ USD):</label>
                  <input
                    type="number"
                    step="0.01"
                    placeholder="1.50"
                    value={editPrice}
                    onChange={(e) => setEditPrice(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900 font-mono font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-slate-700 font-bold mb-1">Stock Actual:</label>
                  <input
                    type="number"
                    placeholder="20"
                    value={editStock}
                    onChange={(e) => setEditStock(e.target.value)}
                    className="w-full bg-white border border-slate-300 rounded-xl px-3 py-2 text-slate-900 font-mono font-bold focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-600"
                  />
                </div>
              </div>

              <label className="flex items-start gap-2.5 p-3 rounded-2xl border border-slate-200 bg-slate-50/80 hover:bg-emerald-50/40 hover:border-emerald-200 transition-colors cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={editExentoIva}
                  onChange={(e) => setEditExentoIva(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500 cursor-pointer"
                />
                <div className="min-w-0">
                  <span className="font-bold text-slate-800 block">Exento de IVA (0%)</span>
                  <span className="text-[10px] text-slate-500 block leading-snug">
                    No se sumará IVA a este producto al venderlo (el IGTF aplica normal).
                  </span>
                </div>
              </label>

              <div className="pt-3 flex items-center justify-end gap-2 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setEditingProduct(null)}
                  className="px-4 py-2 border border-slate-300 rounded-xl text-slate-600 hover:bg-slate-100 font-semibold transition-colors"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 disabled:opacity-50 text-white rounded-xl font-bold transition-all shadow-md shadow-blue-500/20 flex items-center gap-1.5"
                >
                  {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                  <span>{saving ? 'Guardando...' : 'Guardar Cambios'}</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Escáner de Código de Barras con la Cámara */}
      <BarcodeScannerModal
        isOpen={scannerTarget !== null}
        onClose={() => setScannerTarget(null)}
        onScan={handleBarcodeDetected}
        title={
          scannerTarget === 'search'
            ? 'Escanear para Buscar Producto'
            : 'Escanear Código de Barras del Producto'
        }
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

      <ConfirmModal
        isOpen={!!deleteTarget}
        title="Eliminar producto"
        message={deleteTarget ? `¿Estás seguro de eliminar el producto "${deleteTarget.name}"? Esta acción se sincronizará con todos tus dispositivos.` : ''}
        confirmText={deleting ? 'Eliminando...' : 'Sí, eliminar'}
        cancelText="Cancelar"
        variant="danger"
        loading={deleting}
        onConfirm={confirmDeleteProduct}
        onCancel={() => !deleting && setDeleteTarget(null)}
      />

      {/* Modal de Código QR del Producto (auto-generado al guardar y disponible en cada fila) */}
      <ProductQrModal
        product={qrModalState?.product || null}
        isNew={Boolean(qrModalState?.isNew)}
        bcvRate={bcvRate}
        onClose={() => setQrModalState(null)}
      />

    </div>
  );
}
