import mongoose from "mongoose";
import ChequeoSanPablo from "../models/ChequeoSanPablo.js";
import SanPabloPedido from "../models/SanPabloPedido.js";
import PresupuestoReparacion from "../models/PresupuestoReparacion.js";
import OC from "../models/OC.js";
import CentroCosto from "../models/CentroCosto.js";
import EstadoIngresoManitou from "../models/EstadoIngresoManitou.js";
import EstadoManitou, { ESTADOS_MANITOU } from "../models/EstadoManitou.js";
import PesosManitou, { PesosTolva, PesosColectivo, PesosCarroEscaleras } from "../models/PesosManitou.js";
import FechaLimiteManitou, {
  FechaLimiteTolva,
  FechaLimiteColectivo,
  FechaLimiteCarroEscaleras,
} from "../models/FechaLimiteManitou.js";
import FechaLimiteEscaleras from "../models/FechaLimiteEscaleras.js";
import EstadoGeneralCarro from "../models/EstadoGeneralCarro.js";
import {
  SECCIONES_MANITOU,
  SECCION_GENERAL,
  UNIDADES_MANITOU,
  seccionDeUnidad,
  unidadDeSeccion,
} from "../catalogos/manitous.js";
import {
  FAMILIAS_PADRON,
  esSeccion,
  esSeccionGeneral,
  familiaDe,
  familiaDeEquipo,
  familiaDeSeccion,
  idDeSeccion,
  seccionDeUnidadPadron,
  seccionesDeFamilia,
  filtroPadron,
} from "../catalogos/tolvas.js";

// Las tablas de cada sistema de las Manitous (06/10/2026). Desde el
// 09/10/2026 Manitous › General es la plantilla: ahí se cargan los ítems y
// los repuestos, y cada cambio se copia a todas las Manitou (catalogos/
// manitous.js). En cada Manitou se trabaja: OK, problemas, cantidades,
// cotizar y pedir; los repuestos pedidos entran a Compras como un pedido de
// San Pablo del grupo Manitou.
//
// Desde el 31/10/2026 las tolvas funcionan igual (catalogos/tolvas.js), con
// sus propios sistemas: lo que dice Manitou abajo vale también para ellas.
// Y desde el 09/12/2026 los colectivos, como las tolvas (FAMILIAS_PADRON).

export const SISTEMAS = [
  "motor",
  "tren-delantero",
  "tren-trasero",
  "torre",
  "sistema-hidraulico",
  "sistema-electrico",
  "cabina",
];
const sistemasDe = (seccion) => familiaDeSeccion(seccion)?.sistemas ?? SISTEMAS;
const URGENCIAS = ["Baja", "Media", "Alta", "Crítica"];

const limpiar = (v) => String(v ?? "").trim();

// "AAAA-MM-DD" de hoy en Argentina, como en los pedidos de San Pablo.
const hoyArgentina = () =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(new Date());

const claveDe = (fuente) => {
  const cosecha = Number(fuente.cosecha);
  const seccion = limpiar(fuente.seccion);
  const sistema = limpiar(fuente.sistema);
  if (!Number.isInteger(cosecha) || cosecha < 2026) return { error: "Cosecha inválida" };
  if (!esSeccion(seccion)) return { error: "Sección inválida" };
  if (!sistemasDe(seccion).includes(sistema)) return { error: "Sistema inválido" };
  return { cosecha, seccion, sistema };
};

// ── General → cada Manitou ──

const esGeneral = (fila) => esSeccionGeneral(fila.seccion);
const SOLO_GENERAL = "Los ítems y los repuestos se cargan en General";
const SOLO_UNIDAD = "General es la plantilla: esto se hace en cada unidad";

// A qué unidades se copia una fila de General: { seccion, cc }. Las Manitou
// son fijas; las tolvas y los colectivos, los que tenga el padrón de CC.
const unidadesDe = async (general) => {
  const familia = familiaDeSeccion(general.seccion);
  if (!familia) return UNIDADES_MANITOU.map((nro) => ({ seccion: seccionDeUnidad(nro), cc: nro }));
  return (await CentroCosto.find(filtroPadron(familia)).select("cc").lean()).map((c) => ({
    seccion: seccionDeUnidadPadron(familia, c._id),
    cc: c.cc,
  }));
};

// El C.C. de la unidad de una sección.
const ccDeSeccion = async (seccion) => {
  const id = idDeSeccion(seccion);
  return id ? (await CentroCosto.findById(id).select("cc").lean())?.cc ?? "" : unidadDeSeccion(seccion);
};

// El grupo de Compras de lo que sale de una sección.
export const grupoDeSeccion = (seccion) => familiaDeSeccion(seccion)?.grupo ?? "Manitou";

// Lo que matchea las secciones de las unidades (no la General) de la familia
// de la consulta: ?familia=tolvas | colectivos, o las Manitou.
const seccionesUnidades = (fuente) => {
  const familia = familiaDe(fuente);
  return familia ? seccionesDeFamilia(familia) : { $in: UNIDADES_MANITOU.map(seccionDeUnidad) };
};

// Los repuestos mandados a cotizar, de entre estos ids.
// Sin ids no se consulta: cada viaje a la base cuenta (09/10/2026).
const cotizadosDe = async (ids) =>
  ids.length
    ? new Set((await PresupuestoReparacion.find({ repuesto: { $in: ids } }).distinct("repuesto")).map(String))
    : new Set();

