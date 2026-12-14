import { Schema, model } from "mongoose";

// Cuánto pesa cada sistema en la reparación de una Manitou (21/10/2026), en
// %: se cargan a mano en Manitous › General (la plantilla) y valen para las
// cinco. Suman 100. Uno por cosecha. Con eso cada Manitou muestra su avance:
// el peso de cada sistema por la parte de sus tareas con OK.
const PesosManitouSchema = new Schema(
  {
    cosecha: { type: Number, required: true, min: 2026 },
    // { [sistema]: % }, con los ids de SISTEMAS de chequeossanpablo.controller.js.
    pesos: { type: Map, of: Number, default: {} },
  },
  { timestamps: true }
);

PesosManitouSchema.index({ cosecha: 1 }, { unique: true });

export default model("PesosManitou", PesosManitouSchema);

// Los de las tolvas (31/10/2026), con sus propios % por cosecha.
export const PesosTolva = model("PesosTolva", PesosManitouSchema.clone());

// Los de los colectivos (09/12/2026), igual que las tolvas.
export const PesosColectivo = model("PesosColectivo", PesosManitouSchema.clone());

// Los de los carros porta escaleras (14/12/2026): una sola tarjeta, Reparación.
export const PesosCarroEscaleras = model("PesosCarroEscaleras", PesosManitouSchema.clone());
