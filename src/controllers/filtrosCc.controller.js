import Tractor from "../models/Tractor.js";
import Colectivo from "../models/Colectivo.js";
import RepuestoTractor from "../models/RepuestoTractor.js";
import RepuestoColectivo from "../models/RepuestoColectivo.js";

const FILTROS = ["filtroAire", "filtroCombustible", "filtroTrampaAgua", "filtroAceite"];

/**
 * Los filtros cargados de cada CC (10/12/2026), para el "Service equipo" del
 * pedido nuevo de Compras: junta Tractores › Repuestos y Colectivos ›
 * Repuestos en { [CC]: { filtroAire: [...], ... } }. Solo lectura. El CC va
 * en mayúsculas, como en el padrón.
 */
export const getAll = async (req, res) => {
  try {
    const [tractores, colectivos, rt, rc] = await Promise.all([
      Tractor.find({}, { cc: 1 }).lean(),
      Colectivo.find({}, { cc: 1 }).lean(),
      RepuestoTractor.find().lean(),
      RepuestoColectivo.find().lean(),
    ]);
    const ccDe = Object.fromEntries([...tractores, ...colectivos].map((u) => [String(u._id), u.cc]));
    const resultado = {};
    for (const [r, id] of [...rt.map((r) => [r, r.tractor]), ...rc.map((r) => [r, r.colectivo])]) {
      const cc = String(ccDe[String(id)] || "").trim().toUpperCase();
      if (!cc) continue;
      const filtros = Object.fromEntries(FILTROS.map((f) => [f, r[f] || []]));
      if (!FILTROS.some((f) => filtros[f].length)) continue;
      resultado[cc] = filtros;
    }
    res.json(resultado);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
};