// Deja la copia de una fila de General en cada Manitou igual a ella: el
// ítem, el peso (salvo el cambiado en la Manitou) y los repuestos (nombre, unidad, urgencia y descripción). La
// cantidad es de cada Manitou y el C.C. es el de la unidad; lo pedido ya no
// se toca, ni la descripción que se escribió en la Manitou. Un repuesto borrado en General se va de las copias, salvo que ya
// se haya pedido o mandado a cotizar: ese queda suelto en su Manitou.
export const replicar = async (general, unidades = null) => {
  const copias = await ChequeoSanPablo.find({ origen: general._id });
  const deGeneral = new Set(general.repuestos.map((r) => String(r._id)));
  const sobrantes = copias.flatMap((c) => c.repuestos.filter((r) => r.origen && !deGeneral.has(String(r.origen))));
  const cotizados = await cotizadosDe(sobrantes.map((r) => r._id));

  // Las copias se arman en memoria y se guardan todas juntas, en paralelo:
  // de a una eran cinco viajes a la base seguidos (09/10/2026).
  const aGuardar = [];
  for (const { seccion, cc } of unidades ?? (await unidadesDe(general))) {
    const copia =
      copias.find((c) => c.seccion === seccion) ||
      new ChequeoSanPablo({ cosecha: general.cosecha, seccion, sistema: general.sistema, origen: general._id });
    copia.item = general.item;
    copia.descripcion = general.descripcion;
    copia.sinNumero = Boolean(general.sinNumero);
    // El peso, salvo el que se cambió en la Manitou (pesoPropio).
    if (!copia.pesoPropio) copia.peso = general.peso ?? null;

    for (const g of general.repuestos) {
      const datos = {
        nombre_repuesto: g.nombre_repuesto,
        unidad: g.unidad,
        urgencia: g.urgencia,
        descripcion: g.descripcion,
      };
      const r = copia.repuestos.find((x) => String(x.origen) === String(g._id));
      if (!r) copia.repuestos.push({ ...datos, cant: g.cant, cc, solicita: g.solicita, origen: g._id });
      // La descripción escrita en la Manitou queda como la dejaron ahí.
      else if (!r.pedido) {
        if (r.descripcionPropia) delete datos.descripcion;
        Object.assign(r, datos);
      }
    }
    for (const r of [...copia.repuestos]) {
      if (!r.origen || deGeneral.has(String(r.origen))) continue;
      if (r.pedido || cotizados.has(String(r._id))) r.origen = null;
      else r.deleteOne();
    }
    if (copia.isNew || copia.isModified()) aGuardar.push(copia);
  }
  await Promise.all(aGuardar.map((c) => c.save()));
};

// Una tolva (o un colectivo, 09/12/2026) nuevo en el padrón recibe lo que ya
// está cargado en su General. Si falla no voltea el alta del CC: cada fila se
// vuelve a copiar al editarla.
export const sincronizarPadron = async (equipo) => {
  const familia = familiaDeEquipo(equipo);
  if (!familia) return;
  try {
    const generales = await ChequeoSanPablo.find({ seccion: familia.general });
    if (!generales.length) return;
    const unidades = await unidadesDe(generales[0]);
    await Promise.all(generales.map((g) => replicar(g, unidades)));
  } catch (error) {
    console.error(`No se pudo copiar la plantilla a la unidad nueva (${familia.equipo}):`, error.message);
  }
};

// Al borrar una fila de General: sus copias se van, salvo las que tienen
// problemas cargados o algún repuesto pedido o mandado a cotizar, que quedan
// sueltas en su Manitou (y ahí se pueden borrar).
const soltarCopias = async (general) => {
  const copias = await ChequeoSanPablo.find({ origen: general._id });
  const cotizados = await cotizadosDe(copias.flatMap((c) => c.repuestos.map((r) => r._id)));
  await Promise.all(
    copias.map((c) => {
      const conAlgo =
        problemasDe(c).length > 0 || c.repuestos.some((r) => r.pedido || cotizados.has(String(r._id)));
      if (!conAlgo) return c.deleteOne();
      c.origen = null;
      for (const r of c.repuestos) r.origen = null;
      return c.save();
    })
  );
};

// ── Problemas ──
// Una fila tiene una lista de problemas, cada uno con su círculo de resuelto
// (08/10/2026). Con problemas, el OK no se marca a mano: es OK cuando están
// todos resueltos. Sin problemas, el OK se marca como siempre.
//
// Las filas de antes tenían un problema solo (`problema` + la x en `tarea`):
// se leen como un problema de la lista, resuelto si la x estaba sacada.
const problemasDe = (fila) => {
  if (fila.problemas?.length || !fila.problema) return fila.problemas || [];
  return [{ _id: "0", texto: fila.problema, resuelto: fila.tarea !== "x" }];
};

// Pasa una fila vieja al formato nuevo, antes de tocarle los problemas.
const pasarANuevo = (fila) => {
  if (!fila.problemas.length && fila.problema) {
    fila.problemas.push({ texto: fila.problema, resuelto: fila.tarea !== "x" });
  }
  fila.problema = "";
  fila.tarea = null;
};

// Con problemas, el OK sale de ellos.
const sincronizarOk = (fila) => {
  if (fila.problemas.length) fila.chequeado = fila.problemas.every((p) => p.resuelto);
};

const conProblemas = (fila) => {
  const o = typeof fila.toObject === "function" ? fila.toObject() : fila;
  return { ...o, problemas: problemasDe(o) };
};

