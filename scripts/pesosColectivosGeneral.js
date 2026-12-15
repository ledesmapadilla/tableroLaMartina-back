/**
 * Los pesos de las tareas de Colectivos › General (09/12/2026), en % de su
 * tarjeta (cada tarjeta suma 100). Criterio: más peso a lo que lleva más
 * trabajo o hace a la seguridad, menos a los controles rápidos. Se copian a
 * cada colectivo con la réplica de siempre, salvo donde el peso se cambió en
 * el colectivo (pesoPropio).
 *
 * Uso: node --env-file .env scripts/pesosColectivosGeneral.js [cosecha] [--aplicar]
 */
import mongoose from "mongoose";
import ChequeoSanPablo from "../src/models/ChequeoSanPablo.js";
import { replicar } from "../src/controllers/chequeossanpablo.controller.js";
import { FAMILIA_COLECTIVOS } from "../src/catalogos/tolvas.js";
import { RESUMEN } from "./cargarColectivosGeneral.js";

export const PESOS_COLECTIVOS = {
  motor: {
    // Sin peso: no suma ni resta al avance de la tarjeta (15/12/2026).
    [RESUMEN]: 0,
    "Limpieza de radiador": 15,
    "Controlar pérdidas": 20,
    "Controlar inyección": 25,
    Correas: 10,
    Compresor: 20,
    "Controlar niveles": 10,
  },
  frenos: {
    [RESUMEN]: 0,
    "Controlar cinta de freno y campanas": 40,
    "Controlar pulmones": 25,
    "Controlar flexibles y mangueras": 20,
    "Freno de estacionamiento": 15,
  },
  "tren-delantero-trasero": {
    [RESUMEN]: 0,
    "Controlar punta de eje": 20,
    "Controlar bujes de barra estabilizadora": 10,
    "Controlar perno de elástico": 15,
    "Controlar hojas de elástico": 20,
    "Controlar manoplas": 10,
    "Controlar extremos de dirección": 25,
  },
  transmision: {
    [RESUMEN]: 0,
    "Controlar aceite de caja": 15,
    "Controlar crucetas de puente de cardan": 25,
    "Controlar puente de cardan": 25,
    "Controlar aceite de diferencial": 15,
    "Controlar rulemanes de ruedas": 20,
  },
  electricidad: {
    [RESUMEN]: 0,
    "Controlar luces": 40,
    "Controlar instalación eléctrica": 60,
  },
  carroceria: {
    [RESUMEN]: 0,
    "Controlar piso": 25,
    "Controlar vidrios": 20,
    "Controlar espejo": 10,
    "Controlar puertas": 25,
    "Controlar asientos": 20,
  },
};

const aplicar = process.argv.includes("--aplicar");
const cosecha = Number(process.argv.slice(2).find((a) => /^\d{4}$/.test(a)) ?? 2027);

for (const [sistema, pesos] of Object.entries(PESOS_COLECTIVOS)) {
  const suma = Object.values(pesos).reduce((a, b) => a + b, 0);
  if (suma !== 100) throw new Error(`${sistema} suma ${suma}`);
}

await mongoose.connect(process.env.MONGODB);
const filas = await ChequeoSanPablo.find({ cosecha, seccion: FAMILIA_COLECTIVOS.general });
const sinPeso = [];
let cambian = 0;
for (const f of filas) {
  const peso = PESOS_COLECTIVOS[f.sistema]?.[f.item];
  if (peso === undefined) {
    sinPeso.push(`${f.sistema} · ${f.item}`);
    continue;
  }
  if (f.peso === peso) continue;
  cambian++;
  if (!aplicar) continue;
  f.peso = peso;
  await f.save();
  await replicar(f);
}
console.log(`Cosecha ${cosecha}: ${filas.length} tareas en General, ${cambian} con peso nuevo`);
if (sinPeso.length) console.log("Sin peso en la lista:", sinPeso);
console.log(aplicar ? "Listo, copiado a los colectivos" : "No se cambió nada. Para hacerlo: --aplicar");
await mongoose.disconnect();
