/**
 * Las pantallas del proyecto y quién entraba a cada una antes de que
 * existiera la tabla de Roles. Es lo que vale para un rol mientras no tenga
 * nada guardado en la colección `roles`.
 *
 * Es una copia de TableroFront/src/utils/permisosCatalogo.js (CATALOGO, campo
 * `hoy`): si se suma o se saca una pantalla allá, va también acá. Una clave
 * que falte acá no da permiso de edición en el back.
 */
const ROLES = ["superadmin", "solicitante", "analista", "comprador", "gerente", "celular", "liquidacion", "supervisor"];
// "celular" (20/09/2026) nace sin nada: no entra en ningun acceso de antes y
// se le tilda lo que va en Altas > Usuarios > Roles.
// "liquidacion" (25/09/2026) y "supervisor" (02/10/2026) nacen igual, sin nada.
const SIN_CELULAR = ROLES.filter((r) => r !== "celular" && r !== "liquidacion" && r !== "supervisor");
const TODOS = SIN_CELULAR;
const SIN_SOLICITANTE = SIN_CELULAR.filter((r) => r !== "solicitante");
const GERENCIA = ["gerente", "superadmin"];
const CONTABLE = ["superadmin", "gerente", "analista"];

// Los únicos roles que pueden tener estos permisos, además del superadmin
// (16/12/2026): aunque se guarde otra cosa en Roles, los demás no los tienen.
// Igual que `soloRoles` en TableroFront/src/utils/permisosCatalogo.js.
export const SOLO_ROLES = {
  "dashboard.ver": ["gerente"],
  "contable.caja": ["gerente"],
};

export const PERMISOS_HOY = {
  // El Dashboard (16/12/2026): nace solo con el superadmin.
  "dashboard.ver": ["superadmin"],

  // Compras
  "compras.pedidos": TODOS,
  "compras.pendientes": TODOS,
  "compras.analista": SIN_SOLICITANTE,
  "compras.comprador": SIN_SOLICITANTE,
  "compras.gerencia": GERENCIA,
  "compras.gasoil": ["superadmin"],
  // Caja desde el celular (13/11/2026): la carga de la caja de Contable en
  // pantallas de teléfono. Nace solo con el superadmin; se le tilda al rol
  // celular (javiercel).
  "compras.caja": ["superadmin"],
  "compras.stock": SIN_SOLICITANTE,

  // Mantenimiento
  "camionetas.kilometros": TODOS,
  "camionetas.ultimoService": TODOS,
  "camionetas.checklist": TODOS,
  "camionetas.reportar": TODOS,
  "camionetas.tareas": TODOS,
  "camionetas.historial": TODOS,
  "camionetas.planilla": TODOS,
  "tractores.preventivo": TODOS,
  "tractores.repuestos": TODOS,
  "tractores.reportar": TODOS,
  "tractores.tareas": TODOS,
  "tractores.historial": TODOS,
  "tractores.planilla": TODOS,
  "colectivos.preventivo": TODOS,
  "colectivos.repuestos": TODOS,
  "colectivos.reparaciones": TODOS,
  "mantenimiento.visitas": TODOS,
  "sanpablo.ingresos": TODOS,
  "tablero.camionetas": TODOS,
  "tablero.reunion": TODOS,

  // Producción
  "produccion.variables": SIN_SOLICITANTE,
  "produccion.lotes": SIN_SOLICITANTE,
  "produccion.admisibles": SIN_SOLICITANTE,
  "produccion.certificacion": SIN_SOLICITANTE,
  "produccion.informeMes": SIN_SOLICITANTE,
  // La guía de tareas (10/11/2026): nace también con el Encargado de taller.
  "produccion.guiaTareas": TODOS,
  "produccion.contable": CONTABLE,

  // Contable (05/11/2026): la tarjeta de la principal y el Excel mensual.
  "contable.excel": CONTABLE,
  "contable.equivalencias": CONTABLE,
  // La página Costos de la Comparativa costos tarea (11/11/2026): solo lectura.
  "contable.costos": CONTABLE,
  // Caja (13/11/2026): acceso bien restringido, nace solo con el superadmin.
  "contable.caja": ["superadmin"],

  // Altas
  "altas.centrosCosto": SIN_SOLICITANTE,
  "altas.proveedores": SIN_SOLICITANTE,
  "altas.personal": SIN_SOLICITANTE,
  "altas.tareas": SIN_SOLICITANTE,
  "altas.clientes": SIN_SOLICITANTE,
  "altas.camionetas": TODOS,
  "altas.tractores": TODOS,
  "altas.colectivos": TODOS,
};
