/**
 * Pasa las pulverizadoras del padrón de CC a la flota de Tractores (19/12/2026).
 *
 * Desde ese día Turbo, Jacto, Martignani y Metalfor tienen `flota:
 * "Tractores"` (catalogos/equipos.js): las nuevas nacen solas en Flota al
 * darlas de alta. Esto es para las que ya estaban cargadas como CC, que no
 * tienen unidad. Entran todas en Berdina (grupo 6), como pidió el usuario;
 * después se mueven de a una desde Flota.
 *
 * Idempotente: si ya hay un tractor con ese código lo enlaza y no crea otro.
 * Sin --aplicar solo muestra lo que haría.
 *
 * Uso: npm run pulverizadoras-flota            (muestra)
 *      npm run pulverizadoras-flota -- --aplicar
 */
import mongoose from "mongoose";
import Tractor from "../src/models/Tractor.js";
import CentroCosto from "../src/models/CentroCosto.js";
import { registrarAlta } from "../src/controllers/historialtractor.controller.js";
import { EQUIPOS, cuentaKm } from "../src/catalogos/equipos.js";

const GRUPPO_BERDINA = 6;
const aplicar = process.argv.includes("--aplicar");

const escapar = (valor) => valor.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const regexCC = (cc) => new RegExp(`^${escapar((cc || "").trim())}$`, "i");

const equiposPulverizadora = EQUIPOS.filter((e) => e.grupo === "Pulverizadora").map((e) => e.equipo);

await mongoose.connect(process.env.MONGODB);

const centros = await CentroCosto.find({ equipo: { $in: equiposPulverizadora } }).sort({ cc: 1 });
let creados = 0;
let enlazados = 0;
let yaEstaban = 0;

for (const centro of centros) {
  if (centro.tractor && (await Tractor.exists({ _id: centro.tractor }))) {
    yaEstaban++;
    continue;
  }
  const existente = await Tractor.findOne({ cc: regexCC(centro.cc) });
  if (existente) {
    console.log(`CC ${centro.cc}: ya hay tractor, se enlaza`);
    if (aplicar) {
      centro.tractor = existente._id;
      await centro.save();
    }
    enlazados++;
    continue;
  }
  console.log(`CC ${centro.cc} (${centro.equipo} ${centro.descripcion || ""}): se crea en Berdina`);
  if (aplicar) {
    const tractor = await Tractor.create({
      cc: centro.cc,
      descripcion: centro.descripcion || "",
      unidad: cuentaKm(centro.equipo) ? "km" : "hs",
      gruppo: GRUPPO_BERDINA,
    });
    centro.tractor = tractor._id;
    await Promise.all([registrarAlta(tractor, { observaciones: "Pulverizadora pasada a la flota" }), centro.save()]);
  }
  creados++;
}

console.log(
  `${aplicar ? "Hecho" : "Prueba (sin --aplicar no se grabó nada)"}: ${creados} nuevas, ${enlazados} enlazadas, ${yaEstaban} ya estaban.`
);
await mongoose.disconnect();
