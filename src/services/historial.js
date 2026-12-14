import { AsyncLocalStorage } from "node:async_hooks";
import mongoose from "mongoose";

/**
 * El antes y el después de lo que cambia un pedido (25/10/2026), para el
 * registro de cambios (middleware/registro.js).
 *
 * El middleware abre un `contexto` por cada escritura que llega a la API; el
 * plugin anota ahí cada documento que se crea, se cambia o se borra. Fuera de
 * un pedido (scripts, cálculos sueltos) no hay contexto y no hace nada.
 *
 * Va en todas las colecciones: se registra con mongoose.plugin() antes de que
 * se arme ningún modelo (es lo primero que importa index.js). El bulkWrite
 * del reparto de lotes no pasa por acá: es una cuenta que rehace el sistema,
 * no un cambio de nadie.
 */
export const contexto = new AsyncLocalStorage();

// El nombre de cada colección en el registro. La que no está va con el
// nombre del modelo.
const NOMBRES = {
  Aceite: "Aceite",
  Admisible: "Valor admisible",
  AuditoriaGasoil: "Auditoría de gasoil",
  BerdinaPedido: "Pedido Berdina",
  CambioCertificacion: "Cambio de certificación",
  CambioHorometro: "Cambio de horómetro",
  Camioneta: "Camioneta",
  CentroCosto: "Centro de costo",
  CheckList: "Check list",
  ChequeoSanPablo: "Chequeo San Pablo",
  Cliente: "Cliente",
  Colectivo: "Colectivo",
  Config: "Configuración",
  DescuentoPersonal: "Descuento",
  Filtro: "Filtro",
  GasoilDia: "Observación de gasoil",
  HistorialTractor: "Historial de tractor",
  HorometroTractor: "Horómetro",
  IngresoGasoil: "Ingreso de gasoil",
  IngresoSanPablo: "Ingreso San Pablo",
  Kilometro: "Kilómetros",
  KilometroColectivo: "Kilómetros de colectivo",
  Lote: "Lote",
  MovimientoAceite: "Movimiento de aceite",
  MovimientoFiltro: "Movimiento de filtro",
  OC: "Orden de pago",
  Parada: "Parada",
  ParteDiario: "Parte diario",
  Pendiente: "Pendiente",
  PeriodoCertificado: "Período de certificación",
  Personal: "Personal",
  PesosManitou: "Pesos de Manitou",
  PresupuestoReparacion: "Presupuesto de reparación",
  Proveedor: "Proveedor",
  Reparacion: "Reparación",
  RepuestoColectivo: "Repuesto de colectivo",
  RepuestoTractor: "Repuesto",
  Rol: "Rol",
  SanPabloPedido: "Pedido San Pablo",
  Service: "Service",
  ServiceColectivo: "Service de colectivo",
  ServiceTractor: "Service de tractor",
  StockInicialGasoil: "Stock inicial de gasoil",
  Tarea: "Tarea",
  TrabajoCamioneta: "Trabajo de camioneta",
  TrabajoTractor: "Trabajo de tractor",
  Tractor: "Tractor",
  Usuario: "Usuario",
  VariableTarea: "Variable",
  Visita: "Visita",
};
// El registro no se anota a sí mismo.
const SIN_HISTORIAL = new Set(["RegistroCambio"]);

// Los campos que se mueven solos y no dicen nada de lo que cambió.
const IGNORADOS = new Set(["_id", "__v", "createdAt", "updatedAt"]);
// Las contraseñas no se guardan: se anota que cambió, no a qué.
const OCULTO = /password|contrase|token|secret/i;
// Por pedido, a lo sumo tantos documentos de un updateMany o deleteMany.
const MAX_MUCHOS = 50;
// Un valor más largo (una lista de ítems, un historial) se recorta.
const MAX_TEXTO = 5000;

