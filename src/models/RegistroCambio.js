import { Schema, model } from "mongoose";

// Cuánto se guarda el registro: 30 días desde el 14/12/2026 (antes un año),
// para no llenar la base gratis de Atlas. Lo borra solo Mongo con el índice
// TTL de `fecha` (se crea con npm run indexes).
export const DIAS_REGISTRO = 30;

// Un campo que cambió. Desde el 14/12/2026 solo el nombre: el antes y el
// después (y el documento entero de un alta o una baja) se veían en el
// detalle, que se sacó para que el registro pese menos.
const CampoSchema = new Schema({ campo: { type: String, required: true } }, { _id: false });

// Un documento tocado por el pedido, en todas las colecciones
// (services/historial.js). De una lista de subdocumentos va el elemento que
// cambió: "items › Filtro de aire › precio1".
const CambioSchema = new Schema(
  {
    modelo: { type: String, required: true },
    tipo: { type: String, enum: ["alta", "cambio", "baja"], required: true },
    // Los campos que cambiaron (solo en un cambio).
    campos: { type: [CampoSchema], default: undefined },
  },
  { _id: false }
);

/**
 * Quién hizo qué y cuándo (25/10/2026): un renglón por cada alta, cambio o
 * baja que se guardó, y por cada intento de entrar al sistema. Lo anota
 * middleware/registro.js; las lecturas no se anotan.
 *
 * Desde el 14/12/2026 sin lo que se mandó, el error, la IP, el método, el
 * estado ni las pantallas vistas (accion "vista"): solo lo que muestra la
 * lista del Registro.
 */
const RegistroCambioSchema = new Schema(
  {
    fecha: { type: Date, required: true },
    usuario: { type: String, default: "" },
    nombre: { type: String, default: "" },
    rol: { type: String, default: "" },
    accion: { type: String, enum: ["alta", "cambio", "baja", "login"], required: true },
    // La sección es lo que sigue a /api (partes, gasoil, op…); la ruta, entera.
    seccion: { type: String, default: "" },
    ruta: { type: String, default: "" },
    // Solo en el login: si entró (true) o fue un intento fallido (false).
    ok: { type: Boolean },
    cambios: { type: [CambioSchema], default: undefined },
  },
  // Sin __v: un renglón no se edita nunca.
  { versionKey: false }
);

// El mismo índice sirve para ordenar de lo más nuevo a lo más viejo.
RegistroCambioSchema.index({ fecha: 1 }, { expireAfterSeconds: DIAS_REGISTRO * 24 * 3600, name: "vence_registro" });

export default model("RegistroCambio", RegistroCambioSchema);
