import IngresoSanPablo from "../models/IngresoSanPablo.js";
import CentroCosto from "../models/CentroCosto.js";
import FrenteSanPablo from "../models/FrenteSanPablo.js";
import ResponsablesSanPablo from "../models/ResponsablesSanPablo.js";
import ReparacionCarroEscaleras from "../models/ReparacionCarroEscaleras.js";
import EstadoGeneralCarro from "../models/EstadoGeneralCarro.js";
import FechaLimiteEscaleras, { SOLAPAS_FECHA_LIMITE } from "../models/FechaLimiteEscaleras.js";
import { esSeccion } from "../catalogos/tolvas.js";
import { FechaLimiteTolva, FechaLimiteColectivo, FechaLimiteCarroEscaleras } from "../models/FechaLimiteManitou.js";

const POPULATE = [
  { path: "cc", select: "cc equipo descripcion" },
  { path: "frente", select: "nombre cliente" },
];

const CARROS = "carros-porta-escaleras";
const ESCALERAS = "escaleras";

const limpiar = (v) => String(v ?? "").trim();
const numero = (v) => (v === "" || v == null ? null : Number(v));

// Solo los campos que se cargan en pantalla: el tipo se fija al crear.
const datosDe = (body) => {
  const datos = {};
  if ("cc" in body) datos.cc = body.cc || null;
  if ("frente" in body) datos.frente = body.frente || null;
  if ("fechaIngreso" in body) datos.fechaIngreso = body.fechaIngreso || null;
  if ("fechaEgreso" in body) datos.fechaEgreso = body.fechaEgreso || null;
  if ("ingresadoPor" in body) datos.ingresadoPor = limpiar(body.ingresadoPor);
  if ("encargado" in body) datos.encargado = limpiar(body.encargado);
  if ("revisada" in body) datos.revisada = Boolean(body.revisada);
  if ("planMantenimiento" in body) datos.planMantenimiento = Boolean(body.planMantenimiento);
  if ("cantidadEscaleras" in body) datos.cantidadEscaleras = numero(body.cantidadEscaleras);
  if ("escalerasSanas" in body) datos.escalerasSanas = numero(body.escalerasSanas);
  if ("escalerasRotas" in body) datos.escalerasRotas = numero(body.escalerasRotas);
  if ("escalerasReparadas" in body) datos.escalerasReparadas = numero(body.escalerasReparadas);
  if ("motivo" in body) datos.motivo = limpiar(body.motivo);
  if ("avisadoA" in body) datos.avisadoA = limpiar(body.avisadoA);
  if ("reparadoPor" in body) datos.reparadoPor = limpiar(body.reparadoPor);
  if ("observaciones" in body) datos.observaciones = limpiar(body.observaciones);
  return datos;
};

// El carro no puede salir antes de haber entrado.
const controlarEgreso = ({ fechaIngreso, fechaEgreso }) =>
  fechaIngreso && fechaEgreso && new Date(fechaEgreso) < new Date(fechaIngreso)
    ? "La fecha de egreso no puede ser anterior a la de ingreso"
    : null;

const ccInexistente = async (id) => Boolean(id) && !(await CentroCosto.exists({ _id: id }));
const frenteInexistente = async (id) => Boolean(id) && !(await FrenteSanPablo.exists({ _id: id }));
const avisoFrente = { error: "El frente no está dado de alta" };

// ── Escaleras ──
// Cada ingreso de un carro porta escaleras da ingreso solo a sus escaleras:
// una fila en Escaleras enlazada por `origen`, con el mismo carro, fecha,
// quién y cantidad. Esos datos los manda el carro; en Escaleras se cargan
// sanas, rotas y observaciones.

const DEL_CARRO = ["cosecha", "cc", "frente", "fechaIngreso", "ingresadoPor", "cantidadEscaleras"];

const sincronizarEscaleras = async (carro) => {
  const datos = Object.fromEntries(DEL_CARRO.map((campo) => [campo, carro[campo]]));
  await IngresoSanPablo.findOneAndUpdate(
    { tipo: ESCALERAS, origen: carro._id },
    { $set: datos, $setOnInsert: { tipo: ESCALERAS, origen: carro._id } },
    { upsert: true, runValidators: true }
  );
};

// Y al revés: cada retiro de escaleras anota la salida en Carros porta
// escaleras, una fila enlazada por `origen` con el carro que se las lleva.
const DEL_RETIRO = ["cosecha", "cc", "frente", "fechaIngreso", "ingresadoPor", "cantidadEscaleras"];

