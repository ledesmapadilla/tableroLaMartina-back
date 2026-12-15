/**
 * "Resumen tareas realizadas" (15/12/2026): la primera fila de cada tarjeta
 * de las reparaciones con plantilla (Manitous, Tolvas, Colectivos y Carros
 * porta escaleras), sin número en la columna # (sinNumero) y con peso 0, en
 * General y en cada unidad. Arrancó en Colectivos › Motor como
 * "Reparaciones varias en motor".
 *
 * La que falta se carga en General y se copia con la réplica de siempre. Las
 * filas van por createdAt, así que se le pone uno un segundo antes de la
 * primera de su tarjeta en su sección; el createdAt se escribe por el
 * driver, Mongoose no deja tocarlo. Se puede correr las veces que haga falta.
 *
 * Uso: node --env-file .env scripts/resumenTareas.js [cosecha] [--aplicar]
 */
import mongoose from "mongoose";
import ChequeoSanPablo from "../src/models/ChequeoSanPablo.js";
import { replicar, SISTEMAS } from "../src/controllers/chequeossanpablo.controller.js";
import { SECCION_GENERAL } from "../src/catalogos/manitous.js";
import { FAMILIAS_PADRON } from "../src/catalogos/tolvas.js";
import { RESUMEN } from "./cargarColectivosGeneral.js";

const aplicar = process.argv.includes("--aplicar");
const cosecha = Number(process.argv.slice(2).find((a) => /^\d{4}$/.test(a)) ?? 2027);

// Cada plantilla con sus tarjetas.
const PLANTILLAS = [
  { general: SECCION_GENERAL, sistemas: SISTEMAS },
  ...FAMILIAS_PADRON.map((f) => ({ general: f.general, sistemas: f.sistemas })),
];

await mongoose.connect(process.env.MONGODB);
const coleccion = ChequeoSanPablo.collection;

for (const { general: seccion, sistemas } of PLANTILLAS) {
  for (const sistema of sistemas) {
    let general = await ChequeoSanPablo.findOne({ cosecha, seccion, sistema, item: RESUMEN });
    const nueva = !general;
    if (nueva && aplicar) {
      general = await ChequeoSanPablo.create({ cosecha, seccion, sistema, item: RESUMEN, descripcion: "", sinNumero: true, peso: 0 });
      await replicar(general);
    }
    let copias = 0;
    if (general) {
      const filas = [general.toObject(), ...(await ChequeoSanPablo.find({ origen: general._id }).lean())];
      copias = filas.length - 1;
      for (const f of filas) {
        const primera = await ChequeoSanPablo.findOne({ cosecha, seccion: f.seccion, sistema, _id: { $ne: f._id } })
          .sort({ createdAt: 1 })
          .select("createdAt")
          .lean();
        const set = { sinNumero: true };
        if (primera && primera.createdAt <= f.createdAt) set.createdAt = new Date(primera.createdAt.getTime() - 1000);
        // El peso, salvo el cambiado a mano en la unidad.
        if (!f.pesoPropio) set.peso = 0;
        if (aplicar) await coleccion.updateOne({ _id: f._id }, { $set: set });
      }
    }
    console.log(`${seccion} · ${sistema}: ${nueva ? "nueva" : "ya estaba"}${general ? `, ${copias} copias` : ""}`);
  }
}
console.log(aplicar ? "Listo" : "No se cambió nada. Para hacerlo: --aplicar");
await mongoose.disconnect();
