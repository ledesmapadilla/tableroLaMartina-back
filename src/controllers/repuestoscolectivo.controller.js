import mongoose from "mongoose";
import RepuestoColectivo from "../models/RepuestoColectivo.js";
import Colectivo from "../models/Colectivo.js";

// Como repuestostractor.controller.js, para los colectivos. Además se puede
// guardar lo mismo en varios a la vez: la pantalla agrupa los que tienen los
// mismos filtros y el lápiz del grupo los cambia a todos.
const FILTROS = ["filtroAire", "filtroCombustible", "filtroTrampaAgua", "filtroAceite"];
const MARCAS_POR_FILTRO = 3;

const limpiarAlternativas = (lista) =>
  (Array.isArray(lista) ? lista : [])
    .map((a) => ({ marca: String(a?.marca ?? "").trim(), codigo: String(a?.codigo ?? "").trim() }))
    .filter((a) => a.marca || a.codigo)
    .slice(0, MARCAS_POR_FILTRO);

const cambiosDe = (body) => {
  const cambios = {};
  for (const filtro of FILTROS) {
    if (filtro in body) cambios[filtro] = limpiarAlternativas(body[filtro]);
  }
  if ("observaciones" in body) cambios.observaciones = String(body.observaciones ?? "").trim();
  return cambios;
};

export const getAll = async (req, res) => {
  try {
    res.json(await RepuestoColectivo.find().lean());
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};

// Guarda los filtros de un colectivo. La primera vez crea su ficha.
export const guardar = async (req, res) => {
  try {
    const { colectivoId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(colectivoId) || !(await Colectivo.exists({ _id: colectivoId }))) {
      return res.status(404).json({ error: "Colectivo no encontrado" });
    }
    const cambios = cambiosDe(req.body);
    if (Object.keys(cambios).length === 0) {
      return res.status(400).json({ error: "No llegó nada para guardar" });
    }
    const repuesto = await RepuestoColectivo.findOneAndUpdate(
      { colectivo: colectivoId },
      { $set: cambios },
      { new: true, upsert: true, runValidators: true }
    );
    res.json(repuesto);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};

// Guarda los mismos filtros en varios colectivos: body.colectivos = [ids].
// Uno por uno, para que cada cambio quede en el registro.
export const guardarVarios = async (req, res) => {
  try {
    const ids = [...new Set((Array.isArray(req.body.colectivos) ? req.body.colectivos : []).map(String))];
    if (ids.length === 0 || !ids.every((id) => mongoose.Types.ObjectId.isValid(id))) {
      return res.status(400).json({ error: "Faltan los colectivos" });
    }
    if ((await Colectivo.countDocuments({ _id: { $in: ids } })) !== ids.length) {
      return res.status(404).json({ error: "Algún colectivo no existe" });
    }
    const cambios = cambiosDe(req.body);
    if (Object.keys(cambios).length === 0) {
      return res.status(400).json({ error: "No llegó nada para guardar" });
    }
    const guardados = [];
    for (const id of ids) {
      guardados.push(
        await RepuestoColectivo.findOneAndUpdate(
          { colectivo: id },
          { $set: cambios },
          { new: true, upsert: true, runValidators: true }
        )
      );
    }
    res.json(guardados);
  } catch (error) {
    res.status(400).json({ error: error.message });
  }
};
