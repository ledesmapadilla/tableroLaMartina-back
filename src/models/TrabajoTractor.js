import { Schema, model } from "mongoose";

const TrabajoTractorSchema = new Schema(
  {
    tractor:     { type: Schema.Types.ObjectId, ref: "Tractor", required: true },
    fecha:       { type: Date, required: true },
    reparacion:  { type: String, default: "" },
    diagnostico: { type: String, default: "" },
    descripcion: { type: String, default: "" },
    // El avance de la reparación y su fecha (16/12/2026): los carga el taller
    // en la tarea. Sin valor por defecto: vacíos hasta que se guardan.
    avance:      { type: String },
    fechaAvance: { type: Date },
    parte:       { type: String, default: "" },
    urgencia:    { type: String, default: "baja" },
    prioridad:   { type: String, default: "Normal" },
    estado:      { type: String, default: "Pendiente" },
    responsable: { type: String, default: "" },
    horometro:   { type: Schema.Types.Mixed, default: "" },
    taller:      { type: String, default: "Taller Propio" },
    nombreTaller:{ type: String, default: "" },
    observaciones: { type: String, default: "" },
    maquinaParada: { type: Boolean, default: false },
    repuestos: [{
      repuesto:     { type: String, default: "" },
      cantidad:     { type: Number, default: 1 },
      precio:       { type: Number, default: 0 },
      proveedor:    { type: String, default: "" },
      responsable:  { type: String, default: "" },
      estado:       { type: String, default: "Pedido" },
      observaciones:{ type: String, default: "" },
    }],
  },
  { timestamps: true }
);

TrabajoTractorSchema.index({ tractor: 1, fecha: -1 });
TrabajoTractorSchema.index({ estado: 1 });

export default model("TrabajoTractor", TrabajoTractorSchema);
