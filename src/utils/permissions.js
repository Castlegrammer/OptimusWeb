// Control de permisos y módulos permitidos por rol de usuario

const ALL_MODULES = [
  'inicio',
  'ventas',
  'clientes',
  'productos',
  'inventario',
  'almacenes',
  'compras',
  'gastos',
  'categorias',
  'reportes',
  'proveedores',
  'configuracion',
];

export function getUserRole(user) {
  if (!user || !user.es_subusuario) return 'Administrador';
  const raw = String(user.tipo || user.rol || 'Cajero').trim();
  const lower = raw.toLowerCase();
  if (lower.includes('cajero') || lower.includes('vendedor')) return 'Cajero';
  if (lower.includes('encargado')) return 'Encargado de Local';
  if (lower.includes('supervisor')) return 'Supervisor';
  return 'Cajero';
}

export function getUserPermissions(user) {
  const role = getUserRole(user);

  if (role === 'Administrador') {
    return {
      role,
      isAdmin: true,
      isCashier: false,
      defaultModule: 'inicio',
      allowedModules: new Set(ALL_MODULES),
      canSeeFinancials: true, // Ganancias, KPIs globales, costos, balance
      canSeeCosts: true,
      canManageTaxes: true,
      canManageUsers: true,
      canSwitchWarehouse: true,
    };
  }

  if (role === 'Supervisor') {
    return {
      role,
      isAdmin: false,
      isCashier: false,
      defaultModule: 'ventas',
      allowedModules: new Set(['ventas', 'clientes', 'inventario', 'almacenes', 'reportes', 'configuracion']),
      canSeeFinancials: false, // No ve ganancias netas ni costos de la empresa
      canSeeCosts: false,
      canManageTaxes: false,
      canManageUsers: false,
      canSwitchWarehouse: false,
    };
  }

  if (role === 'Encargado de Local') {
    return {
      role,
      isAdmin: false,
      isCashier: false,
      defaultModule: 'ventas',
      allowedModules: new Set(['ventas', 'clientes', 'inventario', 'almacenes', 'configuracion']),
      canSeeFinancials: false,
      canSeeCosts: false,
      canManageTaxes: false,
      canManageUsers: false,
      canSwitchWarehouse: false,
    };
  }

  // Cajero / Vendedor: solo POS (Ventas & Caja), Clientes y su Tema (Claro/Oscuro) en Configuración
  return {
    role: 'Cajero',
    isAdmin: false,
    isCashier: true,
    defaultModule: 'ventas',
    allowedModules: new Set(['ventas', 'clientes', 'configuracion']),
    canSeeFinancials: false,
    canSeeCosts: false,
    canManageTaxes: false,
    canManageUsers: false,
    canSwitchWarehouse: false,
  };
}
