import mongoose from "mongoose";
import TrabajoTractor from "../models/TrabajoTractor.js";
import Tractor from "../models/Tractor.js";
import { registrarLecturaDeReparacion } from "./horometrostractor.controller.js";
import { validarLectura } from "../services/horometros.service.js";
import ChequeoSanPablo from "../models/ChequeoSanPablo.js";
import { UNIDADES_MANITOU, seccionDeUnidad, unidadDeSeccion } from "../catalogos/manitous.js";
import EstadoManitou from "../models/EstadoManitou.js";

// Igual que en tractores.controller: el grupo 8 es la maquina fuera de
// circulacion y no va en ninguna planilla.
const GRUPPO_EN_DESUSO = 8;

/**
 * El listado general alimenta las planillas (resumen de reparaciones y
 * preventivo), asi que deja afuera lo de las maquinas en desuso. El historial
 * de una maquina puntual sigue completo: lo sirve `getPorTractor`.
 */
export const getAll = async (req, res) => {
  try {
    const trabajos = await TrabajoTractor.find()
      .populate("tractor", "cc descripcion supervisor encargadoGral gruppo")
      .sort({ fecha: -1 });
    res.json(trabajos.filter((t) => t.tractor?.gruppo !== GRUPPO_EN_DESUSO));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
};

const ESTADOS_TERMINADOS = ["Terminada", "terminada", "Terminado", "terminado"];

export const getPendientesIds = async (req, res) => {
  try {
    const ids = await TrabajoTractor.distinct("tractor", { estado: { $nin: ESTADOS_TERMINADOS } });
    res.json(ids.map((id) => id.toString()));
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
};

export const getById = async (req, res) => {
  try {
    const trabajo = await TrabajoTractor.findById(req.params.id);
    if (!trabajo) return res.status(404).json({ error: "No encontrado" });
    // Si la edicion agrega o cambia el horometro, tambien va al historial.
    await registrarLecturaDeReparacion(trabajo);
    res.json(trabajo);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
};

export const getPorTractor = async (req, res) => {
  try {
    const trabajos = await TrabajoTractor.find({ tractor: req.params.tractorId }).sort({ fecha: -1 });
    res.json(trabajos);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
};

// "AAAA-MM-DD" en Argentina de cuándo se creó un documento, por su _id.
const fechaDeId = (id) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(
    new mongoose.Types.ObjectId(id).getTimestamp()
  );

/**
 * Las reparaciones de una Manitou en Reparaciones San Pablo, de todas las
 * cosechas (16/12/2026), para el historial del tractor: cada tarea con su
 * detalle de reparación cargado. Las reparaciones no tienen fecha propia: se
 * toma la de la primera que se cargó (la del _id). Un tractor que no es una
 * Manitou devuelve [].
 */
export const getManitouPorTractor = async (req, res) => {
  try {
    const { tractorId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(tractorId)) return res.json([]);
    const tractor = await Tractor.findById(tractorId).select("cc").lean();
    const unidad = String(tractor?.cc ?? "").replace(/^cc\s*/i, "").trim();
    if (!UNIDADES_MANITOU.includes(unidad)) return res.json([]);

    const filas = await ChequeoSanPablo.find({
      seccion: seccionDeUnidad(unidad),
      "reparaciones.0": { $exists: true },
    })
      .select("cosecha sistema item descripcion avance chequeado no_aplica observaciones reparaciones repuestos")
      .lean();

    const salida = filas.map((f) => ({
      _id: f._id,
      cosecha: f.cosecha,
      sistema: f.sistema,
      item: f.item,
      descripcion: f.descripcion,
      avance: f.avance,
      chequeado: f.chequeado,
      observaciones: f.observaciones,
      reparaciones: f.reparaciones.map(({ _id, detalle, problema, realizado, notas }) => ({
        _id,
        fecha: fechaDeId(_id),
        detalle: detalle || problema,
        realizado,
        notas,
      })),
      repuestos: (f.repuestos || []).map(({ nombre_repuesto, cant, unidad: u, nro_pedido, pedido }) => ({
        nombre_repuesto,
        cant,
        unidad: u,
        nro_pedido,
        pedido: Boolean(pedido),
      })),
      fecha: f.reparaciones.map((r) => fechaDeId(r._id)).sort()[0],
    }));
    salida.sort((a, b) => b.fecha.localeCompare(a.fecha));
    res.json(salida);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
};

export const crear = async (req, res) => {
  try {
    let { tractor } = req.body;
    if (tractor && !mongoose.Types.ObjectId.isValid(tractor)) {
      const found = await Tractor.findOne({
        $or: [
          { cc: tractor },
          { cc: `cc ${tractor}` },
          { cc: `CC ${tractor}` },
          { cc: new RegExp(`^${tractor}$`, "i") },
        ],
      });
      if (found) {
        req.body.tractor = found._id;
      }
    }
    const chequeo = await validarLectura({
      tractor: req.body.tractor,
      fecha: req.body.fecha,
      horometro: req.body.horometro,
    });
    if (!chequeo.ok) return res.status(409).json(chequeo);

    const trabajo = await TrabajoTractor.create(req.body);
    // La lectura queda tambien en el historial de horometros del tractor.
    await registrarLecturaDeReparacion(trabajo);
    res.status(201).json(trabajo);
  } catch (e) {
    console.error("Error al crear trabajo tractor:", e);
    res.status(400).json({ error: e.message });
  }
};

export const actualizar = async (req, res) => {
  try {
    if (req.body.horometro !== undefined) {
      const previo = await TrabajoTractor.findById(req.params.id).select("tractor").lean();
      const chequeo = await validarLectura({
        tractor: req.body.tractor || previo?.tractor,
        // El horómetro se lee el día del avance, si lo hay (16/12/2026).
        fecha: req.body.fechaAvance || req.body.fecha,
        horometro: req.body.horometro,
        ignorarId: req.params.id,
      });
      if (!chequeo.ok) return res.status(409).json(chequeo);
    }

    const trabajo = await TrabajoTractor.findByIdAndUpdate(req.params.id, { $set: req.body }, { new: true, runValidators: true });
    if (!trabajo) return res.status(404).json({ error: "No encontrado" });
    // Si la edicion agrega o cambia el horometro, tambien va al historial.
    await registrarLecturaDeReparacion(trabajo);
    res.json(trabajo);
  } catch (e) {
    res.status(400).json({ error: e.message });
  }
};

export const eliminar = async (req, res) => {
  try {
    const trabajo = await TrabajoTractor.findByIdAndDelete(req.params.id);
    if (!trabajo) return res.status(404).json({ error: "No encontrado" });
    // Si la edicion agrega o cambia el horometro, tambien va al historial.
    await registrarLecturaDeReparacion(trabajo);
    res.json({ ok: true });
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
};

/**
 * Las Manitou en reparación en San Pablo (16/12/2026): las que en su última
 * cosecha cargada están marcadas "En reparación" cuentan como paradas, aunque
 * no tengan un trabajo abierto en la tarjeta de reparaciones. "En espera" no.
 */
const manitousEnReparacion = async () => {
  const estados = await EstadoManitou.find({ seccion: { $in: UNIDADES_MANITOU.map(seccionDeUnidad) } })
    .select("seccion cosecha estado")
    .sort({ cosecha: -1 })
    .lean();
  const ultimo = new Map();
  for (const e of estados) if (!ultimo.has(e.seccion)) ultimo.set(e.seccion, e.estado);
  const ccs = [...ultimo].filter(([, estado]) => estado === "reparacion").map(([seccion]) => unidadDeSeccion(seccion));
  if (!ccs.length) return [];
  const tractores = await Tractor.find({ cc: { $in: ccs }, gruppo: { $ne: GRUPPO_EN_DESUSO } }).select("_id").lean();
  return tractores.map((t) => t._id.toString());
};

export const getParadosIds = async (req, res) => {
  try {
    const [ids, manitous] = await Promise.all([
      TrabajoTractor.distinct("tractor", {
        estado: { $nin: ESTADOS_TERMINADOS },
        maquinaParada: true,
      }),
      manitousEnReparacion(),
    ]);
    res.json([...new Set([...ids.map((id) => id.toString()), ...manitous])]);
  } catch (e) {
    res.status(500).json({ error: e.message });
  }
};
