/**
 * Carga Reparación carros › General (14/12/2026): la tarjeta Reparación de los
 * carros porta escaleras con sus tres tareas, y la copia a cada carro del
 * padrón (sin el S/N), igual que las Manitou: General es la plantilla. Como
 * hay una sola tarjeta, su peso es el 100% (si no estaba cargado).
 *
 * No duplica: una tarea que ya está en General (mismo texto) no se vuelve a
 * cargar, así que se puede correr las veces que haga falta.
 *
 * Uso: node --env-file .env scripts/cargarCarrosEscalerasGeneral.js [cosecha] [--aplicar]
 * La cosecha es 2027 si no se dice. Sin --aplicar solo cuenta lo que haría.
 */
import mongoose from "mongoose";
import ChequeoSanPablo from "../src/models/ChequeoSanPablo.js";
import CentroCosto from "../src/models/CentroCosto.js";
import { PesosCarroEscaleras } from "../src/models/PesosManitou.js";
import { replicar } from "../src/controllers/chequeossanpablo.controller.js";
import { FAMILIA_CARROS_ESCALERAS, filtroPadron } from "../src/catalogos/tolvas.js";

export const TAREAS_CARROS_ESCALERAS = {
  reparacion: ["Revisión de soldaduras", "Revisión de ejes, rodamientos y masas", "Pintura"],
};

// Carga lo que falte en General, lo copia a los carros y pone el peso de la
// tarjeta. → { nuevos, yaEstaban, peso: true si lo puso }
export const cargarTareas = async (cosecha, { aplicar }) => {
  const seccion = FAMILIA_CARROS_ESCALERAS.general;
  const existentes = await ChequeoSanPablo.find({ cosecha, seccion }).select("sistema item").lean();
  const ya = new Set(existentes.map((f) => `${f.sistema}|${f.item.trim().toLowerCase()}`));
  let nuevos = 0;
  let yaEstaban = 0;
  for (const sistema of FAMILIA_CARROS_ESCALERAS.sistemas) {
    for (const item of TAREAS_CARROS_ESCALERAS[sistema]) {
      if (ya.has(`${sistema}|${item.toLowerCase()}`)) {
        yaEstaban++;
        continue;
      }
      nuevos++;
      if (!aplicar) continue;
      // De a una y en orden: el orden de las filas es el de createdAt.
      const fila = await ChequeoSanPablo.create({ cosecha, seccion, sistema, item, descripcion: "" });
      await replicar(fila);
    }
  }
  const conPeso = await PesosCarroEscaleras.exists({ cosecha });
  if (!conPeso && aplicar) await PesosCarroEscaleras.create({ cosecha, pesos: { reparacion: 100 } });
  return { nuevos, yaEstaban, peso: !conPeso };
};

if (process.argv[1]?.endsWith("cargarCarrosEscalerasGeneral.js")) {
  const aplicar = process.argv.includes("--aplicar");
  const cosecha = Number(process.argv.slice(2).find((a) => /^\d{4}$/.test(a)) ?? 2027);

  await mongoose.connect(process.env.MONGODB);
  console.log(`Conectado a MongoDB · cosecha ${cosecha}`);
  const carros = await CentroCosto.countDocuments(filtroPadron(FAMILIA_CARROS_ESCALERAS));
  const { nuevos, yaEstaban, peso } = await cargarTareas(cosecha, { aplicar });
  console.log(`Tareas: ${nuevos} nuevas, ${yaEstaban} ya estaban. Carros en el padrón: ${carros}`);
  if (peso) console.log("Peso de la tarjeta Reparación: 100%");
  console.log(aplicar ? `Cargado y copiado a los ${carros} carros` : "\nNo se cambió nada. Para hacerlo: --aplicar");
  await mongoose.disconnect();
}