const sincronizarSalida = async (retiro) => {
  const datos = Object.fromEntries(DEL_RETIRO.map((campo) => [campo, retiro[campo]]));
  await IngresoSanPablo.findOneAndUpdate(
    { tipo: CARROS, origen: retiro._id },
    { $set: datos, $setOnInsert: { tipo: CARROS, origen: retiro._id, salida: true } },
    { upsert: true, runValidators: true }
  );
};

// Sanas y rotas no pueden sumar más que las que trajo el carro, ni las
// reparadas ser más que las rotas.
const controlarCantidades = ({ cantidadEscaleras, escalerasSanas, escalerasRotas, escalerasReparadas }) => {
  const total = (escalerasSanas ?? 0) + (escalerasRotas ?? 0);
  if (cantidadEscaleras != null && total > cantidadEscaleras) {
    return `Sanas y rotas suman ${total}, y entraron ${cantidadEscaleras}`;
  }
  if ((escalerasReparadas ?? 0) > (escalerasRotas ?? 0)) {
    return `Las reparadas (${escalerasReparadas}) no pueden ser más que las rotas (${escalerasRotas ?? 0})`;
  }
  return null;
};

// Lo que se carga en "Nuevas escaleras", en "Ingreso sin carro" y en "Retiro
// de escaleras".
const DE_NUEVAS = ["fechaIngreso", "ingresadoPor", "cantidadEscaleras", "observaciones"];
// El ingreso sin carro y el retiro llevan además el frente.
// El ingreso ("Ingreso", antes "Ingreso sin carro") lleva el carro en que
// vienen o ninguno, que en pantalla es "S/N" (06/10/2026). Desde que se borró
// la página de Carros porta escaleras, es también el ingreso del carro, y
// lleva las sanas, rotas y reparadas que antes iban en la fila del carro.
const DE_RETIRO = [...DE_NUEVAS, "frente", "cc", "encargado"];

// Los encargados del ingreso y el retiro de escaleras (08/10/2026): la misma
// lista que el select de la pantalla.
const ENCARGADOS_ESCALERAS = [
  "Germán Diaz",
  "Luis Paredes",
  "Daniel Perea",
  "Carlos Chumiento",
  "Nicolás Galvan",
  "Tomas Marques",
  "Tomás Marques",
  "Tomas Marquez",
  "Tomás Márquez",
];
const avisoEncargado = { error: "Elegí el encargado" };
const encargadoInvalido = (encargado) => !ENCARGADOS_ESCALERAS.includes(encargado);
const DE_SIN_CARRO = [...DE_RETIRO, "escalerasSanas", "escalerasRotas", "escalerasReparadas"];
// Lo que se carga en "Baja de escaleras".
const DE_BAJA = ["fechaIngreso", "cantidadEscaleras", "motivo", "ingresadoPor", "avisadoA"];

// Lo que se carga en "Escaleras reparadas" (25/10/2026, desde el 28/10/2026
// tocando las rotas en los totales): fecha, cuántas, quién repara (opcional)
// y observaciones.
const DE_REPARACION = ["fechaIngreso", "escalerasRotas", "escalerasReparadas", "reparadoPor", "observaciones"];
const controlarReparacion = ({ escalerasRotas, escalerasReparadas }) => {
  if (!((escalerasRotas ?? 0) + (escalerasReparadas ?? 0) > 0)) return "Poné cuántas escaleras se repararon";
  return null;
};

// Lo que se carga en "Estado inicial" (27/10/2026): va como una reparación
// marcada, así suma a las rotas sin mover escaleras. Desde el 09/12/2026 es
// el historial del botón Rotas: se cargan las que hagan falta por cosecha.
const DE_ESTADO_INICIAL = ["fechaIngreso", "escalerasRotas", "observaciones"];
const controlarEstadoInicial = ({ escalerasRotas }) =>
  escalerasRotas == null ? "Poné cuántas escaleras rotas hay" : null;

