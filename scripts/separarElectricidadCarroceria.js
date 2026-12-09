/**
 * Separa la tarjeta "Electricidad y carrocería" de los colectivos en dos
 * (09/12/2026): las tareas de luces e instalación eléctrica van a
 * Electricidad y las demás a Carrocería, en General y en cada colectivo.
 * Solo cambia el `sistema` de cada fila: lo cargado en ellas queda igual.
 *
 * Uso: node --env-file .env scripts/separarElectricidadCarroceria.js [--aplicar]
 * Sin --aplicar solo cuenta lo que haría.
 */
import mongoose from "mongoose";
import ChequeoSanPablo from "../src/models/ChequeoSanPablo.js";

const aplicar = process.argv.includes("--aplicar");
const VIEJO = "electricidad-carroceria";
const ELECTRICIDAD = ["Controlar luces", "Controlar instalación eléctrica"];
const secciones = /^colectivos?-/;

await mongoose.connect(process.env.MONGODB);
const base = { sistema: VIEJO, seccion: secciones };
const aElectricidad = await ChequeoSanPablo.countDocuments({ ...base, item: { $in: ELECTRICIDAD } });
const aCarroceria = await ChequeoSanPablo.countDocuments({ ...base, item: { $nin: ELECTRICIDAD } });
console.log(`Van a Electricidad: ${aElectricidad} filas; a Carrocería: ${aCarroceria}`);
if (aplicar) {
  // updateMany no toca updatedAt ni createdAt: el orden de las filas sigue igual.
  await ChequeoSanPablo.collection.updateMany({ ...base, item: { $in: ELECTRICIDAD } }, { $set: { sistema: "electricidad" } });
  await ChequeoSanPablo.collection.updateMany({ ...base, item: { $nin: ELECTRICIDAD } }, { $set: { sistema: "carroceria" } });
  console.log("Listo. Quedan en la tarjeta vieja:", await ChequeoSanPablo.countDocuments({ sistema: VIEJO }));
} else console.log("No se cambió nada. Para hacerlo: --aplicar");
await mongoose.disconnect();
