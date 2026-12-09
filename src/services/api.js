// Servicio API Central para Optimus360 Web App
import { syncServerClock } from '../utils/subscription';
import { validateCheckoutUrl } from '../utils/securityGuard';
import {
  getCurrentUserKey,
  getWarehousesLocal,
  saveWarehousesLocal,
  getTransfersLocal,
  saveTransfersLocal,
  generateUuid,
  generateNextTransferCode,
  getNowIsoLocal,
} from '../utils/warehouses';

const BASE_URL = import.meta.env.VITE_API_URL || 'https://api.52.202.150.69.sslip.io/api/v1';

const TOKEN_KEY = 'optimus360_auth_token';
const USER_KEY = 'optimus360_user_info';
export const SUBSCRIPTION_EXPIRED_EVENT = 'optimus360:subscription-expired';

function decodeJwtPayload(token) {
  try {
    if (!token || typeof token !== 'string') return null;
    const parts = token.split('.');
    if (parts.length < 2) return null;
    const base64Url = parts[1];
    const base64 = base64Url.replace(/-/g, '+').replace(/_/g, '/');
    const jsonPayload = decodeURIComponent(
      atob(base64)
        .split('')
        .map((c) => '%' + ('00' + c.charCodeAt(0).toString(16)).slice(-2))
        .join('')
    );
    return JSON.parse(jsonPayload);
  } catch (e) {
    return null;
  }
}