// En la cosecha no puede haber más reparadas que rotas (27/10/2026): cuenta
// los ingresos, las reparaciones y el estado inicial, con `fila` en lugar del
// movimiento que se edita (`ignorarId`). Los retiros y las bajas no cuentan.
const controlarReparadas = async (cosecha, fila, ignorarId = null) => {
  const filas = await IngresoSanPablo.find({
    cosecha,
    tipo: ESCALERAS,
    retiro: { $ne: true },
    baja: { $ne: true },
    _id: { $ne: ignorarId },
  }).lean();
  const total = (campo) => [...filas, fila].reduce((t, f) => t + (f[campo] || 0), 0);
  const rotas = total("escalerasRotas");
  const reparadas = total("escalerasReparadas");
  if (reparadas <= rotas) return null;
  // El aviso con lo que queda hoy sin reparar, sin la fila que se carga.
  const otras = (campo) => filas.reduce((t, f) => t + (f[campo] || 0), 0);
  const pendientes = Math.max(otras("escalerasRotas") - otras("escalerasReparadas"), 0);
  return fila.escalerasReparadas
    ? `Quedan ${pendientes} rotas sin reparar en la cosecha ${cosecha}: no se pueden reparar ${fila.escalerasReparadas}`
    : `Las reparadas (${reparadas}) no pueden ser más que las rotas (${rotas}) en la cosecha ${cosecha}`;
};

// Una baja necesita cantidad, motivo, quién las desecha y a quién se avisó.
const controlarBaja = ({ cantidadEscaleras, motivo, ingresadoPor, avisadoA }) => {
  if (!(cantidadEscaleras > 0)) return "Poné cuántas escaleras se dan de baja";
  if (!motivo) return "Poné el motivo de la baja";
  if (!ingresadoPor) return "Poné quién desecha las escaleras";
  if (!avisadoA) return "Poné a quién se avisó de la baja";
  return null;
};

const soloCampos = (datos, campos) => Object.fromEntries(campos.filter((c) => c in datos).map((c) => [c, datos[c]]));

// No salen (por retiro o por baja) más escaleras de las que quedan en la
// cosecha: las que entraron con los carros y las nuevas, menos las que ya
// salieron. `ignorarId` es el movimiento que se está editando.
const controlarSalida = async (cosecha, cantidad, accion, ignorarId = null) => {
  const filas = await IngresoSanPablo.find({
    cosecha,
    tipo: ESCALERAS,
    reparacion: { $ne: true },
    _id: { $ne: ignorarId },
  }).lean();
  const sale = (f) => f.retiro || f.baja;
  const entraron = filas.filter((f) => !sale(f)).reduce((t, f) => t + (f.cantidadEscaleras || 0), 0);
  const salieron = filas.filter(sale).reduce((t, f) => t + (f.cantidadEscaleras || 0), 0);
  const quedan = entraron - salieron;
  return cantidad > quedan
    ? `Quedan ${quedan} escaleras en la cosecha ${cosecha}: no se pueden ${accion} ${cantidad}`
    : null;
};

// La cosecha se fija al crear el ingreso y no cambia.
const cosechaDe = (valor) => {
  const n = Number(valor);
  return Number.isInteger(n) && n >= 2026 ? n : null;
};
const avisoCosecha = { error: "Falta la cosecha del ingreso" };

// Un carro porta escaleras entra una sola vez por cosecha (las salidas de los
// retiros no cuentan). `ignorarId` es el ingreso que se está editando.
const carroYaIngresado = async (cosecha, cc, ignorarId = null) => {
  if (!cc) return null;
  const otro = await IngresoSanPablo.findOne({ cosecha, tipo: CARROS, cc, salida: { $ne: true }, _id: { $ne: ignorarId } })
    .populate(POPULATE)
    .lean();
  return otro ? `El carro ${otro.cc?.cc || ""} ya tiene un ingreso en la cosecha ${cosecha}` : null;
};

// Un carro entra con escaleras una sola vez por cosecha: por el Ingreso de
// Escaleras o, lo cargado antes del 06/10/2026, por la página de Carros porta
// escaleras. `ignorarId` es el ingreso que se está editando.
const carroYaEntro = async (cosecha, cc, ignorarId = null) => {
  if (!cc) return null;
  const otro = await IngresoSanPablo.findOne({
    cosecha,
    tipo: ESCALERAS,
    cc,
    $or: [{ sinCarro: true }, { origen: { $ne: null } }],
    _id: { $ne: ignorarId },
  })
    .populate(POPULATE)
    .lean();
  return otro ? `El carro ${otro.cc?.cc || ""} ya tiene un ingreso en la cosecha ${cosecha}` : null;
};

// Un carro se lleva escaleras una sola vez por cosecha. `ignorarId` es el
// retiro que se está editando.
const carroYaRetirado = async (cosecha, cc, ignorarId = null) => {
  if (!cc) return null;
  const otro = await IngresoSanPablo.findOne({ cosecha, tipo: ESCALERAS, retiro: true, cc, _id: { $ne: ignorarId } })
    .populate(POPULATE)
    .lean();
  return otro ? `El carro ${otro.cc?.cc || ""} ya tiene un retiro en la cosecha ${cosecha}` : null;
};