export const aTexto = (valor) => {
  if (valor === undefined) return null;
  const texto = JSON.stringify(valor);
  return texto.length > MAX_TEXTO ? `${texto.slice(0, MAX_TEXTO)}…` : texto;
};
const ocultar = (campo, valor) => (OCULTO.test(campo) && valor !== undefined && valor !== null ? "•••" : valor);

// Una lista de subdocumentos (los ítems de un pedido, su historial): todos
// con _id. Esas se comparan elemento por elemento.
const esListaConId = (v) => Array.isArray(v) && v.length > 0 && v.every((x) => x && typeof x === "object" && x._id != null);
// Cómo se nombra un elemento en el registro: por su nombre si lo tiene.
const nombreDe = (x, i) => String(x.nombre_repuesto || x.nombre || x.descripcion || x.tarea || `n.º ${i + 1}`).slice(0, 60);
const MAX_NIVEL = 3;

/**
 * Los campos que cambiaron entre dos versiones de un documento.
 *
 * Una lista de subdocumentos no se guarda entera (14/12/2026): antes, cambiar
 * un ítem de un pedido anotaba la lista completa dos veces (~5 KB por cambio,
 * y las largas quedaban cortadas). Ahora va solo el elemento que cambió, y de
 * él solo sus campos distintos: "items › Filtro de aire › precio1". Un
 * elemento nuevo o sacado va entero.
 */
export const diferencias = (antes, despues, prefijo = "", nivel = 0) => {
  const claves = new Set([...Object.keys(antes || {}), ...Object.keys(despues || {})]);
  const salida = [];
  for (const campo of claves) {
    if (IGNORADOS.has(campo)) continue;
    const nombre = prefijo + campo;
    const va = antes?.[campo];
    const vd = despues?.[campo];
    const a = aTexto(va);
    const d = aTexto(vd);
    if (a === d) continue;
    if (OCULTO.test(campo)) {
      salida.push({ campo: nombre, antes: aTexto("•••"), despues: aTexto("••• (cambió)") });
      continue;
    }
    const listas = nivel < MAX_NIVEL && (esListaConId(va) || esListaConId(vd)) && [va, vd].every((v) => v == null || esListaConId(v) || (Array.isArray(v) && !v.length));
    // Una lista que solo creció (el historial de un ítem): van los agregados.
    const agregados =
      Array.isArray(va) && Array.isArray(vd) && va.length && vd.length > va.length && va.every((x, i) => aTexto(x) === aTexto(vd[i]))
        ? vd.slice(va.length)
        : null;
    if (agregados) {
      salida.push({ campo: `${nombre} (se agregó)`, antes: null, despues: aTexto(agregados.map((x) => (x && typeof x === "object" ? sinOcultos(x) : x))) });
      continue;
    }
    if (!listas) {
      salida.push({ campo: nombre, antes: a, despues: d });
      continue;
    }
    const porIdAntes = new Map((va || []).map((x, i) => [String(x._id), [x, i]]));
    const porIdDespues = new Map((vd || []).map((x, i) => [String(x._id), [x, i]]));
    for (const [id, [x, i]] of porIdAntes) {
      const otro = porIdDespues.get(id);
      const sub = `${nombre} › ${nombreDe(otro?.[0] || x, otro?.[1] ?? i)}`;
      if (!otro) salida.push({ campo: sub, antes: aTexto(sinOcultos(x)), despues: null });
      else salida.push(...diferencias(x, otro[0], `${sub} › `, nivel + 1));
    }
    for (const [id, [x, i]] of porIdDespues) {
      if (!porIdAntes.has(id)) salida.push({ campo: `${nombre} › ${nombreDe(x, i)}`, antes: null, despues: aTexto(sinOcultos(x)) });
    }
  }
  return salida;
};

const sinOcultos = (doc) =>
  doc && Object.fromEntries(Object.entries(doc).map(([campo, valor]) => [campo, ocultar(campo, valor)]));