function getNowTimestamp() {
  const now = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())} ${pad(now.getHours())}:${pad(now.getMinutes())}:${pad(now.getSeconds())}`;
}

function formatFriendlyError(rawError, status = null) {
  const text = (typeof rawError === 'string' ? rawError : rawError?.message || '').toLowerCase();

  if (text.includes('failed to fetch') || text.includes('networkerror') || text.includes('load failed')) {
    return 'No se pudo establecer conexión. Verifica tu internet e intenta nuevamente.';
  }

  if (status === 401 || text.includes('jwt') || text.includes('token') || text.includes('no autorizado') || text.includes('unauthorized')) {
    return 'Tu sesión ha vencido o no es válida. Por favor, inicia sesión nuevamente.';
  }

  if (status === 402) {
    return 'Tu suscripción ha vencido. Renueva tu plan para continuar operando.';
  }

  if (status === 403) {
    return 'No tienes permisos suficientes para realizar esta acción.';
  }

  if (text.includes('unknown column') && text.includes('fecha_creacion')) {
    return 'Por favor, intenta guardar nuevamente.';
  }

  if (text.includes('er_dup_entry') || text.includes('duplicate entry')) {
    if (text.includes('email') || text.includes('correo')) {
      return 'Ya existe una cuenta registrada con este correo electrónico.';
    }
    if (text.includes('codigo') || text.includes('barcode')) {
      return 'Ya existe un producto con este código de barras.';
    }
    return 'Ya existe un registro con estos mismos datos.';
  }

  if (text.includes('er_bad_field_error') || text.includes('unknown column') || text.includes('discrepancia en las columnas')) {
    return 'No se pudo completar la operación en este momento. Por favor, intenta nuevamente.';
  }

  if (status === 404) {
    return 'No se encontró el registro solicitado.';
  }

  if (status >= 500) {
    if (rawError?.message && !rawError.message.includes('500') && !rawError.message.includes('Internal Server Error')) {
      return rawError.message;
    }
    return 'Ocurrió un inconveniente temporal. Por favor, intenta nuevamente en unos momentos.';
  }

  return rawError?.message || 'Ocurrió un inconveniente al procesar la solicitud.';
}

function getHeaders() {
  const token = localStorage.getItem(TOKEN_KEY);
  const headers = {
    'Content-Type': 'application/json',
  };
  if (token) {
    headers['Authorization'] = `Bearer ${token}`;
  }
  return headers;
}

async function request(endpoint, options = {}) {
  const url = `${BASE_URL}${endpoint}`;
  const config = {
    ...options,
    headers: {
      ...getHeaders(),
      ...(options.headers || {}),
    },
  };

  try {
    const response = await fetch(url, config);
    const serverDateHeader = response.headers?.get?.('date');
    if (serverDateHeader) {
      syncServerClock(serverDateHeader);
    }

    let data;
    try {
      data = await response.json();
    } catch (parseErr) {
      data = null;
    }

    if (data?.server_time || data?.serverTime) {
      syncServerClock(data.server_time || data.serverTime);
    }

    if (!response.ok) {
      if (response.status === 401) {
        // Token inválido o expirado
        localStorage.removeItem(TOKEN_KEY);
        localStorage.removeItem(USER_KEY);
      }

      const rawMessage = data?.message || data?.error || `Error ${response.status}: ${response.statusText}`;
      const errorCode = String(data?.code || data?.error_code || '').toUpperCase();
      const lowerMsg = String(rawMessage).toLowerCase();
      const isSubExpired =
        response.status === 402 ||
        errorCode === 'SUBSCRIPTION_EXPIRED' ||
        (response.status === 403 &&
          (lowerMsg.includes('suscripci') ||
            lowerMsg.includes('licencia vencid') ||
            lowerMsg.includes('plan vencid') ||
            lowerMsg.includes('subscription expired')));

      if (isSubExpired && typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent(SUBSCRIPTION_EXPIRED_EVENT, {
            detail: { message: rawMessage, data },
          })
        );
      }

      const friendlyMessage = formatFriendlyError({ message: rawMessage }, response.status);
      const err = new Error(friendlyMessage);
      err.status = response.status;
      err.raw = data;
      err.isSubscriptionExpired = isSubExpired;
      throw err;
    }

    return data;
  } catch (err) {
    console.error(`API Error [${endpoint}]:`, err);
    if (!err.status) {
      throw new Error(formatFriendlyError(err));
    }
    throw err;
  }
}

export const api = {
  // Autenticación
  auth: {
    async login(email, password) {
      const data = await request('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      if (data.token) {
        localStorage.setItem(TOKEN_KEY, data.token);
        const userData = data.user || data.usuario || decodeJwtPayload(data.token) || { 
          email, 
          nombre: data.nombre || email.split('@')[0],
          tipo: 'Administrador'
        };
        localStorage.setItem(USER_KEY, JSON.stringify(userData));
      }
      return data;
    },
    logout() {
      localStorage.removeItem(TOKEN_KEY);
      localStorage.removeItem(USER_KEY);
    },
    getToken() {
      return localStorage.getItem(TOKEN_KEY);
    },
    getUser() {
      try {
        const u = localStorage.getItem(USER_KEY);
        if (u) return JSON.parse(u);
        const token = localStorage.getItem(TOKEN_KEY);
        if (token) {
          const decoded = decodeJwtPayload(token);
          if (decoded && (decoded.nombre || decoded.email)) {
            return {
              id: decoded.id,
              uuid: decoded.uuid,
              nombre: decoded.nombre,
              email: decoded.email,
              tipo: decoded.tipo || 'Administrador',
              moneda: decoded.moneda || 'USD',
            };
          }
        }
        return null;
      } catch (e) {
        return null;
      }
    },
    setUser(userData) {
      if (userData) {
        localStorage.setItem(USER_KEY, JSON.stringify(userData));
      }
    },
    async updateProfile({ nombre, moneda }) {
      const res = await request('/auth/profile', {
        method: 'PUT',
        body: JSON.stringify({ nombre, moneda }),
      });
      const updatedUser = res?.user || res?.usuario || res?.data?.user;
      if (updatedUser) {
        localStorage.setItem(USER_KEY, JSON.stringify(updatedUser));
      }
      return updatedUser || res;
    },
    isAuthenticated() {
      return !!localStorage.getItem(TOKEN_KEY);
    },
    async getProfile() {
      return await request('/auth/profile');
    },
    async verifySession() {
      const token = localStorage.getItem(TOKEN_KEY);
      if (!token) return null;
      try {
        const res = await request('/auth/profile');
        const userData = res?.user || res?.usuario || res?.data?.user;
        if (userData) {
          localStorage.setItem(USER_KEY, JSON.stringify(userData));
          return userData;
        }
        const fallbackUser = this.getUser();
        if (fallbackUser) return fallbackUser;
        return null;
      } catch (err) {
        if (!localStorage.getItem(TOKEN_KEY)) {
          return null;
        }
        const fallbackUser = this.getUser();
        if (fallbackUser) return fallbackUser;
        return null;
      }
    },
  },

  // Productos
  productos: {
    async getAll(search = '', categoria = '') {
      try {
        let query = '';
        const params = new URLSearchParams();
        if (search) params.append('search', search);
        if (categoria && categoria !== 'Todas') params.append('categoria', categoria);
        if (params.toString()) query = `?${params.toString()}`;

        const res = await request(`/productos${query}`);
        if (res && res.data) return res.data;
      } catch (err) {
        try {
          const syncRes = await request('/sync/pull?since=2000-01-01');
          if (syncRes && syncRes.data && syncRes.data.productos) {
            let list = syncRes.data.productos.filter((p) => !p.eliminado);
            if (search) {
              const s = search.toLowerCase();
              list = list.filter(
                (p) =>
                  (p.nombre && p.nombre.toLowerCase().includes(s)) ||
                  (p.descripcion && p.descripcion.toLowerCase().includes(s))
              );
            }
            if (categoria && categoria !== 'Todas') {
              list = list.filter((p) => p.categoria === categoria);
            }
            return list;
          }
        } catch (e2) {}
      }
      return [];
    },
    async create(prodData) {
      return await request('/productos', {
        method: 'POST',
        body: JSON.stringify(prodData),
      });
    },
    async update(uuid, prodData) {
      return await request(`/productos/${uuid}`, {
        method: 'PUT',
        body: JSON.stringify(prodData),
      });
    },
    async delete(uuid) {
      return await request(`/productos/${uuid}`, {
        method: 'DELETE',
      });
    },
  },

  // Clientes
  clientes: {
    async getAll(search = '') {
      try {
        const query = search ? `?search=${encodeURIComponent(search)}` : '';
        const res = await request(`/clientes${query}`);
        if (Array.isArray(res)) return res;
        if (res && Array.isArray(res.data)) return res.data;
        if (res && Array.isArray(res.clientes)) return res.clientes;
      } catch (err) {
        try {
          const syncRes = await request('/sync/pull?since=2000-01-01');
          if (syncRes && syncRes.data && Array.isArray(syncRes.data.clientes)) {
            let list = syncRes.data.clientes.filter((c) => !c.eliminado);
            if (search) {
              const s = search.toLowerCase();
              list = list.filter(
                (c) =>
                  (c.nombre && c.nombre.toLowerCase().includes(s)) ||
                  (c.telefono && c.telefono.toLowerCase().includes(s)) ||
                  (c.responsable && c.responsable.toLowerCase().includes(s))
              );
            }
            return list;
          }
        } catch (e2) {}
      }
      return [];
    },
    async create(clientData) {
      const payload = {
        ...clientData,
        fecha_creacion: clientData.fecha_creacion || getNowTimestamp(),
      };
      try {
        return await request('/clientes', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      } catch (err) {
        const cliUuid = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : `cli-${Date.now()}`;
        return await request('/sync/push', {
          method: 'POST',
          body: JSON.stringify({
            clientes: [
              {
                uuid: cliUuid,
                nombre: payload.nombre,
                telefono: payload.telefono || '',
                responsable: payload.responsable || '',
                fecha_creacion: payload.fecha_creacion,
                eliminado: false,
              },
            ],
          }),
        });
      }
    },
    async update(uuid, clientData) {
      return await request(`/clientes/${uuid}`, {
        method: 'PUT',
        body: JSON.stringify(clientData),
      });
    },
    async delete(uuid) {
      return await request(`/clientes/${uuid}`, {
        method: 'DELETE',
      });
    },
  },

  // Proveedores
  proveedores: {
    async getAll(search = '') {
      try {
        const query = search ? `?search=${encodeURIComponent(search)}` : '';
        const res = await request(`/proveedores${query}`);
        if (Array.isArray(res)) return res;
        if (res && Array.isArray(res.data)) return res.data;
        if (res && Array.isArray(res.proveedores)) return res.proveedores;
      } catch (err) {
        try {
          const syncRes = await request('/sync/pull?since=2000-01-01');
          if (syncRes && syncRes.data && Array.isArray(syncRes.data.proveedores)) {
            let list = syncRes.data.proveedores.filter((p) => !p.eliminado);
            if (search) {
              const s = search.toLowerCase();
              list = list.filter(
                (p) =>
                  (p.nombre && p.nombre.toLowerCase().includes(s)) ||
                  (p.responsable && p.responsable.toLowerCase().includes(s)) ||
                  (p.telefono && p.telefono.toLowerCase().includes(s)) ||
                  (p.direccion && p.direccion.toLowerCase().includes(s))
              );
            }
            return list;
          }
        } catch (e2) {}
      }
      return [];
    },
    async create(provData) {
      const payload = {
        ...provData,
        fecha_creacion: provData.fecha_creacion || getNowTimestamp(),
      };
      try {
        return await request('/proveedores', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
      } catch (err) {
        const provUuid = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : `prov-${Date.now()}`;
        return await request('/sync/push', {
          method: 'POST',
          body: JSON.stringify({
            proveedores: [
              {
                uuid: provUuid,
                nombre: payload.nombre,
                responsable: payload.responsable || payload.contact || '',
                direccion: payload.direccion || payload.rif || '',
                telefono: payload.telefono || payload.phone || '',
                zona: payload.zona || 'Principal',
                fecha_creacion: payload.fecha_creacion,
                eliminado: false,
              },
            ],
          }),
        });
      }
    },
    async update(uuid, provData) {
      try {
        return await request(`/proveedores/${uuid}`, {
          method: 'PUT',
          body: JSON.stringify(provData),
        });
      } catch (err) {
        return await request('/sync/push', {
          method: 'POST',
          body: JSON.stringify({
            proveedores: [
              {
                uuid,
                nombre: provData.nombre,
                responsable: provData.responsable || provData.contact || '',
                direccion: provData.direccion || provData.rif || '',
                telefono: provData.telefono || provData.phone || '',
                zona: provData.zona || '',
                eliminado: false,
              },
            ],
          }),
        });
      }
    },
    async delete(uuid) {
      try {
        return await request(`/proveedores/${uuid}`, {
          method: 'DELETE',
        });
      } catch (err) {
        return await request('/sync/push', {
          method: 'POST',
          body: JSON.stringify({
            proveedores: [
              {
                uuid,
                eliminado: true,
              },
            ],
          }),
        });
      }
    },
  },

  // Ventas
  ventas: {
    async getAll(page = 1, limit = 50) {
      try {
        const res = await request(`/ventas?page=${page}&limit=${limit}`);
        if (res && res.data) return res.data;
      } catch (err) {
        try {
          const syncRes = await request('/sync/pull?since=2000-01-01');
          if (syncRes && syncRes.data && syncRes.data.ventas) {
            return syncRes.data.ventas.filter((v) => !v.eliminado);
          }
        } catch (e2) {}
      }
      return [];
    },
    async getById(uuid) {
      const res = await request(`/ventas/${uuid}`);
      return res?.data || res;
    },
    async create(ventaData) {
      const createdSale = await request('/ventas', {
        method: 'POST',
        body: JSON.stringify(ventaData),
      });

      const saleUuid =
        createdSale?.uuid ||
        createdSale?.data?.uuid ||
        createdSale?.venta?.uuid ||
        createdSale?.data?.venta?.uuid ||
        null;
      const saleId =
        createdSale?.id ||
        createdSale?.data?.id ||
        createdSale?.venta?.id ||
        createdSale?.data?.venta?.id ||
        null;

      // Garantizar que TODOS los productos vendidos queden persistidos en venta_detalles
      if (Array.isArray(ventaData?.detalles) && ventaData.detalles.length > 0 && (saleUuid || saleId)) {
        try {
          let serverDetalles =
            (Array.isArray(createdSale?.detalles) && createdSale.detalles) ||
            (Array.isArray(createdSale?.data?.detalles) && createdSale.data.detalles) ||
            null;

          if (!serverDetalles || serverDetalles.length < ventaData.detalles.length) {
            try {
              const verifyRes = await request(`/ventas/${saleUuid || saleId}`);
              const verifyData = verifyRes?.data || verifyRes;
              if (Array.isArray(verifyData?.detalles)) {
                serverDetalles = verifyData.detalles;
              } else if (Array.isArray(verifyData?.venta_detalles)) {
                serverDetalles = verifyData.venta_detalles;
              }
            } catch (eVer) {}
          }

          const existingList = Array.isArray(serverDetalles) ? serverDetalles : [];
          if (existingList.length < ventaData.detalles.length && saleUuid) {
            const existingNames = new Set(
              existingList.map((d) => String(d.producto || d.Producto || '').trim().toLowerCase())
            );
            const missingItems =
              existingList.length === 0
                ? ventaData.detalles
                : ventaData.detalles.filter(
                    (d) => !existingNames.has(String(d.producto || '').trim().toLowerCase())
                  );

            if (missingItems.length > 0) {
              const fechaSql = ventaData.fecha || getNowTimestamp();
              const ventaDetallesPayload = missingItems.map((d, idx) => ({
                uuid:
                  typeof crypto !== 'undefined' && crypto.randomUUID
                    ? crypto.randomUUID()
                    : `vdet-${Date.now()}-${idx}`,
                venta_uuid: saleUuid,
                producto_uuid: d.producto_uuid || null,
                producto: d.producto || 'Producto',
                cantidad: Number(d.cantidad) || 1,
                precio: Number(d.precio) || 0,
                total: Number(d.total) || (Number(d.cantidad) || 1) * (Number(d.precio) || 0),
                fecha: fechaSql,
                eliminado: 0,
              }));

              await request('/sync/push', {
                method: 'POST',
                body: JSON.stringify({
                  dispositivo_id: 'web-dashboard-pos',
                  venta_detalles: ventaDetallesPayload,
                }),
              });
            }
          }
        } catch (eDet) {
          console.warn('Aviso sincronizando venta_detalles:', eDet);
        }
      }

      return createdSale;
    },
  },

  // Compras
  compras: {
    async getAll() {
      try {
        const res = await request('/compras');
        if (Array.isArray(res)) return res;
        if (res && Array.isArray(res.data)) return res.data;
      } catch (err) {
        try {
          const syncRes = await request('/sync/pull?since=2000-01-01');
          if (syncRes && syncRes.data && syncRes.data.compras) {
            return syncRes.data.compras.filter((c) => !c.eliminado).map((c) => ({
              id: c.id,
              uuid: c.uuid,
              proveedor: c.proveedor || 'Proveedor Directo',
              fecha: c.fecha || '',
              total: Number(c.total ?? c.Total ?? 0),
              inicial: Number(c.inicial ?? c.Inicial ?? c.total ?? 0),
              almacen_uuid: c.almacen_uuid || null,
              almacen_nombre: c.almacen_nombre || '',
              concepto: c.concepto || '',
            }));
          }
        } catch (e) {}
      }
      return [];
    },
    async getById(uuid) {
      const res = await request(`/compras/${uuid}`);
      return res?.data || res;
    },
    async create(compraData) {
      const normalizedDetalles = Array.isArray(compraData.detalles)
        ? compraData.detalles.map((d) => ({
            producto_uuid: d.producto_uuid || null,
            producto_id: d.producto_id || null,
            producto: d.producto || 'Producto',
            cantidad: Number(d.cantidad) || 1,
            precio: Number(d.precio ?? d.costo) || 0,
            pvp: d.pvp !== undefined && d.pvp !== null ? Number(d.pvp) : null,
            total: Number(d.total) || ((Number(d.cantidad) || 1) * (Number(d.precio ?? d.costo) || 0)),
          }))
        : [];

      const payload = {
        proveedor: compraData.proveedor || '',
        proveedor_uuid: compraData.proveedor_uuid || null,
        fecha: compraData.fecha || new Date().toISOString().split('T')[0],
        total: Number(compraData.total) || 0,
        inicial: Number(compraData.inicial !== undefined ? compraData.inicial : compraData.total) || 0,
        ...(compraData.almacen_uuid ? { almacen_uuid: compraData.almacen_uuid } : {}),
        ...(compraData.almacen_nombre ? { almacen_nombre: compraData.almacen_nombre } : {}),
        ...(normalizedDetalles.length > 0 ? { detalles: normalizedDetalles } : {}),
      };

      let createdCompra = null;
      let cUuid = null;
      let cId = null;

      try {
        createdCompra = await request('/compras', {
          method: 'POST',
          body: JSON.stringify(payload),
        });
        cUuid =
          createdCompra?.uuid ||
          createdCompra?.data?.uuid ||
          createdCompra?.compra?.uuid ||
          createdCompra?.data?.compra?.uuid ||
          null;
        cId =
          createdCompra?.id ||
          createdCompra?.data?.id ||
          createdCompra?.compra?.id ||
          createdCompra?.data?.compra?.id ||
          null;
      } catch (err) {
        cUuid = (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : `com-${Date.now()}`;
        createdCompra = await request('/sync/push', {
          method: 'POST',
          body: JSON.stringify({
            compras: [
              {
                uuid: cUuid,
                proveedor: payload.proveedor,
                proveedor_uuid: payload.proveedor_uuid,
                fecha: payload.fecha,
                total: payload.total,
                inicial: payload.inicial,
                almacen_uuid: payload.almacen_uuid || null,
                almacen_nombre: payload.almacen_nombre || '',
                eliminado: false,
              },
            ],
          }),
        });
      }

      // Garantizar que TODOS los productos comprados queden persistidos en compra_detalles
      if (normalizedDetalles.length > 0 && (cUuid || cId)) {
        try {
          let serverDetalles =
            (Array.isArray(createdCompra?.detalles) && createdCompra.detalles) ||
            (Array.isArray(createdCompra?.data?.detalles) && createdCompra.data.detalles) ||
            (Array.isArray(createdCompra?.compra_detalles) && createdCompra.compra_detalles) ||
            null;

          if (!serverDetalles || serverDetalles.length < normalizedDetalles.length) {
            try {
              const verifyRes = await request(`/compras/${cUuid || cId}`);
              const verifyData = verifyRes?.data || verifyRes;
              if (Array.isArray(verifyData?.detalles)) {
                serverDetalles = verifyData.detalles;
              } else if (Array.isArray(verifyData?.compra_detalles)) {
                serverDetalles = verifyData.compra_detalles;
              } else if (Array.isArray(verifyData?.items)) {
                serverDetalles = verifyData.items;
              }
            } catch (eVer) {}
          }

          const existingList = Array.isArray(serverDetalles) ? serverDetalles : [];
          if (existingList.length < normalizedDetalles.length && cUuid) {
            const existingNames = new Set(
              existingList.map((d) => String(d.producto || d.Producto || '').trim().toLowerCase())
            );
            const missingItems =
              existingList.length === 0
                ? normalizedDetalles
                : normalizedDetalles.filter(
                    (d) => !existingNames.has(String(d.producto || '').trim().toLowerCase())
                  );

            if (missingItems.length > 0) {
              const compraDetallesPayload = missingItems.map((d, idx) => ({
                uuid: (typeof crypto !== 'undefined' && crypto.randomUUID) ? crypto.randomUUID() : `cdet-${Date.now()}-${idx}`,
                compra_uuid: cUuid,
                compra_id: cId || null,
                producto_uuid: d.producto_uuid || null,
                producto: d.producto || 'Producto',
                cantidad: Number(d.cantidad) || 1,
                precio: Number(d.precio) || 0,
                costo: Number(d.precio) || 0,
                total: Number(d.total) || ((Number(d.cantidad) || 1) * (Number(d.precio) || 0)),
                fecha: payload.fecha,
                eliminado: 0,
              }));
              await request('/sync/push', {
                method: 'POST',
                body: JSON.stringify({
                  dispositivo_id: 'web-dashboard-pos',
                  compra_detalles: compraDetallesPayload,
                }),
              });
            }
          }
        } catch (eDet) {
          console.warn('Aviso sincronizando compra_detalles:', eDet);
        }
      }

      return createdCompra;
    },
    async delete(uuid) {
      return await request(`/compras/${uuid}`, {
        method: 'DELETE',
      });
    },
  },

  // Categorías
  categorias: {
    async getAll() {
      try {
        const res = await request('/categorias');
        if (Array.isArray(res)) return res;
        if (res && Array.isArray(res.data)) return res.data;
        if (res && Array.isArray(res.categorias)) return res.categorias;
      } catch (err) {
        try {
          const syncRes = await request('/sync/pull?since=2000-01-01');
          if (syncRes && syncRes.data && Array.isArray(syncRes.data.categorias)) {
            return syncRes.data.categorias.filter((c) => !c.eliminado);
          }
        } catch (e2) {}
      }
      return [];
    },
    async create(nombre) {
      return await request('/categorias', {
        method: 'POST',
        body: JSON.stringify({ nombre }),
      });
    },
    async update(uuid, nombre) {
      return await request(`/categorias/${uuid}`, {
        method: 'PUT',
        body: JSON.stringify({ nombre }),
      });
    },
    async delete(uuid) {
      return await request(`/categorias/${uuid}`, {
        method: 'DELETE',
      });
    },
  },

  // Estado del Dashboard en Vivo y Sincronización Bidireccional Completa
  dashboard: {
    async getStatus() {
      return await request('/sync/status');
    },
  },

  // Sincronización Remota Directa (PUSH / PULL con Móvil y MySQL)
  sync: {
    async push(payload) {
      return await request('/sync/push', {
        method: 'POST',
        body: JSON.stringify({
          dispositivo_id: 'web-dashboard-pos',
          ...payload,
        }),
      });
    },
    async pull(since = '2000-01-01') {
      return await request(`/sync/pull?since=${encodeURIComponent(since)}`);
    },
  },

  // Abonos de Clientes (Sincronizados con tabla AbonosClientes en MySQL y App Móvil)
  abonosClientes: {
    async getAll() {
      try {
        const syncRes = await request('/sync/pull?since=2000-01-01');
        if (syncRes && syncRes.data && Array.isArray(syncRes.data.abonos_clientes)) {
          return syncRes.data.abonos_clientes
            .filter((a) => Number(a.eliminado ?? a.Eliminado ?? 0) !== 1)
            .map((a) => ({
              id: a.id || a.IDAbono || a.ID,
              uuid: a.uuid || `ABO-${a.id || a.IDAbono}`,
              cliente: a.cliente || a.Cliente || '',
              cliente_uuid: a.cliente_uuid || null,
              fecha: a.fecha || a.Fecha || '',
              monto: Number(a.monto ?? a.Monto ?? 0),
              cuenta_id: a.cuenta_id,
              updated_at: a.updated_at || '',
            }));
        }
      } catch (e) {
        console.warn('Error obteniendo abonos_clientes:', e);
      }
      return [];
    },
    async create({ cliente, cliente_uuid = null, monto, fecha }) {
      const abonoUuid = (typeof crypto !== 'undefined' && crypto.randomUUID)
        ? crypto.randomUUID()
        : `abo-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      const abonoFecha = fecha || getNowTimestamp();
      const res = await request('/sync/push', {
        method: 'POST',
        body: JSON.stringify({
          dispositivo_id: 'web-dashboard-pos',
          abonos_clientes: [
            {
              uuid: abonoUuid,
              cliente: cliente || '',
              cliente_uuid: cliente_uuid || null,
              fecha: abonoFecha,
              monto: Number(monto) || 0,
              eliminado: 0,
            },
          ],
        }),
      });
      return {
        ...res,
        uuid: abonoUuid,
        cliente,
        cliente_uuid,
        fecha: abonoFecha,
        monto: Number(monto) || 0,
      };
    },
  },

  // Pagos a Proveedores (Sincronizados con tabla PagosAProveedores en MySQL y App Móvil)
  pagosProveedores: {
    async getAll() {
      try {
        const syncRes = await request('/sync/pull?since=2000-01-01');
        if (syncRes && syncRes.data && Array.isArray(syncRes.data.pagos_proveedores)) {
          return syncRes.data.pagos_proveedores
            .filter((p) => Number(p.eliminado ?? p.Eliminado ?? 0) !== 1)
            .map((p) => ({
              id: p.id || p.IDAbono || p.IDPago || p.ID,
              uuid: p.uuid || `PAG-${p.id || p.IDAbono}`,
              proveedor: p.proveedor || p.Proveedor || '',
              proveedor_uuid: p.proveedor_uuid || null,
              fecha: p.fecha || p.Fecha || '',
              monto: Number(p.monto ?? p.Monto ?? 0),
              cuenta_id: p.cuenta_id,
              updated_at: p.updated_at || '',
            }));
        }
      } catch (e) {
        console.warn('Error obteniendo pagos_proveedores:', e);
      }
      return [];
    },
    async create({ proveedor, proveedor_uuid = null, monto, fecha }) {
      const pagoUuid = (typeof crypto !== 'undefined' && crypto.randomUUID)
        ? crypto.randomUUID()
        : `pag-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      const pagoFecha = fecha || getNowTimestamp();
      const res = await request('/sync/push', {
        method: 'POST',
        body: JSON.stringify({
          dispositivo_id: 'web-dashboard-pos',
          pagos_proveedores: [
            {
              uuid: pagoUuid,
              proveedor: proveedor || '',
              proveedor_uuid: proveedor_uuid || null,
              fecha: pagoFecha,
              monto: Number(monto) || 0,
              eliminado: 0,
            },
          ],
        }),
      });
      return {
        ...res,
        uuid: pagoUuid,
        proveedor,
        proveedor_uuid,
        fecha: pagoFecha,
        monto: Number(monto) || 0,
      };
    },
  },

  // Suscripción y Pasarelas de Pago (Hosted Checkout Seguro: PayPal / Tarjeta y Binance Pay)
  subscription: {
    async getStatus() {
      try {
        const res = await request('/subscription/status');
        return res?.subscription || res?.suscripcion || res?.data || res;
      } catch (err) {
        // Si el endpoint aún no existe en el backend, devolver null para usar cálculo por perfil
        if (err.status === 404 || err.status === 501) {
          return null;
        }
        return null;
      }
    },

    async createCheckoutSession({ provider, planId }) {
      const origin = typeof window !== 'undefined' ? window.location.origin : '';
      try {
        const res = await request('/subscription/checkout', {
          method: 'POST',
          body: JSON.stringify({
            provider,
            plan_id: planId,
            return_url: `${origin}/?payment_status=success&provider=${encodeURIComponent(provider)}`,
            cancel_url: `${origin}/?payment_status=cancelled&provider=${encodeURIComponent(provider)}`,
          }),
        });

        const checkoutUrl =
          res?.checkout_url ||
          res?.checkoutUrl ||
          res?.url ||
          res?.data?.checkout_url ||
          res?.data?.url ||
          null;

        if (!checkoutUrl) {
          return {
            configured: false,
            reason: 'El enlace de pago para esta pasarela aún no está activado en el servidor.',
          };
        }

        const validation = validateCheckoutUrl(checkoutUrl, provider);
        if (!validation.valid) {
          throw new Error(`Bloqueo de seguridad: ${validation.reason}`);
        }

        return {
          configured: true,
          checkoutUrl: validation.safeUrl,
          host: validation.host,
          sessionId: res?.session_id || res?.sessionId || res?.data?.session_id || null,
        };
      } catch (err) {
        if (err.status === 404 || err.status === 501) {
          return {
            configured: false,
            reason: 'Pasarela lista en interfaz. Falta conectar el enlace/endpoint de cobro en el backend.',
          };
        }
        throw err;
      }
    },

    async verifyPayment(sessionId) {
      if (!sessionId) return null;
      try {
        return await request(`/subscription/verify?session_id=${encodeURIComponent(sessionId)}`);
      } catch {
        return null;
      }
    },
  },

  // Almacenes / Locales (Backend-first con respaldo local automático por usuario)
  almacenes: {
    async getAll() {
      const userKey = getCurrentUserKey(api.auth.getUser());
      try {
        const res = await request('/almacenes');
        const list = Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : res?.almacenes);
        if (Array.isArray(list) && list.length > 0) {
          saveWarehousesLocal(list, userKey);
          return list;
        }
      } catch (err) {
        if (err.status && err.status !== 404 && err.status !== 501) throw err;
      }
      return getWarehousesLocal(userKey);
    },
    async getStockMap() {
      try {
        const res = await request('/almacenes/stock');
        if (res && res.stock_map && typeof res.stock_map === 'object') {
          return res.stock_map;
        }
      } catch (err) {
        if (err.status && err.status !== 404 && err.status !== 501) throw err;
      }
      return null;
    },
    async getAjustes({ almacen_uuid = '', tipo = '' } = {}) {
      try {
        const params = new URLSearchParams();
        if (almacen_uuid && almacen_uuid !== 'todos') params.append('almacen_uuid', almacen_uuid);
        if (tipo && tipo !== 'todos') params.append('tipo', tipo);
        const q = params.toString() ? `?${params.toString()}` : '';
        const res = await request(`/almacenes/ajustes${q}`);
        if (Array.isArray(res?.data)) return res.data;
        if (Array.isArray(res)) return res;
      } catch (err) {
        if (err.status && err.status !== 404 && err.status !== 501) throw err;
      }
      return [];
    },
    async createAjuste(ajusteData) {
      return await request('/almacenes/ajustes', {
        method: 'POST',
        body: JSON.stringify(ajusteData),
      });
    },
    async createConteoFisico(conteoData) {
      return await request('/almacenes/conteo-fisico', {
        method: 'POST',
        body: JSON.stringify(conteoData),
      });
    },
    async create(almacenData) {
      const userKey = getCurrentUserKey(api.auth.getUser());
      const newRecord = {
        uuid: generateUuid('alm'),
        codigo: (almacenData.codigo || '').trim().toUpperCase() || `ALM-${String(getWarehousesLocal(userKey).length + 1).padStart(2, '0')}`,
        nombre: (almacenData.nombre || '').trim(),
        tipo: almacenData.tipo || 'sucursal',
        direccion: (almacenData.direccion || '').trim(),
        telefono: (almacenData.telefono || '').trim(),
        responsable: (almacenData.responsable || '').trim(),
        notas: (almacenData.notas || '').trim(),
        es_principal: Boolean(almacenData.es_principal),
        activo: true,
        fecha_creacion: getNowIsoLocal(),
      };

      try {
        const res = await request('/almacenes', {
          method: 'POST',
          body: JSON.stringify(newRecord),
        });
        const created = res?.data || res?.almacen || res || newRecord;
        const current = getWarehousesLocal(userKey);
        const updated = created.es_principal
          ? [...current.map((w) => ({ ...w, es_principal: false })), created]
          : [...current, created];
        saveWarehousesLocal(updated, userKey);
        return created;
      } catch (err) {
        if (err.status && err.status !== 404 && err.status !== 501) throw err;
        const current = getWarehousesLocal(userKey);
        const updated = newRecord.es_principal
          ? [...current.map((w) => ({ ...w, es_principal: false })), newRecord]
          : [...current, newRecord];
        saveWarehousesLocal(updated, userKey);
        return newRecord;
      }
    },
    async update(uuid, almacenData) {
      const userKey = getCurrentUserKey(api.auth.getUser());
      try {
        await request(`/almacenes/${uuid}`, {
          method: 'PUT',
          body: JSON.stringify(almacenData),
        });
      } catch (err) {
        if (err.status && err.status !== 404 && err.status !== 501) throw err;
      }
      const current = getWarehousesLocal(userKey);
      const updated = current.map((w) => {
        if (w.uuid === uuid) {
          return { ...w, ...almacenData, uuid: w.uuid };
        }
        return almacenData.es_principal ? { ...w, es_principal: false } : w;
      });
      saveWarehousesLocal(updated, userKey);
      return updated.find((w) => w.uuid === uuid) || null;
    },
    async delete(uuid) {
      const userKey = getCurrentUserKey(api.auth.getUser());
      try {
        await request(`/almacenes/${uuid}`, {
          method: 'DELETE',
        });
      } catch (err) {
        if (err.status && err.status !== 404 && err.status !== 501) throw err;
      }
      const current = getWarehousesLocal(userKey);
      const remaining = current.filter((w) => w.uuid !== uuid);
      saveWarehousesLocal(remaining, userKey);
      return { ok: true };
    },
  },

  // Traslados de Inventario entre Almacenes / Locales
  traslados: {
    async getAll() {
      const userKey = getCurrentUserKey(api.auth.getUser());
      try {
        const res = await request('/traslados');
        const list = Array.isArray(res) ? res : (Array.isArray(res?.data) ? res.data : res?.traslados);
        if (Array.isArray(list)) {
          saveTransfersLocal(list, userKey);
          return list;
        }
      } catch (err) {
        if (err.status && err.status !== 404 && err.status !== 501) throw err;
      }
      return getTransfersLocal(userKey);
    },
    async create(transferData) {
      const userKey = getCurrentUserKey(api.auth.getUser());
      const existing = getTransfersLocal(userKey);
      const record = {
        uuid: generateUuid('tr'),
        codigo: transferData.codigo || generateNextTransferCode(existing),
        fecha: transferData.fecha || getNowIsoLocal(),
        almacen_origen_uuid: transferData.almacen_origen_uuid,
        almacen_origen_nombre: transferData.almacen_origen_nombre || 'Almacén Origen',
        almacen_destino_uuid: transferData.almacen_destino_uuid,
        almacen_destino_nombre: transferData.almacen_destino_nombre || 'Almacén Destino',
        estado: transferData.estado || 'completado',
        responsable: (transferData.responsable || '').trim() || api.auth.getUser()?.nombre || 'Administrador',
        observacion: (transferData.observacion || '').trim(),
        items: Array.isArray(transferData.items) ? transferData.items : [],
        total_unidades: Number(transferData.total_unidades) || 0,
        valor_costo_usd: Number(transferData.valor_costo_usd) || 0,
        valor_venta_usd: Number(transferData.valor_venta_usd) || 0,
        fecha_recepcion: transferData.estado === 'completado' ? getNowIsoLocal() : null,
      };

      try {
        const res = await request('/traslados', {
          method: 'POST',
          body: JSON.stringify(record),
        });
        const created = res?.data || res?.traslado || record;
        saveTransfersLocal([created, ...existing], userKey);
        return created;
      } catch (err) {
        if (err.status && err.status !== 404 && err.status !== 501) throw err;
        saveTransfersLocal([record, ...existing], userKey);
        return record;
      }
    },
    async updateStatus(uuid, estado, extra = {}) {
      const userKey = getCurrentUserKey(api.auth.getUser());
      const patch = {
        estado,
        ...extra,
        ...(estado === 'completado' ? { fecha_recepcion: getNowIsoLocal() } : {}),
        ...(estado === 'anulado' ? { fecha_anulacion: getNowIsoLocal() } : {}),
      };
      try {
        await request(`/traslados/${uuid}`, {
          method: 'PUT',
          body: JSON.stringify(patch),
        });
      } catch (err) {
        if (err.status && err.status !== 404 && err.status !== 501) throw err;
      }
      const existing = getTransfersLocal(userKey);
      const updated = existing.map((t) => (t.uuid === uuid ? { ...t, ...patch } : t));
      saveTransfersLocal(updated, userKey);
      return updated.find((t) => t.uuid === uuid) || null;
    },
  },

  // Usuarios / Cajeros asignados a un Almacén / Local
  usuarios: {
    async getAll() {
      try {
        const res = await request('/usuarios');
        if (Array.isArray(res?.data)) return res.data;
        if (Array.isArray(res)) return res;
      } catch (err) {
        if (err.status && err.status !== 404 && err.status !== 501) throw err;
      }
      return [];
    },
    async create(userData) {
      return await request('/usuarios', {
        method: 'POST',
        body: JSON.stringify(userData),
      });
    },
    async update(uuid, userData) {
      return await request(`/usuarios/${uuid}`, {
        method: 'PUT',
        body: JSON.stringify(userData),
      });
    },
    async delete(uuid) {
      return await request(`/usuarios/${uuid}`, {
        method: 'DELETE',
      });
    },
  },

  // Gastos Operativos (Solo Administrador: nómina, alquiler, servicios, delivery, recurrentes y comprobantes)
  gastos: {
    async getAll() {
      try {
        const res = await request('/gastos');
        if (Array.isArray(res?.data)) return res.data;
        if (Array.isArray(res)) return res;
      } catch (err) {
        if (err.status && err.status !== 404 && err.status !== 501 && err.status !== 403) throw err;
      }
      return [];
    },
    async getComprobante(uuid) {
      const res = await request(`/gastos/${uuid}/comprobante`);
      return res?.data || res;
    },
    async create(gastoData) {
      return await request('/gastos', {
        method: 'POST',
        body: JSON.stringify(gastoData),
      });
    },
    async update(uuid, gastoData) {
      return await request(`/gastos/${uuid}`, {
        method: 'PUT',
        body: JSON.stringify(gastoData),
      });
    },
    async markPaid(uuid, payData = {}) {
      return await request(`/gastos/${uuid}/pagar`, {
        method: 'POST',
        body: JSON.stringify(payData),
      });
    },
    async delete(uuid) {
      return await request(`/gastos/${uuid}`, {
        method: 'DELETE',
      });
    },
  },
};

export default api;
