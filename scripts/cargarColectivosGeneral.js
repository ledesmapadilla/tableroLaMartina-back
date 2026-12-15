/**
 * Carga Colectivos › General (09/12/2026) con el checklist de mantenimiento
 * de los colectivos (Mercedes Benz 1418, "Check list colectivos-Victor.pdf"
 * de Mantenimiento Colectivos) y lo copia a cada colectivo del padrón, igual
 * que las Manitou: General es la plantilla.
 *
 * No duplica: un ítem que ya está en General (mismo sistema y texto) no se
 * vuelve a cargar, así que se puede correr las veces que haga falta.
 *
 * Uso: node --env-file .env scripts/cargarColectivosGeneral.js [cosecha] [--aplicar]
 * La cosecha es 2027 si no se dice. Sin --aplicar solo cuenta lo que haría.
 */
import mongoose from "mongoose";
import ChequeoSanPablo from "../src/models/ChequeoSanPablo.js";
import CentroCosto from "../src/models/CentroCosto.js";
import { replicar } from "../src/controllers/chequeossanpablo.controller.js";
import { FAMILIA_COLECTIVOS } from "../src/catalogos/tolvas.js";

// La primera de cada tarjeta (15/12/2026; en Motor se llamó "Reparaciones
// varias en motor"): sin número en la columna # (sinNumero) y con peso 0.
export const RESUMEN = "Resumen tareas realizadas";

export const CHECKLIST_COLECTIVOS = {
  motor: [
    RESUMEN,
    "Limpieza de radiador",
    "Controlar pérdidas",
    "Controlar inyección",
    "Correas",
    "Compresor",
    "Controlar niveles",
  ],
  frenos: [
    RESUMEN,
    "Controlar cinta de freno y campanas",
    "Controlar pulmones",
    "Controlar flexibles y mangueras",
    "Freno de estacionamiento",
  ],
  "tren-delantero-trasero": [
    RESUMEN,
    "Controlar punta de eje",
    "Controlar bujes de barra estabilizadora",
    "Controlar perno de elástico",
    "Controlar hojas de elástico",
    "Controlar manoplas",
    "Controlar extremos de dirección",
  ],
  transmision: [
    RESUMEN,
    "Controlar aceite de caja",
    "Controlar crucetas de puente de cardan",
    "Controlar puente de cardan",
    "Controlar aceite de diferencial",
    "Controlar rulemanes de ruedas",
  ],
  electricidad: [RESUMEN, "Controlar luces", "Controlar instalación eléctrica"],
  carroceria: [
    RESUMEN,
    "Controlar piso",
    "Controlar vidrios",
    "Controlar espejo",
    "Controlar puertas",
    "Controlar asientos",
  ],
};

// Carga lo que falte del checklist en General y lo copia a los colectivos.
// → { nuevos, yaEstaban }
export const cargarChecklist = async (cosecha, { aplicar }) => {
  const seccion = FAMILIA_COLECTIVOS.general;
  const existentes = await ChequeoSanPablo.find({ cosecha, seccion }).select("sistema item").lean();
  const ya = new Set(existentes.map((f) => `${f.sistema}|${f.item.trim().toLowerCase()}`));
  let nuevos = 0;
  let yaEstaban = 0;
  for (const sistema of FAMILIA_COLECTIVOS.sistemas) {
    for (const item of CHECKLIST_COLECTIVOS[sistema]) {
      if (ya.has(`${sistema}|${item.toLowerCase()}`)) {
        yaEstaban++;
        continue;
      }
      nuevos++;
      if (!aplicar) continue;
      // De a una y en orden: el orden de las filas es el de createdAt.
      const sinNumero = item === RESUMEN;
      const fila = await ChequeoSanPablo.create({ cosecha, seccion, sistema, item, descripcion: "", sinNumero });
      await replicar(fila);
    }
  }
  return { nuevos, yaEstaban };
};

if (process.argv[1]?.endsWith("cargarColectivosGeneral.js")) {
  const aplicar = process.argv.includes("--aplicar");
  const cosecha = Number(process.argv.slice(2).find((a) => /^\d{4}$/.test(a)) ?? 2027);

  await mongoose.connect(process.env.MONGODB);
  console.log(`Conectado a MongoDB · cosecha ${cosecha}`);
  const colectivos = await CentroCosto.countDocuments({ equipo: FAMILIA_COLECTIVOS.equipo });
  const { nuevos, yaEstaban } = await cargarChecklist(cosecha, { aplicar });
  console.log(`Checklist: ${nuevos} ítems nuevos, ${yaEstaban} ya estaban. Colectivos en el padrón: ${colectivos}`);
  console.log(aplicar ? `Cargado y copiado a los ${colectivos} colectivos` : "\nNo se cambió nada. Para hacerlo: --aplicar");
  await mongoose.disconnect();
}
