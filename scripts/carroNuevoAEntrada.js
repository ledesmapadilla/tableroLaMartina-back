/**
 * Pasa los "Nuevo carro" cargados el 09/12/2026 con el primer formato
 * (colección carrosnuevos) a la entrada del carro en San Pablo: un ingreso de
 * Escaleras con el carro, 0 escaleras y carroNuevo, como los crea ahora el
 * botón. Borra de carrosnuevos lo que pasó.
 *
 * Uso: node --env-file .env scripts/carroNuevoAEntrada.js [--aplicar]
 */
import mongoose from "mongoose";
import IngresoSanPablo from "../src/models/IngresoSanPablo.js";

const aplicar = process.argv.includes("--aplicar");
await mongoose.connect(process.env.MONGODB);
const viejos = mongoose.connection.db.collection("carrosnuevos");
const lista = await viejos.find({}).toArray();
console.log(`Carros nuevos a pasar: ${lista.length}`);
for (const v of lista) {
  const ya = await IngresoSanPablo.exists({ tipo: "escaleras", cosecha: v.cosecha, cc: v.carro, retiro: { $ne: true } });
  console.log(`- carro ${v.carro} · ${v.construidoPor}${ya ? " (ya tiene entrada: solo se borra el viejo)" : ""}`);
  if (!aplicar) continue;
  if (!ya) {
    await IngresoSanPablo.create({
      tipo: "escaleras",
      cosecha: v.cosecha,
      sinCarro: true,
      carroNuevo: true,
      cc: v.carro,
      fechaIngreso: v.fecha,
      ingresadoPor: v.construidoPor,
      cantidadEscaleras: 0,
      observaciones: v.observaciones || "",
    });
  }
  await viejos.deleteOne({ _id: v._id });
}
console.log(aplicar ? "Listo" : "No se cambió nada. Para hacerlo: --aplicar");
await mongoose.disconnect();
