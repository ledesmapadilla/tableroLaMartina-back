import { Schema, model } from "mongoose";

// El "Estado general" de un carro (porta escaleras, bines o bolsones) en una
// cosecha (03/12/2026): la única tarea de los carros en la planilla de
// Reunión de San Pablo, con su avance y observaciones. Uno por carro y
// cosecha; un carro sin documento todavía no tiene nada cargado.
const EstadoGeneralCarroSchema = new Schema(
  {
    cosecha: { type: Number, required: true, min: 2026 },
    carro: { type: Schema.Types.ObjectId, ref: "CentroCosto", required: true },
    avance: { type: Number, min: [0, "El avance va de 0 a 100"], max: [100, "El avance va de 0 a 100"], default: null },
    observaciones: { type: String, trim: true, default: "" },
  },
  { timestamps: true }
);

EstadoGeneralCarroSchema.index({ cosecha: 1, carro: 1 }, { unique: true });

export default model("EstadoGeneralCarro", EstadoGeneralCarroSchema, "estadosgeneralescarros");