// GET /?cosecha=2027&tipo=manitous — los más nuevos primero.
export const getAll = async (req, res) => {
  try {
    const filtro = {};
    if (req.query.tipo) filtro.tipo = req.query.tipo;
    if (req.query.cosecha) filtro.cosecha = Number(req.query.cosecha);
    const ingresos = await IngresoSanPablo.find(filtro)
      .sort({ fechaIngreso: -1, createdAt: -1 })
      .populate(POPULATE);
    res.json(ingresos);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

export const create = async (req, res) => {
  try {
    const cosecha = cosechaDe(req.body.cosecha);
    if (!cosecha) return res.status(400).json(avisoCosecha);
    // En Escaleras se dan de alta bajas, retiros y nuevas: las que vienen en un
    // carro entran solas con el ingreso del carro.
    if (req.body.tipo === ESCALERAS && req.body.baja) {
      const datos = soloCampos(datosDe(req.body), DE_BAJA);
      const falta = controlarBaja(datos);
      if (falta) return res.status(400).json({ error: falta });
      const aviso = await controlarSalida(cosecha, datos.cantidadEscaleras, "dar de baja");
      if (aviso) return res.status(400).json({ error: aviso });
      const ingreso = await IngresoSanPablo.create({ ...datos, cosecha, tipo: ESCALERAS, baja: true, cc: null });
      return res.status(201).json(ingreso);
    }
    if (req.body.tipo === ESCALERAS && req.body.estadoInicial) {
      const datos = soloCampos(datosDe(req.body), DE_ESTADO_INICIAL);
      const falta = controlarEstadoInicial(datos);
      if (falta) return res.status(400).json({ error: falta });
      const deMas = await controlarReparadas(cosecha, datos);
      if (deMas) return res.status(400).json({ error: deMas });
      const ingreso = await IngresoSanPablo.create({
        ...datos,
        cosecha,
        tipo: ESCALERAS,
        reparacion: true,
        estadoInicial: true,
        cc: null,
      });
      return res.status(201).json(ingreso);
    }
    if (req.body.tipo === ESCALERAS && req.body.reparacion) {
      const datos = soloCampos(datosDe(req.body), DE_REPARACION);
      const falta = controlarReparacion(datos);
      if (falta) return res.status(400).json({ error: falta });
      const deMas = await controlarReparadas(cosecha, datos);
      if (deMas) return res.status(400).json({ error: deMas });
      const ingreso = await IngresoSanPablo.create({ ...datos, cosecha, tipo: ESCALERAS, reparacion: true, cc: null });
      return res.status(201).json(ingreso);
    }
    if (req.body.tipo === ESCALERAS && req.body.retiro) {
      const datos = soloCampos(datosDe(req.body), DE_RETIRO);
      if (!(datos.cantidadEscaleras > 0)) return res.status(400).json({ error: "Poné cuántas escaleras se retiran" });
      if (!datos.cc || (await ccInexistente(datos.cc))) {
        return res.status(400).json({ error: "Elegí el carro porta escaleras del retiro" });
      }
      // El retiro dice siempre a qué frente van.
      if (!datos.frente) return res.status(400).json({ error: "Elegí el frente del retiro" });
      if (await frenteInexistente(datos.frente)) return res.status(400).json(avisoFrente);
      if (encargadoInvalido(datos.encargado)) return res.status(400).json(avisoEncargado);
      const retirado = await carroYaRetirado(cosecha, datos.cc);
      if (retirado) return res.status(400).json({ error: retirado });
      const aviso = await controlarSalida(cosecha, datos.cantidadEscaleras, "retirar");
      if (aviso) return res.status(400).json({ error: aviso });
      const ingreso = await IngresoSanPablo.create({ ...datos, cosecha, tipo: ESCALERAS, retiro: true });
      try {
        await sincronizarSalida(ingreso);
      } catch (error) {
        // Sin la salida en su carro el retiro quedaría a medias.
        await IngresoSanPablo.findByIdAndDelete(ingreso._id);
        throw error;
      }
      return res.status(201).json(await ingreso.populate(POPULATE));
    }
    if (req.body.tipo === ESCALERAS && req.body.sinCarro) {
      const datos = soloCampos(datosDe(req.body), DE_SIN_CARRO);
      // Un carro puede entrar sin escaleras (09/12/2026): con carro vale 0;
      // sin carro (S/N) tiene que entrar alguna.
      if (!(datos.cantidadEscaleras > 0 || (datos.cc && datos.cantidadEscaleras === 0))) {
        return res.status(400).json({ error: "Poné cuántas escaleras entran" });
      }
      if (await frenteInexistente(datos.frente)) return res.status(400).json(avisoFrente);
      if (encargadoInvalido(datos.encargado)) return res.status(400).json(avisoEncargado);
      if (await ccInexistente(datos.cc)) return res.status(400).json({ error: "El carro no existe" });
      const entro = await carroYaEntro(cosecha, datos.cc);
      if (entro) return res.status(400).json({ error: entro });
      const cantidades = controlarCantidades(datos);
      if (cantidades) return res.status(400).json({ error: cantidades });
      const ingreso = await IngresoSanPablo.create({ ...datos, cosecha, tipo: ESCALERAS, sinCarro: true });
      return res.status(201).json(await ingreso.populate(POPULATE));
    }
    if (req.body.tipo === ESCALERAS) {
      const datos = soloCampos(datosDe(req.body), DE_NUEVAS);
      if (!(datos.cantidadEscaleras > 0)) return res.status(400).json({ error: "Poné cuántas escaleras nuevas son" });
      const ingreso = await IngresoSanPablo.create({ ...datos, cosecha, tipo: ESCALERAS, nuevas: true, cc: null });
      return res.status(201).json(ingreso);
    }
    const datos = { ...datosDe(req.body), cosecha, tipo: req.body.tipo };
    if (await ccInexistente(datos.cc)) return res.status(400).json({ error: "El CC no existe" });
    if (await frenteInexistente(datos.frente)) return res.status(400).json(avisoFrente);
    if (datos.tipo === CARROS) {
      const repetido = await carroYaIngresado(cosecha, datos.cc);
      if (repetido) return res.status(400).json({ error: repetido });
      const egreso = controlarEgreso(datos);
      if (egreso) return res.status(400).json({ error: egreso });
      if (!datos.ingresadoPor) return res.status(400).json({ error: "Poné quién ingresa el carro" });
    }
    const ingreso = await IngresoSanPablo.create(datos);
    if (ingreso.tipo === CARROS) {
      try {
        await sincronizarEscaleras(ingreso);
      } catch (error) {
        // Sin sus escaleras el ingreso del carro quedaría a medias.
        await IngresoSanPablo.findByIdAndDelete(ingreso._id);
        throw error;
      }
    }
    res.status(201).json(await ingreso.populate(POPULATE));
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};

export const update = async (req, res) => {
  try {
    const actual = await IngresoSanPablo.findById(req.params.id);
    if (!actual) return res.status(404).json({ error: "Ingreso no encontrado" });

    if (actual.tipo === CARROS && actual.salida) {
      return res.status(400).json({ error: "Es la salida de un retiro: se cambia en Escaleras" });
    }

    let datos = datosDe(req.body);
    if (actual.tipo === ESCALERAS && actual.estadoInicial) {
      datos = soloCampos(datos, DE_ESTADO_INICIAL);
      const falta = controlarEstadoInicial({ ...actual.toObject(), ...datos });
      if (falta) return res.status(400).json({ error: falta });
      const deMas = await controlarReparadas(actual.cosecha, { ...actual.toObject(), ...datos }, actual._id);
      if (deMas) return res.status(400).json({ error: deMas });
    } else if (actual.tipo === ESCALERAS && actual.reparacion) {
      datos = soloCampos(datos, DE_REPARACION);
      const falta = controlarReparacion({ ...actual.toObject(), ...datos });
      if (falta) return res.status(400).json({ error: falta });
      const deMas = await controlarReparadas(actual.cosecha, { ...actual.toObject(), ...datos }, actual._id);
      if (deMas) return res.status(400).json({ error: deMas });
    } else if (actual.tipo === ESCALERAS && actual.baja) {
      datos = soloCampos(datos, DE_BAJA);
      const falta = controlarBaja({ ...actual.toObject(), ...datos });
      if (falta) return res.status(400).json({ error: falta });
      if ("cantidadEscaleras" in datos) {
        const aviso = await controlarSalida(actual.cosecha, datos.cantidadEscaleras, "dar de baja", actual._id);
        if (aviso) return res.status(400).json({ error: aviso });
      }
    } else if (actual.tipo === ESCALERAS && actual.retiro) {
      datos = soloCampos(datos, DE_RETIRO);
      if ("cantidadEscaleras" in datos) {
        if (!(datos.cantidadEscaleras > 0)) return res.status(400).json({ error: "Poné cuántas escaleras se retiran" });
        const aviso = await controlarSalida(actual.cosecha, datos.cantidadEscaleras, "retirar", actual._id);
        if (aviso) return res.status(400).json({ error: aviso });
      }
      if ("cc" in datos && !datos.cc) return res.status(400).json({ error: "Elegí el carro porta escaleras del retiro" });
      if ("frente" in datos && !datos.frente) return res.status(400).json({ error: "Elegí el frente del retiro" });
      if ("encargado" in datos && encargadoInvalido(datos.encargado)) return res.status(400).json(avisoEncargado);
      if ("cc" in datos) {
        const retirado = await carroYaRetirado(actual.cosecha, datos.cc, actual._id);
        if (retirado) return res.status(400).json({ error: retirado });
      }
    } else if (actual.tipo === ESCALERAS && actual.carroNuevo) {
      // El carro nuevo (09/12/2026): la fecha, quién lo construyó y las
      // observaciones. El número se cambia en Altas › CC.
      datos = soloCampos(datos, ["fechaIngreso", "ingresadoPor", "observaciones"]);
      if ("ingresadoPor" in datos && !datos.ingresadoPor) return res.status(400).json({ error: "Poné quién lo construyó" });
    } else if (actual.tipo === ESCALERAS && (actual.nuevas || actual.sinCarro)) {
      datos = soloCampos(datos, actual.sinCarro ? DE_SIN_CARRO : DE_NUEVAS);
      // El ingreso de un carro puede ser sin escaleras (09/12/2026).
      const conCarro = actual.sinCarro && ("cc" in datos ? datos.cc : actual.cc);
      if ("cantidadEscaleras" in datos && !(datos.cantidadEscaleras > 0 || (conCarro && datos.cantidadEscaleras === 0))) {
        return res.status(400).json({
          error: actual.nuevas ? "Poné cuántas escaleras nuevas son" : "Poné cuántas escaleras entran",
        });
      }
      if (actual.sinCarro) {
        if ("encargado" in datos && encargadoInvalido(datos.encargado)) return res.status(400).json(avisoEncargado);
        const entro = await carroYaEntro(actual.cosecha, "cc" in datos ? datos.cc : actual.cc, actual._id);
        if (entro) return res.status(400).json({ error: entro });
        const cantidades = controlarCantidades({ ...actual.toObject(), ...datos });
        if (cantidades) return res.status(400).json({ error: cantidades });
      }
    } else if (actual.tipo === ESCALERAS && actual.origen) {
      for (const campo of DEL_CARRO) delete datos[campo];
      const aviso = controlarCantidades({ ...actual.toObject(), ...datos });
      if (aviso) return res.status(400).json({ error: aviso });
    }
    if (actual.tipo === CARROS && "cantidadEscaleras" in datos) {
      const escaleras = await IngresoSanPablo.findOne({ tipo: ESCALERAS, origen: actual._id }).lean();
      const aviso = escaleras && controlarCantidades({ ...escaleras, cantidadEscaleras: datos.cantidadEscaleras });
      if (aviso) return res.status(400).json({ error: `${aviso}: corregí primero Escaleras` });
    }
    if (await ccInexistente(datos.cc)) return res.status(400).json({ error: "El CC no existe" });
    if (await frenteInexistente(datos.frente)) return res.status(400).json(avisoFrente);
    if (actual.tipo === CARROS && "cc" in datos) {
      const repetido = await carroYaIngresado(actual.cosecha, datos.cc, actual._id);
      if (repetido) return res.status(400).json({ error: repetido });
    }
    if (actual.tipo === CARROS) {
      const egreso = controlarEgreso({ ...actual.toObject(), ...datos });
      if (egreso) return res.status(400).json({ error: egreso });
      if ("ingresadoPor" in datos && !datos.ingresadoPor) {
        return res.status(400).json({ error: "Poné quién ingresa el carro" });
      }
    }

    // Se guarda sobre el documento y no con findByIdAndUpdate: el carro es
    // obligatorio según la fila (no en nuevas, bajas ni ingresos S/N), y en un
    // update esa regla se evalúa sin la fila y pedía el carro también a los S/N
    // (07/10/2026).
    actual.set(datos);
    await actual.save();
    const ingreso = await actual.populate(POPULATE);
    const sinPoblar = { ...ingreso.toObject(), cc: ingreso.cc?._id, frente: ingreso.frente?._id ?? null };
    if (ingreso.tipo === CARROS) await sincronizarEscaleras(sinPoblar);
    if (ingreso.retiro) await sincronizarSalida(sinPoblar);
    res.json(ingreso);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};

// El CC de un carro nuevo que se borra: se va del padrón si nada más lo usa.
const borrarCCSinUso = async (cc) => {
  const [ingresos, reparaciones, estados] = await Promise.all([
    IngresoSanPablo.exists({ cc }),
    ReparacionCarroEscaleras.exists({ cc }),
    EstadoGeneralCarro.exists({ carro: cc }),
  ]);
  if (!ingresos && !reparaciones && !estados) await CentroCosto.deleteOne({ _id: cc });
};

export const remove = async (req, res) => {
  try {
    const actual = await IngresoSanPablo.findById(req.params.id);
    if (!actual) return res.status(404).json({ error: "Ingreso no encontrado" });
    if (actual.tipo === ESCALERAS && actual.origen) {
      return res
        .status(400)
        .json({ error: "Estas escaleras entraron con un carro: se borran borrando el ingreso del carro" });
    }
    if (actual.tipo === CARROS && actual.salida) {
      return res.status(400).json({ error: "Es la salida de un retiro: se borra borrando el retiro en Escaleras" });
    }
    // Sin estas rotas no puede quedar más reparadas que rotas (09/12/2026).
    if (actual.tipo === ESCALERAS && actual.estadoInicial) {
      const deMas = await controlarReparadas(actual.cosecha, {}, actual._id);
      if (deMas) return res.status(400).json({ error: `No se pueden borrar: ${deMas}` });
    }
    await actual.deleteOne();
    // Un carro nuevo se lleva su CC, si no quedó usado en otro lado (09/12/2026).
    if (actual.carroNuevo && actual.cc) await borrarCCSinUso(actual.cc);
    if (actual.tipo === CARROS) await IngresoSanPablo.deleteMany({ tipo: ESCALERAS, origen: actual._id });
    if (actual.retiro) await IngresoSanPablo.deleteMany({ tipo: CARROS, origen: actual._id, salida: true });
    res.json({ message: "Ingreso eliminado" });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// ── Fecha límite de la reparación (28/10/2026) ──
// Una por solapa (SOLAPAS_FECHA_LIMITE) y cosecha. GET ?cosecha → { carros,
// escaleras, bines, bolsones, tolvas, colectivos, carrosTotal }; PUT { cosecha, solapa, fecha } ("" o null la borra).
const fechasLimite = (doc) => Object.fromEntries(SOLAPAS_FECHA_LIMITE.map((s) => [s, doc?.[s] ?? null]));

export const getFechaLimiteEscaleras = async (req, res) => {
  try {
    const cosecha = cosechaDe(req.query.cosecha);
    if (!cosecha) return res.status(400).json({ error: "Cosecha inválida" });
    const doc = await FechaLimiteEscaleras.findOne({ cosecha }).lean();
    res.json(fechasLimite(doc));
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

export const saveFechaLimiteEscaleras = async (req, res) => {
  try {
    const cosecha = cosechaDe(req.body.cosecha);
    if (!cosecha) return res.status(400).json({ error: "Cosecha inválida" });
    const { solapa } = req.body;
    if (!SOLAPAS_FECHA_LIMITE.includes(solapa)) return res.status(400).json({ error: "Solapa inválida" });
    const fecha = req.body.fecha ? new Date(req.body.fecha) : null;
    if (fecha && Number.isNaN(fecha.getTime())) return res.status(400).json({ error: "Fecha inválida" });
    // Como en las Manitou, ninguna tolva (ni ningún colectivo) pasa la fecha total.
    const propiasDe = {
      tolvas: [FechaLimiteTolva, "una tolva"],
      colectivos: [FechaLimiteColectivo, "un colectivo"],
      carros: [FechaLimiteCarroEscaleras, "un carro"],
    }[solapa];
    if (fecha && propiasDe) {
      const propias = await propiasDe[0].findOne({ cosecha }).lean();
      if (Object.values(propias?.porManitou ?? {}).some((f) => f && new Date(f) > fecha)) {
        return res.status(400).json({ error: `Hay ${propiasDe[1]} con una fecha límite posterior. Cambiala primero.` });
      }
    }
    const doc = await FechaLimiteEscaleras.findOneAndUpdate(
      { cosecha },
      { $set: { [solapa]: fecha } },
      { upsert: true, new: true, runValidators: true }
    ).lean();
    res.json(fechasLimite(doc));
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};

// ── Reparación de los carros porta escaleras (28/10/2026) ──
// Una por carro y cosecha. GET ?cosecha → las cargadas; PUT { cosecha, cc,
// fecha, trabajos, observaciones } la crea o la cambia; DELETE /:id la borra.
// La fecha límite es una sola para la solapa (fecha-limite-escaleras).
export const getReparacionesCarros = async (req, res) => {
  try {
    const cosecha = cosechaDe(req.query.cosecha);
    if (!cosecha) return res.status(400).json({ error: "Cosecha inválida" });
    res.json(await ReparacionCarroEscaleras.find({ cosecha }).lean());
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

export const saveReparacionCarro = async (req, res) => {
  try {
    const cosecha = cosechaDe(req.body.cosecha);
    if (!cosecha) return res.status(400).json({ error: "Cosecha inválida" });
    const cc = req.body.cc;
    if (!cc || (await ccInexistente(cc))) return res.status(400).json({ error: "El carro no existe" });
    const datos = {
      fecha: req.body.fecha || null,
      trabajos: limpiar(req.body.trabajos),
      observaciones: limpiar(req.body.observaciones),
    };
    if (!datos.fecha) return res.status(400).json({ error: "Poné la fecha" });
    if (!datos.trabajos) return res.status(400).json({ error: "Poné los trabajos a realizar" });
    const doc = await ReparacionCarroEscaleras.findOneAndUpdate(
      { cosecha, cc },
      { $set: datos },
      { upsert: true, new: true, runValidators: true }
    ).lean();
    res.json(doc);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};

export const removeReparacionCarro = async (req, res) => {
  try {
    const doc = await ReparacionCarroEscaleras.findByIdAndDelete(req.params.id);
    if (!doc) return res.status(404).json({ error: "Reparación no encontrada" });
    res.json({ message: "Reparación eliminada" });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// ── Frentes ──
// Se dan de alta desde Carros porta escaleras: nombre y cliente.

// GET /frentes — por nombre.
export const getFrentes = async (req, res) => {
  try {
    const frentes = await FrenteSanPablo.find()
      .collation({ locale: "es", strength: 2 })
      .sort({ nombre: 1 })
      .lean();
    res.json(frentes);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

export const createFrente = async (req, res) => {
  try {
    const nombre = limpiar(req.body.nombre);
    const cliente = limpiar(req.body.cliente);
    if (!nombre) return res.status(400).json({ error: "Poné el nombre del frente" });
    if (!cliente) return res.status(400).json({ error: "Poné el cliente del frente" });
    const frente = await FrenteSanPablo.create({ nombre, cliente });
    res.status(201).json(frente);
  } catch (error) {
    if (error.code === 11000) return res.status(400).json({ error: "Ya hay un frente con ese nombre" });
    res.status(400).json({ error: error.message });
  }
};

// ── Responsables ──
// Los de una pantalla (`seccion`: Manitous › General o una Manitou) en una
// cosecha. Se guarda la lista entera de una vez: así se agregan, se quitan y
// quedan en el orden de la pantalla.

const claveDe = (fuente) => {
  const cosecha = Number(fuente.cosecha);
  const seccion = limpiar(fuente.seccion);
  if (!Number.isInteger(cosecha) || cosecha < 2026) return { error: "Cosecha inválida" };
  if (!esSeccion(seccion)) return { error: "Sección inválida" };
  return { cosecha, seccion };
};

export const getResponsables = async (req, res) => {
  try {
    const clave = claveDe(req.query);
    if (clave.error) return res.status(400).json(clave);
    const doc = await ResponsablesSanPablo.findOne(clave).lean();
    res.json({ ...clave, nombres: doc?.nombres ?? [] });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

export const saveResponsables = async (req, res) => {
  try {
    const clave = claveDe(req.body);
    if (clave.error) return res.status(400).json(clave);
    if (!Array.isArray(req.body.nombres)) return res.status(400).json({ error: "Faltan los nombres" });
    // Sin vacíos ni repetidos (sin distinguir mayúsculas).
    const vistos = new Set();
    const nombres = req.body.nombres.map(limpiar).filter((n) => {
      const k = n.toLocaleLowerCase("es");
      if (!n || vistos.has(k)) return false;
      vistos.add(k);
      return true;
    });
    const doc = await ResponsablesSanPablo.findOneAndUpdate(
      clave,
      { $set: { nombres } },
      { upsert: true, new: true, runValidators: true }
    ).lean();
    res.json({ ...clave, nombres: doc.nombres });
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};
