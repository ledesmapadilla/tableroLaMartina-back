// Carga los filtros de todos los colectivos (10/12/2026), a pedido del
// usuario: los 30 llevan los mismos. Pisa los cuatro filtros de cada uno y
// deja las observaciones como estén. Se puede volver a correr.
//
//   node --env-file .env scripts/cargarFiltrosColectivos.js
import mongoose from "mongoose";
import Colectivo from "../src/models/Colectivo.js";
import RepuestoColectivo from "../src/models/RepuestoColectivo.js";

const FILTROS = {
  filtroAire: [{ marca: "MAN", codigo: "C20457" }],
  filtroAceite: [{ marca: "Tecfil Max Pro", codigo: "PEL2003" }],
  filtroCombustible: [{ marca: "Tecfil Max Pro", codigo: "PEC3022" }],
  // El separador de agua va en la columna "Filtro trampa de agua".
  filtroTrampaAgua: [{ marca: "Tecfil Max Pro", codigo: 'PSD480/1 (rosca 1"-12)' }],
};

const uri = process.env.MONGODB;
if (!uri) {
  console.error("Falta la variable de entorno MONGODB");
  process.exit(1);
}
await mongoose.connect(uri);
try {
  const colectivos = await Colectivo.find({}, { cc: 1 }).lean();
  for (const c of colectivos) {
    await RepuestoColectivo.findOneAndUpdate(
      { colectivo: c._id },
      { $set: FILTROS },
      { upsert: true, runValidators: true }
    );
  }
  await RepuestoColectivo.syncIndexes();
  console.log(`Filtros cargados en ${colectivos.length} colectivos`);
  console.log("Fichas en la base:", await RepuestoColectivo.countDocuments());
} finally {
  await mongoose.disconnect();
}