const UNO = ["findOneAndUpdate", "findOneAndReplace", "findOneAndDelete", "updateOne", "replaceOne", "deleteOne"];
const MUCHOS = ["updateMany", "deleteMany"];
const BORRA = new Set(["findOneAndDelete", "deleteOne", "deleteMany"]);

const anotar = (modelo, tipo, antes, despues) => {
  const registro = contexto.getStore();
  if (!registro || SIN_HISTORIAL.has(modelo)) return;
  const nombre = NOMBRES[modelo] || modelo;
  // Desde el 14/12/2026 se anota qué se tocó y, en un cambio, qué campos;
  // no los valores (el antes y el después, el documento entero): solo se
  // veían en el detalle, que se sacó para que el registro pese menos.
  if (tipo === "cambio") {
    const campos = [...new Set(diferencias(antes, despues).map((c) => c.campo))].map((campo) => ({ campo }));
    if (campos.length) registro.cambios.push({ modelo: nombre, tipo, campos });
  } else {
    registro.cambios.push({ modelo: nombre, tipo });
  }
};

// Solo los documentos de una colección: el plugin global también llega a los
// subdocumentos (los ítems de un pedido, por ejemplo), que no tienen modelo.
const activo = (modelo) => Boolean(modelo) && Boolean(contexto.getStore()) && !SIN_HISTORIAL.has(modelo);

export const conHistorial = (schema) => {
  // Alta o cambio con save().
  schema.pre("save", async function () {
    if (this.$isSubdocument || !activo(this.constructor.modelName)) return;
    this.$locals.historialNuevo = this.isNew;
    if (!this.isNew) this.$locals.historialAntes = await this.constructor.findById(this._id).lean();
  });
  schema.post("save", function (doc) {
    if (doc.$isSubdocument || !activo(doc.constructor.modelName)) return;
    const despues = doc.toObject({ depopulate: true });
    if (doc.$locals.historialNuevo) anotar(doc.constructor.modelName, "alta", null, despues);
    else anotar(doc.constructor.modelName, "cambio", doc.$locals.historialAntes, despues);
  });

  // Altas de a varias.
  schema.post("insertMany", function (docs) {
    if (!activo(this.modelName)) return;
    (docs || []).forEach((d) => anotar(this.modelName, "alta", null, d?.toObject ? d.toObject({ depopulate: true }) : d));
  });

  // Por consulta: se lee cómo estaba antes y cómo quedó después.
  schema.pre([...UNO, ...MUCHOS], { document: false, query: true }, async function () {
    if (!activo(this.model.modelName)) return;
    const filtro = this.getFilter();
    this._historialAntes = UNO.includes(this.op)
      ? [await this.model.findOne(filtro).lean()].filter(Boolean)
      : await this.model.find(filtro).limit(MAX_MUCHOS).lean();
  });
  schema.post([...UNO, ...MUCHOS], { document: false, query: true }, async function () {
    const modelo = this.model.modelName;
    if (!activo(modelo) || !this._historialAntes) return;
    const antes = this._historialAntes;
    if (BORRA.has(this.op)) {
      const quedan = new Set(
        (await this.model.find({ _id: { $in: antes.map((d) => d._id) } }).select("_id").lean()).map((d) => String(d._id))
      );
      antes.filter((d) => !quedan.has(String(d._id))).forEach((d) => anotar(modelo, "baja", d, null));
      return;
    }
    if (!antes.length) {
      // Un upsert que creó el documento.
      if (this.getOptions().upsert) {
        const nuevo = await this.model.findOne(this.getFilter()).lean();
        if (nuevo) anotar(modelo, "alta", null, nuevo);
      }
      return;
    }
    const despues = await this.model.find({ _id: { $in: antes.map((d) => d._id) } }).lean();
    const porId = new Map(despues.map((d) => [String(d._id), d]));
    antes.forEach((d) => anotar(modelo, "cambio", d, porId.get(String(d._id)) ?? null));
  });
};

mongoose.plugin(conHistorial);