// Sin `sistema` trae todos los de la sección (09/10/2026): la página de una
// Manitou, con los ocho sistemas, en un solo pedido.
export const getChequeos = async (req, res) => {
  try {
    const clave = req.query.sistema ? claveDe(req.query) : claveDe({ ...req.query, sistema: sistemasDe(limpiar(req.query.seccion))[0] });
    if (!req.query.sistema && !clave.error) delete clave.sistema;
    if (clave.error) return res.status(400).json(clave);
    const filas = await ChequeoSanPablo.find(clave).sort({ createdAt: 1 }).lean();
    res.json(filas.map(conProblemas));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// GET ?cosecha=&secciones=a,b,c (15/12/2026): las tareas de varias unidades
// juntas, solo con lo que necesita la cuenta del avance de las tarjetas
// (utils/avanceManitous.js del front). Antes era un GET de chequeos entero
// por unidad: 29 para los colectivos, unos 45 en Reparaciones San Pablo.
export const getChequeosAvance = async (req, res) => {
  try {
    const cosecha = Number(req.query.cosecha);
    if (!Number.isInteger(cosecha)) return res.status(400).json({ error: "Cosecha inválida" });
    const secciones = [...new Set(limpiar(req.query.secciones).split(",").map(limpiar).filter(Boolean))];
    if (!secciones.length || secciones.some((s) => !esSeccion(s) && !esSeccionGeneral(s))) {
      return res.status(400).json({ error: "Sección inválida" });
    }
    const filas = await ChequeoSanPablo.find({ cosecha, seccion: { $in: secciones } })
      .select("-_id seccion sistema peso avance chequeado no_aplica")
      .lean();
    res.json(filas);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

export const createChequeo = async (req, res) => {
  try {
    const clave = claveDe(req.body);
    if (clave.error) return res.status(400).json(clave);
    if (!esSeccionGeneral(clave.seccion)) return res.status(400).json({ error: SOLO_GENERAL });
    const item = limpiar(req.body.item);
    if (!item) return res.status(400).json({ error: "Poné el ítem" });
    const fila = await ChequeoSanPablo.create({ ...clave, item, descripcion: limpiar(req.body.descripcion) });
    // O queda en General y en las cinco Manitou, o no queda (21/10/2026): si
    // la copia falla, se borra lo que se alcanzó a guardar y vuelve el error.
    // Antes la fila quedaba en General sin copias ("Desmontar carro porta
    // uñas", del 10/10, recién se copió al editarla el 21/10).
    try {
      await replicar(fila);
    } catch (error) {
      await ChequeoSanPablo.deleteMany({ origen: fila._id });
      await ChequeoSanPablo.deleteOne({ _id: fila._id });
      return res.status(500).json({ error: `No se pudo copiar el ítem a las unidades: ${error.message}. No se guardó.` });
    }
    res.status(201).json(conProblemas(fila));
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};

// El ítem, el chequeado y la tarea. Una x necesita el problema escrito.
// Sacar la x no borra lo escrito (queda para cuando se la vuelva a marcar);
// el texto se borra solo mandando `problema` vacío.
export const updateChequeo = async (req, res) => {
  try {
    const fila = await ChequeoSanPablo.findById(req.params.id);
    if (!fila) return res.status(404).json({ error: "Fila no encontrada" });
    const body = req.body;
    // En General solo el ítem y su descripción; en una Manitou todo menos eso.
    const general = esGeneral(fila);
    if (general && ["chequeado", "problema", "tarea", "reparaciones", "no_aplica", "avance", "observaciones"].some((c) => c in body)) {
      return res.status(400).json({ error: SOLO_UNIDAD });
    }
    if (!general && ("item" in body || "descripcion" in body)) return res.status(400).json({ error: SOLO_GENERAL });
    // El peso de la tarea en su sistema (21/10/2026). En General se carga y
    // la réplica de abajo lo copia a las Manitou. En una Manitou se cambia
    // solo para esa máquina y queda propio; vacío ahí vuelve al de General.
    // Solo el superadmin lo cambia (04/12/2026), en General y en cada unidad.
    if ("peso" in body) {
      if (req.usuario?.rol !== "superadmin") {
        return res.status(403).json({ error: "El peso de la tarea lo cambia solo el superadministrador" });
      }
      const v = body.peso;
      const peso = v === "" || v === null || v === undefined ? null : Number(v);
      if (peso !== null && (!Number.isFinite(peso) || peso < 0 || peso > 100)) {
        return res.status(400).json({ error: "El peso va de 0 a 100" });
      }
      const redondo = peso === null ? null : Math.round(peso * 10) / 10;
      if (general) fila.peso = redondo;
      else if (redondo !== null) {
        fila.peso = redondo;
        fila.pesoPropio = true;
      } else {
        const deGeneral = fila.origen ? await ChequeoSanPablo.findById(fila.origen).select("peso").lean() : null;
        fila.peso = deGeneral?.peso ?? null;
        fila.pesoPropio = false;
      }
    }
    // No aplica se marca y se desmarca desde la Manitou (10/10/2026).
    if ("no_aplica" in body) fila.no_aplica = Boolean(body.no_aplica);
    if (fila.no_aplica && ["chequeado", "problema", "tarea", "reparaciones", "avance", "peso"].some((c) => c in body)) {
      return res.status(400).json({ error: "Esta tarea no aplica a esta unidad" });
    }
    if ("descripcion" in body) fila.descripcion = limpiar(body.descripcion);
    // Las observaciones de la planilla de Reunión (03/12/2026).
    if ("observaciones" in body) {
      const obs = limpiar(body.observaciones);
      if (obs.length > 1000) return res.status(400).json({ error: "Las observaciones no pueden pasar de 1000 caracteres" });
      fila.observaciones = obs;
    }
    // Las reparaciones van como lista entera, sin las que no tienen trabajo a
    // realizar. El problema se sacó (20/11/2026) y se borra al guardar; la que
    // tenía solo problema lo pasa al trabajo para no perderse.
    if ("reparaciones" in body) {
      if (!Array.isArray(body.reparaciones)) return res.status(400).json({ error: "Reparaciones inválidas" });
      fila.reparaciones = body.reparaciones
        .map((r) => ({
          ...(r._id ? { _id: r._id } : {}),
          problema: "",
          detalle: limpiar(r.detalle) || limpiar(r.problema),
          realizado: Boolean(r.realizado),
          notas: limpiar(r.notas),
        }))
        .filter((r) => r.detalle);
    }
    if ("item" in body) {
      const item = limpiar(body.item);
      if (!item) return res.status(400).json({ error: "Poné el ítem" });
      fila.item = item;
    }
    // Con problemas el OK no se toca a mano: sale de los resueltos.
    if ("chequeado" in body && problemasDe(fila).length === 0) fila.chequeado = Boolean(body.chequeado);
    // El % de la tarea (21/10/2026), cargado a mano; vacío lo borra. Manda
    // sobre el OK: al 100% la tarea queda con OK y, si no, sin.
    if ("avance" in body) {
      const v = body.avance;
      const avance = v === "" || v === null || v === undefined ? null : Number(v);
      if (avance !== null && (!Number.isFinite(avance) || avance < 0 || avance > 100)) {
        return res.status(400).json({ error: "El avance va de 0 a 100" });
      }
      fila.avance = avance === null ? null : Math.round(avance * 10) / 10;
      fila.chequeado = fila.avance === 100;
    }
    if ("problema" in body) fila.problema = limpiar(body.problema);
    if ("tarea" in body) {
      const tarea = body.tarea || null;
      if (![null, "ok", "x"].includes(tarea)) return res.status(400).json({ error: "Tarea inválida" });
      fila.tarea = tarea;
    }
    // OK y Con problema se excluyen (08/10/2026): lo que se acaba de marcar
    // desmarca al otro. El problema escrito no se borra.
    if (fila.chequeado && fila.tarea === "x") {
      if (body.tarea === "x") fila.chequeado = false;
      else fila.tarea = null;
    }
    if (fila.tarea === "x" && !fila.problema) {
      return res.status(400).json({ error: "Escribí el problema" });
    }
    await fila.save();
    if (general) await replicar(fila);
    res.json(conProblemas(fila));
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};

// POST { texto, duracion? }: un problema nuevo, sin resolver; la fila deja de estar OK.
export const agregarProblema = async (req, res) => {
  try {
    const fila = await ChequeoSanPablo.findById(req.params.id);
    if (!fila) return res.status(404).json({ error: "Fila no encontrada" });
    if (esGeneral(fila)) return res.status(400).json({ error: SOLO_UNIDAD });
    const texto = limpiar(req.body.texto);
    if (!texto) return res.status(400).json({ error: "Escribí el problema" });
    pasarANuevo(fila);
    fila.problemas.push({ texto, duracion: limpiar(req.body.duracion) });
    sincronizarOk(fila);
    await fila.save();
    res.status(201).json(conProblemas(fila));
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};

// PUT { texto?, resuelto?, duracion? }: lo corrige o lo marca resuelto (o no).
export const actualizarProblema = async (req, res) => {
  try {
    const fila = await ChequeoSanPablo.findById(req.params.id);
    if (!fila) return res.status(404).json({ error: "Fila no encontrada" });
    if (esGeneral(fila)) return res.status(400).json({ error: SOLO_UNIDAD });
    pasarANuevo(fila);
    // Una fila vieja recién pasada no tenía id: se la busca por posición.
    const problema = fila.problemas.id(req.params.problemaId) || (req.params.problemaId === "0" ? fila.problemas[0] : null);
    if (!problema) return res.status(404).json({ error: "Problema no encontrado" });
    if ("texto" in req.body) {
      const texto = limpiar(req.body.texto);
      if (!texto) return res.status(400).json({ error: "Escribí el problema" });
      problema.texto = texto;
    }
    if ("resuelto" in req.body) problema.resuelto = Boolean(req.body.resuelto);
    if ("duracion" in req.body) problema.duracion = limpiar(req.body.duracion);
    sincronizarOk(fila);
    await fila.save();
    res.json(conProblemas(fila));
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};

export const borrarProblema = async (req, res) => {
  try {
    const fila = await ChequeoSanPablo.findById(req.params.id);
    if (!fila) return res.status(404).json({ error: "Fila no encontrada" });
    if (esGeneral(fila)) return res.status(400).json({ error: SOLO_UNIDAD });
    pasarANuevo(fila);
    const problema = fila.problemas.id(req.params.problemaId) || (req.params.problemaId === "0" ? fila.problemas[0] : null);
    if (!problema) return res.status(404).json({ error: "Problema no encontrado" });
    problema.deleteOne();
    sincronizarOk(fila);
    await fila.save();
    res.json(conProblemas(fila));
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};

// Los pedidos que ya salieron quedan en Compras. Borrar en General borra las
// copias (ver soltarCopias); en una Manitou solo se borra una fila suelta.
export const removeChequeo = async (req, res) => {
  try {
    const fila = await ChequeoSanPablo.findById(req.params.id);
    if (!fila) return res.status(404).json({ error: "Fila no encontrada" });
    if (fila.origen) return res.status(400).json({ error: SOLO_GENERAL });
    if (esGeneral(fila)) await soltarCopias(fila);
    await fila.deleteOne();
    res.json({ ok: true });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// ── Repuestos de una fila ──
// Guardar los anota en la fila sin pedirlos; Pedir crea un pedido de San
// Pablo con un ítem del grupo Manitou, en "Para analisis" como uno cargado en
// Compras. Uno guardado se puede corregir, pedir más tarde o borrar; uno ya
// pedido queda fijo (su estado se sigue en Compras).
//
// En General se cargan, corrigen y borran, y cada cambio se copia a las
// Manitou; ahí no se piden ni llevan C.C. En una Manitou, de un repuesto
// copiado se cambia la cantidad y la descripción (21/10/2026, la salvedad
// de esa máquina; no va a General), y el C.C. es siempre el de la unidad.

// En una Manitou la cantidad puede ser 0 (13/10/2026): ese repuesto no hace
// falta en la unidad, y así no se pide ni se cotiza. En General, 1 o más.
const cantidadDe = (body, minimo = 1) => {
  const cant = Number(body.cant);
  return Number.isFinite(cant) && cant >= minimo ? cant : null;
};

const datosRepuesto = (body, cc) => {
  const datos = {
    nombre_repuesto: limpiar(body.nombre_repuesto),
    cant: cantidadDe(body),
    unidad: limpiar(body.unidad),
    cc,
    urgencia: limpiar(body.urgencia),
    descripcion: limpiar(body.descripcion),
  };
  if (!datos.nombre_repuesto) return { error: "Poné el nombre del repuesto" };
  if (datos.cant === null) return { error: "La cantidad tiene que ser 1 o más" };
  if (!datos.unidad) return { error: "Poné la unidad" };
  if (!URGENCIAS.includes(datos.urgencia)) return { error: "Elegí la urgencia" };
  return { datos };
};

// Lo que va al pedido: los datos del repuesto, sin lo de la fila.
const paraPedido = (r) => ({
  nombre_repuesto: r.nombre_repuesto,
  cant: r.cant,
  unidad: r.unidad,
  cc: r.cc,
  urgencia: r.urgencia,
  descripcion: r.descripcion,
});

const crearPedido = async (datos, solicita, grupo) =>
  new SanPabloPedido({
    fecha: hoyArgentina(),
    // El número lleva una R en Compras (SP-R045).
    origen: "reparaciones",
    items: [
      {
        ...datos,
        grupo,
        origen: "reparaciones",
        ...(solicita ? { solicita } : {}),
        historial: [{ estado: "Para analisis", usuario: solicita || "Sistema", nota: "Pedido creado" }],
      },
    ],
  }).save();

// POST: un repuesto nuevo, guardado o pedido según `pedir`. En General se
// copia a cada unidad. Desde el 16/12/2026 también se carga en una unidad:
// queda solo en ella (sin origen, así la réplica de General no lo toca), con
// el C.C. de la unidad, y se puede pedir en el momento.
export const agregarRepuesto = async (req, res) => {
  try {
    const fila = await ChequeoSanPablo.findById(req.params.id);
    if (!fila) return res.status(404).json({ error: "Fila no encontrada" });
    const general = esGeneral(fila);
    if (general && req.body.pedir) return res.status(400).json({ error: SOLO_UNIDAD });
    if (fila.no_aplica) return res.status(400).json({ error: "Esa tarea no aplica: no lleva repuestos" });
    const { datos, error } = datosRepuesto(req.body, general ? "" : await ccDeSeccion(fila.seccion));
    if (error) return res.status(400).json({ error });

    const solicita = limpiar(req.usuario?.nombre);
    fila.repuestos.push({ ...datos, solicita });
    if (!general && req.body.pedir) {
      const repuesto = fila.repuestos.at(-1);
      const pedido = await crearPedido(paraPedido(repuesto), solicita, grupoDeSeccion(fila.seccion));
      Object.assign(repuesto, { pedido: pedido._id, nro_pedido: pedido.nro_pedido, fecha: new Date() });
    }
    await fila.save();
    if (general) await replicar(fila);
    res.status(201).json(fila);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};

// PUT: corrige uno guardado y, con `pedir`, lo pide.
export const actualizarRepuesto = async (req, res) => {
  try {
    const fila = await ChequeoSanPablo.findById(req.params.id);
    const repuesto = fila?.repuestos.id(req.params.repuestoId);
    if (!repuesto) return res.status(404).json({ error: "Repuesto no encontrado" });
    if (repuesto.pedido) return res.status(400).json({ error: "Ese repuesto ya se pidió: se sigue en Compras" });
    const general = esGeneral(fila);
    if (general && req.body.pedir) return res.status(400).json({ error: SOLO_UNIDAD });

    if (repuesto.origen) {
      // Copiado de General: acá la cantidad y la descripción (21/10/2026),
      // la salvedad de esta Manitou. Cambiada, queda propia y la réplica de
      // General ya no la pisa.
      const cant = cantidadDe(req.body, 0);
      if (cant === null) return res.status(400).json({ error: "La cantidad tiene que ser 0 o más" });
      repuesto.cant = cant;
      if (req.body.descripcion !== undefined) {
        const descripcion = limpiar(req.body.descripcion);
        if (descripcion !== (repuesto.descripcion || "")) {
          repuesto.descripcion = descripcion;
          repuesto.descripcionPropia = true;
        }
      }
    } else {
      const { datos, error } = datosRepuesto(req.body, general ? "" : await ccDeSeccion(fila.seccion));
      if (error) return res.status(400).json({ error });
      Object.assign(repuesto, datos);
    }

    if (req.body.pedir) {
      if (!(repuesto.cant > 0)) return res.status(400).json({ error: "Con cantidad 0 no se pide" });
      const solicita = limpiar(req.usuario?.nombre);
      const pedido = await crearPedido(paraPedido(repuesto), solicita, grupoDeSeccion(fila.seccion));
      Object.assign(repuesto, { pedido: pedido._id, nro_pedido: pedido.nro_pedido, solicita, fecha: new Date() });
    }
    await fila.save();
    if (general) await replicar(fila);
    res.json(fila);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};

// DELETE: solo uno guardado; lo pedido ya está en Compras.
export const borrarRepuesto = async (req, res) => {
  try {
    const fila = await ChequeoSanPablo.findById(req.params.id);
    const repuesto = fila?.repuestos.id(req.params.repuestoId);
    if (!repuesto) return res.status(404).json({ error: "Repuesto no encontrado" });
    if (repuesto.pedido) return res.status(400).json({ error: "Ese repuesto ya se pidió: se sigue en Compras" });
    if (repuesto.origen) return res.status(400).json({ error: SOLO_GENERAL });
    repuesto.deleteOne();
    await fila.save();
    if (esGeneral(fila)) await replicar(fila);
    res.json(fila);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};

// ── Gasto real (09/10/2026; desde el 16/12/2026, los pedidos RA) ──
// GET ?cosecha=&familia=: lo pagado en las órdenes de pago (sin IVA, como la
// OP) por los ítems de los pedidos de San Pablo marcados como reparación
// anual (RA) para esa cosecha (anioReparacion), los cargue quien los cargue:
// en Compras o desde el checklist.
// Entran los ítems del grupo de la familia o con el C.C. de una de sus
// unidades. El sistema solo se conoce en los que salieron del checklist; el
// resto va a "sin-sistema". Un C.C. que no es de una unidad (Varios) va a la
// columna "Varios". Un ítem comprado en partes tiene más de un ítem de OP: se
// suman. Lo usa la comparación con el presupuesto, en General › Presupuesto.
const SIN_SISTEMA = "sin-sistema";
// Solo suma lo ya comprado (16/12/2026): los ítems para retirar o retirados.
const ESTADOS_REAL = new Set(["Para retirar", "Retirado"]);
const VARIOS = "Varios";

export const getGastoReal = async (req, res) => {
  try {
    const cosecha = Number(req.query.cosecha);
    if (!Number.isInteger(cosecha)) return res.status(400).json({ error: "Cosecha inválida" });
    const familia = familiaDe(req.query);
    const grupo = familia?.grupo ?? "Manitou";
    const unidades = familia
      ? (await CentroCosto.find(filtroPadron(familia)).select("cc").lean()).map((c) => c.cc)
      : UNIDADES_MANITOU;
    const deLaFamilia = (i) => (i.grupo === grupo || unidades.includes(i.cc)) && ESTADOS_REAL.has(i.estado);

    const pedidos = await SanPabloPedido.find({ reparacionAnual: true, anioReparacion: cosecha, "items.estado": { $in: [...ESTADOS_REAL] }, $or: [{ "items.grupo": grupo }, { "items.cc": { $in: unidades } }] })
      .select("nro_pedido origen servicio reparacionAnual items._id items.nombre_repuesto items.unidad items.cc items.grupo items.estado")
      .lean();
    const ids = pedidos.map((p) => p._id);

    // El sistema y el ítem de los que salieron del checklist, por pedido.
    const delChecklist = new Map();
    const filas = ids.length
      ? await ChequeoSanPablo.find({ "repuestos.pedido": { $in: ids } }).select("seccion sistema item repuestos.pedido").lean()
      : [];
    for (const f of filas) {
      for (const r of f.repuestos) if (r.pedido) delChecklist.set(String(r.pedido), f);
    }

    // Lo pagado, por ítem del pedido.
    const porItem = new Map();
    const ocs = ids.length
      ? await OC.find({ "items.pedidoId": { $in: ids.map(String) } }).select("nro_oc_display fecha items").lean()
      : [];
    for (const oc of ocs) {
      for (const it of oc.items) {
        if (!it.itemId) continue;
        const total = it.precio_total ?? (it.precio_unitario || 0) * (it.cant || 0);
        if (!porItem.has(it.itemId)) porItem.set(it.itemId, []);
        porItem.get(it.itemId).push({
          op: oc.nro_oc_display,
          fecha: it.fecha || oc.fecha,
          proveedor: it.proveedor,
          cant: it.cant,
          precio_unitario: it.precio_unitario,
          total,
        });
      }
    }

    res.json(
      pedidos.flatMap((p) => {
        const fila = delChecklist.get(String(p._id));
        return p.items.filter(deLaFamilia).map((i) => {
          const ops = porItem.get(String(i._id)) || [];
          const unidadFila = fila ? unidadDeSeccion(fila.seccion) : null;
          const cc = unidades.includes(i.cc) ? i.cc : unidades.includes(unidadFila) ? unidadFila : VARIOS;
          return {
            unidad: cc,
            sistema: fila?.sistema || SIN_SISTEMA,
            item: fila?.item || "",
            repuesto: i._id,
            nombre_repuesto: i.nombre_repuesto,
            unidad_medida: i.unidad,
            nro_pedido: p.nro_pedido,
            origen: p.origen,
            servicio: p.servicio,
            reparacionAnual: p.reparacionAnual,
            ops,
            total: ops.reduce((acc, o) => acc + (o.total || 0), 0),
          };
        });
      })
    );
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// ── Estado de ingreso (10/10/2026) ──
// Por sistema de cada Manitou: las tareas con los problemas con que llegó,
// cada una con su círculo de solucionado. General no tiene: es la plantilla.
const claveEstado = (fuente, conSistema) => {
  const cosecha = Number(fuente.cosecha);
  const seccion = limpiar(fuente.seccion);
  if (!Number.isInteger(cosecha) || cosecha < 2026) return { error: "Cosecha inválida" };
  if (!esSeccion(seccion) || esSeccionGeneral(seccion)) return { error: "Sección inválida" };
  if (!conSistema) return { cosecha, seccion };
  const sistema = limpiar(fuente.sistema);
  if (!sistemasDe(seccion).includes(sistema)) return { error: "Sistema inválido" };
  return { cosecha, seccion, sistema };
};

export const getEstadosIngreso = async (req, res) => {
  try {
    const clave = claveEstado(req.query, false);
    if (clave.error) return res.status(400).json(clave);
    res.json(await EstadoIngresoManitou.find(clave).lean());
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

export const saveEstadoIngreso = async (req, res) => {
  try {
    const clave = claveEstado(req.body, true);
    if (clave.error) return res.status(400).json(clave);
    // La lista entera, como los responsables: sin tareas vacías.
    if (!Array.isArray(req.body.tareas)) return res.status(400).json({ error: "Faltan las tareas" });
    const tareas = req.body.tareas
      .map((t) => ({
        ...(t._id ? { _id: t._id } : {}),
        texto: limpiar(t.texto),
        solucionado: Boolean(t.solucionado),
      }))
      .filter((t) => t.texto);
    const doc = await EstadoIngresoManitou.findOneAndUpdate(
      clave,
      { $set: { tareas } },
      { upsert: true, new: true, runValidators: true }
    ).lean();
    res.json(doc);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};

// ── Estado de la Manitou (11/10/2026) ──
// En reparación o en espera, por cosecha. GET ?cosecha → [{ seccion, estado }]
// de todas las Manitou; PUT { cosecha, seccion, estado } (null lo desmarca).
//
// En espera lleva el lugar que se le pone a mano (31/10/2026): el 2 de las 6
// tolvas o de las 5 Manitou. Queda fijo, no se corre si otra sale, y no se repite.
const totalEspera = async (seccion) => {
  const familia = familiaDeSeccion(seccion);
  return familia ? CentroCosto.countDocuments(filtroPadron(familia)) : UNIDADES_MANITOU.length;
};

export const getEstadosManitou = async (req, res) => {
  try {
    const cosecha = Number(req.query.cosecha);
    if (!Number.isInteger(cosecha) || cosecha < 2026) return res.status(400).json({ error: "Cosecha inválida" });
    res.json(await EstadoManitou.find({ cosecha }).select("seccion estado orden").lean());
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

/**
 * GET /ingresos-sanpablo/reunion?cosecha (03/12/2026): la planilla del botón
 * de Reunión. Los equipos marcados "En reparación" (Manitou, tolvas y, desde
 * el 09/12/2026, colectivos) con sus
 * tareas sin completar: las que aplican y no llegan al 100%. Sin % cargado
 * cuenta el OK, como en el avance de las tarjetas.
 * Los carros (porta escaleras, bines y bolsones del padrón, sin el S/N) van
 * todos, con una sola tarea: "Estado general" (EstadoGeneralCarro).
 * → { equipos: [{ seccion, familia: "manitou" | "tolva" | "colectivo", nombre, tareas: [{ _id,
 *      sistema, item, descripcion, avance, observaciones }] }],
 *     carros: [{ _id, cc, equipo, avance, observaciones }] }
 */
const ORDEN_REUNION = ["manitou", ...FAMILIAS_PADRON.map((f) => f.prefijo)];

export const getReunion = async (req, res) => {
  try {
    const cosecha = Number(req.query.cosecha);
    if (!Number.isInteger(cosecha) || cosecha < 2026) return res.status(400).json({ error: "Cosecha inválida" });
    const [estados, carros] = await Promise.all([
      EstadoManitou.find({ cosecha, estado: "reparacion" }).select("seccion").lean(),
      carrosReunion(cosecha),
    ]);
    const secciones = estados.map((e) => e.seccion).filter((s) => esSeccion(s) && !esSeccionGeneral(s));
    if (!secciones.length) return res.json({ equipos: [], carros });
    const idsPadron = secciones.map(idDeSeccion).filter(Boolean);
    const [filas, delPadron] = await Promise.all([
      ChequeoSanPablo.find({ cosecha, seccion: { $in: secciones }, no_aplica: { $ne: true } })
        .select("seccion sistema item descripcion avance chequeado observaciones")
        .sort({ createdAt: 1 })
        .lean(),
      idsPadron.length ? CentroCosto.find({ _id: { $in: idsPadron } }).select("cc").lean() : [],
    ]);
    const ccPadron = new Map(delPadron.map((t) => [String(t._id), t.cc]));
    const equipos = secciones
      .map((seccion) => {
        const id = idDeSeccion(seccion);
        // Una tolva o un colectivo que ya no está en el padrón no se muestra.
        if (id && !ccPadron.has(id)) return null;
        const orden = sistemasDe(seccion);
        const tareas = filas
          .filter((f) => f.seccion === seccion)
          .map((f) => ({ ...f, avance: f.avance ?? (f.chequeado ? 100 : null) }))
          .filter((f) => (f.avance ?? 0) < 100)
          .sort((a, b) => orden.indexOf(a.sistema) - orden.indexOf(b.sistema))
          .map(({ _id, sistema, item, descripcion, avance, observaciones }) => ({
            _id,
            sistema,
            item,
            descripcion: descripcion || "",
            avance,
            observaciones: observaciones || "",
          }));
        const familia = familiaDeSeccion(seccion);
        return familia
          ? { seccion, familia: familia.prefijo, nombre: `${familia.nombre} ${ccPadron.get(id)}`, unidad: ccPadron.get(id), tareas }
          : { seccion, familia: "manitou", nombre: `Manitou ${unidadDeSeccion(seccion)}`, unidad: unidadDeSeccion(seccion), tareas };
      })
      .filter(Boolean)
      .sort((a, b) =>
        a.familia !== b.familia
          ? ORDEN_REUNION.indexOf(a.familia) - ORDEN_REUNION.indexOf(b.familia)
          : String(a.unidad).localeCompare(String(b.unidad), "es", { numeric: true })
      );
    res.json({ equipos, carros });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Los carros de la planilla de Reunión, en este orden de tipos.
const EQUIPOS_CARRO = ["Carro porta escaleras", "Carro porta bines", "Carro porta bolsones"];

// Los carros del padrón (sin el S/N) con su estado general en la cosecha,
// por tipo y por número (el 8C después del 8).
const carrosReunion = async (cosecha) => {
  const [carros, estados] = await Promise.all([
    CentroCosto.find({ equipo: { $in: EQUIPOS_CARRO } }).select("cc equipo").lean(),
    EstadoGeneralCarro.find({ cosecha }).select("carro avance observaciones").lean(),
  ]);
  const porCarro = new Map(estados.map((e) => [String(e.carro), e]));
  return carros
    .filter((c) => String(c.cc || "").trim().toUpperCase() !== "S/N")
    .sort(
      (a, b) =>
        EQUIPOS_CARRO.indexOf(a.equipo) - EQUIPOS_CARRO.indexOf(b.equipo) ||
        String(a.cc).localeCompare(String(b.cc), "es", { numeric: true, sensitivity: "base" })
    )
    .map((c) => {
      const e = porCarro.get(String(c._id));
      return { _id: c._id, cc: c.cc, equipo: c.equipo, avance: e?.avance ?? null, observaciones: e?.observaciones || "" };
    });
};

/**
 * PUT /ingresos-sanpablo/reunion/carros/:carro  { cosecha, avance?, observaciones? }
 * El estado general de un carro en la planilla de Reunión (03/12/2026).
 * El avance vacío lo borra.
 */
export const saveEstadoGeneralCarro = async (req, res) => {
  try {
    const cosecha = Number(req.body.cosecha);
    if (!Number.isInteger(cosecha) || cosecha < 2026) return res.status(400).json({ error: "Cosecha inválida" });
    const { carro } = req.params;
    if (!mongoose.isValidObjectId(carro)) return res.status(400).json({ error: "Carro inválido" });
    const cc = await CentroCosto.findById(carro).select("equipo").lean();
    if (!cc || !EQUIPOS_CARRO.includes(cc.equipo)) return res.status(404).json({ error: "El carro no existe" });
    const datos = {};
    if ("avance" in req.body) {
      const v = req.body.avance;
      const avance = v === "" || v === null || v === undefined ? null : Number(v);
      if (avance !== null && (!Number.isFinite(avance) || avance < 0 || avance > 100)) {
        return res.status(400).json({ error: "El avance va de 0 a 100" });
      }
      datos.avance = avance === null ? null : Math.round(avance * 10) / 10;
    }
    if ("observaciones" in req.body) {
      const obs = limpiar(req.body.observaciones);
      if (obs.length > 1000) return res.status(400).json({ error: "Las observaciones no pueden pasar de 1000 caracteres" });
      datos.observaciones = obs;
    }
    const doc = await EstadoGeneralCarro.findOneAndUpdate(
      { cosecha, carro },
      { $set: datos },
      { upsert: true, returnDocument: "after", runValidators: true }
    ).lean();
    res.json({ avance: doc.avance, observaciones: doc.observaciones });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};

export const saveEstadoManitou = async (req, res) => {
  try {
    const clave = claveEstado(req.body, false);
    if (clave.error) return res.status(400).json(clave);
    const estado = req.body.estado || null;
    if (estado && !ESTADOS_MANITOU.includes(estado)) return res.status(400).json({ error: "Estado inválido" });
    let orden = null;
    if (estado === "espera" && req.body.orden !== undefined && req.body.orden !== null) {
      orden = Number(req.body.orden);
      const total = await totalEspera(clave.seccion);
      if (!Number.isInteger(orden) || orden < 1 || orden > total) {
        return res.status(400).json({ error: `El lugar va de 1 a ${total}` });
      }
      const familia = seccionesUnidades({ familia: familiaDeSeccion(clave.seccion)?.id });
      const ocupado = await EstadoManitou.findOne({
        cosecha: clave.cosecha,
        estado: "espera",
        orden,
        $and: [{ seccion: familia }, { seccion: { $ne: clave.seccion } }],
      }).lean();
      if (ocupado) return res.status(400).json({ error: `El lugar ${orden} ya está ocupado` });
    }
    const doc = await EstadoManitou.findOneAndUpdate(
      clave,
      { $set: { estado, orden } },
      { upsert: true, new: true, runValidators: true }
    ).lean();
    res.json(doc);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};

// ── Pesos de los sistemas (21/10/2026) ──
// Cuánto pesa cada sistema en la reparación, en %, cargado a mano en General
// y el mismo para las cinco Manitou. GET ?cosecha → { pesos: { [sistema]: % } }
// (vacío mientras no se cargó); PUT { cosecha, pesos }: todos los sistemas,
// 0 o más, y que sumen 100.
// Las tolvas van aparte (31/10/2026): ?familia=tolvas, o familia en el cuerpo.
// Los colectivos igual (09/12/2026): familia=colectivos.
// Y los carros porta escaleras (14/12/2026): familia=carros-escaleras.
const PESOS = { tolvas: PesosTolva, colectivos: PesosColectivo, "carros-escaleras": PesosCarroEscaleras };
const FECHAS = { tolvas: FechaLimiteTolva, colectivos: FechaLimiteColectivo, "carros-escaleras": FechaLimiteCarroEscaleras };
const modeloPesos = (fuente) => PESOS[familiaDe(fuente)?.id] ?? PesosManitou;

const pesosComoObjeto = (doc) => Object.fromEntries(doc?.pesos ? Object.entries(doc.pesos) : []);

export const getPesosManitou = async (req, res) => {
  try {
    const cosecha = Number(req.query.cosecha);
    if (!Number.isInteger(cosecha) || cosecha < 2026) return res.status(400).json({ error: "Cosecha inválida" });
    const doc = await modeloPesos(req.query).findOne({ cosecha }).lean();
    res.json({ pesos: pesosComoObjeto(doc) });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

export const savePesosManitou = async (req, res) => {
  try {
    const cosecha = Number(req.body.cosecha);
    if (!Number.isInteger(cosecha) || cosecha < 2026) return res.status(400).json({ error: "Cosecha inválida" });
    const pesos = {};
    for (const sistema of familiaDe(req.body)?.sistemas ?? SISTEMAS) {
      const n = Number(req.body.pesos?.[sistema]);
      if (!Number.isFinite(n) || n < 0) return res.status(400).json({ error: "Cada sistema lleva un % de 0 o más" });
      pesos[sistema] = Math.round(n * 100) / 100;
    }
    const suma = Object.values(pesos).reduce((t, n) => t + n, 0);
    if (Math.abs(suma - 100) > 0.01) return res.status(400).json({ error: `Los pesos tienen que sumar 100% (suman ${suma}%)` });
    const doc = await modeloPesos(req.body).findOneAndUpdate(
      { cosecha },
      { $set: { pesos } },
      { upsert: true, new: true, runValidators: true }
    ).lean();
    res.json({ pesos: pesosComoObjeto(doc) });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};

// ── Fecha límite de las Manitou (28/10/2026) ──
// La total, arriba de las tarjetas, y la de cada Manitou, en su panel de
// avance: ninguna de las Manitou pasa la total. GET ?cosecha → { fecha,
// porManitou: { [seccion]: fecha } }; PUT { cosecha, fecha } la total o
// { cosecha, seccion, fecha } la de una Manitou ("" o null la borra).
const fechasLimite = (doc) => ({
  fecha: doc?.fecha ?? null,
  porManitou: Object.fromEntries(
    Object.entries(doc?.porManitou ?? {}).filter(([, f]) => f)
  ),
});
const fmtFecha = (f) => f.toISOString().slice(0, 10).split("-").reverse().join("/");

// La fecha total de las tolvas es la de Tolvas › General, en
// FechaLimiteEscaleras; acá solo van las de cada tolva. Lo mismo los colectivos.
const totalFamilia = async (familia, cosecha) =>
  (await FechaLimiteEscaleras.findOne({ cosecha }).select(familia.solapa).lean())?.[familia.solapa] ?? null;

export const getFechaLimiteManitou = async (req, res) => {
  try {
    const cosecha = Number(req.query.cosecha);
    if (!Number.isInteger(cosecha) || cosecha < 2026) return res.status(400).json({ error: "Cosecha inválida" });
    const familia = familiaDe(req.query);
    if (familia) {
      const [doc, fecha] = await Promise.all([FECHAS[familia.id].findOne({ cosecha }).lean(), totalFamilia(familia, cosecha)]);
      return res.json({ ...fechasLimite(doc), fecha });
    }
    res.json(fechasLimite(await FechaLimiteManitou.findOne({ cosecha }).lean()));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

export const saveFechaLimiteManitou = async (req, res) => {
  try {
    const cosecha = Number(req.body.cosecha);
    if (!Number.isInteger(cosecha) || cosecha < 2026) return res.status(400).json({ error: "Cosecha inválida" });
    const fecha = req.body.fecha ? new Date(req.body.fecha) : null;
    if (fecha && Number.isNaN(fecha.getTime())) return res.status(400).json({ error: "Fecha inválida" });
    const { seccion } = req.body;
    const familia = familiaDe(req.body);
    if (familia) {
      if (familiaDeSeccion(seccion) !== familia || !idDeSeccion(seccion)) {
        return res.status(400).json({ error: `${familia.nombre} inválido` });
      }
      const total = await totalFamilia(familia, cosecha);
      if (fecha && total && fecha > total) {
        return res.status(400).json({ error: `No puede pasar la fecha límite de ${familia.grupo} (${fmtFecha(total)})` });
      }
      const doc = await FECHAS[familia.id].findOneAndUpdate(
        { cosecha },
        { $set: { [`porManitou.${seccion}`]: fecha } },
        { upsert: true, new: true, runValidators: true }
      ).lean();
      return res.json({ ...fechasLimite(doc), fecha: total });
    }
    if (seccion && (seccion === SECCION_GENERAL || !SECCIONES_MANITOU.includes(seccion))) {
      return res.status(400).json({ error: "Manitou inválida" });
    }
    const actual = fechasLimite(await FechaLimiteManitou.findOne({ cosecha }).lean());
    if (fecha && seccion) {
      if (actual.fecha && fecha > actual.fecha) {
        return res.status(400).json({ error: `No puede pasar la fecha límite de las Manitou (${fmtFecha(actual.fecha)})` });
      }
    } else if (fecha) {
      const pasadas = Object.entries(actual.porManitou).filter(([, f]) => new Date(f) > fecha);
      if (pasadas.length) {
        const cuales = pasadas.map(([s]) => unidadDeSeccion(s)).join(", ");
        return res.status(400).json({ error: `La Manitou ${cuales} tiene una fecha límite posterior. Cambiala primero.` });
      }
    }
    const doc = await FechaLimiteManitou.findOneAndUpdate(
      { cosecha },
      { $set: seccion ? { [`porManitou.${seccion}`]: fecha } : { fecha } },
      { upsert: true, new: true, runValidators: true }
    ).lean();
    res.json(fechasLimite(doc));
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};
